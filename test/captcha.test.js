'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const { fakeMessage } = require('./helpers');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const captcha = require('../src/services/captcha');
const verification = require('../src/services/verification');
const setup = require('../src/services/verificationSetup');
const buttons = require('../src/interactions/verification');

const ID = (n) => String(100000000000000000n + BigInt(n));

// ---------- l'image ----------

test('captcha : le code n\'a que des caractères non ambigus, 6 de long, et change à chaque fois', () => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
        const code = captcha.randomCode();
        assert.match(code, /^[ACDEFGHJKMNPRTUVWXY346789]{6}$/);
        seen.add(code);
    }
    assert.ok(seen.size > 190, 'tirage aléatoire');
    for (const ambiguous of '0O1IL2Z5SB') assert.equal(captcha.ALPHABET.includes(ambiguous), false, ambiguous);
    assert.ok([...captcha.ALPHABET].every((char) => captcha.GLYPHS[char]), 'un dessin pour chaque caractère');
});

test('captcha : le PNG est valide (signature, tailles, sommes de contrôle, pixels)', () => {
    const { png } = captcha.createChallenge({ seed: 1, code: 'K9TPWH' });
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    let offset = 8;
    const types = [];
    let idat = Buffer.alloc(0);
    while (offset < png.length) {
        const length = png.readUInt32BE(offset);
        const type = png.subarray(offset + 4, offset + 8).toString('ascii');
        const data = png.subarray(offset + 8, offset + 8 + length);
        const crc = png.readUInt32BE(offset + 8 + length);
        const expected = zlib.crc32 ? zlib.crc32(Buffer.concat([Buffer.from(type), data])) : crc;
        assert.equal(crc, expected, `CRC de ${type}`);
        types.push(type);
        if (type === 'IHDR') assert.deepEqual([data.readUInt32BE(0), data.readUInt32BE(4), data[8], data[9]], [captcha.WIDTH, captcha.HEIGHT, 8, 2]);
        if (type === 'IDAT') idat = Buffer.concat([idat, data]);
        offset += 12 + length;
    }
    assert.deepEqual(types, ['IHDR', 'IDAT', 'IEND']);
    assert.equal(zlib.inflateSync(idat).length, (captcha.WIDTH * 3 + 1) * captcha.HEIGHT);
});

test('captcha : image reproductible avec la même graine, différente sinon, et dépend du code', () => {
    const a = captcha.createChallenge({ seed: 5, code: 'AAAAAA' }).png;
    assert.ok(a.equals(captcha.createChallenge({ seed: 5, code: 'AAAAAA' }).png));
    assert.equal(a.equals(captcha.createChallenge({ seed: 6, code: 'AAAAAA' }).png), false);
    assert.equal(a.equals(captcha.createChallenge({ seed: 5, code: 'AAAAAH' }).png), false);
    // sans déformation ni bruit, le dessin d'un H n'est pas celui d'un K
    const clean = (code) => Buffer.from(captcha.drawPixels(code, 3, { distortion: 0, noise: 0 }));
    assert.equal(clean('H33333').equals(clean('K33333')), false);
    assert.ok(clean('H33333').equals(clean('H33333')));
});

test('captcha : la réponse ignore majuscules, espaces et tirets, mais pas les erreurs', () => {
    assert.equal(captcha.codeMatches('K9TPWH', ' k9t-pwh '), true);
    assert.equal(captcha.codeMatches('K9TPWH', 'K9TPWX'), false);
    assert.equal(captcha.codeMatches('K9TPWH', ''), false);
    assert.equal(captcha.codeMatches('', ''), false);
});

// ---------- les défis ----------

const fixed = (code) => () => ({ code, png: Buffer.from('png') });

