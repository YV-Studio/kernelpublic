'use strict';

// Code à 3 chiffres affiché avec chaque erreur imprévue : 1xx Discord, 2xx réseau, 3xx disque, 5xx à 9xx bug du bot.
// Pour un bug, le code est 500 + le rang du fichier fautif dans src/ : il dépend de la version du bot.
// Traduire un code : node src/utils/errorCodes.js 101

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..');
const FIRST_BUG = 500;
const UNKNOWN_BUG = 999;

const CAUSES = {
    101: 'il me manque une permission (ou mon rôle est trop bas)',
    102: 'je n\'ai pas accès à ce salon',
    103: 'ce membre n\'accepte pas mes messages privés',
    104: 'Discord refuse le contenu envoyé (texte trop long ou invalide)',
    105: 'ce salon n\'existe plus',
    106: 'ce message n\'existe plus',
    107: 'ce rôle n\'existe plus',
    108: 'ce membre n\'est plus là',
    109: 'le clic a expiré, recommence',
    110: 'ces messages ont plus de 14 jours, Discord refuse de les supprimer en masse',
    111: 'une limite de Discord est atteinte (trop de salons, de rôles...)',
    112: 'trop de demandes à Discord, attends un peu',
    113: 'Discord a refusé l\'action',
    114: 'Discord est en panne, réessaie plus tard',
    201: 'adresse introuvable (réseau de l\'hébergeur)',
    202: 'le service contacté met trop de temps à répondre',
    203: 'la connexion a été coupée',
    204: 'le site du tableau de bord ne répond pas ou refuse la demande',
    301: 'le disque du bot est plein',
    302: 'le bot n\'a pas le droit de lire ou d\'écrire un de ses fichiers',
    303: 'un fichier du bot est introuvable',
};

const DISCORD = {
    50013: 101, 50001: 102, 50007: 103, 50035: 104, 10003: 105, 10008: 106, 10011: 107,
    10007: 108, 10013: 108, 10062: 109, 40060: 109, 50034: 110,
};
const SYSTEM = {
    ENOTFOUND: 201, EAI_AGAIN: 201,
    ETIMEDOUT: 202, UND_ERR_CONNECT_TIMEOUT: 202, UND_ERR_HEADERS_TIMEOUT: 202, UND_ERR_BODY_TIMEOUT: 202,
    ECONNRESET: 203, ECONNREFUSED: 203, EPIPE: 203, UND_ERR_SOCKET: 203,
    ENOSPC: 301, EDQUOT: 301, EACCES: 302, EPERM: 302, EROFS: 302, ENOENT: 303,
};

const sourceFiles = () => fs.readdirSync(SRC, { recursive: true }).map((file) => String(file).replace(/\\/g, '/')).filter((file) => file.endsWith('.js')).sort();

// Premier fichier du bot dans la pile d'appels : c'est là que le bug s'est produit.
function bugCode(error) {
    const stack = String(error?.stack || '').replace(/\\/g, '/');
    const root = `${SRC.replace(/\\/g, '/')}/`;
    const start = stack.indexOf(root);
    if (start === -1) return UNKNOWN_BUG;
    const file = /^[^:]+\.js/.exec(stack.slice(start + root.length))?.[0];
    const rank = sourceFiles().indexOf(file);
    return rank === -1 || FIRST_BUG + rank >= UNKNOWN_BUG ? UNKNOWN_BUG : FIRST_BUG + rank;
}

function errorCode(error) {
    if (error?.name === 'BridgeError') return 204;
    const code = error?.code ?? error?.cause?.code;
    if (DISCORD[code]) return DISCORD[code];
    if (SYSTEM[code]) return SYSTEM[code];
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 202;
    if (code >= 30000 && code < 31000) return 111;
    if (error?.status === 429) return 112;
    if (error?.status >= 500) return 114;
    if (error?.status >= 400) return 113;
    return bugCode(error);
}

// Texte montré aux membres : jamais le message technique, qui peut contenir un chemin ou un identifiant.
function describeError(error) {
    const code = errorCode(error);
    return `Erreur ${code} : ${CAUSES[code] || 'bug du bot'}.`;
}

if (require.main === module) {
    const code = Number(process.argv[2]);
    console.log(CAUSES[code] || (code !== UNKNOWN_BUG && sourceFiles()[code - FIRST_BUG]) || 'Code inconnu ou bug sans fichier : regarde la console du bot.');
}

module.exports = { CAUSES, errorCode, describeError };
