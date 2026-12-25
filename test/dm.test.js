'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');

const OWNER = '999999999999999999';
process.env.BOT_OWNER_ID = OWNER;
const { fakeMessage } = require('./helpers');
const discordClient = require('../src/client');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { DM_COMMANDS } = require('../src/prefix/dm');
const { setBridge } = require('../src/services/bridge');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { globalData } = require('../src/storage/globalData');
const { checkReminders } = require('../src/services/reminders');

// Horloge simulée : chaque commande arrive 1 minute après la précédente (sinon la limite de débit par personne s'applique).
let clock = Date.now();
Date.now = () => clock;

const dmRun = async (content, { hold = false, ...options } = {}) => {
    if (!hold) clock += 60_000;
    const fake = fakeMessage(content, { dm: true, ...options });
    const handled = await handlePrefixCommand(fake.message, fake.member);
    return { handled, ...fake };
};
const sentText = (sent) => sent.map((payload) => payload.content || '').join('\n');

test('liste des commandes disponibles en message privé', () => {
    assert.deepEqual([...DM_COMMANDS].sort(), ['avatar', 'bugreport', 'dashboard', 'donnees', 'help', 'rappel', 'setpro', 'status', 'testbackup', 'userinfo', 'viewserv']);
});

test('MP : un texte ordinaire ou une commande inconnue ne reçoit aucune réponse', async () => {
    for (const text of ['salut', 'k!inconnue', '?help']) {
        const { handled, sent } = await dmRun(text);
        assert.equal(handled, false, text);
        assert.equal(sent.length, 0, text);
    }
});

test('MP : une commande qui agit sur un serveur est refusée avec la liste de celles qui marchent', async () => {
    for (const text of ['k!ban 123456789012345678 test', 'k!moderation kick 123456789012345678', 'k!setlog', 'k!permall']) {
        const { handled, sent } = await dmRun(text);
        assert.equal(handled, true, text);
        assert.equal(sent.length, 1, text);
        assert.match(sent[0].content, /agit sur un serveur/);
        assert.match(sent[0].content, /`k!help`.*`k!rappel`/s);
    }
});

test('MP : k!help affiche le manuel avec la note sur les commandes disponibles ; sur un serveur, pas de note', async () => {
    const { sent } = await dmRun('k!help');
    assert.equal(sent.length, 1);
    assert.match(sent[0].content, /En message privé, seules ces commandes marchent/);
    assert.match(sent[0].embeds[0].toJSON().footer.text, /Préfixe actuel : k!/);

    const inGuild = fakeMessage('k!help');
    await handlePrefixCommand(inGuild.message, inGuild.member);
    assert.equal(inGuild.sent[0].content, undefined);

    const detail = await dmRun('k!help rappel');
    assert.match(detail.sent[0].embeds[0].toJSON().description, /rappel/);
});

test('MP : avatar, userinfo et status répondent sans serveur', async () => {
    const avatar = await dmRun('k!avatar');
    assert.match(avatar.sent[0].embeds[0].toJSON().title, /Avatar de testeur|Avatar de/);

    const info = await dmRun('k!userinfo');
    const fields = info.sent[0].embeds[0].toJSON().fields.map((field) => field.name);
    assert.deepEqual(fields, ['ID', 'Bot', 'Compte créé']);

    discordClient.user = { displayAvatarURL: () => 'https://example.test/bot.png' };
    const status = await dmRun('k!status');
    const embed = status.sent[0].embeds[0].toJSON();
    assert.match(embed.title, /Statut de/);
    assert.deepEqual(embed.fields.map((field) => field.name), ['Serveurs']);
});

test('MP : k!rappel est rangé sans serveur, limité par personne, puis livré en message privé', async () => {
    const first = await dmRun('k!rappel 5 sortir le pain', { authorId: '123456789012345670' });
    assert.match(first.sent[0].content, /Je te rappellerai/);
    assert.equal(globalData.dmReminders.length, 1);
    for (let i = 0; i < 9; i++) await dmRun(`k!rappel 5 rappel ${i}`, { authorId: '123456789012345670' });
    const tooMany = await dmRun('k!rappel 5 un de trop', { authorId: '123456789012345670' });
    assert.match(tooMany.sent[0].content, /déjà 10 rappels/);
    const other = await dmRun('k!rappel 5 autre personne', { authorId: '123456789012345671' });
    assert.match(other.sent[0].content, /Je te rappellerai/);

    const delivered = [];
    discordClient.users = { fetch: async (id) => ({ id, send: async (text) => { delivered.push({ id, text }); } }) };
    for (const reminder of globalData.dmReminders) reminder.dueAt = Date.now() - 1000;
    await checkReminders();
    assert.equal(globalData.dmReminders.length, 0);
    assert.equal(delivered.length, 11);
    assert.match(delivered[0].text, /sortir le pain/);
    assert.match(delivered[0].text, /Programmé en message privé/);
});