test('défi : code à usage unique, une mauvaise réponse invalide le code, expiration à 5 minutes', (t) => {
    verification.issueCaptcha('c1', 'u1', fixed('AAAAAA'));
    assert.equal(verification.checkCaptcha('c1', 'u1', 'aaaaaa'), 'ok');
    assert.equal(verification.checkCaptcha('c1', 'u1', 'aaaaaa'), 'expired', 'ne sert qu\'une fois');

    verification.issueCaptcha('c1', 'u2', fixed('BBBBBB'));
    assert.equal(verification.checkCaptcha('c1', 'u2', 'nope'), 'wrong');
    assert.equal(verification.checkCaptcha('c1', 'u2', 'bbbbbb'), 'expired', 'le bon code ne marche plus après une erreur');
    assert.equal(verification.checkCaptcha('c1', 'inconnu', 'x'), 'expired');

    const start = Date.now();
    verification.issueCaptcha('c1', 'u3', fixed('CCCCCC'));
    t.mock.method(Date, 'now', () => start + verification.CAPTCHA_TTL_MS + 1);
    assert.equal(verification.checkCaptcha('c1', 'u3', 'cccccc'), 'expired');
});

test('défi : les codes sont propres à chaque membre et à chaque serveur', () => {
    verification.issueCaptcha('c2', 'u1', fixed('AAAAAA'));
    verification.issueCaptcha('c3', 'u1', fixed('BBBBBB'));
    verification.issueCaptcha('c2', 'u2', fixed('CCCCCC'));
    assert.equal(verification.checkCaptcha('c2', 'u1', 'BBBBBB'), 'wrong');
    assert.equal(verification.checkCaptcha('c3', 'u1', 'BBBBBB'), 'ok');
    assert.equal(verification.checkCaptcha('c2', 'u2', 'AAAAAA'), 'wrong');
});

test('défi : pas de nouvelle image avant 3 s, au plus 6 par 10 minutes', (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    assert.ok(verification.issueCaptcha('c4', 'u1', fixed('AAAAAA')).png);
    assert.match(verification.issueCaptcha('c4', 'u1', fixed('AAAAAA')).error, /quelques secondes/);
    for (let i = 0; i < 5; i++) { now += 4000; assert.ok(verification.issueCaptcha('c4', 'u1', fixed('AAAAAA')).png, `image ${i + 2}`); }
    now += 4000;
    assert.match(verification.issueCaptcha('c4', 'u1', fixed('AAAAAA')).error, /Trop de nouvelles images/);
    now += 11 * 60 * 1000;
    assert.ok(verification.issueCaptcha('c4', 'u1', fixed('AAAAAA')).png);
});

// ---------- boutons et formulaire ----------

function interaction(kind, { guildId, userId = ID(10), roleIds = [], customId, answer = '', accountDays = 400 } = {}) {
    const calls = [];
    const added = [];
    const role = { id: 'verified', name: 'Vérifié', editable: true };
    const roles = { cache: new Set(roleIds), add: async (r) => { added.push(r.id); } };
    return {
        calls, added, customId,
        isButton: () => kind === 'button', isModalSubmit: () => kind === 'modal',
        guild: { id: guildId, ownerId: 'x', roles: { cache: new Map([['verified', role]]) } },
        member: { id: userId, roles, guild: { roles: { cache: new Map([['verified', role]]) } } },
        user: { id: userId, createdTimestamp: Date.now() - accountDays * 86400000 },
        fields: { getTextInputValue: () => answer },
        reply: async (p) => calls.push(['reply', p]),
        update: async (p) => calls.push(['update', p]),
        showModal: async (m) => calls.push(['modal', m]),
    };
}
function captchaGuild(id, over = {}) {
    const config = getGuildConfig(id);
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', mode: 'captcha', minAccountDays: 0, ...over });
    return config;
}

test('bouton captcha : image envoyée en privé avec « Saisir le code » et « Nouvelle image »', async (t) => {
    captchaGuild('b1');
    t.mock.method(captcha, 'createChallenge', fixed('AAAAAA'));
    const click = interaction('button', { guildId: 'b1', customId: verification.BUTTON_ID });
    assert.equal(await buttons.handle(click), true);
    const [, payload] = click.calls[0];
    assert.equal(payload.files[0].name, 'captcha.png');
    assert.equal(JSON.stringify(payload).includes('AAAAAA'), false, 'le code n\'est écrit nulle part');
    assert.deepEqual(payload.components[0].toJSON().components.map((c) => c.custom_id), [verification.CAPTCHA_ENTER_ID, verification.CAPTCHA_NEW_ID]);
    assert.ok(payload.flags, 'message privé');
});

