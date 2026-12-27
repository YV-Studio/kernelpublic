'use strict';

const { limits } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted, actorCanAssignRole } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { syncAutoRoles } = require('../services/autoRoles');
const logger = require('../utils/logger');

module.exports = {
    name: 'addautorole',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const role = interaction.options.getRole('role');

        if (!actorCanAssignRole(interaction, role)) return replyEphemeral(interaction, 'Ce rôle ne peut pas être attribué automatiquement (rôle géré par une intégration, ou supérieur au tien).');
        if (!role.editable) return replyEphemeral(interaction, 'Je ne peux pas attribuer ce rôle : mon rôle doit être placé au-dessus.');
        if (config.autoRoleIds.includes(role.id)) return replyEphemeral(interaction, 'Ce rôle est déjà dans la liste des auto-rôles.');
        if (config.autoRoleIds.length >= limits.autoRoles) {
            return replyEphemeral(interaction, `Tu as atteint la limite de **${limits.autoRoles} auto-rôles**. Retire-en un avec \`k!removeautorole\` avant d'en ajouter un nouveau.`);
        }

        config.autoRoleIds.push(role.id);
        saveGuildConfig(interaction.guild.id);
        syncAutoRoles(interaction.guild).catch((error) => logger.warn('autorole', 'Rattrapage interrompu', error));
        return replyEphemeral(interaction, `Le rôle **${role.name}** a été ajouté aux auto-rôles (${config.autoRoleIds.length}/${limits.autoRoles}). Je le donne à **tous les membres**, anciens et nouveaux : sur un grand serveur, cela prend du temps.`);
    },
};
