'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const { Collection } = require('discord.js');
require('./helpers');

const BOT_OWNER = '999999999999999999';
process.env.BOT_OWNER_ID = BOT_OWNER;
const { sign } = require('../src/services/bridge/signature');
const { isChallenge, solveChallenge } = require('../src/services/bridge/challenge');
const { createClient, parseJson } = require('../src/services/bridge/client');
const { readSettings, createBridge } = require('../src/services/bridge');
const { applyAction } = require('../src/services/bridge/actions');
const { buildGuildSnapshot } = require('../src/services/bridge/snapshot');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { handle } = require('../src/web/server');

const SECRET = '0123456789abcdef0123456789abcdef';
const GUILD = '444444444444444444';
const OWNER = '100000000000000001';
const ADMIN = '100000000000000002';
const SIMPLE = '100000000000000003';
const TEXT = '555555555555555555';
const VOICE = '555555555555555556';

const channel = (id, voice = false) => ({ id, name: 'c' + id.slice(-2), isTextBased: () => true, isThread: () => false, isVoiceBased: () => voice });
const member = (id, allowed) => ({ id, user: { bot: false }, displayName: 'm' + id.slice(-2), permissions: { has: () => allowed } });
const members = new Collection([[ADMIN, member(ADMIN, true)], [SIMPLE, member(SIMPLE, false)], [BOT_OWNER, member(BOT_OWNER, false)]]);
const guild = {
    id: GUILD, name: 'Test', ownerId: OWNER, memberCount: 12, iconURL: () => null,
    channels: { cache: new Collection([[TEXT, channel(TEXT)], [VOICE, channel(VOICE, true)]]) },
    members: { cache: members, fetch: async (id) => { const found = members.get(id); if (!found) throw new Error('Unknown Member'); return found; } },
};
const fakeClient = { isReady: () => true, ws: { ping: 1 }, guilds: { cache: new Collection([[GUILD, guild]]) } };

test('signature : même résultat que le site PHP (valeur calculée par bridge_signature)', () => {
    assert.equal(sign(SECRET, '1700000000', 'abcdef0123456789', 'POST', 'sync', '{"acks":[]}'), '17f0e888cf95d3e32d7356f39132934b5708be585bcb0b1d74ea56146b556b41');
    assert.notEqual(sign(SECRET, '1700000000', 'abcdef0123456789', 'POST', 'sync', '{"acks":[1]}'), '17f0e888cf95d3e32d7356f39132934b5708be585bcb0b1d74ea56146b556b41');
});

test('protection de l\'hébergeur : la page est reconnue et le cookie recalculé', () => {
    const key = crypto.randomBytes(16);
    const iv = crypto.randomBytes(16);
    const plain = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
    cipher.setAutoPadding(false);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    const page = `<script src="/aes.js"></script><script>var a=toNumbers("${key.toString('hex')}"),b=toNumbers("${iv.toString('hex')}"),c=toNumbers("${encrypted.toString('hex')}");document.cookie="__test="+toHex(slowAES.decrypt(c,2,a,b));</script>`;
    assert.equal(isChallenge(page), true);
    assert.equal(isChallenge('{"ok":true}'), false);
    assert.equal(solveChallenge(page), plain.toString('hex'));
    assert.throws(() => solveChallenge('toNumbers("00") slowAES.decrypt'));
});

test('réponses : JSON entouré de texte accepté, rien d\'autre', () => {
    assert.deepEqual(parseJson('<!-- x -->{"ok":true}<script></script>'), { ok: true });
    assert.equal(parseJson('<html>erreur</html>'), null);
});

function fakeResponse(status, body) {
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}

