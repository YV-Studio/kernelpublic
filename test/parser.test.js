'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers');
const { parseInvocation, tokenize, UsageError } = require('../src/prefix/parser');
const { definitions, shortcuts, lookupCommand } = require('../src/prefix/lookup');
const { formatUsage } = require('../src/prefix/usage');
const { USER_ID, ROLE_ID, CHANNEL_ID } = require('./helpers');

const parse = (name, tail, extra) => parseInvocation(definitions.get(name), tail, extra);

test('tokenize : guillemets droits, courbes et option nom:"valeur"', () => {
    assert.deepEqual(tokenize('a "b c" d').map((t) => t.value), ['a', 'b c', 'd']);
    assert.deepEqual(tokenize('\u201Cb c\u201D d').map((t) => t.value), ['b c', 'd']);
    assert.deepEqual(tokenize('duree:"1 h" x').map((t) => t.value), ['duree:1 h', 'x']);
    assert.deepEqual(tokenize('un " guillemet orphelin').map((t) => t.value), ['un', '"', 'guillemet', 'orphelin']);
});

test('moderation ban : membre puis raison (tout le reste du message)', () => {
    const result = parse('moderation', `ban <@${USER_ID}> spam   abusif\net récidive`);
    assert.equal(result.subcommand, 'ban');
    assert.deepEqual(result.values.get('membre'), { id: USER_ID });
    assert.equal(result.values.get('raison'), 'spam   abusif\net récidive');
});

test('raccourcis : !ban se comporte comme !moderation ban', () => {
    const target = lookupCommand('BAN');
    assert.equal(target.definition.name, 'moderation');
    const result = parseInvocation(target.definition, `${USER_ID} bye`, { forcedSubcommand: target.subcommand });
    assert.equal(result.subcommand, 'ban');
    assert.equal(result.values.get('raison'), 'bye');
});

test('une option facultative qui ne correspond pas est ignorée (clear)', () => {
    assert.equal(parse('moderation', 'clear 20').values.get('nombre'), 20);
    const onlyUser = parse('moderation', `clear <@${USER_ID}>`).values;
    assert.equal(onlyUser.has('nombre'), false);
    assert.deepEqual(onlyUser.get('membre'), { id: USER_ID });
    const both = parse('moderation', `clear 20 <@${USER_ID}>`).values;
    assert.equal(both.get('nombre'), 20);
    assert.deepEqual(both.get('membre'), { id: USER_ID });
});

test('bornes numériques : clear 500 est refusé', () => {
    assert.throws(() => parse('moderation', 'clear 500'), (error) => error instanceof UsageError && /inférieur ou égal/.test(error.message));
});

test('giveaway start : durée, salon facultatif, lot libre, gagnants nommé', () => {
    const plain = parse('giveaway', 'start 1h Nitro Classic gagnants:2').values;
    assert.equal(plain.get('duree'), '1h');
    assert.equal(plain.get('lot'), 'Nitro Classic');
    assert.equal(plain.get('gagnants'), 2);
    assert.equal(plain.has('salon'), false);

    const withChannel = parse('giveaway', `start 30m <#${CHANNEL_ID}> 3 mois de Nitro`).values;
    assert.deepEqual(withChannel.get('salon'), { id: CHANNEL_ID });
    assert.equal(withChannel.get('lot'), '3 mois de Nitro');
    assert.equal(withChannel.has('gagnants'), false);
});

test('sondage creer : question entre guillemets, choix libres, durée nommée', () => {
    const values = parse('sondage', 'creer "Quelle pizza ?" Margherita, Reine, 4 fromages duree:60').values;
    assert.equal(values.get('question'), 'Quelle pizza ?');
    assert.equal(values.get('options'), 'Margherita, Reine, 4 fromages');
    assert.equal(values.get('duree'), 60);
});

test('setup-role : titre entre guillemets, description libre, emoji nommé', () => {
    const values = parse('setup-role', `<#${CHANNEL_ID}> <@&${ROLE_ID}> "Rôle gaming" Pour les joueurs du serveur emoji:G`).values;
    assert.deepEqual(values.get('role'), { id: ROLE_ID });
    assert.equal(values.get('titre'), 'Rôle gaming');
    assert.equal(values.get('description'), 'Pour les joueurs du serveur');
    assert.equal(values.get('emoji'), 'G');
});

test('partenariat : la mention de rôle va à "mention", le reste est le message', () => {
    const values = parse('partenariat', `<@&${ROLE_ID}> Bienvenue à nos nouveaux partenaires !`).values;
    assert.equal(values.has('avec'), false);
    assert.deepEqual(values.get('mention'), { id: ROLE_ID });
    assert.equal(values.get('message'), 'Bienvenue à nos nouveaux partenaires !');
});

test('pièce jointe : config importer exige un fichier', () => {
    assert.throws(() => parse('config', 'importer'), /fichier joint/);
    const file = { name: 'config.json', url: 'https://example.test/config.json' };
    assert.equal(parse('config', 'importer', { attachments: [file] }).values.get('fichier'), file);
});

test('choix : valeur acceptée sans casse, refusée sinon avec la liste', () => {
    assert.equal(parse('alert', `TWITCH <#${CHANNEL_ID}> none https://twitch.tv/x Un live`).values.get('plateforme'), 'twitch');
    assert.throws(() => parse('alert', `mixer <#${CHANNEL_ID}> none https://x Titre`), /Choix possibles/);
});

test('erreurs : sous-commande, argument manquant, argument en trop', () => {
    assert.throws(() => parse('moderation', ''), /Il manque la sous-commande/);
    assert.throws(() => parse('moderation', 'bannir'), /Sous-commande inconnue/);
    assert.throws(() => parse('moderation', 'ban'), /Il manque l'argument `membre`/);
    assert.throws(() => parse('moderation', 'unban 123456789012345678 trop'), /inattendu/);
    assert.throws(() => parse('rappel', 'abc faire quelque chose'), /Valeur invalide pour `minutes`/);
});

test('erreur : la sous-commande fautive est mémorisée pour afficher la bonne syntaxe', () => {
    try {
        parse('moderation', 'ban');
        assert.fail('aurait dû échouer');
    } catch (error) {
        assert.equal(error.subcommand, 'ban');
        assert.equal(formatUsage(definitions.get('moderation'), error.subcommand), 'k!ban <@membre> [raison...]');
    }
});

test('longueur maximale : une option trop longue est refusée', () => {
    assert.throws(() => parse('rappel', `5 ${'x'.repeat(600)}`), /trop long/);
});

test('noms courts : toute sous-commande au nom unique s\'écrit seule, les noms partagés non', () => {
    assert.equal(shortcuts.size, 53);
    for (const [name, definition] of shortcuts) assert.deepEqual(lookupCommand(name), { definition, subcommand: name, shortcut: true });
    assert.equal(lookupCommand('fermer').definition.name, 'ticket');
    for (const shared of ['voir', 'activer', 'ajouter']) assert.equal(lookupCommand(shared), null);
    assert.equal(lookupCommand('vocal').shortcut, false);
    assert.equal(formatUsage(definitions.get('ticket'), 'fermer').split(' ')[0], 'k!fermer');
    assert.match(formatUsage(definitions.get('ticket'), 'ajouter'), /^k!ticket ajouter/);
});