test('MP : k!bugreport est transmis au propriétaire du bot', async () => {
    const received = [];
    const client = { users: { fetch: async (id) => ({ id, send: async (payload) => { received.push(payload); } }) } };
    const { sent } = await dmRun('k!bugreport le bouton ne répond pas', { authorId: '123456789012345672', client });
    assert.match(sent[0].content, /transmis au propriétaire/);
    assert.equal(received.length, 1);
    const embed = received[0].embeds[0].toJSON();
    assert.equal(embed.footer.text, 'Envoyé en message privé au bot');
    assert.match(embed.fields[0].value, /bouton ne répond pas/);
    assert.match(embed.fields.at(-1).value, /123456789012345672/); // l'auteur est identifié

    const closed = { users: { fetch: async () => ({ send: async () => { throw new Error('DM fermés'); } }) } };
    const failed = await dmRun('k!bugreport autre rapport', { authorId: '123456789012345673', client: closed });
    assert.match(failed.sent[0].content, /pas pu transmettre/);
});

test('MP : k!setpro réservé au propriétaire du bot, identifiant du serveur obligatoire', async () => {
    const guild = { id: '888888888888888888', name: 'Serveur Test' };
    const client = { guilds: { cache: new Collection([[guild.id, guild]]) } };

    const denied = await dmRun('k!setpro oui 888888888888888888', { client });
    assert.match(denied.sent[0].content, /réservée au propriétaire du bot/);
    assert.equal(getGuildConfig(guild.id).isPro, false);

    const noId = await dmRun('k!setpro oui', { authorId: OWNER, client });
    assert.match(noId.sent[0].content, /donne l'identifiant du serveur/);

    const unknown = await dmRun('k!setpro oui 111111111111111110', { authorId: OWNER, client });
    assert.match(unknown.sent[0].content, /aucun serveur d'identifiant/);

    const ok = await dmRun('k!setpro oui 888888888888888888', { authorId: OWNER, client });
    assert.match(ok.sent[0].embeds[0].toJSON().title, /Version Pro activée/);
    assert.equal(getGuildConfig(guild.id).isPro, true);
    await dmRun('k!setpro non 888888888888888888', { authorId: OWNER, client });
    assert.equal(getGuildConfig(guild.id).isPro, false);
});

test('MP : k!testbackup site réservé au propriétaire, demande la liaison, transmet les options, résume le résultat', async () => {
    setBridge(null);
    const denied = await dmRun('k!testbackup site');
    assert.match(denied.sent[0].content, /réservée au propriétaire du bot/);

    const noBridge = await dmRun('k!testbackup site', { authorId: OWNER });
    assert.match(noBridge.sent[0].content, /pas relié/);

    const calls = [];
    const result = { complete: true, dir: '/x/test_1', files: 17, bytes: 5_500_000, rows: 40, tables: 6, skippedCount: 0, expected: { files: 17, bytes: 5_500_000, tables: 6 }, offer: { usedBytes: 5_700_000, percent: 0.1 }, kept: false, seconds: 4, cleanup: { mode: 'dry', candidates: 8, deleted: 8, freedBytes: 5_000_000, keptCount: 0, protectedCount: 9, changedDuringCopy: 0 } };
    setBridge({ testExport: async (options) => { calls.push(options); return result; } });
    const good = await dmRun('k!testbackup site', { authorId: OWNER });
    assert.deepEqual(calls[0], { keep: false, force: false, clean: false });
    const embed = good.sent[0].embeds[0].toJSON();
    assert.equal(embed.title, 'Test de la copie du site : réussi');
    assert.equal(embed.fields.find((field) => field.name === 'Fichiers').value.startsWith('17 copiés sur 17'), true);
    assert.match(embed.fields.find((field) => field.name === 'Nettoyage du site').value, /Simulation \(rien supprimé\) : 8 fichier\(s\)/);

    await dmRun('k!testbackup site garder:oui tout:oui', { authorId: OWNER });
    assert.deepEqual(calls[1], { keep: true, force: true, clean: false });

    setBridge({ testExport: async (options) => { calls.push(options); return { ...result, kept: true, cleanup: { ...result.cleanup, mode: 'real' } }; } });
    const real = await dmRun('k!testbackup site nettoyer:oui', { authorId: OWNER });
    assert.deepEqual(calls[2], { keep: false, force: false, clean: true });
    assert.match(real.sent[0].embeds[0].toJSON().fields.find((field) => field.name === 'Nettoyage du site').value, /\*\*Réel\*\* : 8 fichier\(s\) supprimés du site/);
    assert.match(real.sent[0].embeds[0].toJSON().fields.find((field) => field.name === 'Copie de test').value, /Gardée/);
    setBridge({ testExport: async (options) => { calls.push(options); return result; } });

    setBridge({ testExport: async () => ({ ...result, files: 16, skippedCount: 1 }) });
    const partial = await dmRun('k!testbackup site', { authorId: OWNER });
    assert.equal(partial.sent[0].embeds[0].toJSON().title, 'Test de la copie du site : à vérifier');

    setBridge({ testExport: async () => { throw new Error('Une copie du site est déjà en cours'); } });
    const failed = await dmRun('k!testbackup site', { authorId: OWNER });
    assert.match(failed.sent.at(-1).content, /Test échoué : Une copie du site est déjà en cours/);
    setBridge(null);
});

test('MP : la limite de commandes par personne s\'applique aussi', async () => {
    let blocked = 0;
    for (let i = 0; i < 12; i++) {
        const { sent } = await dmRun('k!avatar', { authorId: '123456789012345680', hold: true });
        if (/trop de commandes/i.test(sentText(sent))) blocked++;
    }
    assert.equal(blocked >= 1, true);
});