test('client : franchit la page de protection, corrige l\'horloge, signale les erreurs clairement', async () => {
    const key = crypto.randomBytes(16);
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
    cipher.setAutoPadding(false);
    const secretValue = crypto.randomBytes(16);
    const page = `slowAES.decrypt toNumbers("${key.toString('hex')}") toNumbers("${iv.toString('hex')}") toNumbers("${Buffer.concat([cipher.update(secretValue), cipher.final()]).toString('hex')}")`;
    const seen = [];
    const fetchImpl = async (url, options) => {
        seen.push({ url, cookie: options.headers.Cookie });
        if (!options.headers.Cookie) return fakeResponse(200, page);
        return fakeResponse(200, { ok: true });
    };
    const api = createClient({ baseUrl: 'https://site.test/', secret: SECRET, fetchImpl });
    assert.deepEqual(await api.call('ping'), { ok: true });
    assert.equal(seen[1].cookie, `__test=${secretValue.toString('hex')}`);
    assert.match(seen[1].url, /^https:\/\/site\.test\/bridge\.php\?r=ping&t=\d+&n=[0-9a-f]{24}&s=[0-9a-f]{64}&i=1$/);

    const skew = createClient({
        baseUrl: 'https://site.test', secret: SECRET, now: () => 1_000_000_000_000,
        fetchImpl: async (url) => (new URL(url).searchParams.get('t') === '1000000000' ? fakeResponse(401, { error: 'Horloge trop decalee', serverTime: 1_000_003_600 }) : fakeResponse(200, { ok: true })),
    });
    assert.deepEqual(await skew.call('ping'), { ok: true });
    assert.equal(skew.state.offsetSeconds, 3600);

    const broken = createClient({ baseUrl: 'https://site.test', secret: SECRET, fetchImpl: async () => fakeResponse(503, '<html><body>Service Unavailable</body></html>') });
    await assert.rejects(broken.call('sync'), /HTTP 503.*Service Unavailable/);
    const refused = createClient({ baseUrl: 'https://site.test', secret: SECRET, fetchImpl: async () => fakeResponse(401, { error: 'Signature invalide' }) });
    await assert.rejects(refused.call('sync'), /Signature invalide/);
    const offline = createClient({ baseUrl: 'https://site.test', secret: SECRET, fetchImpl: async () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
    await assert.rejects(offline.call('sync'), /injoignable \(ENOTFOUND\)/);
});

test('réglages : les deux variables ensemble, secret long, https obligatoire', () => {
    assert.equal(readSettings({}).enabled, false);
    assert.equal(readSettings({}).problem, undefined);
    assert.match(readSettings({ DASHBOARD_API_URL: 'https://a.test' }).problem, /ensemble/);
    assert.match(readSettings({ DASHBOARD_API_URL: 'https://a.test', DASHBOARD_API_SECRET: 'court' }).problem, /trop court/);
    assert.match(readSettings({ DASHBOARD_API_URL: 'http://a.test', DASHBOARD_API_SECRET: SECRET }).problem, /https/);
    assert.equal(readSettings({ DASHBOARD_API_URL: 'http://127.0.0.1:8099', DASHBOARD_API_SECRET: SECRET }).enabled, true);
    assert.deepEqual(readSettings({ DASHBOARD_API_URL: 'https://a.test/', DASHBOARD_API_SECRET: SECRET }), { enabled: true, url: 'https://a.test', secret: SECRET, waitSeconds: 15 });
    assert.equal(readSettings({ DASHBOARD_API_URL: 'https://a.test', DASHBOARD_API_SECRET: SECRET, DASHBOARD_LONGPOLL_SECONDS: '0' }).waitSeconds, 0);
    assert.equal(readSettings({ DASHBOARD_API_URL: 'https://a.test', DASHBOARD_API_SECRET: SECRET, DASHBOARD_LONGPOLL_SECONDS: '99' }).waitSeconds, 25);
    assert.equal(readSettings({ DASHBOARD_API_URL: 'https://a.test', DASHBOARD_API_SECRET: SECRET, DASHBOARD_LONGPOLL_SECONDS: 'abc' }).waitSeconds, 15);
});

test('état envoyé au site : gérants = propriétaire du serveur + permission "Gérer le serveur", jamais le propriétaire du bot', () => {
    const snapshot = buildGuildSnapshot(guild);
    assert.deepEqual(snapshot.managers.sort(), [ADMIN, OWNER].sort());
    assert.equal(snapshot.managers.includes(BOT_OWNER), false);
    assert.deepEqual(snapshot.data.channels.map((c) => c.id), [TEXT]); // pas de salon vocal
    assert.equal(snapshot.data.prefix, 'k!');
    assert.equal(JSON.stringify(snapshot).includes('webhook'), false);
});

test('changements demandés : revérifiés par le bot, réglages et salons contrôlés', async () => {
    const act = (userId, field, value) => applyAction(fakeClient, { guildId: GUILD, userId, field, value });
    assert.equal((await act(ADMIN, 'logChannelId', TEXT)).ok, true);
    assert.equal(getGuildConfig(GUILD).logChannelId, TEXT);
    assert.equal((await act(ADMIN, 'logChannelId', null)).ok, true);
    assert.equal(getGuildConfig(GUILD).logChannelId, null);
    assert.equal((await act(OWNER, 'antiSpam', '0')).ok, true);
    assert.equal(getGuildConfig(GUILD).antiSpam, false);
    assert.equal((await act(OWNER, 'antiSpam', '1')).ok, true);
    assert.equal(getGuildConfig(GUILD).antiSpam, true);
    assert.equal((await act(ADMIN, 'logChannelId', VOICE)).ok, false);
    assert.equal((await act(ADMIN, 'logChannelId', '123')).ok, false);
    assert.equal((await act(ADMIN, 'isPro', '1')).ok, false);
    assert.equal((await act(ADMIN, 'antiSpam', 'oui')).ok, false);
    assert.equal((await act(SIMPLE, 'antiSpam', '0')).ok, false);
    assert.equal((await act(BOT_OWNER, 'antiSpam', '0')).ok, false); // aucun passe-droit
    assert.equal((await act('100000000000000099', 'antiSpam', '0')).ok, false); // inconnu du serveur
    assert.equal((await applyAction(fakeClient, { guildId: '123456789012345678', userId: OWNER, field: 'antiSpam', value: '0' })).ok, false);
    assert.equal(getGuildConfig(GUILD).isPro, false);
    assert.equal(getGuildConfig(GUILD).antiSpam, true);
});

test('synchro : applique, répond tout de suite, renvoie l\'état frais ; une panne du site ne perd aucune réponse', async () => {
    const calls = [];
    let reply = { ok: true, actions: [{ id: 7, guildId: GUILD, userId: ADMIN, field: 'logChannelId', value: TEXT }, { id: 8, guildId: GUILD, userId: SIMPLE, field: 'antiSpam', value: '0' }], refresh: [] };
    let down = false;
    const fetchImpl = async (url, options) => {
        const route = new URL(url).searchParams.get('r');
        calls.push({ route, body: JSON.parse(options.body) });
        if (down) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } });
        if (route === 'sync') { const current = reply; reply = { ok: true, actions: [], refresh: [] }; return fakeResponse(200, current); }
        return fakeResponse(200, { ok: true });
    };
    const bridge = createBridge({ discordClient: fakeClient, settings: { url: 'https://site.test', secret: SECRET }, fetchImpl, log: { info() {}, warn() {} } });
    await bridge.sync();
    // Les réponses partent AVANT l'envoi de l'état (plus lourd) : la page du site les reçoit tout de suite.
    assert.deepEqual(calls.map((c) => c.route), ['sync', 'sync', 'push']);
    assert.deepEqual(calls[1].body.acks, [{ id: 7, ok: true, message: 'Appliqué' }, { id: 8, ok: false, message: 'Tu n\'as plus la permission « Gérer le serveur » sur ce serveur' }]);
    assert.equal(calls[2].body.guilds[0].data.settings.logChannelId, TEXT);

    down = true;
    bridge.pendingAcks.push({ id: 9, ok: true, message: 'Appliqué' });
    await assert.rejects(bridge.sync());
    assert.deepEqual(bridge.pendingAcks, [{ id: 9, ok: true, message: 'Appliqué' }]);
});

