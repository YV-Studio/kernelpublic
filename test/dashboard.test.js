'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { fakeMessage } = require('./helpers');

let clock = Date.now();
Date.now = () => clock;
const advance = (ms) => { clock += ms; };

const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { setBridge } = require('../src/services/bridge');
const { generateCode, hashCode, formatCode, ALPHABET } = require('../src/services/bridge/loginCode');
const { createBridge } = require('../src/services/bridge');

const run = async (content, options = {}) => {
    advance(60_000);
    const fake = fakeMessage(content, options);
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const text = (fake) => [...fake.sent, ...fake.dms].map((payload) => payload.content || payload.embeds?.map((embed) => embed.toJSON().description).join(' ')).join('\n');

test('code de connexion : 8 caractères lisibles, tirés au hasard, empreinte SHA-256, affichage ABCD-EFGH', () => {
    const seen = new Set();
    for (let i = 0; i < 500; i++) {
        const code = generateCode();
        assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
        for (const letter of code) assert.equal(ALPHABET.includes(letter), true);
        seen.add(code);
    }
    assert.equal(seen.size, 500);
    assert.equal(hashCode('ABCDEFGH'), crypto.createHash('sha256').update('ABCDEFGH').digest('hex'));
    assert.equal(formatCode('ABCDEFGH'), 'ABCD-EFGH');
});

test('le bot envoie au site l\'empreinte du code, jamais le code', async () => {
    const calls = [];
    const fetchImpl = async (url, options) => {
        calls.push({ route: new URL(url).searchParams.get('r'), body: JSON.parse(options.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, expiresIn: 300 }) };
    };
    const bridge = createBridge({ discordClient: { isReady: () => true, guilds: { cache: new Map() } }, settings: { url: 'https://site.test', secret: '0123456789abcdef0123456789abcdef' }, fetchImpl, log: { info() {}, warn() {} } });
    const shown = await bridge.issueLoginCode({ id: '123456789012345678', username: 'bob', globalName: 'Bob', avatar: 'abc123' });
    assert.match(shown, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(calls[0].route, 'login_code');
    assert.deepEqual(Object.keys(calls[0].body).sort(), ['avatar', 'hash', 'name', 'userId']);
    assert.equal(calls[0].body.hash, hashCode(shown.replace('-', '')));
    assert.equal(JSON.stringify(calls[0].body).includes(shown.replace('-', '')), false);
    assert.equal(calls[0].body.name, 'Bob');
});

test('k!dashboard : réponse privée avec le code, délai de 20 s, pas de liaison = message clair, site injoignable = message clair', async () => {
    setBridge(null);
    const none = await run('k!dashboard', { dm: true });
    assert.match(text(none), /n'est pas relié/);

    const issued = [];
    setBridge({ prepareLogin: async (user) => { issued.push(user.id); return { code: 'ABCD-EFGH', link: 'https://site.test/#code=ABCDEFGH', guilds: ['Mon serveur'], pushError: null }; } });
    const ok = await run('k!dashboard', { dm: true, authorId: '123456789012345601' });
    assert.match(text(ok), /ABCD-EFGH/);
    assert.match(text(ok), /5 minutes/);
    const button = ok.sent[0].components[0].toJSON().components[0];
    assert.deepEqual([button.style, button.url, button.label], [5, 'https://site.test/#code=ABCDEFGH', 'Ouvrir le tableau de bord']); // bouton lien (style Link)
    assert.match(text(ok), /Ne les donne à personne/);
    assert.match(JSON.stringify(ok.sent.map((p) => p.embeds.map((e) => e.toJSON())).flat()), /Mon serveur/);
    assert.deepEqual(issued, ['123456789012345601']);

    const again = await run('k!dashboard', { dm: true, authorId: '123456789012345601' }); // 60 s plus tard (horloge simulée) : permis
    assert.match(text(again), /ABCD-EFGH/);

    // sur un serveur : le code part en message privé, pas dans le salon
    const inGuild = await run('k!dashboard', { authorId: '123456789012345602' });
    assert.equal(inGuild.sent.some((payload) => JSON.stringify(payload).includes('ABCD-EFGH')), false);
    assert.equal(inGuild.dms.some((payload) => JSON.stringify(payload.embeds?.map((e) => e.toJSON())).includes('ABCD-EFGH')), true);

    setBridge({ prepareLogin: async () => { throw new Error('site injoignable'); } });
    const down = await run('k!dashboard', { dm: true, authorId: '123456789012345603' });
    assert.match(text(down), /Je n'arrive pas à joindre le site/);
    setBridge(null);
});

test('dashboard : si Discord refuse le format, le même code est envoyé en texte privé', async (t) => {
    const { getGuildConfig } = require('../src/storage/guildConfig');
    const config = getGuildConfig('g1');
    const previous = config.prefix;
    config.prefix = '?';
    t.after(() => { config.prefix = previous; setBridge(null); });
    let issued = 0;
    setBridge({ prepareLogin: async () => {
        issued++;
        return { code: 'ABCD-EFGH', link: 'https://site.test/#code=ABCDEFGH', guilds: Array(11).fill('a'.repeat(100)) };
    } });
    for (const dm of [false, true]) {
        advance(60_000);
        const fake = fakeMessage(dm ? 'k!dashboard' : '?dashboard', { dm });
        const target = dm ? fake.message : fake.message.author;
        const method = dm ? 'reply' : 'send';
        const send = target[method];
        let attempts = 0;
        target[method] = async (payload) => {
            attempts++;
            if (payload.components) {
                assert.ok(payload.embeds[0].toJSON().fields[0].value.length <= 1024);
                throw Object.assign(new Error('Invalid form body'), { code: 50035 });
            }
            return send(payload);
        };
        await handlePrefixCommand(fake.message, fake.member);
        assert.equal(attempts, 2);
        assert.match((dm ? fake.sent : fake.dms)[0].content, /ABCD-EFGH/);
        if (!dm) assert.doesNotMatch(JSON.stringify(fake.sent), /ABCD-?EFGH/);
    }
    assert.equal(issued, 2);
});

test('dashboard : un MP refusé ou une panne ne publient aucun identifiant dans le salon', async (t) => {
    setBridge({ prepareLogin: async () => ({ code: 'ABCD-EFGH', link: 'https://site.test/#code=ABCDEFGH', guilds: [] }) });
    t.after(() => setBridge(null));
    for (const code of [50007, 'ETIMEDOUT']) {
        advance(60_000);
        const fake = fakeMessage('k!dashboard');
        let attempts = 0;
        fake.message.author.send = async () => { attempts++; throw Object.assign(new Error(), { code }); };
        await handlePrefixCommand(fake.message, fake.member);
        assert.equal(attempts, 1);
        assert.equal(fake.sent.length, 1);
        assert.match(fake.sent[0].content, /`k!dashboard`/);
        assert.equal(fake.sent[0].content.includes('paramètres'), code === 50007);
        assert.doesNotMatch(JSON.stringify(fake.sent), /ABCD-?EFGH|site\.test/);
    }
});

test('MP direct : réponse sans citation si Discord refuse la référence, avis privé si le lien est bloqué', async (t) => {
    const { onMessage } = require('../src/events/messageCreate');
    setBridge({ prepareLogin: async () => ({ code: 'ABCD-EFGH', link: 'https://site.test/#code=ABCDEFGH', guilds: [] }) });
    t.after(() => setBridge(null));
    for (const code of [160002, 160009, 240000]) {
        advance(60_000);
        const messages = [];
        const { message } = fakeMessage('k!dashboard', { dm: true, channel: { send: async (payload) => { messages.push(payload); return {}; } } });
        message.reply = async () => { throw Object.assign(new Error('Refus Discord'), { code }); };
        await onMessage({ partial: true, guildId: null, fetch: async () => message });
        assert.equal(messages.length, 1);
        if (code === 240000) {
            assert.match(messages[0], /bloqué le lien/);
            assert.doesNotMatch(messages[0], /ABCD-?EFGH|site\.test/);
        } else {
            assert.match(messages[0].embeds[0].toJSON().description, /ABCD-EFGH/);
        }
    }
});

test('prepareLogin : code + envoi immédiat des serveurs que la personne gère, et un diagnostic clair', async () => {
    const { Collection } = require('discord.js');
    const ME = '123456789012345678';
    const member = (allowed) => ({ id: ME, permissions: { has: () => allowed } });
    const guild = (id, name, ownerId, found) => ({ id, name, ownerId, memberCount: 10, iconURL: () => null, channels: { cache: new Collection() }, members: { cache: new Collection(), fetch: async () => { if (!found) throw new Error('Unknown Member'); return found; } } });
    const guilds = new Collection([
        ['1', guild('1', 'Je suis proprietaire', ME, null)],
        ['2', guild('2', 'Je suis admin', 'autre', member(true))],
        ['3', guild('3', 'Simple membre', 'autre', member(false))],
        ['4', guild('4', 'Pas membre', 'autre', null)],
    ]);
    const calls = [];
    const fetchImpl = async (url, options) => {
        calls.push({ route: new URL(url).searchParams.get('r'), body: JSON.parse(options.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
    };
    const discordClient = { isReady: () => true, ws: { ping: 1 }, guilds: { cache: guilds } };
    const bridge = createBridge({ discordClient, settings: { url: 'https://site.test', secret: '0123456789abcdef0123456789abcdef' }, fetchImpl, log: { info() {}, warn() {} } });
    const result = await bridge.prepareLogin({ id: ME, username: 'moi', globalName: 'Moi', avatar: null });
    assert.deepEqual(result.guilds, ['Je suis proprietaire', 'Je suis admin']);
    assert.equal(result.pushError, null);
    assert.deepEqual(calls.map((call) => call.route), ['login_code', 'push']);
    assert.deepEqual(calls[1].body.guilds.map((g) => g.id), ['1', '2']);
    assert.equal(calls[1].body.bot.guildIds.length, 4);

    // aucun serveur géré : le bot le dit
    const none = createBridge({ discordClient: { ...discordClient, guilds: { cache: new Collection([['3', guild('3', 'Simple membre', 'autre', member(false))]]) } }, settings: { url: 'https://site.test', secret: '0123456789abcdef0123456789abcdef' }, fetchImpl, log: { info() {}, warn() {} } });
    assert.deepEqual((await none.prepareLogin({ id: ME, username: 'moi' })).guilds, []);

    // envoi au site raté : le code est quand même donné, avec la raison
    const failing = createBridge({ discordClient, settings: { url: 'https://site.test', secret: '0123456789abcdef0123456789abcdef' }, fetchImpl: async (url) => (new URL(url).searchParams.get('r') === 'push' ? { ok: false, status: 406, text: async () => '<html>Not Acceptable</html>' } : { ok: true, status: 200, text: async () => '{"ok":true}' }), log: { info() {}, warn() {} } });
    const failed = await failing.prepareLogin({ id: ME, username: 'moi' });
    assert.match(failed.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(failed.link, `https://site.test/#code=${failed.code.replace('-', '')}`);
    assert.match(failed.pushError, /HTTP 406.*Not Acceptable/);
});
