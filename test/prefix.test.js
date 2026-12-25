'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMessage, BOT_ID, GUILD_OWNER_ID } = require('./helpers');
const { handlePrefixCommand, splitInvocation } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { getPrefix, validatePrefix, localizeText, localizePayload } = require('../src/prefix/prefixes');

// Chaque commande vient d'un membre différent : la limite de débit ne doit pas fausser les tests.
let counter = 0;
const run = async (content, options = {}) => {
    const fake = fakeMessage(content, { authorId: `7${String(++counter).padStart(17, '0')}`, ...options });
    const handled = await handlePrefixCommand(fake.message, fake.member);
    return { handled, ...fake };
};
const ADMIN = { permissions: ['Administrator'] };

test('préfixe par défaut k! : insensible à la casse, et la mention du bot fonctionne toujours', () => {
    assert.deepEqual(splitInvocation('k!help ban'), { name: 'help', tail: 'ban' });
    assert.deepEqual(splitInvocation('K!Help'), { name: 'Help', tail: '' });
    assert.equal(splitInvocation('!help'), null);
    assert.deepEqual(splitInvocation(`<@${BOT_ID}> help ban`, 'k!', BOT_ID), { name: 'help', tail: 'ban' });
    assert.deepEqual(splitInvocation(`<@!${BOT_ID}> help`, '?', BOT_ID), { name: 'help', tail: '' });
    assert.equal(splitInvocation(`<@${BOT_ID}>`, 'k!', BOT_ID), null);
    assert.equal(splitInvocation('<@999> help', 'k!', BOT_ID), null);
});

test('validation du préfixe', () => {
    for (const ok of ['k!', '?', '.', '$', 'kb!', '!!']) assert.equal(validatePrefix(ok), null, ok);
    for (const bad of ['', 'abcdef!', 'ab', 'k 1', '`', '@', 'x_', '#!', 'k\\']) assert.notEqual(validatePrefix(bad), null, bad);
});

test('réécriture des citations de commandes selon le préfixe du serveur', () => {
    assert.equal(localizeText('Tape `k!help` ou k!ban @membre', '?'), 'Tape `?help` ou ?ban @membre');
    assert.equal(localizeText('Préfixe par défaut : `k!`', '?'), 'Préfixe par défaut : `k!`');
    assert.equal(localizeText('ok!ok et bk!x', '?'), 'ok!ok et bk!x');
    assert.equal(localizeText('Tape `k!help`', 'k!'), 'Tape `k!help`');
    assert.equal(localizeText('Exemple `k!ban`', '$&'), 'Exemple `$&ban`');
    const payload = localizePayload({ content: '`k!a`', embeds: [{ title: 'k!b', description: '`k!c`', footer: { text: 'k!d' }, fields: [{ name: 'k!e', value: '`k!f`' }] }] }, '?');
    assert.equal(payload.content, '`?a`');
    assert.deepEqual(payload.embeds[0], { title: '?b', description: '`?c`', footer: { text: '?d' }, fields: [{ name: '?e', value: '`?f`' }] });
});

test('k!prefixe : consulter, changer (administrateur), puis revenir au défaut', async () => {
    assert.equal(getPrefix('g1'), 'k!');

    const view = await run('k!prefixe');
    assert.match(view.sent[0].content, /`k!` \(par défaut : `k!`\)/);

    // Un simple membre ne peut pas changer le préfixe.
    const denied = await run('k!prefixe ?');
    assert.match(denied.sent[0].content, /Admin requis/);
    assert.equal(getPrefix('g1'), 'k!');

    // Un préfixe refusé ne change rien.
    const refused = await run('k!prefixe abc', ADMIN);
    assert.match(refused.sent[0].content, /symbole/);
    assert.equal(getPrefix('g1'), 'k!');

    // Un administrateur le change : la réponse utilise déjà le nouveau préfixe.
    const changed = await run('k!prefixe ?', ADMIN);
    assert.match(changed.sent[0].content, /maintenant `\?`/);
    assert.match(changed.sent[0].content, /Exemple : `\?help`/);
    assert.match(changed.sent[0].content, new RegExp(`<@${BOT_ID}> help`));
    assert.equal(getGuildConfig('g1').prefix, '?');

    // L'ancien préfixe ne marche plus, le nouveau marche, la mention aussi.
    assert.equal((await run('k!help')).handled, false);
    const help = await run('?help');
    assert.equal(help.handled, true);
    const embed = help.sent[0].embeds[0].toJSON();
    assert.match(embed.description, /`\?help <commande>`/);
    assert.doesNotMatch(embed.description, /k!help/);
    assert.match(embed.footer.text, /Préfixe actuel : \?/);
    assert.equal((await run(`<@${BOT_ID}> help`)).handled, true);

    // Les erreurs d'arguments citent aussi le nouveau préfixe.
    const usage = await run('?ban', ADMIN);
    assert.match(usage.sent[0].content, /`\?moderation ban/);
    assert.match(usage.sent[0].content, /`\?help ban`/);

    // Retour au défaut.
    const reset = await run('?prefixe reset', ADMIN);
    assert.match(reset.sent[0].content, /préfixe par défaut/);
    assert.equal(getGuildConfig('g1').prefix, null);
    assert.equal((await run('k!help')).handled, true);
});

test('k!prefixe : un rôle k!permall peut changer le préfixe, le propriétaire du serveur aussi', async () => {
    const roleId = '222222222222222222';
    getGuildConfig('g1').commandRoleIds = [roleId];
    try {
        assert.match((await run('k!prefixe ?', { roleIds: [roleId] })).sent[0].content, /maintenant/);
        assert.equal(getGuildConfig('g1').prefix, '?');
        assert.match((await run('?prefixe k!', { authorId: GUILD_OWNER_ID, ...ADMIN })).sent[0].content, /maintenant|défaut/);
        assert.equal(getGuildConfig('g1').prefix, null);
    } finally {
        getGuildConfig('g1').commandRoleIds = [];
        getGuildConfig('g1').prefix = null;
    }
});

test('message de démarrage : le préfixe cité est celui du serveur', async () => {
    const client = require('../src/client');
    const { sendStartupMessage } = require('../src/services/presence');
    const sentTo = {};
    const makeGuild = (id, prefix) => {
        const config = getGuildConfig(id);
        config.prefix = prefix;
        config.startupChannelId = `channel-${id}`;
        return {
            id, name: id,
            channels: { cache: new Map([[`channel-${id}`, { send: async (payload) => { sentTo[id] = payload.embeds[0].toJSON().footer.text; } }]]) },
        };
    };
    Object.defineProperty(client, 'user', { value: { displayAvatarURL: () => 'https://example.test/a.png' }, configurable: true });
    client.guilds.cache.set('defaut', makeGuild('defaut', null));
    client.guilds.cache.set('perso', makeGuild('perso', '?'));
    try {
        await sendStartupMessage();
        assert.equal(sentTo.defaut, 'Utilise k!help pour voir toutes les commandes');
        assert.equal(sentTo.perso, 'Utilise ?help pour voir toutes les commandes');
    } finally {
        client.guilds.cache.clear();
    }
});