test('serveur de contrôle : /health seulement, plus aucun tableau de bord dans le bot', async () => {
    const server = http.createServer(handle);
    await new Promise((resolve) => server.listen(0, resolve));
    const get = (path) => new Promise((resolve) => http.get({ port: server.address().port, path }, (res) => { let data = ''; res.on('data', (c) => { data += c; }); res.on('end', () => resolve({ status: res.statusCode, data })); }));
    assert.match((await get('/health')).data, /en ligne/);
    assert.equal((await get('/')).status, 404);
    assert.equal((await get('/api/me')).status, 404);
    server.close();
});

test('k!testbackup : le bot propose la copie au site ; un site volumineux demande un accord explicite', async () => {
    const calls = [];
    const fetchImpl = async (url, options) => {
        const route = new URL(url).searchParams.get('r');
        calls.push({ route, body: JSON.parse(options.body) });
        if (route === 'export_request') return fakeResponse(200, { ok: true, offer: { id: 'abc123abc123abc1', usedBytes: 200 * 1024 * 1024, limitBytes: 5 * 1024 ** 3, percent: 3.9, files: 10 } });
        return fakeResponse(500, { error: 'inattendu' });
    };
    const bridge = createBridge({ discordClient: fakeClient, settings: { url: 'https://site.test', secret: SECRET }, fetchImpl, log: { info() {}, warn() {} } });
    await assert.rejects(bridge.testExport(), (error) => error.tooBig === true && /200\.0 Mo/.test(error.message) && /tout:oui/.test(error.message));
    assert.deepEqual(calls, [{ route: 'export_request', body: { test: true } }]);
    assert.equal(bridge.exporting, false); // le verrou est bien relâché après un refus
    await assert.rejects(bridge.testExport({ force: true }), /inattendu/);
    assert.equal(bridge.exporting, false);
});

// ----- Réponses rapides : attente longue -----

