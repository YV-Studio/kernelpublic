'use strict';

// Vérifications statiques du projet (sans connexion à Discord) :
//   - chaque commande déclarée dans le registre a un gestionnaire, et inversement
//   - la syntaxe des arguments est lisible sans ambiguïté par src/prefix/parser.js
//   - chaque commande est classée dans le manuel (src/commands/meta.js) et apparaît dans !help
//   - aucune ancienne référence aux commandes slash dans les textes
//   - aucun emoji dans le code source
// Usage : npm run check

const fs = require('fs');
const os = require('os');
const path = require('path');
const { ApplicationCommandOptionType: Type } = require('discord.js');

// Les modules de stockage créent leurs dossiers au chargement : on les dirige vers un dossier temporaire.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-check-'));

const ROOT = path.resolve(__dirname, '..');
const problems = [];
const fail = (message) => problems.push(message);

const { commandDefinitions } = require('../src/commands/registry');
const { loadCommands } = require('../src/commands');
const { META, CATEGORIES } = require('../src/commands/meta');
const { isFreeString } = require('../src/prefix/parser');
const { formatUsage } = require('../src/prefix/usage');
const help = require('../src/services/help');
const { PREFIX } = require('../src/config');

// 1. Registre et gestionnaires
const handlers = loadCommands();
const declared = new Set(commandDefinitions.map((command) => command.name));
for (const name of declared) if (!handlers.has(name)) fail(`${PREFIX}${name} : aucun gestionnaire`);
for (const name of handlers.keys()) if (!declared.has(name)) fail(`gestionnaire "${name}" absent du registre`);

// 2. Syntaxe des arguments
function checkLeaf(label, options) {
    const names = new Set();
    for (const option of options) {
        if (!/^[-_a-z0-9]+$/.test(option.name)) fail(`${label} : nom d'option invalide (${option.name})`);
        if (names.has(option.name)) fail(`${label} : option en double (${option.name})`);
        names.add(option.name);
        if (!option.description) fail(`${label} ${option.name} : description absente`);
        if (option.namedOnly && option.required) fail(`${label} ${option.name} : une option namedOnly ne peut pas être obligatoire`);
    }
    // Le dernier texte libre prend tout le reste du message : aucune option obligatoire ne doit le suivre
    // (les textes libres précédents tiennent en un seul mot ou s'écrivent entre guillemets).
    const positional = options.filter((option) => !option.namedOnly);
    const greedy = [...positional].reverse().find((option) => isFreeString(option));
    if (greedy && positional.slice(positional.indexOf(greedy) + 1).some((option) => option.required)) {
        fail(`${label} ${greedy.name} : le dernier texte libre est suivi d'une option obligatoire`);
    }
}
for (const command of commandDefinitions) {
    const subcommands = (command.options || []).filter((option) => option.type === Type.Subcommand);
    if (subcommands.length) subcommands.forEach((sub) => checkLeaf(`${command.name} ${sub.name}`, sub.options || []));
    else checkLeaf(command.name, command.options || []);
}

// 3. Manuel : classement, accès et présence dans les pages
const categoryIds = new Set(CATEGORIES.map((category) => category.id));
for (const name of declared) {
    if (!META[name]) fail(`${name} : absente de src/commands/meta.js`);
    else if (!categoryIds.has(META[name].category)) fail(`${name} : catégorie inconnue (${META[name].category})`);
}
for (const [name, meta] of Object.entries(META)) {
    if (!declared.has(name)) fail(`meta.js décrit "${name}", qui n'existe pas`);
    const definition = commandDefinitions.find((command) => command.name === name);
    for (const sub of Object.keys(meta.subs || {})) {
        if (!(definition?.options || []).some((option) => option.name === sub)) fail(`meta.js : ${name} n'a pas de sous-commande "${sub}"`);
    }
}
const helpText = help.getPages().map((page) => page.description || '').join('\n');
let leafCount = 0;
for (const command of commandDefinitions) {
    for (const leaf of help.leavesOf(command)) {
        leafCount++;
        if (!helpText.includes(`**\`${formatUsage(command, leaf.subcommand)}\`**`)) fail(`${formatUsage(command, leaf.subcommand)} : absente de ${PREFIX}help`);
    }
}
for (const [index, page] of help.getPages().entries()) {
    if ((page.description || '').length > 3900) fail(`page d'aide ${index} trop longue (${page.description.length} caractères)`);
}
if (help.totalCommands() !== leafCount) fail(`le compteur du manuel (${help.totalCommands()}) ne correspond pas au nombre de commandes (${leafCount})`);

// 4. Plus de référence aux commandes slash ("/commande") dans les textes
const NAMES = [...declared].sort((a, b) => b.length - a.length).map((name) => name.replace(/[-]/g, '\\-'));
const SLASH_REFERENCE = new RegExp(`(?<![\\w/.:\\-])/(${NAMES.join('|')})(?![\\w/.\\-])`);

// 5. Aucun emoji dans le code
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u20E3]/u;
function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (['node_modules', '.git', 'guild_data', 'depop_backups', 'emojis'].includes(entry.name)) continue;
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(fullPath);
        else if (/\.(js|json|md|example)$/.test(entry.name) && entry.name !== 'package-lock.json') {
            const isSource = fullPath.startsWith(path.join(ROOT, 'src'));
            fs.readFileSync(fullPath, 'utf8').split('\n').forEach((line, index) => {
                const where = `${path.relative(ROOT, fullPath)}:${index + 1}`;
                if (EMOJI.test(line)) fail(`${where} contient un emoji`);
                if (isSource && SLASH_REFERENCE.test(line)) fail(`${where} cite une commande slash : ${line.trim().slice(0, 80)}`);
            });
        }
    }
}
walk(ROOT);

if (problems.length > 0) {
    console.error(`${problems.length} problème(s) :\n- ${problems.join('\n- ')}`);
    process.exit(1);
}
console.log(`OK : ${declared.size} commandes (${leafCount} avec les sous-commandes), syntaxe et manuel cohérents, aucun emoji.`);
process.exit(0);
