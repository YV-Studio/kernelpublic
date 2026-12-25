'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
require('./helpers');
const { receiveExport, safeJoin, pruneOldBackups } = require('../src/services/bridge/export');

const quiet = { info() {}, warn() {} };
const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-export-'));

// Faux site : fichiers en mémoire, deux tables, mêmes réponses que bridge.php.
function fakeSite({ files, corruptOnce = false, failChunks = 0, cleanup = false, keep = [], oneByOne = false, tamper = null, shortSize = null }) {
    const calls = [];
    let corrupted = false;
    let failures = failChunks;
    const rowsOf = { k_guilds: Array.from({ length: 130 }, (_, i) => ({ guild_id: String(i), name: `S${i}` })), k_bot: [{ id: 1, data: '{}' }] };
    return {
        calls,
        async call(route, body) {
            calls.push({ route, body });
            if (route === 'export_manifest') {
                return { ok: true, cleanup, files: Object.entries(files).map(([p, b]) => ({ path: p, size: b.length, keep: keep.includes(p) })), truncated: false, tables: Object.entries(rowsOf).map(([name, r]) => ({ name, rows: r.length })), schemas: { k_guilds: 'CREATE TABLE k_guilds (...)', k_bot: 'CREATE TABLE k_bot (...)' }, chunkBytes: 4 };
            }
            if (route === 'export_chunk') {
                if (failures > 0) { failures--; throw new Error('site injoignable'); }
                const buffer = files[body.path];
                if (!buffer) throw Object.assign(new Error('Fichier refuse ou introuvable'), { status: 404 });
                const data = buffer.subarray(body.offset, body.offset + body.length);
                let hash = sha(data);
                if (corruptOnce && !corrupted && data.length) { corrupted = true; hash = 'x'.repeat(64); }
                return { ok: true, data: data.toString('base64'), sha256: hash, eof: body.offset + data.length >= buffer.length, size: body.path === shortSize ? buffer.length + 1 : buffer.length };
            }
            if (route === 'export_rows') {
                const rows = rowsOf[body.table].slice(body.offset, body.offset + 100);
                return { ok: true, rows, count: rows.length, done: rows.length < 100 };
            }
            if (route === 'export_cleanup') {
                if (body.finish) return { ok: true, removedDirs: 0, usedBytes: 1000, percent: 0.1 };
                const list = oneByOne ? body.files.slice(0, 1) : body.files; // le site peut s'arrêter avant la fin du lot
                const kept = [];
                let deleted = 0;
                let freed = 0;
                for (const entry of list) {
                    const buffer = files[entry.path];
                    if (tamper === entry.path && buffer) files[entry.path] = Buffer.concat([buffer, Buffer.from('!')]); // modifié depuis la copie
                    const now = files[entry.path];
                    if (!now || keep.includes(entry.path)) { kept.push({ path: entry.path, reason: 'protege' }); continue; }
                    if (now.length !== entry.size || sha(now) !== entry.sha256) { kept.push({ path: entry.path, reason: 'different de la copie du bot' }); continue; }
                    if (!body.dryRun) delete files[entry.path];
                    deleted++;
                    freed += entry.size;
                }
                return { ok: true, processed: list.length, deleted, freedBytes: freed, kept, keptCount: kept.length, dryRun: Boolean(body.dryRun) };
            }
            if (route === 'export_done') return { ok: true };
            throw new Error('route inconnue ' + route);
        },
    };
}

const FILES = { 'index.php': Buffer.from('<?php echo 1;'), 'assets/app.js': crypto.randomBytes(21), 'a/b/c.bin': crypto.randomBytes(9) };
const offer = { id: 'abc123', usedBytes: 4_800_000_000, percent: 93 };
const options = (root, site, extra = {}) => ({ api: site, offer, rootDir: root, log: quiet, sleep: async () => {}, freeBytes: async () => 10 ** 12, ...extra });