function loopFixture({ failSyncs = 0, instant = false, waitSeconds = 15 } = {}) {
    const state = { now: 1_000_000, sleeps: [], syncs: [], logs: [] };
    let failed = 0;
    // eslint-disable-next-line prefer-const
    let bridge;
    const fetchImpl = async (url, options) => {
        const route = new URL(url).searchParams.get('r');
        if (route !== 'sync') return fakeResponse(200, { ok: true });
        const body = JSON.parse(options.body);
        state.syncs.push({ wait: body.wait || 0, at: state.now });
        if (state.syncs.length >= (state.stopAfter || 12)) bridge.stop();
        if (failed < failSyncs) { failed++; throw Object.assign(new Error('fetch failed'), { cause: { code: 'ETIMEDOUT' } }); }
        if (!instant) state.now += 14_000; // une vraie attente longue : le site répond après ~14 s
        return fakeResponse(200, { ok: true, actions: [], refresh: [] });
    };
    const sleep = async (ms) => { state.sleeps.push(ms); state.now += ms; };
    bridge = createBridge({
        discordClient: fakeClient, settings: { url: 'https://site.test', secret: SECRET, waitSeconds }, fetchImpl, sleep, clock: () => state.now,
        log: { info: (...a) => state.logs.push(a.join(' ')), warn: (...a) => state.logs.push(a.join(' ')) },
    });
    return { bridge, state };
}

test('attente longue : la demande de synchro porte le délai, le bot repart aussitôt sans pause', async () => {
    const { bridge, state } = loopFixture();
    state.stopAfter = 4;
    await bridge.runLoop();
    assert.deepEqual(state.syncs.map((s) => s.wait), [15, 15, 15, 15]);
    assert.deepEqual(state.sleeps, [], 'aucune pause entre deux attentes longues');
});

test('attente longue : un site qui répond tout de suite (ne sait pas attendre) n\'est pas harcelé', async () => {
    const { bridge, state } = loopFixture({ instant: true });
    state.stopAfter = 5;
    await bridge.runLoop();
    assert.ok(state.sleeps.length >= 4);
    assert.ok(state.sleeps.every((ms) => ms >= 1500 && ms <= 2000), 'au moins ~2 s entre deux appels');
});

test('attente longue refusée par l\'hébergeur : retour automatique à la vérification courte, puis nouvel essai', async () => {
    const { bridge, state } = loopFixture({ failSyncs: 3, instant: true });
    state.stopAfter = 260;
    await bridge.runLoop();
    assert.ok(state.logs.some((line) => /Attente longue impossible/.test(line)));
    const waits = state.syncs.map((s) => s.wait);
    assert.deepEqual(waits.slice(0, 3), [15, 15, 15]);
    assert.equal(waits[3], 0, 'vérification courte après trois échecs');
    assert.ok(waits.slice(3).includes(15), 'nouvel essai de l\'attente longue plus tard');
    // la vérification courte est bien plus rapide que l'ancienne (10 s)
    const shortGaps = state.syncs.slice(3).map((s, i, all) => (i ? s.at - all[i - 1].at : 0)).filter((gap) => gap > 0 && gap < 10_000);
    assert.ok(shortGaps.length > 0);
});

test('attente longue coupée (DASHBOARD_LONGPOLL_SECONDS=0) : vérification classique, sans délai demandé au site', async () => {
    const { bridge, state } = loopFixture({ instant: true, waitSeconds: 0 });
    state.stopAfter = 3;
    await bridge.runLoop();
    assert.deepEqual(state.syncs.map((s) => s.wait), [0, 0, 0]);
    assert.ok(state.sleeps.every((ms) => ms === 10_000));
});

test('synchro : un changement reçu est appliqué et acquitté avant l\'envoi de l\'état, même en attente longue', async () => {
    const calls = [];
    let reply = { ok: true, actions: [{ id: 21, guildId: GUILD, userId: ADMIN, field: 'logChannelId', value: TEXT }], refresh: [] };
    const fetchImpl = async (url, options) => {
        const route = new URL(url).searchParams.get('r');
        const body = JSON.parse(options.body);
        calls.push({ route, wait: body.wait, acks: body.acks });
        if (route === 'sync') { const current = reply; reply = { ok: true, actions: [], refresh: [] }; return fakeResponse(200, current); }
        return fakeResponse(200, { ok: true });
    };
    const bridge = createBridge({ discordClient: fakeClient, settings: { url: 'https://site.test', secret: SECRET, waitSeconds: 15 }, fetchImpl, log: { info() {}, warn() {} } });
    await bridge.sync({ wait: 15 });
    assert.deepEqual(calls.map((c) => c.route), ['sync', 'sync', 'push']);
    assert.equal(calls[0].wait, 15);
    assert.equal(calls[1].wait, undefined, 'les réponses partent sans attendre');
    assert.deepEqual(calls[1].acks.map((a) => a.id), [21]);
});
