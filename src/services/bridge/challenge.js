'use strict';

const crypto = require('crypto');

// Certains hébergements gratuits (InfinityFree) répondent aux programmes par une page "javascript requis" au lieu du contenu :
// la page contient trois nombres hexadécimaux (clé, vecteur, texte chiffré) et fabrique le cookie "__test" avec AES-128-CBC.
// On refait le même calcul ici, une fois, puis on rejoue la requête avec ce cookie.

function isChallenge(text) {
    return typeof text === 'string' && /slowAES\.decrypt/.test(text) && /toNumbers\("/.test(text);
}

function solveChallenge(text) {
    const values = [...text.matchAll(/toNumbers\("([0-9a-f]+)"\)/gi)].map((match) => Buffer.from(match[1], 'hex'));
    if (values.length < 3) throw new Error('Page de protection de l\'hébergeur illisible');
    const [key, iv, cipher] = values;
    if (key.length !== 16 || iv.length !== 16 || cipher.length === 0 || cipher.length % 16 !== 0) {
        throw new Error('Page de protection de l\'hébergeur : format inattendu');
    }
    const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
    decipher.setAutoPadding(false);
    return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('hex');
}

module.exports = { isChallenge, solveChallenge };