test('copie complète : fichiers identiques morceau par morceau, base en NDJSON, rapport écrit', async () => {
    const root = tmp();
    const site = fakeSite({ files: FILES });
    const result = await receiveExport(options(root, site));
    assert.equal(result.complete, true);
    assert.equal(result.files, 3);
    assert.equal(result.rows, 131);
    for (const [name, buffer] of Object.entries(FILES)) assert.deepEqual(fs.readFileSync(path.join(result.dir, 'files', name)), buffer);
    assert.equal(fs.readFileSync(path.join(result.dir, 'database', 'k_guilds.ndjson'), 'utf8').trim().split('\n').length, 130);
    assert.match(fs.readFileSync(path.join(result.dir, 'database', 'schema.sql'), 'utf8'), /CREATE TABLE k_guilds/);
    assert.match(fs.readFileSync(path.join(result.dir, 'LISEZMOI.txt'), 'utf8'), /Jamais copiés : inc\/config\.php/);
    assert.equal(fs.readdirSync(result.dir).some((n) => n.startsWith('.export-')), false);
    assert.deepEqual(site.calls.at(-1), { route: 'export_done', body: { id: 'abc123', ok: true, files: 3, bytes: 43, skipped: 0, cleanedFiles: 0, freedBytes: 0, message: 'Copie complète' } });
    assert.equal(site.calls.some((call) => call.route === 'export_cleanup'), false); // nettoyage désactivé côté site : aucune suppression demandée
    assert.equal(site.calls.filter((c) => c.route === 'export_chunk').every((c) => c.body.length <= 4), true);
});

test('morceau corrompu : refusé puis redemandé ; panne passagère : réessayée', async () => {
    const root = tmp();
    const result = await receiveExport(options(root, fakeSite({ files: FILES, corruptOnce: true, failChunks: 1 })));
    assert.equal(result.complete, true);
    assert.deepEqual(fs.readFileSync(path.join(result.dir, 'files', 'assets/app.js')), FILES['assets/app.js']);
});

test('pas assez de place : la base est copiée, les gros fichiers sont notés "non copiés", rien n\'est cassé', async () => {
    const root = tmp();
    const site = fakeSite({ files: FILES });
    const free = 50 * 1024 * 1024 + 15; // marge de 50 Mo + 15 octets : seuls les fichiers de 15 octets ou moins passent
    const result = await receiveExport(options(root, site, { freeBytes: async () => free }));
    assert.equal(result.complete, false);
    assert.equal(result.skippedCount, 1);
    assert.equal(fs.existsSync(path.join(result.dir, 'files', 'assets/app.js')), false);
    assert.equal(fs.existsSync(path.join(result.dir, 'files', 'index.php')), true);
    assert.equal(fs.readFileSync(path.join(result.dir, 'database', 'k_bot.ndjson'), 'utf8').trim().length > 0, true);
    assert.match(fs.readFileSync(path.join(result.dir, 'LISEZMOI.txt'), 'utf8'), /NON COPIÉS \(1\)[\s\S]*assets\/app\.js/);
    assert.equal(site.calls.at(-1).body.ok, true); // terminée pour le site : pas de nouveau transfert toutes les heures
    assert.match(site.calls.at(-1).body.message, /incomplète/);
});

test('arrêt en route : la copie reprend dans le même dossier, sans retélécharger ce qui est fini', async () => {
    const root = tmp();
    const broken = fakeSite({ files: FILES });
    const original = broken.call;
    let chunks = 0;
    broken.call = async (route, body) => { if (route === 'export_chunk' && ++chunks === 4) throw Object.assign(new Error('coupure'), { status: 409 }); return original(route, body); };
    await assert.rejects(receiveExport(options(root, broken)), /coupure/);
    const folders = fs.readdirSync(root);
    assert.equal(folders.length, 1);

    const again = fakeSite({ files: FILES });
    const result = await receiveExport(options(root, again));
    assert.equal(fs.readdirSync(root).length, 1);
    assert.equal(result.complete, true);
    for (const [name, buffer] of Object.entries(FILES)) assert.deepEqual(fs.readFileSync(path.join(result.dir, 'files', name)), buffer);
    const refetched = again.calls.filter((c) => c.route === 'export_chunk' && c.body.offset === 0).map((c) => c.body.path);
    assert.equal(refetched.length < 3, true);
});

