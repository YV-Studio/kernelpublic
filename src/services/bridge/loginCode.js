'use strict';

const crypto = require('crypto');

// Code de connexion au tableau de bord web : 8 caractères sans I, O, 0, 1 (faciles à lire). 32^8 = 1 000 milliards de possibilités.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LENGTH = 8;

function generateCode() {
    let code = '';
    for (let index = 0; index < LENGTH; index++) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
    return code;
}

// Le site ne reçoit que l'empreinte : il ne connaît jamais le code en clair.
const hashCode = (code) => crypto.createHash('sha256').update(code).digest('hex');
const formatCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

module.exports = { generateCode, hashCode, formatCode, ALPHABET, LENGTH };
