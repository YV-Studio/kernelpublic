'use strict';

// Commandes utilisables en message privé au bot (META.dm). Les autres demandent un serveur : elles agissent sur un serveur
// (rôles, salons, sanctions, réglages...) et le bot ne sait pas lequel en message privé.

const { PREFIX } = require('../config');
const { META } = require('../commands/meta');

const DM_COMMANDS = new Set(Object.entries(META).filter(([, meta]) => meta.dm).map(([name]) => name));

const dmCommandList = (prefix = PREFIX) => [...DM_COMMANDS].map((name) => `\`${prefix}${name}\``).join(', ');

module.exports = { DM_COMMANDS, dmCommandList };