test('chemins venant du site : jamais en dehors du dossier de copie', async () => {
    const base = path.resolve(tmp());
    assert.equal(safeJoin(base, 'a/b.txt'), path.join(base, 'a', 'b.txt'));
    assert.throws(() => safeJoin(base, '../evil.txt'), /refusé/);
    assert.throws(() => safeJoin(base, 'a/../../evil.txt'), /refusé/);
    const root = tmp();
    const site = fakeSite({ files: { '../../evil.txt': Buffer.from('x') } });
    await assert.rejects(receiveExport(options(root, site)), /refusé/);
    assert.equal(fs.existsSync(path.join(root, '..', 'evil.txt')), false);
});

test('anciennes copies : on garde les 2 dernières, jamais un dossier qui n\'est pas à nous', async () => {
    const root = tmp();
    for (const name of ['2026-01-01_000000', '2026-02-01_000000', '2026-03-01_000000', '2026-04-01_000000']) {
        fs.mkdirSync(path.join(root, name));
        fs.writeFileSync(path.join(root, name, 'manifest.json'), '{}');
    }
    fs.mkdirSync(path.join(root, '2025-01-01_000000')); // pas de manifest.json : pas à nous
    fs.mkdirSync(path.join(root, 'mes-documents'));
    await pruneOldBackups(root, 2, quiet);
    assert.deepEqual(fs.readdirSync(root).sort(), ['2025-01-01_000000', '2026-03-01_000000', '2026-04-01_000000', 'mes-documents']);
});

test('copie de test : dossier "test_...", requêtes marquées "test", jamais comptée ni supprimée avec les vraies copies', async () => {
    const root = tmp();
    for (const name of ['2026-01-01_000000', '2026-02-01_000000', '2026-03-01_000000']) {
        fs.mkdirSync(path.join(root, name));
        fs.writeFileSync(path.join(root, name, 'manifest.json'), '{}');
    }
    const site = fakeSite({ files: FILES });
    const result = await receiveExport(options(root, site, { test: true }));
    assert.equal(result.complete, true);
    assert.match(path.basename(result.dir), /^test_\d{4}-\d{2}-\d{2}_\d{6}$/);
    assert.equal(site.calls.every((call) => call.body.test === true), true);
    assert.equal(fs.readdirSync(root).filter((name) => !name.startsWith('test_')).length, 3); // aucune vraie copie supprimée
    assert.match(fs.readFileSync(path.join(result.dir, 'LISEZMOI.txt'), 'utf8'), /^COPIE DE TEST/);
    assert.deepEqual(result.expected, { files: 3, bytes: 43, tables: 2 });
});

const copyOf = (files) => Object.fromEntries(Object.entries(files).map(([name, buffer]) => [name, Buffer.from(buffer)]));
const CODE = ['index.php'];

