'use strict';

// Manuel (!help) généré à partir du registre : chaque commande, chaque sous-commande et chaque argument
// y figurent automatiquement, avec la syntaxe, les permissions requises et les raccourcis.

const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ApplicationCommandOptionType: Type,
} = require('discord.js');
const { BOT_NAME, PREFIX } = require('../config');
const { stripPrefix } = require('../prefix/prefixes');
const { dmCommandList } = require('../prefix/dm');
const { COLORS } = require('../utils/embeds');
const { legalUrl } = require('../utils/legalLinks');
const { commandDefinitions } = require('../commands/registry');
const { META, CATEGORIES, resolveAccess, describeAccess } = require('../commands/meta');
const { formatUsage } = require('../prefix/usage');
const { lookupCommand, getShortcut, shortcuts } = require('../prefix/lookup');
const { emojiText, emojiOption } = require('./emojis');

const PAGE_BUDGET = 3300; // caractères d'entrées par page (limite Discord : 4096, en-tête compris)
const ID_PREFIX = 'help';

const SYNTAX_GUIDE = [
    `Toutes les commandes commencent par le préfixe du serveur (affiché en bas du manuel ; \`${PREFIX}\` par défaut, modifiable avec \`${PREFIX}prefixe\`). Exemples : \`${PREFIX}help\`, \`${PREFIX}ban @membre insultes\`, \`${PREFIX}rappel 30 sortir le pain\`. Mentionner le bot (\`@${BOT_NAME} help\`) fonctionne toujours.`,
    '',
    '**Lire la syntaxe**',
    '`<argument>` obligatoire, `[argument]` facultatif, `a|b` un choix parmi plusieurs.',
    '`@membre`, `@role`, `#salon` : une mention (ou un identifiant).',
    '`texte...` : dernier texte de la commande, il prend tout le reste du message (espaces et retours à la ligne compris).',
    '`"texte"` : texte suivi d\'autres arguments, à entourer de guillemets s\'il contient des espaces.',
    '`[nom:valeur]` : option à écrire sous cette forme, à n\'importe quelle place (ex. `duree:30`).',
    '',
    '**Accès**',
    'Chaque commande indique la permission requise. Les commandes marquées « serveur Pro » demandent que la version Pro soit activée sur le serveur.',
    `Le propriétaire du serveur peut autoriser un rôle à utiliser toutes les commandes avec \`${PREFIX}permall\` (retrait : \`${PREFIX}unpermall\`).`,
    'Les réponses sensibles (liste des mots interdits, historique d\'un membre, configuration...) sont envoyées en message privé.',
    '',
    '**En message privé au bot**',
    `Seules les commandes qui n'ont pas besoin d'un serveur y répondent : ${dmCommandList()}. Les autres agissent sur un serveur : écris-les dans un salon.`,
].join('\n');

// Commande feuille = commande sans sous-commande, ou une de ses sous-commandes.
function leavesOf(definition) {
    const subcommands = (definition.options || []).filter((option) => option.type === Type.Subcommand);
    if (subcommands.length === 0) return [{ subcommand: null, description: definition.description, options: definition.options || [] }];
    return subcommands.map((sub) => ({ subcommand: sub.name, description: sub.description, options: sub.options || [] }));
}

function describeArgument(option) {
    const notes = [];
    if (!option.required) notes.push('facultatif');
    if (option.namedOnly) notes.push(`à écrire ${option.name}:valeur`);
    const suffix = notes.length ? ` *(${notes.join(', ')})*` : '';
    return `\`${option.name}\` ${option.description}${suffix}`;
}

function buildEntry(definition, leaf) {
    const access = resolveAccess(definition.name, leaf.subcommand);
    const lines = [`**\`${formatUsage(definition, leaf.subcommand)}\`**`, leaf.description];

    const details = [`Accès : ${describeAccess(access)}`];
    const shortcut = leaf.subcommand && getShortcut(leaf.subcommand);
    if (shortcut) details.push(`Raccourci : \`${PREFIX}${shortcut}\``);
    if (access.private) details.push('Réponse envoyée en message privé');
    lines.push(`> ${details.join(' - ')}`);

    const args = leaf.options.filter((option) => option.type !== Type.Subcommand);
    if (args.length) lines.push(`> Arguments : ${args.map(describeArgument).join(' ; ')}`);
    return lines.join('\n');
}

