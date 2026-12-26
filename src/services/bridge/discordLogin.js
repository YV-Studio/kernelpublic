'use strict';

// Bouton « Se connecter avec Discord » du site. L'hébergeur du site ne laisse pas joindre discord.com : le site transmet donc
// au bot le code à usage unique donné par Discord, et c'est le bot qui demande à Discord qui est la personne.
// Le Client Secret reste chez le bot. Le jeton reçu sert une seule fois, puis il est révoqué : rien n'est gardé.

const API = 'https://discord.com/api/v10';
const TIMEOUT_MS = 8000;
const VALUE = /^([A-Za-z0-9._-]{10,150}):([0-9a-f]{64})$/;

// Demande du site : « code Discord:empreinte du navigateur ». Retourne null si la forme est mauvaise.
function parseLoginRequest(value) {
    const found = VALUE.exec(String(value));
    return found ? { code: found[1], hash: found[2] } : null;
}

// Retourne { user } ou { error, setup } (setup : réglage à corriger par le propriétaire du bot). Ne met jamais le code ni le secret dans un message.
async function identifyFromCode({ code, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
    const post = (path, fields) => fetchImpl(`${API}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...fields }).toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    try {
        const reply = await post('/oauth2/token', { grant_type: 'authorization_code', code, redirect_uri: redirectUri });
        const token = await reply.json().catch(() => ({}));
        if (!reply.ok || typeof token.access_token !== 'string') {
            if (token.error === 'invalid_client') return { error: 'Connexion Discord mal réglée : préviens le propriétaire du bot.', setup: 'DISCORD_CLIENT_SECRET refusé par Discord' };
            return { error: 'Discord a refusé la connexion. Réessaie depuis la page d\'accueil.' };
        }
        const profile = await fetchImpl(`${API}/users/@me`, { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        const user = await profile.json().catch(() => ({}));
        await post('/oauth2/token/revoke', { token: token.access_token, token_type_hint: 'access_token' }).catch(() => {});
        if (!profile.ok || !/^\d{17,20}$/.test(String(user.id))) return { error: 'Profil Discord illisible. Réessaie.' };
        return { user: { id: user.id, username: String(user.username || user.id), globalName: user.global_name || null, avatar: user.avatar || null } };
    } catch {
        return { error: 'Discord ne répond pas. Réessaie dans une minute.' };
    }
}

module.exports = { parseLoginRequest, identifyFromCode };