test('captcha de bout en bout : bon code = rôle, mauvais code = pas de rôle et nouvelle image obligatoire', async (t) => {
    captchaGuild('b2');
    t.mock.method(captcha, 'createChallenge', fixed('K9TPWH'));
    const open = () => buttons.handle(interaction('button', { guildId: 'b2', userId: ID(11), customId: verification.BUTTON_ID }));
    const submit = (answer, userId = ID(11)) => {
        const i = interaction('modal', { guildId: 'b2', userId, customId: verification.CAPTCHA_MODAL_ID, answer });
        return buttons.handle(i).then(() => i);
    };
    await open();
    const wrong = await submit('ZZZZZZ');
    assert.match(wrong.calls[0][1].content, /Mauvais code/);
    assert.deepEqual(wrong.added, []);
    const reuse = await submit('K9TPWH');
    assert.match(reuse.calls[0][1].content, /expiré/, 'après une erreur, l\'ancien code ne marche plus');

    const realNow = Date.now;
    t.mock.method(Date, 'now', () => realNow() + 5000); // passe le délai entre deux images
    await open();
    const good = await submit(' k9t-pwh ');
    assert.deepEqual(good.added, ['verified']);
    assert.match(good.calls[0][1].content, /bienvenue/);
});

test('captcha : 3 mauvaises réponses = bloqué 10 minutes, même avec le bon code', async (t) => {
    captchaGuild('b3');
    t.mock.method(captcha, 'createChallenge', fixed('K9TPWH'));
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const user = ID(12);
    for (let n = 0; n < 3; n++) {
        now += 4000;
        await buttons.handle(interaction('button', { guildId: 'b3', userId: user, customId: verification.BUTTON_ID }));
        await buttons.handle(interaction('modal', { guildId: 'b3', userId: user, customId: verification.CAPTCHA_MODAL_ID, answer: 'faux' }));
    }
    now += 4000;
    const blocked = interaction('button', { guildId: 'b3', userId: user, customId: verification.BUTTON_ID });
    await buttons.handle(blocked);
    assert.match(blocked.calls[0][1].content, /Trop de mauvaises/);
    now += 11 * 60 * 1000;
    const again = interaction('button', { guildId: 'b3', userId: user, customId: verification.BUTTON_ID });
    await buttons.handle(again);
    assert.ok(again.calls[0][1].files, 'de nouveau possible après 10 minutes');
});

test('captcha : refusé si non Pro, inactif, autre mode, déjà vérifié ou compte trop récent', async () => {
    const make = (id, change) => { const config = captchaGuild(id); change(config); return interaction('button', { guildId: id, customId: verification.BUTTON_ID, ...(id === 'b8' ? { accountDays: 1 } : {}), ...(id === 'b7' ? { roleIds: ['verified'] } : {}) }); };
    const cases = [
        [make('b4', (c) => { c.isPro = false; }), /pas active/],
        [make('b5', (c) => { c.verification.enabled = false; }), /pas active/],
        [make('b7', () => {}), /déjà vérifié/],
        [make('b8', (c) => { c.verification.minAccountDays = 7; }), /trop récent/],
    ];
    for (const [click, pattern] of cases) {
        await buttons.handle(click);
        assert.match(click.calls[0][1].content, pattern);
        assert.equal(click.calls[0][1].files, undefined);
    }
    // le formulaire revérifie aussi : le mode a changé entre-temps
    captchaGuild('b6', { mode: 'bouton' });
    const submit = interaction('modal', { guildId: 'b6', customId: verification.CAPTCHA_MODAL_ID, answer: 'x' });
    await buttons.handle(submit);
    assert.match(submit.calls[0][1].content, /a changé/);
    assert.deepEqual(submit.added, []);
});