// Regroupe des entrées dans des pages de taille raisonnable.
function chunkEntries(entries) {
    const pages = [];
    let current = '';
    for (const entry of entries) {
        if (current && current.length + entry.length + 2 > PAGE_BUDGET) {
            pages.push(current);
            current = '';
        }
        current += (current ? '\n\n' : '') + entry;
    }
    if (current) pages.push(current);
    return pages;
}

function categoryDefinitions(categoryId) {
    return commandDefinitions.filter((definition) => META[definition.name]?.category === categoryId);
}

function countCommands(categoryId) {
    return categoryDefinitions(categoryId).reduce((total, definition) => total + leavesOf(definition).length, 0);
}

const totalCommands = () => CATEGORIES.reduce((total, category) => total + countCommands(category.id), 0);
const padCount = (count) => String(count).padStart(2, '0');
const withEmoji = (name, text) => `${emojiText(name)} ${text}`.trim();

function shortcutsText() {
    const quick = [...shortcuts.keys()].map((name) => `\`${PREFIX}${name}\``).join(' ');
    return `**Raccourcis de modération**\n${quick}\nExemple : \`${PREFIX}ban @membre\` équivaut à \`${PREFIX}moderation ban @membre\`.`;
}

let cachedPages = null;

// Page 0 : accueil. Page 1 : guide de syntaxe. Ensuite : les pages de chaque catégorie, dans l'ordre du manuel.
function getPages() {
    if (cachedPages) return cachedPages;
    const pages = [
        { id: 'home', title: 'Accueil' },
        { id: 'syntax', title: 'Guide de syntaxe', description: `${SYNTAX_GUIDE}\n\n${shortcutsText()}` },
    ];
    for (const category of CATEGORIES) {
        const entries = categoryDefinitions(category.id).flatMap((definition) => leavesOf(definition).map((leaf) => buildEntry(definition, leaf)));
        const chunks = chunkEntries(entries);
        chunks.forEach((description, index) => {
            const suffix = chunks.length > 1 ? ` (${index + 1}/${chunks.length})` : '';
            pages.push({ id: category.id, title: `${category.title}${suffix}`, description, category });
        });
    }
    cachedPages = pages;
    return pages;
}

function firstPageOf(pageId) {
    const index = getPages().findIndex((page) => page.id === pageId);
    return Math.max(0, index);
}

function buildComponents(pageIndex, userId) {
    const pages = getPages();
    const current = pages[pageIndex];

    const menu = new StringSelectMenuBuilder()
        .setCustomId(`${ID_PREFIX}:${userId}:menu`)
        .setPlaceholder('Accueil')
        .addOptions(
            { label: 'Accueil', value: 'home', default: current.id === 'home' },
            { label: 'Guide de syntaxe', value: 'syntax', description: 'Comment écrire une commande', default: current.id === 'syntax' },
            ...CATEGORIES.map((category) => ({
                label: category.title,
                value: category.id,
                description: `${countCommands(category.id)} commandes`,
                emoji: emojiOption(category.emoji),
                default: current.id === category.id,
            }))
        );
    const rows = [new ActionRowBuilder().addComponents(menu)];

    if (pageIndex > 0) {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`${ID_PREFIX}:${userId}:page:${pageIndex - 1}`).setLabel('Précédent').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`${ID_PREFIX}:${userId}:page:0`).setLabel('Accueil').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`${ID_PREFIX}:${userId}:page:${pageIndex + 1}`).setLabel('Suivant').setStyle(ButtonStyle.Primary).setDisabled(pageIndex >= pages.length - 1)
        ));
    }
    return rows;
}

