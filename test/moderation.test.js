'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, AuditLogEvent } = require('discord.js');
const { fakeMessage } = require('./helpers');

let clock = Date.now();
Date.now = () => clock;
const advance = (ms) => { clock += ms; };

const discordClient = require('../src/client');
discordClient.user = { id: '555555555555555555' };
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { findBannedWord, checkBannedWord, detectLink } = require('../src/services/textMatch');
const { enforceBasicRules, activeStrikes } = require('../src/services/autoMod');
const { checkSpamFlood } = require('../src/services/antiSpam');
const { recordCase, findCase, recordAudit, markBotAction, wasBotAction } = require('../src/services/modLog');
const { activeWarnings, applyEscalation, checkStep } = require('../src/services/escalation');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { applySanction } = require('../src/commands/moderation');
const { handleSpam } = require('../src/events/messageCreate');
const trail = require('../src/events/auditTrail');
const { limits } = require('../src/config');

const run = async (content, options = {}) => {
    advance(60_000);
    const fake = fakeMessage(content, options);
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const text = (fake) => [...fake.sent, ...fake.dms].map((payload) => payload.content || payload.embeds?.map((embed) => JSON.stringify(embed.toJSON())).join(' ')).join('\n');

// ----- Mots interdits et liens -----

test('mots interdits : mot entier seulement ("con" ne bloque plus "concert"), étoiles pour les débuts/fins, accents et invisibles', () => {
    const words = ['con', 'insult*', '*ard'];
    for (const safe of ['quel concert', 'Conne', 'pas de souci', 'un connaisseur', 'les conséquences']) assert.equal(findBannedWord(safe, words), null, safe);
    for (const [bad, word] of [['t\'es con', 'con'], ['CON !', 'con'], ['un Côn', 'con'], ['c\u200bon', 'con'], ['des insultes', 'insult*'], ['quel connard', '*ard']]) assert.equal(findBannedWord(bad, words), word, bad);
    assert.equal(findBannedWord('un mot a l\'interieur de motion', ['*mot*']), '*mot*');
    assert.equal(findBannedWord('rien', []), null);
    assert.match(checkBannedWord('a'), /au moins 2/);
    assert.match(checkBannedWord('**'), /au moins 2/);
    assert.match(checkBannedWord('x'.repeat(51)), /trop long/);
    assert.equal(checkBannedWord('*ab*'), null);
});

test('liens : https, www, discord.gg, domaines nus et écritures détournées sont vus ; adresses mail et mots normaux non', () => {
    const links = ['https://exemple.fr/page', 'va sur www.truc.com', 'discord.gg/abcdef', 'rejoins discord[.]gg/abc', 'discord . gg / abc', 'https://discord.com/invite/x', 'mon site : exemple.fr', 'DISCORD.GG/ABC'];
    const invites = new Set(['discord.gg/abcdef', 'rejoins discord[.]gg/abc', 'discord . gg / abc', 'https://discord.com/invite/x', 'DISCORD.GG/ABC']);
    for (const link of links) assert.equal(detectLink(link)?.kind, invites.has(link) ? 'invite' : 'link', link);
    for (const safe of ['salut tout le monde', 'a@b.com', 'bonjour.merci', 'fichier.js', 'Salut.Me voila', 'il est 12.30']) assert.equal(detectLink(safe), null, safe);
});

function fakeChat(content, { admin = false, roles = [], channelId = 'c1', guildId = 'gm' } = {}) {
    const calls = { deleted: 0, notices: [] };
    const channel = { id: channelId, parentId: null, guild: { channels: { cache: new Collection() } }, send: async (message) => { calls.notices.push(message); return { delete: async () => {} }; } };
    const message = {
        id: String(Math.random()).slice(2, 20), content, guild: { id: guildId, channels: { cache: new Collection() } }, author: { id: 'u1', toString: () => '<@u1>' },
        channel, delete: async () => { calls.deleted++; },
    };
    const member = { permissions: { has: (permission) => admin && permission === 'ManageMessages' }, roles: { cache: new Set(roles) } };
    return { message, member, calls };
}

test('filtre de base : supprime et prévient, laisse passer le staff, les salons et rôles autorisés ; un seul log par 30 s', async () => {
    const config = getGuildConfig('gm');
    config.bannedWords = ['con'];
    const concert = fakeChat('super concert hier');
    assert.equal(await enforceBasicRules(concert.message, config, concert.member), null);
    assert.equal(concert.calls.deleted, 0);

    const insult = fakeChat('t\'es con');
    assert.equal(await enforceBasicRules(insult.message, config, insult.member), 'word');
    assert.equal(insult.calls.deleted, 1);
    assert.match(insult.calls.notices[0], /surveille ton langage/);

    const invite = fakeChat('rejoins discord.gg/abc');
    assert.equal(await enforceBasicRules(invite.message, config, invite.member), 'invite');
    assert.match(invite.calls.notices[0], /invitations Discord/);

    const staff = fakeChat('discord.gg/abc', { admin: true });
    assert.equal(await enforceBasicRules(staff.message, config, staff.member), null);

    config.linkWhitelist = ['c-ok'];
    const allowed = fakeChat('https://exemple.fr', { channelId: 'c-ok' });
    assert.equal(await enforceBasicRules(allowed.message, config, allowed.member), null);
    config.linkWhitelistRoles = ['r-ok'];
    const role = fakeChat('https://exemple.fr', { roles: ['r-ok'] });
    assert.equal(await enforceBasicRules(role.message, config, role.member), null);
});

test('infractions automod : expirent après 30 jours, anciennes données converties', () => {
    const config = getGuildConfig('gs');
    const now = Date.now();
    config.autoModStrikes.u1 = [now - 40 * 86400_000, now - 10 * 86400_000, now - 1000];
    assert.equal(activeStrikes(config, 'u1').length, 2);
    config.autoModStrikes.u2 = 4; // ancien format
    assert.equal(activeStrikes(config, 'u2').length, 4);
    assert.equal(activeStrikes(config, 'inconnu').length, 0);
    advance(31 * 86400_000);
    assert.equal(activeStrikes(config, 'u2').length, 0);
});

// ----- Anti-spam -----

function spamMessage(guildId, userId, content, channelId = 'c1') {
    return { id: String(Math.random()).slice(2, 20), content, guild: { id: guildId }, author: { id: userId }, channel: { id: channelId } };
}

test('anti-spam : une série = une seule alerte ; les messages suivants sont supprimés sans bruit ; la récidive est comptée', () => {
    let result;
    for (let i = 0; i < 4; i++) { advance(300); assert.equal(checkSpamFlood(spamMessage('gsp', 'u1', `msg ${i}`)), null); }
    advance(300);
    result = checkSpamFlood(spamMessage('gsp', 'u1', 'msg 4'));
    assert.equal(result.kind, 'spam');
    assert.equal(result.first, true);
    assert.equal(result.strikes, 1);
    assert.equal(result.messages.length, 5);
    for (let i = 0; i < 6; i++) { advance(500); result = checkSpamFlood(spamMessage('gsp', 'u1', `suite ${i}`)); assert.equal(result.first, false); assert.equal(result.messages.length, 1); }

    advance(60_000); // la série est finie
    assert.equal(checkSpamFlood(spamMessage('gsp', 'u1', 'normal')), null);
    for (let i = 0; i < 4; i++) { advance(300); result = checkSpamFlood(spamMessage('gsp', 'u1', `bis ${i}`)); }
    assert.equal(result.first, true);
    assert.equal(result.strikes, 2); // 2e série en moins de 10 minutes

    advance(11 * 60_000);
    for (let i = 0; i < 5; i++) { advance(300); result = checkSpamFlood(spamMessage('gsp', 'u1', `ter ${i}`)); }
    assert.equal(result.strikes, 1); // plus de 10 minutes : la récidive repart de zéro
});

test('anti-flood : seuls les messages identiques sont supprimés, pas le message normal envoyé juste avant', () => {
    advance(300);
    assert.equal(checkSpamFlood(spamMessage('gfl', 'u1', 'bonjour tout le monde')), null);
    advance(300);
    assert.equal(checkSpamFlood(spamMessage('gfl', 'u1', 'AAA')), null);
    advance(300);
    assert.equal(checkSpamFlood(spamMessage('gfl', 'u1', 'aaa')), null);
    advance(300);
    const result = checkSpamFlood(spamMessage('gfl', 'u1', 'AAA'));
    assert.equal(result.kind, 'flood');
    assert.equal(result.messages.length, 3);
});

function spamHarness(guildId, strikes) {
    const out = { deletedBulk: [], deletedSingle: [], notices: [], timeouts: [] };
    const channel = {
        id: 'c1', messages: { delete: async (id) => { out.deletedSingle.push(id); } }, bulkDelete: async (ids) => { out.deletedBulk.push(ids); },
        send: async (message) => { out.notices.push(message); return { delete: async () => {} }; },
    };
    const guild = { id: guildId, channels: { cache: new Collection([['c1', channel]]) } };
    const message = { id: 'm5', guild, channel, author: { id: 'u9', toString: () => '<@u9>' }, delete: async () => { out.deletedSingle.push('m5'); } };
    const member = { moderatable: true, timeout: async (ms) => { out.timeouts.push(ms); } };
    const result = (first) => ({ kind: 'spam', first, strikes, messages: [{ id: 'm1', channelId: 'c1' }, { id: 'm2', channelId: 'c1' }, { id: 'm5', channelId: 'c1' }] });
    return { out, guild, message, member, result };
}

test('anti-spam : un seul cas, un seul avertissement par série ; 2e série = timeout 5 min ; historique non rempli', async () => {
    const h = spamHarness('gh1', 1);
    const config = getGuildConfig('gh1');
    await handleSpam(h.message, config, h.member, h.result(true));
    assert.deepEqual(h.out.deletedBulk, [['m1', 'm2', 'm5']]);
    assert.equal(h.out.notices.length, 1);
    assert.equal(config.modLogs.length, 1);
    for (let i = 0; i < 20; i++) await handleSpam(h.message, config, h.member, h.result(false)); // la suite de la série
    assert.equal(h.out.notices.length, 1);
    assert.equal(config.modLogs.length, 1); // 20 messages de plus, toujours 1 cas

    const h2 = spamHarness('gh2', 2);
    await handleSpam(h2.message, getGuildConfig('gh2'), h2.member, h2.result(true));
    assert.deepEqual(h2.out.timeouts, [5 * 60_000]);
    assert.match(h2.out.notices[0], /timeout 5 min/);
    assert.deepEqual(getGuildConfig('gh2').modLogs.map((entry) => entry.type).sort(), ['automod', 'mute']);

    const h3 = spamHarness('gh3', 3);
    await handleSpam(h3.message, getGuildConfig('gh3'), h3.member, h3.result(true));
    assert.deepEqual(h3.out.timeouts, [30 * 60_000]);
    const h4 = spamHarness('gh4', 3);
    h4.member.moderatable = false;
    await handleSpam(h4.message, getGuildConfig('gh4'), h4.member, h4.result(true));
    assert.deepEqual(h4.out.timeouts, []);
    assert.match(h4.out.notices[0], /merci de ne pas faire de spam/);
});

// ----- Cas, message privé, sanctions graduées -----

test('numéros de cas : chaque cas a son numéro, retrouvable ; k!cas affiche le cas ; sanctions les montrent', async () => {
    assert.equal(recordCase('gc', { type: 'ban', userId: '1', moderatorId: '2', reason: 'test' }), 1);
    assert.equal(recordCase('gc', { type: 'warn', userId: '1', moderatorId: 'AUTO', reason: 'auto' }), 2);
    assert.equal(findCase('gc', 2).type, 'warn');
    assert.equal(findCase('gc', 99), null);

    const config = getGuildConfig('g1');
    recordCase('g1', { type: 'kick', userId: '123456789012345678', moderatorId: '222222222222222222', reason: 'spam répété' });
    const shown = await run('k!cas 1', { permissions: ['ModerateMembers'] });
    assert.match(text(shown), /Cas #1 - KICK/);
    assert.match(text(shown), /spam répété/);
    assert.match(text(await run('k!cas 77', { permissions: ['ModerateMembers'] })), /Cas #77 introuvable/);
    assert.match(text(await run('k!cas 1')), /Permission|requise/);
    assert.equal(config.modLogs[0].case, 1);
});

function sanctionInteraction({ dmFails = false, performFails = false } = {}) {
    const log = { dmSent: 0, dmDeleted: 0, replies: [], performed: 0, caseSeen: null };
    const member = { send: async () => { if (dmFails) throw new Error('DM fermés'); log.dmSent++; return { delete: async () => { log.dmDeleted++; } }; } };
    const interaction = {
        guild: { id: 'gd', name: 'Serveur', channels: { cache: new Collection() } }, user: { id: 'mod1', tag: 'mod#1' },
        deferReply: async () => {}, editReply: async (payload) => { log.replies.push(payload); return payload; },
    };
    const user = { id: 'u5', tag: 'cible#5', toString: () => '<@u5>' };
    const params = { type: 'ban', user, member, reason: 'raison', label: 'Membre banni', logLabel: 'Ban', color: '#FF0000', dm: 'Tu as été banni', onCase: (n) => { log.caseSeen = n; }, perform: async () => { log.performed++; if (performFails) throw new Error('Missing Permissions'); } };
    return { log, interaction, params };
}

test('message privé de sanction : envoyé avant l\'action, SUPPRIMÉ si l\'action échoue (aucun cas enregistré)', async () => {
    const ok = sanctionInteraction();
    await applySanction(ok.interaction, ok.params);
    assert.equal(ok.log.dmSent, 1);
    assert.equal(ok.log.dmDeleted, 0);
    assert.equal(ok.log.caseSeen, 1);
    assert.match(JSON.stringify(ok.log.replies[0].embeds[0].toJSON()), /#1/);

    const failed = sanctionInteraction({ performFails: true });
    await applySanction(failed.interaction, failed.params);
    assert.equal(failed.log.dmSent, 1);
    assert.equal(failed.log.dmDeleted, 1); // l'annonce du ban est retirée : le membre n'est pas banni
    assert.match(failed.log.replies[0], /Impossible de membre banni/i);
    assert.equal(getGuildConfig('gd').casesCount, 1); // pas de cas pour une sanction qui n'a pas eu lieu

    const closed = sanctionInteraction({ dmFails: true });
    await applySanction(closed.interaction, closed.params);
    assert.match(JSON.stringify(closed.log.replies[0].embeds[0].toJSON()), /Non délivré/);
});

function escalationMember({ moderatable = true, fails = false } = {}) {
    const log = { timeouts: [], kicks: 0, dms: [], dmDeleted: 0 };
    const member = {
        moderatable, kickable: true, bannable: true,
        send: async (message) => { log.dms.push(message); return { delete: async () => { log.dmDeleted++; } }; },
        timeout: async (ms) => { if (fails) throw new Error('x'); log.timeouts.push(ms); },
        kick: async () => { if (fails) throw new Error('x'); log.kicks++; },
    };
    const banned = [];
    const guild = { id: 'ge', name: 'Serveur', channels: { cache: new Collection() }, members: { ban: async (user) => { banned.push(user.id); } } };
    return { log, member, guild, banned, user: { id: 'u7', tag: 'cible#7', toString: () => '<@u7>' } };
}

test('sanctions graduées : le palier atteint s\'applique une fois (message privé avant, cas AUTO), jamais sans palier ni sans pouvoir', async () => {
    const config = getGuildConfig('ge');
    config.escalation = [{ warns: 3, action: 'mute', minutes: 60 }, { warns: 5, action: 'kick' }, { warns: 7, action: 'ban' }];
    const h = escalationMember();
    assert.equal(await applyEscalation(h.guild, h.user, h.member, config, 2), null);
    const mute = await applyEscalation(h.guild, h.user, h.member, config, 3);
    assert.equal(mute.applied, true);
    assert.deepEqual(h.log.timeouts, [3_600_000]);
    assert.match(h.log.dms[0], /timeout 60 min/);
    assert.equal(findCase('ge', mute.caseNumber).moderatorId, 'AUTO');
    await applyEscalation(h.guild, h.user, h.member, config, 5);
    assert.equal(h.log.kicks, 1);
    await applyEscalation(h.guild, h.user, h.member, config, 7);
    assert.deepEqual(h.banned, ['u7']);

    const weak = escalationMember({ moderatable: false });
    assert.equal((await applyEscalation(weak.guild, weak.user, weak.member, config, 3)).applied, false);
    assert.equal(weak.log.dms.length, 0); // pas d'annonce si on ne peut pas agir

    const broken = escalationMember({ fails: true });
    assert.equal((await applyEscalation(broken.guild, broken.user, broken.member, config, 3)).applied, false);
    assert.equal(broken.log.dmDeleted, 1); // annonce retirée : l'action a échoué
    assert.equal((await applyEscalation(h.guild, h.user, null, config, 3)).applied, false);
});

test('avertissements : expiration réglable, paliers contrôlés', () => {
    const config = getGuildConfig('gx');
    const now = Date.now();
    config.warnings.u1 = [{ timestamp: now - 100 * 86400_000 }, { timestamp: now - 5 * 86400_000 }, {}];
    assert.equal(activeWarnings(config, 'u1').length, 3); // 0 = jamais
    config.warnExpireDays = 30;
    assert.equal(activeWarnings(config, 'u1').length, 1);
    assert.equal(activeWarnings(config, 'personne').length, 0);

    assert.equal(checkStep({ warns: 3, action: 'mute', minutes: 60 }, []), null);
    assert.match(checkStep({ warns: 0, action: 'mute', minutes: 60 }, []), /entre 1 et 50/);
    assert.match(checkStep({ warns: 3, action: 'fusee', minutes: 60 }, []), /mute.*kick.*ban/);
    assert.match(checkStep({ warns: 3, action: 'mute', minutes: 0 }, []), /entre 1 et 40320/);
    assert.match(checkStep({ warns: 3, action: 'kick' }, [{ warns: 3, action: 'mute', minutes: 5 }]), /déjà un palier/);
    assert.match(checkStep({ warns: 20, action: 'kick' }, Array.from({ length: limits.maxEscalationSteps }, (_, i) => ({ warns: i + 1 }))), /au maximum/);
});

test('k!escalade et k!audit : réservés aux administrateurs, chaque changement est journalisé', async () => {
    const admin = { permissions: ['Administrator'] };
    assert.match(text(await run('k!escalade ajouter 3 mute 60')), /Admin requis/);
    const added = await run('k!escalade ajouter 3 mute 60', admin);
    assert.match(text(added), /Palier ajouté : \*\*3 avertissement\(s\) : timeout de 60 min/);
    assert.match(text(await run('k!escalade ajouter 3 kick', admin)), /déjà un palier à 3/);
    await run('k!escalade ajouter 5 kick', admin);
    assert.match(text(await run('k!escalade voir', admin)), /expulsion/);
    assert.match(text(await run('k!escalade expiration 30', admin)), /30 jour/);
    assert.equal(getGuildConfig('g1').warnExpireDays, 30);
    assert.match(text(await run('k!escalade retirer 5', admin)), /Palier retiré/);
    assert.equal(getGuildConfig('g1').escalation.length, 1);

    await run('k!addword Grosmot', { permissions: ['ManageMessages'] });
    await run('k!antispam desactiver', admin);
    const audit = text(await run('k!audit', admin));
    assert.match(audit, /Palier ajouté/);
    assert.match(audit, /Mot interdit ajouté : `grosmot`/);
    assert.match(audit, /Anti-spam désactivé/);
    assert.match(text(await run('k!audit', {})), /Admin requis/);
    assert.equal(getGuildConfig('g1').bannedWords.includes('grosmot'), true);
});

test('k!addword : mot entier, validation, k!removeword retrouve les anciens mots', async () => {
    const staff = { permissions: ['ManageMessages'] };
    assert.match(text(await run('k!addword a', staff)), /au moins 2/);
    assert.match(text(await run('k!addword insult*', staff)), /au début d'un mot/);
    assert.match(text(await run('k!addword insult*', staff)), /déjà interdit/);
    const config = getGuildConfig('g1');
    config.bannedWords.push('ÉNORME'); // enregistré par une ancienne version
    assert.match(text(await run('k!removeword énorme', staff)), /retiré/);
    assert.equal(config.bannedWords.includes('ÉNORME'), false);
    assert.match(text(await run('k!listwords', staff)), /`mot\*` = début/);
});

test('journal d\'audit : 200 lignes au maximum', () => {
    const guild = { id: 'ga', channels: { cache: new Collection() } };
    for (let i = 0; i < limits.auditLog + 20; i++) recordAudit(guild, 'u1', `changement ${i}`);
    assert.equal(getGuildConfig('ga').auditLog.length, limits.auditLog);
    assert.equal(getGuildConfig('ga').auditLog[0].text, `changement ${limits.auditLog + 19}`);
});

// ----- Audit de ce qui se fait dans Discord -----

function auditGuild(id, entries, { denied = false } = {}) {
    return {
        id, channels: { cache: new Collection() },
        fetchAuditLogs: async () => { if (denied) throw new Error('Missing Permissions'); return { entries: new Collection(entries.map((entry, index) => [String(index), entry])) }; },
    };
}
const target = { id: 'u8', tag: 'cible#8', username: 'cible', toString: () => '<@u8>' };
const executor = { id: 'mod9', tag: 'mod#9', toString: () => '<@mod9>' };

test('audit Discord : un ban fait à la main devient un cas avec son auteur ; ceux du bot ne sont pas comptés deux fois', async () => {
    const guild = auditGuild('gt1', [{ target, executor, reason: 'pub', createdTimestamp: Date.now() - 1000 }]);
    await trail.onBan({ guild, user: target, reason: null });
    const cases = getGuildConfig('gt1').modLogs;
    assert.equal(cases.length, 1);
    assert.deepEqual([cases[0].type, cases[0].moderatorId, cases[0].reason], ['ban', 'mod9', 'pub']);

    markBotAction('gt1', 'ban', 'u8'); // ban fait par k!ban
    await trail.onBan({ guild, user: target, reason: null });
    assert.equal(getGuildConfig('gt1').modLogs.length, 1);
    assert.equal(wasBotAction('gt1', 'ban', 'u8'), false); // la marque n'est valable qu'une fois

    const own = auditGuild('gt2', [{ target, executor: { id: '555555555555555555' }, createdTimestamp: Date.now() }]);
    await trail.onBan({ guild: own, user: target, reason: null });
    assert.equal(getGuildConfig('gt2').modLogs.length, 0);

    const blind = auditGuild('gt3', [], { denied: true });
    await trail.onBan({ guild: blind, user: target, reason: 'sans accès' });
    assert.deepEqual([getGuildConfig('gt3').modLogs[0].moderatorId, getGuildConfig('gt3').modLogs[0].reason], ['DISCORD', 'sans accès']);

    const unbanGuild = auditGuild('gt4', [{ target, executor, createdTimestamp: Date.now() }]);
    await trail.onUnban({ guild: unbanGuild, user: target });
    assert.equal(getGuildConfig('gt4').modLogs[0].type, 'unban');
});

test('audit Discord : expulsion confirmée par le journal, simple départ ignoré, timeout posé ou retiré à la main', async () => {
    const kicked = auditGuild('gt5', [{ target, executor, reason: 'insultes', createdTimestamp: Date.now() - 2000 }]);
    await trail.onMemberRemove({ guild: kicked, id: 'u8', user: target });
    assert.deepEqual([getGuildConfig('gt5').modLogs[0].type, getGuildConfig('gt5').modLogs[0].reason], ['kick', 'insultes']);

    const left = auditGuild('gt6', []);
    await trail.onMemberRemove({ guild: left, id: 'u8', user: target });
    assert.equal(getGuildConfig('gt6').modLogs.length, 0);
    await trail.onMemberRemove({ guild: auditGuild('gt6b', [{ target, executor, createdTimestamp: Date.now() - 60_000 }]), id: 'u8', user: target });
    assert.equal(getGuildConfig('gt6b').modLogs.length, 0); // action trop ancienne : pas liée à ce départ

    const guild = auditGuild('gt7', [{ target, executor, reason: 'calme', createdTimestamp: Date.now() }]);
    const muted = { guild, id: 'u8', user: target, communicationDisabledUntilTimestamp: Date.now() + 600_000 };
    await trail.onMemberUpdate({ partial: false, communicationDisabledUntilTimestamp: null }, muted);
    assert.equal(getGuildConfig('gt7').modLogs[0].type, 'mute');
    await trail.onMemberUpdate({ partial: false, communicationDisabledUntilTimestamp: Date.now() + 600_000 }, { guild, id: 'u8', user: target, communicationDisabledUntilTimestamp: null });
    assert.equal(getGuildConfig('gt7').modLogs[0].type, 'unmute');
    await trail.onMemberUpdate({ partial: false, communicationDisabledUntilTimestamp: null }, { guild, id: 'u8', user: target, communicationDisabledUntilTimestamp: null });
    assert.equal(getGuildConfig('gt7').modLogs.length, 2); // rien n'a changé : rien d'enregistré
    markBotAction('gt7', 'mute', 'u8');
    await trail.onMemberUpdate({ partial: false, communicationDisabledUntilTimestamp: null }, muted);
    assert.equal(getGuildConfig('gt7').modLogs.length, 2); // timeout du bot : pas compté deux fois
    await trail.onMemberUpdate({ partial: true }, muted);
    assert.equal(getGuildConfig('gt7').modLogs.length, 2);
    void AuditLogEvent;
});
