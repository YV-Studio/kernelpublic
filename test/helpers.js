'use strict';

const { Collection } = require('discord.js');

const fs = require('fs');
const os = require('os');
const path = require('path');

// Les modules de stockage créent leurs dossiers au chargement : on les dirige vers un dossier temporaire.
process.env.DATA_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-test-'));

const USER_ID = '111111111111111111';
const ROLE_ID = '222222222222222222';
const CHANNEL_ID = '333333333333333333';

// Faux message Discord : enregistre ce que le bot envoie.
const GUILD_OWNER_ID = '777777777777777777';
const BOT_ID = '555555555555555555';

function fakeMessage(content, {
    permissions = [], attachments = [], authorId = USER_ID, ownerId = GUILD_OWNER_ID, roleIds = [], roles = [], channel: channelExtras = {}, dm = false, client: clientExtras = {},
} = {}) {
    const sent = [];
    const dms = [];
    const author = { id: authorId, bot: false, username: 'testeur', tag: 'testeur#0', createdAt: new Date('2020-01-01'), displayAvatarURL: () => 'https://example.test/a.png', send: async (payload) => { dms.push(payload); return { edit: async () => {} }; } };
    const member = { id: authorId, permissions: { has: (permission) => permissions.includes(permission) }, roles: { cache: new Set(roleIds) } };
    const channel = { id: CHANNEL_ID, sendTyping: async () => {}, ...channelExtras };
    const message = {
        id: '999999999999999999',
        content,
        author,
        member: dm ? null : member,
        guild: dm ? null : { id: 'g1', ownerId, members: { fetch: async () => member }, roles: { cache: new Collection(roles.map((role) => [role.id, role])), everyone: { id: 'g1' }, fetch: async () => null }, channels: { cache: new Collection(), fetch: async () => null } },
        guildId: dm ? null : 'g1',
        channel,
        channelId: CHANNEL_ID,
        attachments: new Map(attachments.map((file, index) => [String(index), file])),
        client: { user: { id: BOT_ID, displayAvatarURL: () => 'https://example.test/avatar.png' }, users: { fetch: async (id) => ({ id, tag: `membre${id}`, username: `membre${id}`, createdAt: new Date('2020-01-01'), bot: false, displayAvatarURL: () => 'https://example.test/u.png' }) }, guilds: { cache: new Collection() }, ...clientExtras },
        reply: async (payload) => {
            const reply = { ...payload, edit: async (next) => { Object.assign(reply, next); return reply; }, delete: async () => {} };
            sent.push(reply);
            return reply;
        },
        delete: async () => {},
    };
    return { message, member: dm ? null : member, sent, dms };
}

module.exports = { fakeMessage, USER_ID, ROLE_ID, CHANNEL_ID, GUILD_OWNER_ID, BOT_ID };
