'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { ChannelType, Events, GatewayDispatchEvents } = require('discord.js');
const { BOT_ID, USER_ID, CHANNEL_ID } = require('./helpers');
const client = require('../src/client');
const { setBridge } = require('../src/services/bridge');
require('../src/events/messageCreate');

test('premier k!dashboard en MP : un seul code, même si le canal est inconnu et son type absent', async (t) => {
    const author = { id: USER_ID, username: 'testeur', discriminator: '0', avatar: null };
    const bot = { ...author, id: BOT_ID, username: 'Kernel', bot: true };
    const data = { channel_id: CHANNEL_ID, id: '800000000000000001', type: 0, author, content: 'k!dashboard', attachments: [], mentions: [] };
    const packet = { t: GatewayDispatchEvents.MessageCreate, d: data };
    client.user = client.users._add(bot);
    t.after(() => { client.channels.cache.delete(CHANNEL_ID); setBridge(null); });
    let issued = 0;
    setBridge({ prepareLogin: async () => {
        issued++;
        return { code: 'ABCD-EFGH', link: 'https://site.test/#code=ABCDEFGH', guilds: [] };
    } });
    const get = t.mock.method(client.rest, 'get', async (path) => {
        assert.equal(path, `/channels/${CHANNEL_ID}`);
        return { id: CHANNEL_ID, type: ChannelType.DM, recipients: [author], last_message_id: data.id };
    });
    const post = t.mock.method(client.rest, 'post', async () => ({
        ...data, author: bot, id: '800000000000000002', content: '',
    }));

    // Ordre réel du client : événement brut, puis décodage du paquet par discord.js.
    client.emit(Events.Raw, packet, 0);
    client.actions.MessageCreate.handle(data);
    await nextTurn();
    client.emit(Events.Raw, packet, 0);
    client.actions.MessageCreate.handle(data);
    await nextTurn();
    assert.equal(get.mock.callCount(), 1);
    assert.equal(issued, 1);
    assert.equal(post.mock.callCount(), 1);
    const [route, { body }] = post.mock.calls[0].arguments;
    assert.equal(route, `/channels/${CHANNEL_ID}/messages`);
    assert.match(body.embeds[0].description, /ABCD-EFGH/);
});

test('MP partiel dont la récupération échoue : ignoré sans erreur', async (t) => {
    const errors = [];
    const onRejection = (error) => errors.push(error);
    process.on('unhandledRejection', onRejection);
    t.after(() => process.off('unhandledRejection', onRejection));
    let fetched = 0;
    client.emit(Events.MessageCreate, {
        partial: true, guildId: null,
        fetch: async () => { fetched++; throw Object.assign(new Error('Missing Access'), { code: 50001 }); },
    });
    await nextTurn();
    await nextTurn();
    assert.equal(fetched, 1);
    assert.deepEqual(errors, []);
});
