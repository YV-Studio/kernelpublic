'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.YOUTUBE_API_KEY = 'cle-de-test';
process.env.TWITCH_CLIENT_ID = 'id-test';
process.env.TWITCH_CLIENT_SECRET = 'secret-test';
const youtube = require('../src/interactions/youtubeDashboard');
const twitch = require('../src/interactions/twitchDashboard');

// Limites de Discord pour un formulaire : titre 45, libellé d'un champ 45, exemple 100, bouton 80. Un libellé trop long fait planter
// la création du formulaire ("Invalid string length") : c'est ce qui cassait le bouton « Chaîne YouTube » (libellé de 49 caractères).
function fakeInteraction(customId, extra = {}) {
    const out = { modal: null, replies: [], followUps: [], edited: 0 };
    const interaction = {
        customId, user: { id: '1' }, memberPermissions: { has: () => true }, member: { permissions: { has: () => true } },
        guild: { id: 'g', channels: { cache: new Map() } },
        reply: async (payload) => { out.replies.push(payload); },
        showModal: async (modal) => { out.modal = modal.toJSON(); },
        update: async () => {}, deferUpdate: async () => {},
        followUp: async (payload) => { out.followUps.push(payload.content); },
        editReply: async () => { out.edited++; },
        ...extra,
    };
    return { interaction, out };
}

for (const [name, dashboard, prefix] of [['YouTube', youtube, 'youtube'], ['Twitch', twitch, 'twitch']]) {
    test(`${name} : les boutons ouvrent leur formulaire, dans les limites de Discord`, async () => {
        for (const channelName of [undefined, 'Ma chaîne', 'x'.repeat(150)]) {
            const config = { isPro: true, youtubeChannelName: channelName, twitchUsername: channelName ? channelName.slice(0, 25) : null };
            for (const button of ['set_subject', 'set_message']) {
                const { interaction, out } = fakeInteraction(`${prefix}_${button}`);
                assert.equal(await dashboard.handle(interaction, config, () => {}), true);
                assert.equal(out.replies.length, 0, `${name} ${button} : une erreur a été renvoyée`);
                assert.ok(out.modal, `${name} ${button} : aucun formulaire ouvert`);
                assert.equal([...out.modal.title].length <= 45, true, `titre : ${out.modal.title}`);
                for (const row of out.modal.components) {
                    for (const input of row.components) {
                        assert.equal([...input.label].length <= 45, true, `libellé de ${input.custom_id} : ${[...input.label].length} caractères (45 au maximum)`);
                        if (input.placeholder !== undefined) assert.equal([...input.placeholder].length >= 1 && [...input.placeholder].length <= 100, true, `exemple de ${input.custom_id}`);
                        if (input.value !== undefined && input.max_length) assert.equal([...input.value].length <= input.max_length, true, `valeur de ${input.custom_id}`);
                    }
                }
            }
        }
    });

    test(`${name} : l'écran de configuration se construit (libellés des boutons et menus dans les limites)`, () => {
        const guild = { channels: { cache: new Map() } };
        const message = (dashboard.buildYoutubeDashboard || dashboard.buildTwitchDashboard)(guild, { isPro: true });
        for (const row of message.components) {
            for (const component of row.toJSON().components) {
                if (component.label) assert.equal([...component.label].length <= 80, true, component.label);
                if (component.placeholder) assert.equal([...component.placeholder].length <= 150, true, component.placeholder);
            }
        }
    });
}

test('YouTube : ajouter une chaîne depuis le formulaire (pseudo, lien ou identifiant) l\'enregistre ; chaîne inconnue = message clair', async () => {
    let answer;
    globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => answer });
    const config = { isPro: true, youtubeChannelId: null };
    const submit = (value) => fakeInteraction('youtube_modal_subject', { fields: { getTextInputValue: () => value } });

    answer = { items: [{ id: `UC${'a'.repeat(22)}`, snippet: { title: 'Ma Chaîne' } }] };
    const ok = submit('@MaChaine');
    assert.equal(await youtube.handle(ok.interaction, config, () => {}), true);
    assert.deepEqual([config.youtubeChannelId, config.youtubeChannelName], [`UC${'a'.repeat(22)}`, 'Ma Chaîne']);
    assert.match(ok.out.followUps[0], /Chaîne YouTube liée : \*\*Ma Chaîne\*\*/);

    answer = { items: [] };
    const missing = submit('https://www.youtube.com/@inconnue');
    await youtube.handle(missing.interaction, config, () => {});
    assert.match(missing.out.followUps[0], /Chaîne YouTube introuvable/);
    assert.equal(config.youtubeChannelName, 'Ma Chaîne'); // l'ancienne chaîne est gardée

    answer = { error: { message: 'API key not valid' } };
    const bad = submit('@x');
    await youtube.handle(bad.interaction, config, () => {});
    assert.match(bad.out.followUps[0], /Erreur de l'API YouTube : API key not valid/);
});
