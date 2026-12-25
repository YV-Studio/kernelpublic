'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { migrateLegacyData } = require('../src/storage/migrateLegacy');

function project() {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-migrate-'));
    return { rootDir, dataDir: path.join(rootDir, 'agarder') };
}
const write = (file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
};
const logs = { info: () => {}, warn: (message) => logs.warnings.push(message), warnings: [] };

test('migration : les anciens fichiers de la racine sont déplacés dans agarder, le .env est copié', () => {
    const { rootDir, dataDir } = project();
    write(path.join(rootDir, 'guild_data', '111.json'), '{"a":1}');
    write(path.join(rootDir, 'guild_data', '111.json.bak'), '{"a":0}');
    write(path.join(rootDir, 'depop_backups', '222_salon.json'), '{"b":1}');
    write(path.join(rootDir, 'global_data.json'), '{"c":1}');
    write(path.join(rootDir, 'global_data.json.bak'), '{"c":0}');
    write(path.join(rootDir, '.env'), 'TOKEN=secret');
    write(path.join(rootDir, 'package.json'), '{}');

    const done = migrateLegacyData({ rootDir, dataDir, log: logs });
    assert.deepEqual(done.sort(), ['.env', 'depop_backups', 'global_data.json', 'global_data.json.bak', 'guild_data']);

    assert.equal(fs.readFileSync(path.join(dataDir, 'guild_data', '111.json'), 'utf8'), '{"a":1}');
    assert.equal(fs.readFileSync(path.join(dataDir, 'guild_data', '111.json.bak'), 'utf8'), '{"a":0}');
    assert.equal(fs.readFileSync(path.join(dataDir, 'depop_backups', '222_salon.json'), 'utf8'), '{"b":1}');
    assert.equal(fs.readFileSync(path.join(dataDir, 'global_data.json'), 'utf8'), '{"c":1}');
    assert.equal(fs.readFileSync(path.join(dataDir, '.env'), 'utf8'), 'TOKEN=secret');
    assert.equal(fs.existsSync(path.join(rootDir, 'guild_data')), false);
    assert.equal(fs.existsSync(path.join(rootDir, 'global_data.json')), false);
    assert.equal(fs.existsSync(path.join(rootDir, '.env')), true); // copié, pas déplacé
    assert.equal(fs.existsSync(path.join(rootDir, 'package.json')), true); // le reste du projet n'est pas touché
});

test('migration : rien n\'est écrasé quand agarder contient déjà des données, et un second passage ne fait rien', () => {
    const { rootDir, dataDir } = project();
    write(path.join(rootDir, 'guild_data', 'ancien.json'), 'ancien');
    write(path.join(dataDir, 'guild_data', 'nouveau.json'), 'nouveau');
    write(path.join(dataDir, '.env'), 'TOKEN=agarder');
    write(path.join(rootDir, '.env'), 'TOKEN=racine');
    logs.warnings.length = 0;

    assert.deepEqual(migrateLegacyData({ rootDir, dataDir, log: logs }), []);
    assert.equal(logs.warnings.length, 1);
    assert.equal(fs.readFileSync(path.join(rootDir, 'guild_data', 'ancien.json'), 'utf8'), 'ancien');
    assert.equal(fs.readFileSync(path.join(dataDir, 'guild_data', 'nouveau.json'), 'utf8'), 'nouveau');
    assert.equal(fs.readFileSync(path.join(dataDir, '.env'), 'utf8'), 'TOKEN=agarder');
});

test('migration : un dossier agarder/guild_data vide créé au démarrage ne bloque pas le déplacement', () => {
    const { rootDir, dataDir } = project();
    write(path.join(rootDir, 'guild_data', '111.json'), 'x');
    fs.mkdirSync(path.join(dataDir, 'guild_data'), { recursive: true });

    assert.deepEqual(migrateLegacyData({ rootDir, dataDir, log: logs }), ['guild_data']);
    assert.equal(fs.readFileSync(path.join(dataDir, 'guild_data', '111.json'), 'utf8'), 'x');
    assert.deepEqual(migrateLegacyData({ rootDir, dataDir, log: logs }), []);
});

test('migration : rien à faire si les données sont déjà à la racine choisie', () => {
    const { rootDir } = project();
    write(path.join(rootDir, 'guild_data', '1.json'), 'x');
    assert.deepEqual(migrateLegacyData({ rootDir, dataDir: rootDir, log: logs }), []);
    assert.equal(fs.existsSync(path.join(rootDir, 'guild_data', '1.json')), true);
});