// Page d'accueil : une ligne par catégorie avec le nombre de commandes.
function buildHomeEmbed() {
    const lines = CATEGORIES.map((category) => withEmoji(category.emoji, `\`${padCount(countCommands(category.id))}\` **${category.title}**`));
    return new EmbedBuilder()
        .setTitle(`Help \u00B7 ${BOT_NAME}`)
        .setDescription([
            `Bienvenue dans le système d'aide de **${BOT_NAME}** !`,
            '',
            'Sélectionne une catégorie ci-dessous pour découvrir toutes les commandes du bot.',
            `-# Aperçu uniquement \u00B7 Toutes les commandes : \`${totalCommands()}\``,
            '',
            ...lines,
            '',
            `Tes données personnelles : \`${PREFIX}donnees voir\`.${legalUrl('confidentialite') ? ` [Confidentialité](${legalUrl('confidentialite')}) - [Conditions](${legalUrl('cgu')})` : ''}`,
            `Syntaxe, raccourcis et permissions : choisis **Guide de syntaxe** dans le menu. Détail d'une commande : \`${PREFIX}help <commande>\`.`,
        ].join('\n'))
        .setColor(COLORS.primary);
}

// Message du manuel pour une page donnée (0 = accueil). `client` sert à afficher l'avatar du bot.
function buildHelpMessage(pageIndex, userId, client = null, prefix = PREFIX, { dm = false } = {}) {
    const pages = getPages();
    const index = Math.min(Math.max(pageIndex, 0), pages.length - 1);
    const page = pages[index];

    let embed;
    if (page.id === 'home') {
        embed = buildHomeEmbed();
    } else {
        const header = page.category
            ? `${withEmoji(page.category.emoji, `**${page.category.title}**`)} \u00B7 ${countCommands(page.category.id)} commandes\n\n`
            : '';
        embed = new EmbedBuilder()
            .setTitle(`Help \u00B7 ${BOT_NAME} \u00B7 ${page.title}`)
            .setDescription(`${header}${page.description}`)
            .setColor(COLORS.primary);
    }

    const avatar = client?.user?.displayAvatarURL();
    if (avatar) embed.setThumbnail(avatar);
    embed.setFooter({ text: `${BOT_NAME} \u00B7 Préfixe actuel : ${prefix}`, iconURL: avatar || undefined });
    const note = dm ? `En message privé, seules ces commandes marchent : ${dmCommandList(prefix)}. Les autres demandent un serveur.` : undefined;
    return { ...(note ? { content: note } : {}), embeds: [embed], components: buildComponents(index, userId) };
}

// Détail d'une commande (ou d'un raccourci) : un ou plusieurs embeds. Retourne null si elle n'existe pas.
function buildCommandHelp(rawName, prefix = PREFIX) {
    const target = lookupCommand(stripPrefix(String(rawName), prefix));
    if (!target) return null;

    const { definition } = target;
    const leaves = leavesOf(definition).filter((leaf) => !target.subcommand || leaf.subcommand === target.subcommand);
    const chunks = chunkEntries(leaves.map((leaf) => buildEntry(definition, leaf)));
    const title = target.shortcut ? `${PREFIX}${target.subcommand}` : `${PREFIX}${definition.name}`;

    return chunks.map((description, index) => new EmbedBuilder()
        .setTitle(`Aide : ${title}${chunks.length > 1 ? ` (${index + 1}/${chunks.length})` : ''}`)
        .setDescription(description)
        .setColor(COLORS.primary));
}

// Commandes dont le nom ressemble à la saisie (pour aider après une faute de frappe).
function suggestCommands(rawName) {
    const wanted = String(rawName).toLowerCase();
    const names = [...commandDefinitions.map((definition) => definition.name), ...shortcuts.keys()];
    return names.filter((name) => name.includes(wanted) || wanted.includes(name)).slice(0, 5);
}

module.exports = {
    ID_PREFIX, SYNTAX_GUIDE, getPages, firstPageOf, buildHelpMessage, buildCommandHelp, suggestCommands,
    buildEntry, leavesOf, countCommands, totalCommands,
};