test('« Nouvelle image » remplace l\'image et l\'ancien code ne marche plus', async (t) => {
    captchaGuild('b9');
    let n = 0;
    t.mock.method(captcha, 'createChallenge', () => ({ code: ['AAAAAA', 'CCCCCC'][n++], png: Buffer.from('png') }));
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    await buttons.handle(interaction('button', { guildId: 'b9', customId: verification.BUTTON_ID }));
    const again = interaction('button', { guildId: 'b9', customId: verification.CAPTCHA_NEW_ID });
    await buttons.handle(again);
    assert.match(again.calls[0][1].content, /quelques secondes/);   // trop vite

    now += 4000;
    const fresh = interaction('button', { guildId: 'b9', customId: verification.CAPTCHA_NEW_ID });
    await buttons.handle(fresh);
    assert.equal(fresh.calls[0][0], 'update');
    assert.deepEqual(fresh.calls[0][1].attachments, []);
    assert.equal(fresh.calls[0][1].files[0].name, 'captcha.png');
    assert.equal(verification.checkCaptcha('b9', ID(10), 'AAAAAA'), 'wrong', 'l\'ancien code est invalide');
});

test('mode captcha : activable sans question, panneau adapté, accepté par le site et l\'import', async () => {
    const config = getGuildConfig('g1');
    config.isPro = true;
    const roles = [{ id: ID(500), name: 'Vérifié', managed: false, editable: true }];
    await handlePrefixCommand(...(() => { const f = fakeMessage(`k!verification config <@&${ID(500)}> mode:captcha`, { permissions: ['Administrator'], roles }); return [f.message, f.member]; })());
    assert.equal(config.verification.mode, 'captcha');
    assert.equal(config.verification.enabled, true, 'pas besoin de question');
    assert.match(verification.buildPanel(config).embeds[0].toJSON().description, /code de l'image/);
    const schema = require('../src/services/settingsSchema');
    assert.ok(schema.publicSchema().flatMap((s) => s.fields).find((f) => f.key === 'verification.mode').values.some((v) => v.value === 'captcha'));
});

// ---------- « sans le rôle, aucun accès » ----------

function setupGuild({ me = new PermissionsBitField(PermissionsBitField.All), members = 3, everyoneView = true, failEveryone = false, roleEditable = true } = {}) {
    const log = [];
    const bits = (flags) => new PermissionsBitField(flags);
    const makeRole = (id, name, flags) => {
        const role = { id, name, editable: roleEditable, managed: false, permissions: bits(flags), setPermissions: async (p) => { if (failEveryone && id === 'everyone') throw new Error('Missing Permissions'); role.permissions = p; log.push(`perms:${id}`); } };
        return role;
    };
    const everyone = makeRole('everyone', '@everyone', everyoneView ? [P.ViewChannel, P.SendMessages] : [P.SendMessages]);
    const verified = makeRole('verified', 'Vérifié', [P.SendMessages]);
    const overwrites = new Map();
    const channel = {
        id: 'vchan', name: 'verification', isTextBased: () => true, isThread: () => false, isVoiceBased: () => false, toString: () => '#verification', sent: [],
        send: async (p) => { channel.sent.push(p); },
        permissionOverwrites: {
            edit: async (target, perms) => { const id = target.id || target; overwrites.set(id, perms); log.push(`ow:${id}`); },
            delete: async (target) => { const id = target.id || target; overwrites.delete(id); log.push(`owdel:${id}`); },
        },
    };
    const mk = (id, bot = false, roleIds = []) => {
        const member = { id, user: { bot }, roles: { cache: new Set(roleIds), add: async (r) => { member.roles.cache.add(r.id); }, remove: async (r) => { member.roles.cache.delete(r.id); } } };
        return member;
    };
    const botMember = { ...mk('bot', true), permissions: me };
    const guild = {
        id: 'sg1', name: 'S', ownerId: 'o',
        roles: { everyone, cache: new Collection([['verified', verified], ['everyone', everyone]]) },
        channels: { cache: new Collection([['vchan', channel]]) },
        members: { me: botMember, cache: new Collection([['bot', botMember]]), fetch: async () => {} },
    };
    for (let i = 0; i < members; i++) guild.members.cache.set(`m${i}`, mk(`m${i}`));
    guild.members.cache.set('already', mk('already', false, ['verified']));
    return { guild, everyone, verified, channel, overwrites, log, botMember };
}
function readyConfig(id) {
    const config = getGuildConfig(id);
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', mode: 'captcha', install: null });
    return config;
}

test('installer : le rôle voit les salons, le bot garde l\'accès, le salon est en lecture seule, @everyone ne voit plus rien', async () => {
    const f = setupGuild();
    const config = readyConfig('sg1');
    const text = await setup.runInstall(f.guild, config, 'vchan', 'admin');
    assert.match(text, /Installé/);
    assert.equal(f.everyone.permissions.has(P.ViewChannel), false, '@everyone ne voit plus les salons');
    assert.equal(f.everyone.permissions.has(P.SendMessages), true, 'le reste de @everyone ne change pas');
    assert.equal(f.verified.permissions.has(P.ViewChannel), true);
    assert.equal(f.botMember.roles.cache.has('verified'), true, 'le bot garde l\'accès à tout');
    assert.deepEqual(f.overwrites.get('everyone'), { ViewChannel: true, ReadMessageHistory: true, SendMessages: false, AddReactions: false, CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false });
    assert.deepEqual(f.overwrites.get('verified'), { ViewChannel: false });
    assert.equal(f.overwrites.get('bot').ViewChannel, true, 'le bot voit le salon malgré le refus du rôle vérifié');
    assert.ok(f.log.indexOf('perms:everyone') > f.log.indexOf('ow:verified'), '@everyone est retiré EN DERNIER (pas de coupure en route)');
    assert.deepEqual([config.verification.install.everyoneHadView, config.verification.install.channelId], [true, 'vchan']);
});

test('installer : en cas d\'échec tout est remis comme avant', async () => {
    const f = setupGuild({ failEveryone: true });
    const config = readyConfig('sg1');
    const before = f.verified.permissions.bitfield; // (copie du nombre : le test ne dépend pas de la mutation)
    const text = await setup.runInstall(f.guild, config, 'vchan', 'admin');
    assert.match(text, /remis comme avant/);
    assert.equal(f.everyone.permissions.has(P.ViewChannel), true);
    assert.equal(f.verified.permissions.bitfield, before);
    assert.equal(f.botMember.roles.cache.has('verified'), false);
    assert.equal(f.overwrites.size, 0);
    assert.equal(config.verification.install, null);
});

test('installer : refusé sans Pro, sans vérification active, rôle trop haut, permissions manquantes ; jamais de changement dans ce cas', async () => {
    const cases = [
        [(c) => { c.isPro = false; }, {}, /Pro/],
        [(c) => { c.verification.enabled = false; }, {}, /Active d'abord/],
        [() => {}, { roleEditable: false }, /AU-DESSUS/],
        [() => {}, { me: new PermissionsBitField([P.ViewChannel]) }, /Gérer les rôles/],
    ];
    for (const [change, options, pattern] of cases) {
        const f = setupGuild(options);
        const config = readyConfig('sg1');
        change(config);
        assert.match(await setup.runInstall(f.guild, config, 'vchan', 'admin'), pattern);
        assert.equal(f.everyone.permissions.has(P.ViewChannel), true);
        assert.deepEqual(f.log, []);
    }
});

test('désinstaller : @everyone revoit les salons, le salon retrouve ses permissions ; marche même sans Pro', async () => {
    const f = setupGuild();
    const config = readyConfig('sg1');
    await setup.runInstall(f.guild, config, 'vchan', 'admin');
    config.isPro = false;
    assert.match(await setup.runUninstall(f.guild, config), /Désinstallé/);
    assert.equal(f.everyone.permissions.has(P.ViewChannel), true);
    assert.equal(f.overwrites.size, 0);
    assert.equal(config.verification.install, null);
    assert.match(await setup.runUninstall(f.guild, config), /Rien à annuler/);
});

test('désinstaller : si @everyone ne voyait pas les salons avant, on ne les lui rend pas', async () => {
    const f = setupGuild({ everyoneView: false });
    const config = readyConfig('sg1');
    await setup.runInstall(f.guild, config, 'vchan', 'admin');
    await setup.runUninstall(f.guild, config);
    assert.equal(f.everyone.permissions.has(P.ViewChannel), false);
});

test('membres : le rôle est donné à tous ceux qui ne l\'ont pas (bots compris), en arrière-plan, avec un compte rendu', async () => {
    const f = setupGuild({ members: 4 });
    const config = readyConfig('sg1');
    const reply = await setup.runGiveRole(f.guild, config, f.channel);
    assert.match(reply, /\*\*5\*\* membre\(s\)/);   // 4 membres + le bot
    assert.match(await setup.runGiveRole(f.guild, config, f.channel), /déjà en cours/);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal([...f.guild.members.cache.values()].every((m) => m.roles.cache.has('verified')), true);
    assert.match(f.channel.sent[0].content, /5 membre\(s\) servis/);
    assert.match(await setup.runGiveRole(f.guild, config, f.channel), /déjà le rôle/);
});

// ---------- commandes ----------

let counter = 0;
const run = async (content, options = {}) => {
    const fake = fakeMessage(content, { authorId: `7${String(++counter).padStart(17, '0')}`, ...options });
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const said = (fake) => [...fake.sent, ...fake.dms].map((p) => `${p.content || ''} ${(p.embeds || []).map((e) => e.toJSON().description || '').join(' ')}`).join('\n');
const ADMIN = { permissions: ['Administrator'] };

test('k!verification installer / membres : demandent une confirmation claire ; desinstaller et desactiver marchent sans Pro', async () => {
    const config = getGuildConfig('g1');
    Object.assign(config, { isPro: false });
    Object.assign(config.verification, { enabled: false, install: null });
    assert.match(said(await run('k!verification installer', ADMIN)), /Pro/);
    assert.match(said(await run('k!verification desinstaller', ADMIN)), /Rien à annuler/);

    config.verification.install = { everyoneHadView: true, channelId: 'x', at: 1 };
    config.verification.enabled = true;
    const off = said(await run('k!verification desactiver', ADMIN));
    assert.match(off, /installation est toujours en place/);
    assert.equal(config.verification.enabled, false);
    config.verification.install = null;
    assert.match(said(await run('k!verification installer')), /Admin requis/);
});

test('boutons de confirmation : réservés aux administrateurs, revérifient le Pro', async () => {
    const f = setupGuild();
    const config = readyConfig('sg1');
    const click = (admin, id) => {
        const calls = [];
        return {
            calls, customId: id, isButton: () => true, isModalSubmit: () => false,
            guild: f.guild, channel: f.channel, user: { id: 'u' }, memberPermissions: { has: () => admin },
            reply: async (p) => calls.push(['reply', p]), update: async (p) => calls.push(['update', p]), editReply: async (p) => calls.push(['edit', p]),
        };
    };
    const stranger = click(false, setup.confirmId('install', 'vchan'));
    await buttons.handle(stranger);
    assert.match(stranger.calls[0][1].content, /administrateurs/);
    assert.equal(f.everyone.permissions.has(P.ViewChannel), true);

    config.isPro = false;
    const nopro = click(true, setup.confirmId('install', 'vchan'));
    await buttons.handle(nopro);
    assert.match(nopro.calls[0][1].content, /Pro/);
    config.isPro = true;

    const admin = click(true, setup.confirmId('install', 'vchan'));
    await buttons.handle(admin);
    assert.match(admin.calls.at(-1)[1].content, /Installé/);
    assert.equal(f.everyone.permissions.has(P.ViewChannel), false);
});
