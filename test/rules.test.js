'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMessage, GUILD_OWNER_ID, ROLE_ID } = require('./helpers');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { handle } = require('../src/interactions/rules');
const { buildRulesMessage } = require('../src/services/rules');

let counter = 0;
const run = async (content, options = {}) => {
    const fake = fakeMessage(content, { authorId: `6${String(++counter).padStart(17, '0')}`, ...options });
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const ADMIN = { permissions: ['Administrator'] };
const STAFF_ROLE = { id: ROLE_ID, name: 'Membre', managed: false, editable: true, position: 1 };

// Fausse interaction de bouton ou de formulaire.
function interaction({ customId, kind = 'button', permissions = [], roleIds = [], roles = [STAFF_ROLE], fields = {}, guild = {} }) {
    const calls = [];
    const added = [];
    return {
        calls, added,
        customId,
        isButton: () => kind === 'button',
        isModalSubmit: () => kind === 'modal',
        guild: { id: 'g1', roles: { cache: new Map(roles.map((role) => [role.id, role])) }, channels: { cache: new Map() }, ...guild },
        member: {
            permissions: { has: (permission) => permissions.includes(permission) },
            roles: { cache: new Set(roleIds), add: async (role) => { added.push(role.id); } },
        },
        user: { id: 'u1' },
        fields: { getTextInputValue: (id) => fields[id] ?? '' },
        reply: async (payload) => calls.push(['reply', payload]),
        showModal: async (modal) => calls.push(['modal', modal]),
    };
}
const replyText = (fake) => fake.calls.find(([name]) => name === 'reply')[1].content;

test('modèle du règlement : embed avec phrase en petit et bouton vert, modifiable', () => {
    const message = buildRulesMessage({ title: 'Règlement', text: 'Règle 1\nRègle 2', confirmation: 'Clique pour accepter.', buttonLabel: 'Accepter le règlement' });
    const embed = message.embeds[0].toJSON();
    assert.equal(embed.title, 'Règlement');
    assert.equal(embed.description, 'Règle 1\nRègle 2\n\n-# Clique pour accepter.');
    const button = message.components[0].toJSON().components[0];
    assert.equal(button.custom_id, 'rules_accept');
    assert.equal(button.label, 'Accepter le règlement');
    assert.equal(button.style, 3); // vert (Success)

    const without = buildRulesMessage({ title: 'T', text: 'Texte', confirmation: '', buttonLabel: 'OK' });
    assert.equal(without.embeds[0].toJSON().description, 'Texte');
});

test('k!reglement publier : réservé aux administrateurs, publie dans le salon et mémorise le message', async () => {
    const sent = [];
    const channel = { send: async (payload) => { sent.push(payload); return { id: '900000000000000001' }; } };

    const denied = await run('k!reglement publier', { channel });
    assert.match(denied.sent[0].content, /Admin requis/);
    assert.equal(sent.length, 0);

    const published = await run('k!reglement publier', { ...ADMIN, channel });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].embeds[0].toJSON().title, 'Règlement');
    assert.equal(sent[0].components[0].toJSON().components[0].custom_id, 'rules_accept');
    assert.match(published.sent[0].content, /Règlement publié/);
    assert.match(published.sent[0].content, /Aucun rôle/);
    const { rules } = getGuildConfig('g1');
    assert.equal(rules.messageId, '900000000000000001');
});

test('k!reglement role : choisir, voir et retirer le rôle donné à l\'acceptation', async () => {
    const options = { ...ADMIN, authorId: GUILD_OWNER_ID, roles: [STAFF_ROLE] };
    assert.match((await run('k!reglement role', options)).sent[0].content, /Aucun rôle/);

    const set = await run(`k!reglement role ${ROLE_ID}`, options);
    assert.match(set.sent[0].content, /rôle \*\*Membre\*\*/);
    assert.equal(getGuildConfig('g1').rules.roleId, ROLE_ID);
    assert.match((await run('k!reglement role', options)).sent[0].content, /\*\*Membre\*\*/);

    // Un rôle que le bot ne peut pas attribuer est refusé.
    const locked = { id: '222222222222222223', name: 'Haut', managed: false, editable: false, position: 9 };
    const refused = await run(`k!reglement role ${locked.id}`, { ...options, roles: [STAFF_ROLE, locked] });
    assert.match(refused.sent[0].content, /mon rôle doit être placé au-dessus/);
    assert.equal(getGuildConfig('g1').rules.roleId, ROLE_ID);

    await run('k!reglement role retirer:oui', options);
    assert.equal(getGuildConfig('g1').rules.roleId, null);
});

