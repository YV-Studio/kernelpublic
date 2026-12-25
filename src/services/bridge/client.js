'use strict';

const crypto = require('crypto');
const { sign } = require('./signature');
const { isChallenge, solveChallenge } = require('./challenge');

class BridgeError extends Error {
    constructor(message, status = 0) {
        super(message);
        this.name = 'BridgeError';
        this.status = status;
    }
}

// Extrait le JSON d'une réponse même si l'hébergeur a ajouté du texte avant ou après.
function parseJson(text) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end < start) return null;
    try {
        return JSON.parse(text.slice(start, end + 1));
    } catch {
        return null;
    }
}

const short = (text) => text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

// Client des requêtes du bot vers le site (PHP). Chaque appel est signé et daté.
function createClient({ baseUrl, secret, fetchImpl = fetch, now = Date.now, timeoutMs = 15000 }) {
    const base = baseUrl.replace(/\/+$/, '');
    let cookie = null;      // cookie de la protection de l'hébergeur, une fois calculé
    let offsetSeconds = 0;  // écart d'horloge avec le site, appris si le site le signale

    async function call(route, payload = {}, { timeoutMs: callTimeout } = {}) {
        const body = JSON.stringify(payload);
        let challenges = 0;
        let clockFixed = false;
        for (let attempt = 0; attempt < 4; attempt++) {
            const time = String(Math.floor(now() / 1000) + offsetSeconds);
            const nonce = crypto.randomBytes(12).toString('hex');
            const signature = sign(secret, time, nonce, 'POST', route, body);
            const url = `${base}/bridge.php?${new URLSearchParams({ r: route, t: time, n: nonce, s: signature, ...(challenges ? { i: '1' } : {}) })}`;
            let response;
            let text;
            try {
                response = await fetchImpl(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'User-Agent': 'KernelBot-Bridge/1.0', ...(cookie ? { Cookie: `__test=${cookie}` } : {}) },
                    body,
                    redirect: 'manual',
                    signal: AbortSignal.timeout(callTimeout || timeoutMs),
                });
                text = await response.text();
            } catch (error) {
                throw new BridgeError(`site injoignable (${error.cause?.code || error.message})`);
            }

            if (isChallenge(text) && challenges < 2) {
                cookie = solveChallenge(text);
                challenges++;
                continue;
            }
            const data = parseJson(text);
            if (response.ok && data) return data;
            if (response.status === 401 && data?.serverTime && !clockFixed) {
                offsetSeconds = data.serverTime - Math.floor(now() / 1000);
                clockFixed = true;
                continue;
            }
            if (data?.error) throw new BridgeError(data.error, response.status);
            throw new BridgeError(`réponse inattendue du site (HTTP ${response.status}) : ${short(text) || 'vide'}`, response.status);
        }
        throw new BridgeError('le site n\'a pas accepté la requête après plusieurs essais');
    }

    return { call, get state() { return { hasCookie: Boolean(cookie), offsetSeconds }; } };
}

module.exports = { createClient, BridgeError, parseJson };
