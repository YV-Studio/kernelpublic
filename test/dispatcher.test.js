'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { fakeMessage } = require('./helpers');
const { handlePrefixCommand, splitInvocation } = require('../src/prefix/dispatcher');
const { PrefixInteraction } = require('../src/prefix/context');
const { PrefixOptions } = require('../src/prefix/options');

const run = (content, options) => {
    const fake = fakeMessage(content, options);
    return handlePrefixCommand(fake.message, fake.member).then((handled) => ({ handled, ...fake }));
};

test('splitInvocation : seuls les messages "k!nom ..." sont des commandes', () => {
    assert.deepEqual(splitInvocation('k!help ban'), { name: 'help', tail: 'ban' });
    assert.deepEqual(splitInvocation('k!rappel 5 un\nrappel'), { name: 'rappel', tail: '5 un\nrappel' });
    for (const text of ['bonjour', '! help', '!!!', '', '?help']) assert.equal(splitInvocation(text), null, text);
});

test('un message ordinaire ou une commande inconnue n\'est pas pris en charge', async () => {
    for (const text of ['bonjour tout le monde', 'k!inconnue 1 2', '!', '! help']) {
        const { handled, sent } = await run(text);
        assert.equal(handled, false, text);
        assert.equal(sent.length, 0, text);
    }
});

test('k!help : accueil avec le nombre de commandes par catégorie et le menu', async () => {
    const { handled, sent } = await run('k!help');
    assert.equal(handled, true);
    assert.equal(sent.length, 1);
    const embed = sent[0].embeds[0].toJSON();
    assert.match(embed.title, /^Help/);
    assert.match(embed.description, /`44` \*\*Modération\*\*/);
    assert.match(embed.description, /Toutes les commandes : `169`/);
    assert.equal(sent[0].components.length, 1);
    assert.equal(sent[0].allowedMentions.repliedUser, false);
    assert.equal(sent[0].failIfNotExists, false);
});

test('k!help <commande> : détail d\'une commande, d\'un raccourci, ou suggestion si inconnue', async () => {
    const detail = (await run('k!help moderation')).sent[0].embeds[0].toJSON().description;
    assert.match(detail, /!moderation ban <@membre> \[raison\.\.\.\]/);
    assert.match(detail, /Raccourci : `k!ban`/);

    const shortcut = (await run('k!help k!ban')).sent[0].embeds[0].toJSON().description;
    assert.match(shortcut, /!moderation ban/);
    assert.doesNotMatch(shortcut, /!moderation kick/);

    const unknown = (await run('k!help bann')).sent[0].content;
    assert.match(unknown, /Commande inconnue/);
});

test('erreur d\'arguments : message d\'erreur, syntaxe et renvoi vers !help', async () => {
    const missingSub = (await run('k!moderation')).sent[0].content;
    assert.match(missingSub, /Il manque la sous-commande/);
    assert.match(missingSub, /!help moderation/);

    const badArgs = await run('k!ban');
    assert.equal(badArgs.handled, true);
    assert.match(badArgs.sent[0].content, /Il manque l'argument `membre`/);
    assert.match(badArgs.sent[0].content, /Syntaxe : `k!moderation ban <@membre> \[raison\.\.\.\]`/);
    assert.match(badArgs.sent[0].content, /!help ban/);
    assert.deepEqual(badArgs.sent[0].allowedMentions, { parse: [], repliedUser: false });
});

test('permissions : un membre sans droit est refusé, sans indicateur éphémère dans le salon', async () => {
    const denied = await run('k!addword motinterdit');
    assert.equal(denied.handled, true);
    assert.equal(denied.sent.length, 1);
    assert.match(denied.sent[0].content, /permission|Permission/);
    assert.equal(denied.sent[0].flags, undefined);
});

test('réponses privées : !listwords part en message privé avec un accusé dans le salon', async () => {
    const { sent, dms } = await run('k!listwords', { permissions: ['ManageMessages'] });
    assert.equal(dms.length, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, 'Réponse envoyée en message privé.');
});

test('réponses privées : MP fermés, le contenu n\'est jamais publié dans le salon', async () => {
    const fake = fakeMessage('k!listwords', { permissions: ['ManageMessages'] });
    fake.message.author.send = async () => { throw new Error('Cannot send messages to this user'); };
    await handlePrefixCommand(fake.message, fake.member);
    assert.equal(fake.sent.length, 1);
    assert.match(fake.sent[0].content, /message privé/);
    assert.equal(fake.sent[0].embeds, undefined);
});

test('adaptateur : l\'indicateur éphémère est retiré, les autres drapeaux sont conservés', async () => {
    const fake = fakeMessage('k!x');
    const interaction = new PrefixInteraction({ message: fake.message, member: fake.member, commandName: 'x', subcommand: null, options: new PrefixOptions(null, new Map()) });
    await interaction.reply({ content: 'a', flags: MessageFlags.Ephemeral });
    await interaction.reply({ content: 'b', flags: MessageFlags.Ephemeral | MessageFlags.SuppressEmbeds });
    assert.equal(fake.sent[0].flags, undefined);
    assert.equal(fake.sent[1].flags, MessageFlags.SuppressEmbeds);
    assert.equal(interaction.replied, true);
});

test('adaptateur : deferReply puis editReply envoie une fois, puis modifie le même message', async () => {
    const fake = fakeMessage('k!x');
    const interaction = new PrefixInteraction({ message: fake.message, member: fake.member, commandName: 'x', subcommand: null, options: new PrefixOptions(null, new Map()) });
    await interaction.deferReply();
    assert.equal(fake.sent.length, 0);
    await interaction.editReply('premier');
    await interaction.editReply('second');
    assert.equal(fake.sent.length, 1);
    assert.equal(fake.sent[0].content, 'second');
    await interaction.followUp('suite');
    assert.equal(fake.sent.length, 2);
});
