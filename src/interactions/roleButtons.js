'use strict';

const { EPHEMERAL } = require('../utils/replies');

const BUTTON_PREFIX = 'role_';
const MENU_ID = 'rolemenu';

const NOT_ASSIGNABLE = 'Je ne peux pas gérer ce rôle : mon rôle doit être placé au-dessus.';

// Boutons d'auto-attribution (!setup-role) et menu déroulant (!rolemenu).
async function handle(interaction) {
    if (interaction.isButton() && interaction.customId.startsWith(BUTTON_PREFIX)) {
        const roleId = interaction.customId.slice(BUTTON_PREFIX.length);
        const role = interaction.guild.roles.cache.get(roleId);
        if (!role) {
            await interaction.reply({ content: 'Ce rôle n\'existe plus.', flags: EPHEMERAL });
            return true;
        }
        if (!role.editable) {
            await interaction.reply({ content: NOT_ASSIGNABLE, flags: EPHEMERAL });
            return true;
        }

        const hasRole = interaction.member.roles.cache.has(roleId);
        try {
            if (hasRole) await interaction.member.roles.remove(role);
            else await interaction.member.roles.add(role);
        } catch {
            await interaction.reply({ content: NOT_ASSIGNABLE, flags: EPHEMERAL });
            return true;
        }
        await interaction.reply({ content: hasRole ? `Rôle **${role.name}** retiré.` : `Rôle **${role.name}** attribué.`, flags: EPHEMERAL });
        return true;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === MENU_ID) {
        const selected = interaction.values;
        const added = [];
        const removed = [];
        const failed = [];

        for (const { value: roleId } of interaction.component.options) {
            const role = interaction.guild.roles.cache.get(roleId);
            if (!role) continue;
            const hasRole = interaction.member.roles.cache.has(roleId);
            const wanted = selected.includes(roleId);
            if (wanted === hasRole) continue;
            if (!role.editable) {
                failed.push(role.name);
                continue;
            }
            const done = await (wanted ? interaction.member.roles.add(role) : interaction.member.roles.remove(role)).then(() => true, () => false);
            if (!done) failed.push(role.name);
            else (wanted ? added : removed).push(role.name);
        }

        const lines = [];
        if (added.length) lines.push(`Ajouté : **${added.join(', ')}**`);
        if (removed.length) lines.push(`Retiré : **${removed.join(', ')}**`);
        if (failed.length) lines.push(`Impossible de modifier : **${failed.join(', ')}** (hiérarchie des rôles)`);
        await interaction.reply({ content: lines.length ? lines.join('\n') : 'Aucun changement.', flags: EPHEMERAL });
        return true;
    }

    return false;
}

module.exports = { handle };