test('bouton « Accepter le règlement » : donne le rôle une seule fois', async () => {
    const rules = getGuildConfig('g1').rules;

    rules.roleId = null;
    const noRole = interaction({ customId: 'rules_accept' });
    assert.equal(await handle(noRole), true);
    assert.match(replyText(noRole), /Merci d'avoir accepté/);

    rules.roleId = ROLE_ID;
    const first = interaction({ customId: 'rules_accept' });
    await handle(first);
    assert.deepEqual(first.added, [ROLE_ID]);
    assert.match(replyText(first), /Règlement accepté, bienvenue/);

    const again = interaction({ customId: 'rules_accept', roleIds: [ROLE_ID] });
    await handle(again);
    assert.deepEqual(again.added, []);
    assert.match(replyText(again), /déjà accepté/);

    const missing = interaction({ customId: 'rules_accept', roles: [] });
    await handle(missing);
    assert.match(replyText(missing), /introuvable/);

    const failing = interaction({ customId: 'rules_accept' });
    failing.member.roles.add = async () => { throw new Error('Missing Permissions'); };
    await handle(failing);
    assert.match(replyText(failing), /au-dessus/);
    rules.roleId = null;
});

test('formulaire de modification : réservé aux administrateurs, prérempli, puis le message publié est mis à jour', async () => {
    const rules = getGuildConfig('g1').rules;

    const denied = interaction({ customId: 'rules_edit' });
    await handle(denied);
    assert.equal(denied.calls.some(([name]) => name === 'modal'), false);
    assert.match(replyText(denied), /Admin requis/);

    const opener = interaction({ customId: 'rules_edit', permissions: ['Administrator'] });
    await handle(opener);
    const modal = opener.calls.find(([name]) => name === 'modal')[1].toJSON();
    const inputs = modal.components.map((row) => row.components[0]);
    assert.deepEqual(inputs.map((input) => input.custom_id), ['title', 'text', 'confirmation', 'button']);
    assert.equal(inputs[0].value, rules.title);
    assert.equal(inputs[1].value, rules.text);
    assert.equal(inputs[1].style, 2); // paragraphe
    assert.equal(inputs[2].required, false);

    // Envoi du formulaire : refusé sans droit, refusé si vide, sinon enregistré et appliqué au message publié.
    const fields = { title: '  Règles du chill  ', text: 'Sois sympa.\nPas de spam.', confirmation: '', button: 'J\'accepte' };
    const intruder = interaction({ customId: 'rules_modal', kind: 'modal', fields });
    await handle(intruder);
    assert.notEqual(rules.title, 'Règles du chill');

    const empty = interaction({ customId: 'rules_modal', kind: 'modal', permissions: ['Administrator'], fields: { ...fields, text: '   ' } });
    await handle(empty);
    assert.match(replyText(empty), /ne peuvent pas être vides/);
    assert.notEqual(rules.title, 'Règles du chill');

    const edits = [];
    rules.channelId = '300000000000000001';
    rules.messageId = '900000000000000002';
    const channels = new Map([[rules.channelId, { messages: { fetch: async () => ({ edit: async (payload) => { edits.push(payload); } }) } }]]);
    const saver = interaction({ customId: 'rules_modal', kind: 'modal', permissions: ['Administrator'], fields, guild: { channels: { cache: channels } } });
    await handle(saver);
    assert.equal(rules.title, 'Règles du chill');
    assert.equal(rules.text, 'Sois sympa.\nPas de spam.');
    assert.equal(rules.confirmation, '');
    assert.equal(rules.buttonLabel, 'J\'accepte');
    assert.equal(edits.length, 1);
    assert.equal(edits[0].embeds[0].toJSON().description, 'Sois sympa.\nPas de spam.');
    assert.equal(edits[0].components[0].toJSON().components[0].label, 'J\'accepte');
    assert.match(replyText(saver), /message publié/);
});

test('k!reglement editer : panneau avec le bouton qui ouvre le formulaire', async () => {
    const fake = await run('k!reglement editer', ADMIN);
    const button = fake.sent[0].components[0].toJSON().components[0];
    assert.equal(button.custom_id, 'rules_edit');
    assert.equal((await run('k!reglement editer')).sent[0].components, undefined);
});
