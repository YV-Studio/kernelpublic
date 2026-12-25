'use strict';

// Chiffrement facultatif des fichiers de données (AES-256-GCM), activé par DATA_ENCRYPTION_KEY (64 caractères hexadécimaux).
// Il protège une copie des fichiers obtenue SANS la clé (sauvegarde égarée, disque recopié). Il ne protège pas contre une personne
// qui a accès à tout l'hébergement du bot : la clé s'y trouve aussi, dans agarder/.env.
// CLÉ PERDUE = DONNÉES PERDUES. Un fichier chiffré que l'on ne sait pas lire n'est jamais écrasé : le bot refuse de démarrer.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAGIC = 'KENC1:';

class DecryptionError extends Error {}

function readKey(env = process.env) {
    const raw = (env.DATA_ENCRYPTION_KEY || '').trim();
    if (!raw) return null;
    if (!/^[0-9a-f]{64}$/i.test(raw)) throw new DecryptionError('DATA_ENCRYPTION_KEY invalide : 64 caractères hexadécimaux attendus.');
    return Buffer.from(raw, 'hex');
}

const isEncrypted = (text) => text.startsWith(MAGIC);

function encodeText(text) {
    const key = readKey();
    if (!key) return text;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return MAGIC + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function decodeText(text) {
    if (!isEncrypted(text)) return text;
    const key = readKey();
    if (!key) throw new DecryptionError('Fichier chiffré, mais DATA_ENCRYPTION_KEY est absente de agarder/.env.');
    const data = Buffer.from(text.slice(MAGIC.length), 'base64');
    try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12), { authTagLength: 16 });
        decipher.setAuthTag(data.subarray(12, 28));
        return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
    } catch {
        throw new DecryptionError('Fichier chiffré illisible : la clé DATA_ENCRYPTION_KEY n\'est pas la bonne, ou le fichier est abîmé.');
    }
}

// Au démarrage : vérifie que tout ce qui est chiffré est lisible, puis chiffre ce qui ne l'est pas encore (si une clé est définie).
// Lève une erreur avant toute écriture si un fichier ne peut pas être lu.
function prepareStorage(dataDir) {
    const files = [];
    const add = (file) => { if (fs.existsSync(file) && fs.statSync(file).isFile()) files.push(file); };
    for (const name of ['guild_data', 'depop_backups']) {
        const dir = path.join(dataDir, name);
        if (fs.existsSync(dir)) for (const entry of fs.readdirSync(dir)) if (/\.json(\.|$)/.test(entry) && !entry.endsWith('.tmp')) add(path.join(dir, entry));
    }
    if (fs.existsSync(dataDir)) for (const entry of fs.readdirSync(dataDir)) if (/^global_data\.json(\.|$)/.test(entry) && !entry.endsWith('.tmp')) add(path.join(dataDir, entry));

    const key = readKey();
    const plain = [];
    for (const file of files) {
        const text = fs.readFileSync(file, 'utf8');
        if (!isEncrypted(text)) { plain.push([file, text]); continue; }
        try {
            decodeText(text);
        } catch (error) {
            throw new DecryptionError(`${path.basename(file)} : ${error.message}`);
        }
    }
    if (!key) return 0;
    for (const [file, text] of plain) {
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, encodeText(text), 'utf8');
        fs.renameSync(tmp, file);
    }
    return plain.length;
}

module.exports = { encodeText, decodeText, isEncrypted, prepareStorage, DecryptionError };
