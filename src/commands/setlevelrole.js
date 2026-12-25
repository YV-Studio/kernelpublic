'use strict';

const { EmbedBuilder } = require('discord.js');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro, actorCanAssignRole } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'setlevelrole',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const level = interaction.options.getInteger('niveau');
        const role = interaction.options.getRole('role');

        if (!role) {
            delete config.levelRoles[level];
            saveGuildConfig(interaction.guild.id);
            return replyEphemeral(interaction, `Récompense de rôle retirée pour le niveau ${level}.`);
        }
        if (!actorCanAssignRole(interaction, role) || !role.editable) {
            return replyEphemeral(interaction, 'Ce rôle ne peut pas être utilisé comme récompense (rôle géré par une intégration, ou placé au-dessus de toi ou de moi dans la hiérarchie).');
        }

        config.levelRoles[level] = role.id;
        saveGuildConfig(interaction.guild.id);
        const off = config.levelsEnabled ? '' : '\n\n**Attention :** les niveaux sont désactivés sur ce serveur (`k!levels activer`), la récompense ne sera donnée qu\'après leur réactivation.';
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Récompense de niveau configurée')
                .setDescription(`Les membres qui atteignent le **niveau ${level}** en discutant recevront automatiquement le rôle ${role}.${off}`)
                .setColor('#F1C40F')],
            flags: EPHEMERAL,
        });
    },
};
