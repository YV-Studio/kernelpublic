'use strict';

// Menu et boutons du manuel (!help). Le message se reconstruit à chaque clic : aucun état à conserver.

const { PREFIX } = require('../config');
const { getPrefix } = require('../prefix/prefixes');
const { ID_PREFIX, firstPageOf, buildHelpMessage } = require('../services/help');
const { ensureEmojis } = require('../services/emojis');
const { replyEphemeral } = require('../utils/replies');

async function handle(interaction) {
    const parts = (interaction.customId || '').split(':');
    if (parts[0] !== ID_PREFIX || parts.length < 3) return false;

    const [, ownerId, action, value] = parts;
    if (ownerId !== interaction.user.id) {
        await replyEphemeral(interaction, `Ce manuel a été ouvert par quelqu'un d'autre. Tape \`${PREFIX}help\` pour avoir le tien.`);
        return true;
    }

    let pageIndex = 0;
    if (action === 'page' && interaction.isButton()) pageIndex = Number(value);
    else if (action === 'menu' && interaction.isStringSelectMenu()) pageIndex = firstPageOf(interaction.values[0]);
    else return false;

    await ensureEmojis(interaction.client);
    await interaction.update(buildHelpMessage(Number.isFinite(pageIndex) ? pageIndex : 0, ownerId, interaction.client, getPrefix(interaction.guildId), { dm: !interaction.guild }));
    return true;
}

module.exports = { handle };