test('SHA-256 : SHA256SUMS.txt correspond au contenu réel de chaque fichier copié', async () => {
    const root = tmp();
    const result = await receiveExport(options(root, fakeSite({ files: FILES })));
    const lines = fs.readFileSync(path.join(result.dir, 'SHA256SUMS.txt'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 3);
    for (const line of lines) {
        const [hash, name] = line.split('  ');
        assert.equal(hash, sha(fs.readFileSync(path.join(result.dir, name))));
    }
});

test('nettoyage réel : le bot envoie le SHA-256 de chaque fichier, le site supprime ce qui n\'est pas du code, le code reste', async () => {
    const root = tmp();
    const files = copyOf(FILES);
    const site = fakeSite({ files, cleanup: true, keep: CODE });
    const result = await receiveExport(options(root, site));
    assert.deepEqual(Object.keys(files), ['index.php']); // seul le code reste sur le site
    assert.equal(result.cleanup.mode, 'real');
    assert.equal(result.cleanup.deleted, 2);
    assert.equal(result.cleanup.freedBytes, 30);
    assert.equal(result.cleanup.protectedCount, 1);
    // les fichiers supprimés du site existent toujours, identiques, dans la copie du bot
    for (const name of ['assets/app.js', 'a/b/c.bin']) assert.deepEqual(fs.readFileSync(path.join(result.dir, 'files', name)), FILES[name]);
    // chaque demande contient un SHA-256 vérifiable
    const sent = site.calls.filter((call) => call.route === 'export_cleanup' && call.body.files).flatMap((call) => call.body.files);
    assert.deepEqual(sent.map((entry) => entry.path).sort(), ['a/b/c.bin', 'assets/app.js']);
    for (const entry of sent) assert.equal(entry.sha256, sha(FILES[entry.path]));
    const done = site.calls.at(-1).body;
    assert.equal(done.cleanedFiles, 2);
    assert.equal(done.freedBytes, 30);
    assert.match(fs.readFileSync(path.join(result.dir, 'LISEZMOI.txt'), 'utf8'), /SEUL EXEMPLAIRE/);
});

test('nettoyage : simulation (test) ne supprime rien ; le site s\'arrêtant avant la fin d\'un lot est rappelé pour la suite', async () => {
    const dry = copyOf(FILES);
    const simulated = await receiveExport(options(tmp(), fakeSite({ files: dry, cleanup: true, keep: CODE }), { test: true }));
    assert.equal(simulated.cleanup.mode, 'dry');
    assert.equal(simulated.cleanup.deleted, 2);
    assert.equal(Object.keys(dry).length, 3); // rien supprimé
    assert.match(fs.readFileSync(path.join(simulated.dir, 'LISEZMOI.txt'), 'utf8'), /SIMULATION/);

    const slow = copyOf(FILES);
    const site = fakeSite({ files: slow, cleanup: true, keep: CODE, oneByOne: true });
    const real = await receiveExport(options(tmp(), site));
    assert.equal(real.cleanup.deleted, 2);
    assert.deepEqual(Object.keys(slow), ['index.php']);
    assert.equal(site.calls.filter((call) => call.route === 'export_cleanup' && call.body.files).length, 2); // un fichier par appel, rien oublié
});

test('nettoyage : un fichier modifié depuis la copie est gardé ; un fichier qui a changé pendant la copie n\'est même pas proposé', async () => {
    const changed = copyOf(FILES);
    const site = fakeSite({ files: changed, cleanup: true, keep: CODE, tamper: 'a/b/c.bin' });
    const result = await receiveExport(options(tmp(), site));
    assert.equal(result.cleanup.deleted, 1);
    assert.equal(result.cleanup.keptCount, 1);
    assert.deepEqual(result.cleanup.keptSamples, [{ path: 'a/b/c.bin', reason: 'different de la copie du bot' }]);
    assert.equal(Boolean(changed['a/b/c.bin']), true); // toujours sur le site
    assert.equal(Boolean(changed['assets/app.js']), false);

    const moving = copyOf(FILES);
    const site2 = fakeSite({ files: moving, cleanup: true, keep: CODE, shortSize: 'assets/app.js' });
    const result2 = await receiveExport(options(tmp(), site2));
    assert.equal(result2.cleanup.changedDuringCopy, 1);
    const proposed = site2.calls.filter((call) => call.route === 'export_cleanup' && call.body.files).flatMap((call) => call.body.files.map((entry) => entry.path));
    assert.equal(proposed.includes('assets/app.js'), false);
    assert.equal(Boolean(moving['assets/app.js']), true);
});

test('nettoyage : un fichier non copié (pas de place) n\'est jamais supprimé du site', async () => {
    const files = copyOf(FILES);
    const site = fakeSite({ files, cleanup: true, keep: CODE });
    const free = 50 * 1024 * 1024 + 15;
    const result = await receiveExport(options(tmp(), site, { freeBytes: async () => free }));
    assert.equal(result.skippedCount, 1);
    assert.equal(Boolean(files['assets/app.js']), true); // non copié => gardé
    assert.equal(Boolean(files['a/b/c.bin']), false);    // copié et vérifié => supprimé
});

test('anciennes copies : une copie suivie d\'un nettoyage (seul exemplaire) n\'est jamais supprimée automatiquement', async () => {
    const root = tmp();
    const make = (name, cleanup) => {
        fs.mkdirSync(path.join(root, name));
        fs.writeFileSync(path.join(root, name, 'manifest.json'), JSON.stringify({ cleanup }));
    };
    make('2026-01-01_000000', { deleted: 12 }); // seul exemplaire des fichiers supprimés
    make('2026-02-01_000000', { deleted: 0 });
    make('2026-03-01_000000', { deleted: 0 });
    make('2026-04-01_000000', { deleted: 0 });
    await pruneOldBackups(root, 2, quiet);
    assert.deepEqual(fs.readdirSync(root).sort(), ['2026-01-01_000000', '2026-03-01_000000', '2026-04-01_000000']);
});
