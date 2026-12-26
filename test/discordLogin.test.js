'use strict';

const { useTempDataDir } = require('./helpers');
useTempDataDir?.();
const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { createBridge } = require('../src/services/bridge');
const { parseLoginRequest, identifyFromCode } = require('../src/services/bridge/discordLogin');
const blacklist = require('../src/services/blacklist');

const USER = '100000000000000001';
const HASH = 'a'.repeat(64);
const CODE = 'codeDiscord1234567890';
const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

function fakeDiscord({ token = json(200, { access_token: 'jeton' }), user = json(200, { id: USER, username: 'moi', global_name: 'Moi', avatar: null }) } = {}) {
    const calls = [];
    const fetchImpl = async (url, options) => { calls.push({ url, options }); return url.endsWith('/token') ? token : url.endsWith('/@me') ? user : json(200, {}); };
    return { calls, fetchImpl };
}

async function run(discord, { secret = 'secret-app', value = `${CODE}:${HASH}` } = {}) {
    const calls = [];
    const logs = [];
    let actions = [{ id: 5, guildId: '0', userId: '0', field: 'oauth', value }];
    const fetchImpl = async (url, options) => {
        const route = new URL(url).searchParams.get('r');
        calls.push({ route, body: JSON.parse(options.body) });
        const reply = { ok: true, actions: route === 'sync' ? actions : [], refresh: [] };
        if (route === 'sync') actions = [];
        return json(200, reply);
    };
    const discordClient = { isReady: () => true, application: { id: '200000000000000001' }, ws: { ping: 1 }, guilds: { cache: new Collection() } };
    const bridge = createBridge({ discordClient, settings: { url: 'https://site.test', secret: 's'.repeat(40), discordSecret: secret }, fetchImpl, discordFetch: discord.fetchImpl, log: { info() {}, warn: (...a) => logs.push(a.join(' ')) } });
    await bridge.sync();
    const ack = calls.find((c) => c.route === 'sync' && c.body.acks.length)?.body.acks[0];
    return { calls, ack, logs, bridge };
}

test('demande de connexion : forme stricte', () => {
    assert.deepEqual(parseLoginRequest(`${CODE}:${HASH}`), { code: CODE, hash: HASH });
    for (const bad of [null, '', CODE, `${CODE}:abc`, `a b:${HASH}`, `${CODE}&x=1:${HASH}`]) assert.equal(parseLoginRequest(bad), null);
});

test('connexion Discord : le bot vérifie, enregistre pour ce navigateur, répond, et révoque le jeton', async () => {
    const discord = fakeDiscord();
    const { calls, ack } = await run(discord);
    const sent = new URLSearchParams(discord.calls[0].options.body);
    assert.equal(sent.get('redirect_uri'), 'https://site.test/callback.php');
    assert.equal(sent.get('client_id'), '200000000000000001');
    assert.equal(sent.get('code'), CODE);
    assert.match(discord.calls.at(-1).url, /revoke$/);
    assert.deepEqual(calls.find((c) => c.route === 'login_code').body, { hash: HASH, userId: USER, name: 'Moi', avatar: null });
    assert.deepEqual(ack, { id: 5, ok: true, message: 'Connecté' });
    assert.equal(JSON.stringify(calls).includes('jeton'), false);
    assert.equal(JSON.stringify(calls).includes('secret-app'), false);
});

test('connexion Discord : refus, secret faux, panne et personne exclue ne connectent jamais', async () => {
    const refused = await run(fakeDiscord({ token: json(400, { error: 'invalid_grant' }) }));
    const badSecret = await run(fakeDiscord({ token: json(401, { error: 'invalid_client' }) }));
    const down = await run({ fetchImpl: async () => { throw new Error('panne'); } });
    const strange = await run(fakeDiscord({ user: json(200, { id: 'x' }) }));
    const untouched = fakeDiscord();
    const noSecret = await run(untouched, { secret: '' });
    const badValue = await run(untouched, { value: 'n\'importe quoi' });
    blacklist.addUser(USER, { reason: 'test' });
    const banned = await run(fakeDiscord());
    blacklist.removeUser(USER);
    for (const { ack, calls } of [refused, badSecret, down, strange, noSecret, badValue, banned]) {
        assert.equal(ack.ok, false);
        assert.equal(calls.some((c) => c.route === 'login_code'), false);
    }
    assert.equal(untouched.calls.length, 0);
    assert.match(badSecret.logs.join(), /DISCORD_CLIENT_SECRET/);
    assert.equal(badSecret.logs.join().includes('secret-app'), false);
    assert.match(banned.ack.message, /accès/);
});

test('bouton du site : annoncé seulement si le Client Secret est rempli', async () => {
    assert.equal((await run(fakeDiscord())).bridge.botStatus().oauthClientId, '200000000000000001');
    assert.equal((await run(fakeDiscord(), { secret: '' })).bridge.botStatus().oauthClientId, null);
    assert.equal((await identifyFromCode({ code: CODE, clientId: '1', clientSecret: 'x', redirectUri: 'y', fetchImpl: fakeDiscord().fetchImpl })).user.id, USER);
});
