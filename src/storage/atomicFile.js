'use strict';

const fs = require('fs');
const { encodeText, decodeText } = require('./encryption');

// Écriture atomique : on écrit dans un fichier temporaire puis on le renomme, de sorte qu'un
// crash en cours d'écriture ne laisse jamais un fichier JSON tronqué.
function writeFileAtomic(filePath, content) {
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, encodeText(content), 'utf8');
    fs.renameSync(tmpPath, filePath);
}

// Lit un fichier JSON. En cas de fichier corrompu, il est mis de côté (jamais écrasé)
// et la valeur de repli est utilisée.
function readJsonSafe(filePath, fallbackFactory, onCorrupt) {
    if (!fs.existsSync(filePath)) return fallbackFactory();
    // Fichier chiffré illisible (mauvaise clé) : l'erreur remonte, le fichier n'est ni déplacé ni remplacé.
    const text = decodeText(fs.readFileSync(filePath, 'utf8'));
    try {
        return JSON.parse(text);
    } catch (error) {
        const quarantinePath = `${filePath}.corrupt-${Date.now()}`;
        try {
            fs.renameSync(filePath, quarantinePath);
        } catch {
            // Impossible de déplacer le fichier : on laisse l'original en place.
        }
        if (onCorrupt) onCorrupt(error, quarantinePath);
        return fallbackFactory();
    }
}

module.exports = { writeFileAtomic, readJsonSafe };
