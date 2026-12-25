'use strict';

// Captcha en image : un code de lettres et de chiffres, dessiné déformé avec du bruit, sans aucune dépendance native
// (un PNG écrit à la main avec zlib). Le code n'est JAMAIS écrit dans un texte : il n'existe que dans l'image et en mémoire.
//
// Limite honnête : ce captcha arrête les robots simples (qui lisent du texte, cliquent sur un bouton, ou rejoignent par
// centaines). Un programme de reconnaissance d'image moderne peut le lire. Combine-le avec l'âge minimum du compte et
// l'expulsion des non vérifiés.

const crypto = require('node:crypto');
const zlib = require('node:zlib');

// Sans les caractères qui se ressemblent (0 O, 1 I L, 2 Z, 5 S, 8 B, Q).
const ALPHABET = 'ACDEFGHJKMNPRTUVWXY346789';
const CODE_LENGTH = 6;
const WIDTH = 240;
const HEIGHT = 84;

// Polices 5x7 : 7 lignes de 5 caractères ('#' = plein).
const GLYPHS = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
    H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
    N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
    X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
    '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
};
for (const [char, rows] of Object.entries(GLYPHS)) {
    if (rows.length !== 7 || rows.some((row) => row.length !== 5)) throw new Error(`Glyphe ${char} invalide`);
}
for (const char of ALPHABET) {
    if (!GLYPHS[char]) throw new Error(`Glyphe manquant : ${char}`);
}

function randomCode(length = CODE_LENGTH) {
    let code = '';
    for (let i = 0; i < length; i++) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
    return code;
}

// Compare ce que le membre a tapé au code : sans tenir compte des majuscules, des espaces, des tirets.
function normalizeAnswer(text) {
    return String(text || '').toUpperCase().replace(/[\s\-_.]/g, '');
}
const codeMatches = (code, answer) => code.length > 0 && normalizeAnswer(answer) === code;

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Dessine l'image : tableau d'octets RGB (largeur x hauteur x 3).
function drawPixels(code, seed, { distortion = 1, noise = 1 } = {}) {
    const rand = mulberry32(seed);
    const between = (min, max) => min + rand() * (max - min);
    const pixels = new Uint8Array(WIDTH * HEIGHT * 3);

    // fond clair bruité
    const base = [between(225, 245), between(225, 245), between(225, 245)];
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
        const grain = between(-14, 14);
        for (let c = 0; c < 3; c++) pixels[i * 3 + c] = Math.max(0, Math.min(255, base[c] + grain));
    }
    const put = (x, y, color, alpha = 1) => {
        if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
        const i = (y * WIDTH + x) * 3;
        for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(pixels[i + c] * (1 - alpha) + color[c] * alpha);
    };
    const darkColor = () => [Math.floor(between(10, 110)), Math.floor(between(10, 110)), Math.floor(between(10, 130))];
    const line = (x1, y1, x2, y2, width, color, alpha) => {
        const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1));
        for (let s = 0; s <= steps; s++) {
            const x = x1 + (x2 - x1) * (s / steps);
            const y = y1 + (y2 - y1) * (s / steps);
            for (let dx = -width; dx <= width; dx++) for (let dy = -width; dy <= width; dy++) put(Math.round(x + dx), Math.round(y + dy), color, alpha);
        }
    };

    // lignes derrière le texte
    for (let i = 0; i < Math.round(4 * noise); i++) line(between(0, 40), between(5, HEIGHT - 5), between(WIDTH - 40, WIDTH), between(5, HEIGHT - 5), 0, darkColor(), 0.5);

    // caractères : taille, rotation, cisaillement, ondulation et position tirés au hasard
    const slot = (WIDTH - 24) / code.length;
    for (let index = 0; index < code.length; index++) {
        const glyph = GLYPHS[code[index]].join('');
        const scale = between(5.2, 6.6);
        const angle = between(-0.30, 0.30) * distortion;
        const shear = between(-0.14, 0.14) * distortion;
        const wave = between(0.5, 1.1) * distortion;
        const phase = between(0, 6.28);
        const color = darkColor();
        const cx = 12 + slot * (index + 0.5) + between(-4, 4);
        const cy = HEIGHT / 2 + between(-8, 8);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const reach = Math.ceil(scale * 6);
        for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
            for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
                // retour vers les coordonnées du glyphe (rotation inverse, puis cisaillement, puis ondulation)
                const dx = x - cx;
                const dy = y - cy;
                let gx = (dx * cos + dy * sin) / scale;
                const gy = (-dx * sin + dy * cos) / scale;
                gx += gy * shear + Math.sin(gy * 1.7 + phase) * wave / scale * 2;
                const col = Math.floor(gx + 2.5);
                const row = Math.floor(gy + 3.5);
                if (col < 0 || col > 4 || row < 0 || row > 6) continue;
                if (glyph[row * 5 + col] === '#') put(x, y, color, 0.96);
            }
        }
    }

    // lignes devant le texte, points
    for (let i = 0; i < Math.round(3 * noise); i++) line(between(0, 60), between(10, HEIGHT - 10), between(WIDTH - 60, WIDTH), between(10, HEIGHT - 10), 0, darkColor(), 0.65);
    for (let i = 0; i < Math.round(180 * noise); i++) put(Math.floor(between(0, WIDTH)), Math.floor(between(0, HEIGHT)), darkColor(), between(0.4, 0.9));
    return pixels;
}

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();
function crc32(buffer) {
    let c = 0xFFFFFFFF;
    for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
}

function encodePng(pixels) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(WIDTH, 0);
    header.writeUInt32BE(HEIGHT, 4);
    header[8] = 8; // 8 bits par couleur
    header[9] = 2; // RVB
    const stride = WIDTH * 3;
    const raw = Buffer.alloc((stride + 1) * HEIGHT);
    for (let y = 0; y < HEIGHT; y++) {
        raw[y * (stride + 1)] = 0; // pas de filtre
        Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

// Crée un défi : { code, png }. `seed` ne sert qu'aux tests (image reproductible).
function createChallenge({ length = CODE_LENGTH, seed = crypto.randomBytes(4).readUInt32BE(0), code = randomCode(length), distortion = 1, noise = 1 } = {}) {
    return { code, png: encodePng(drawPixels(code, seed, { distortion, noise })) };
}

module.exports = { ALPHABET, CODE_LENGTH, WIDTH, HEIGHT, GLYPHS, randomCode, normalizeAnswer, codeMatches, createChallenge, drawPixels, encodePng };
