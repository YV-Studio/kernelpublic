'use strict';

// Teste la liaison avec le tableau de bord web SANS démarrer le bot : npm run dashtest
// Lit DASHBOARD_API_URL et DASHBOARD_API_SECRET dans agarder/.env, envoie une requête signée "ping" et dit ce qui ne va pas.

const path = require('path');
const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: [path.join(ROOT, 'agarder', '.env'), path.join(ROOT, '.env')] });

const { readSettings } = require('../src/services/bridge');
const { createClient } = require('../src/services/bridge/client');

(async () => {
    const settings = readSettings();
    if (!settings.enabled) {
        console.log(`ECHEC : ${settings.problem || 'DASHBOARD_API_URL et DASHBOARD_API_SECRET sont absents de agarder/.env.'}`);
        process.exit(1);
    }
    const api = createClient({ baseUrl: settings.url, secret: settings.secret });
    try {
        const started = Date.now();
        const reply = await api.call('ping');
        const state = api.state;
        console.log(`OK : le site répond en ${Date.now() - started} ms (version ${reply.version}, PHP ${reply.php}).`);
        if (state.hasCookie) console.log('Info : la protection anti-robots de l\'hébergeur a été franchie automatiquement.');
        if (state.offsetSeconds) console.log(`Info : l'horloge du bot a ${Math.abs(state.offsetSeconds)} s d'écart avec le site (corrigé automatiquement).`);
        // Vitesse d'un aller-retour (le bot garde sa connexion ouverte : seuls les appels suivants comptent).
        const times = [];
        for (let i = 0; i < 3; i++) {
            const t = Date.now();
            await api.call('ping');
            times.push(Date.now() - t);
        }
        console.log(`Vitesse : ${Math.round(times.reduce((a, b) => a + b, 0) / times.length)} ms par aller-retour (${times.join(', ')} ms).`);

        if (process.argv.includes('--attente')) {
            // Attention : cette requête peut recevoir des changements du site en attente ; ils seront renvoyés au bot après 45 s.
            const waitSeconds = Math.max(1, Math.min(settings.waitSeconds || 3, 3));
            const t = Date.now();
            const sync = await api.call('sync', { acks: [], wait: waitSeconds }, { timeoutMs: waitSeconds * 1000 + 10000 });
            const took = Date.now() - t;
            if ((sync.actions || []).length || (sync.refresh || []).length) console.log('Info : des changements étaient en attente et ont été reçus par ce test ; le site les renverra au bot dans 45 s.');
            else if (took >= waitSeconds * 1000 - 500) console.log(`Attente longue : OK (le site a gardé la requête ${Math.round(took / 100) / 10} s). Les changements du site arrivent en une fraction de seconde.`);
            else console.log(`Attente longue : NON (le site a répondu en ${took} ms sans attendre). Site pas à jour (1.2.1 ou plus), ou hébergeur qui coupe l'attente : le bot vérifiera toutes les 2 s à la place.`);
        } else {
            console.log('Pour tester l\'attente longue (réponses rapides) : npm run dashtest -- --attente');
        }
        console.log('Le bot pourra envoyer ses données. Démarre-le et ouvre le site.');
    } catch (error) {
        console.log(`ECHEC : ${error.message}`);
        if (/Signature invalide/.test(error.message)) console.log('=> Le secret du .env du bot est différent de bridge_secret dans inc/config.php du site.');
        if (/injoignable/.test(error.message)) console.log('=> Vérifie DASHBOARD_API_URL et que le site est en ligne (https).');
        process.exit(1);
    }
})();
