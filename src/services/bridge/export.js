'use strict';

// Copie complète du site vers le bot, quand le site annonce que son stockage approche de la limite.
// Le site propose, le bot vient tout chercher par morceaux de 2 Mo (chaque morceau est vérifié par empreinte SHA-256).
//   <agarder>/site_backups/AAAA-MM-JJ_HHMMSS/files/...      les fichiers du site
//   <agarder>/site_backups/AAAA-MM-JJ_HHMMSS/database/...   la base (schema.sql + une ligne JSON par enregistrement)
// Le bot ne supprime rien sur le site. Il refuse un fichier qui ne tient pas sur son disque (la base passe toujours en premier).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MARGIN_BYTES = 50 * 1024 * 1024; // le bot garde toujours 50 Mo libres
const KEEP_BACKUPS = 2;
const FOLDER = /^\d{4}-\d{2}-\d{2}_\d{6}$/;

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const sleepDefault = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sizeText = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} Go` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} Mo` : `${Math.round(n / 1024)} Ko`);

async function freeBytesOf(dir) {
    const stats = await fs.promises.statfs(dir);
    return Number(stats.bavail) * Number(stats.bsize);
}

// Un chemin venant du site ne doit jamais sortir du dossier de copie.
function safeJoin(base, relative) {
    const target = path.resolve(base, ...String(relative).split('/'));
    if (target !== base && !target.startsWith(base + path.sep)) throw new Error(`chemin refusé : ${relative}`);
    return target;
}

// Empreinte SHA-256 d'un fichier du bot (lecture en flux : pas de gros fichier en mémoire).
function sha256File(file) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        fs.createReadStream(file).on('data', (data) => hash.update(data)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
    });
}

async function withRetry(task, { tries = 3, sleep }) {
    let last;
    for (let attempt = 1; attempt <= tries; attempt++) {
        try {
            return await task();
        } catch (error) {
            last = error;
            if (error.status === 409 || error.status === 404 || error.status === 400) throw error; // inutile de réessayer
            if (attempt < tries) await sleep(2000 * attempt);
        }
    }
    throw last;
}

async function pruneOldBackups(root, keep, log) {
    const entries = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
    // Une copie suivie d'un nettoyage du site contient désormais la SEULE exemplaire des fichiers supprimés : jamais effacée automatiquement.
    const holdsOnlyCopy = (name) => {
        try {
            return JSON.parse(fs.readFileSync(path.join(root, name, 'manifest.json'), 'utf8')).cleanup?.deleted > 0;
        } catch {
            return false;
        }
    };
    const ours = entries.filter((e) => e.isDirectory() && FOLDER.test(e.name) && fs.existsSync(path.join(root, e.name, 'manifest.json')) && !holdsOnlyCopy(e.name)).map((e) => e.name).sort();
    for (const name of ours.slice(0, Math.max(0, ours.length - keep))) {
        await fs.promises.rm(path.join(root, name), { recursive: true, force: true });
        log.info('bridge', `Ancienne copie du site supprimée : ${name}`);
    }
}

// api : { call(route, payload) } ; offer : { id, usedBytes, percent, ... } annoncé par le site.
async function receiveExport({ api, offer, rootDir, log, freeBytes = freeBytesOf, sleep = sleepDefault, now = () => new Date(), chunkBytes, test = false, cleanup }) {
    const started = now();
    const extra = test ? { test: true } : {}; // copie de test : le site la suit à part de la vraie
    // Reprise : si une copie de CETTE proposition est restée inachevée (arrêt du bot...), on continue dans son dossier.
    const marker = `.export-${offer.id}`;
    await fs.promises.mkdir(rootDir, { recursive: true });
    const unfinished = test ? null : (await fs.promises.readdir(rootDir, { withFileTypes: true }).catch(() => []))
        .find((e) => e.isDirectory() && FOLDER.test(e.name) && fs.existsSync(path.join(rootDir, e.name, marker)));
    // Une copie de test a son propre dossier "test_..." : jamais comptée parmi les vraies copies, jamais supprimée avec elles.
    const dir = path.join(rootDir, unfinished ? unfinished.name : `${test ? 'test_' : ''}${stamp(started)}`);
    const filesDir = path.join(dir, 'files');
    const dbDir = path.join(dir, 'database');
    await fs.promises.mkdir(filesDir, { recursive: true });
    await fs.promises.mkdir(dbDir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, marker), '');

    const manifest = await withRetry(() => api.call('export_manifest', { id: offer.id, ...extra }), { sleep });
    const chunk = Math.min(chunkBytes || manifest.chunkBytes || 2097152, 2097152);
    const summary = { files: 0, bytes: 0, skipped: [], tables: 0, rows: 0, rowMismatch: [] };
    const copied = []; // fichiers reçus en entier : { path, size, keep, consistent }

    // 1. La base d'abord : petite et la plus précieuse.
    await fs.promises.writeFile(path.join(dbDir, 'schema.sql'), manifest.tables.map((t) => `${manifest.schemas[t.name]};\n`).join('\n'));
    for (const table of manifest.tables) {
        const target = path.join(dbDir, `${table.name}.ndjson`);
        await fs.promises.writeFile(target, '');
        let offset = 0;
        for (;;) {
            const page = await withRetry(() => api.call('export_rows', { id: offer.id, table: table.name, offset, ...extra }), { sleep });
            if (page.rows.length) await fs.promises.appendFile(target, page.rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
            offset += page.count;
            summary.rows += page.count;
            if (page.done || page.count === 0) break;
        }
        // Une table qui a changé pendant la copie (le site continue de vivre) est signalée, sans bloquer.
        const received = (await fs.promises.readFile(target, 'utf8')).split('\n').filter(Boolean).length;
        if (received !== table.rows) summary.rowMismatch.push(`${table.name} : ${received} reçus / ${table.rows} annoncés`);
        summary.tables++;
    }

    // 2. Les fichiers, du plus petit au plus gros : s'il manque de la place, on sauve le maximum de fichiers.
    const files = [...manifest.files].sort((a, b) => a.size - b.size);
    for (const file of files) {
        const target = safeJoin(filesDir, file.path);
        const part = `${target}.part`;
        const free = await freeBytes(dir);
        if (file.size + MARGIN_BYTES > free) {
            summary.skipped.push({ path: file.path, size: file.size, reason: 'pas assez de place sur le bot' });
            continue;
        }
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        // Reprise : un fichier déjà complet n'est pas retéléchargé ; un morceau déjà reçu est conservé.
        const done = await fs.promises.stat(target).catch(() => null);
        if (done && done.size === file.size) {
            summary.files++;
            summary.bytes += file.size;
            copied.push({ path: file.path, keep: Boolean(file.keep), size: done.size, consistent: true });
            continue;
        }
        let offset = (await fs.promises.stat(part).catch(() => null))?.size || 0;
        let remoteSize = file.size;
        if (offset === 0) await fs.promises.writeFile(part, '');
        for (;;) {
            const reply = await withRetry(async () => {
                const answer = await api.call('export_chunk', { id: offer.id, path: file.path, offset, length: chunk, ...extra });
                const data = Buffer.from(answer.data, 'base64');
                if (crypto.createHash('sha256').update(data).digest('hex') !== answer.sha256) throw new Error(`morceau corrompu : ${file.path}`);
                return { data, eof: answer.eof, size: answer.size };
            }, { sleep });
            if (reply.data.length) await fs.promises.appendFile(part, reply.data);
            offset += reply.data.length;
            remoteSize = reply.size ?? remoteSize;
            summary.bytes += reply.data.length;
            if (reply.eof || reply.data.length === 0) break;
        }
        await fs.promises.rename(part, target);
        summary.files++;
        // Taille reçue = taille annoncée par le site à la fin du fichier ? Sinon il a changé pendant la copie : pas touché au nettoyage.
        copied.push({ path: file.path, keep: Boolean(file.keep), size: offset, consistent: offset === remoteSize });
    }

    // 3. Vérification SHA-256 de chaque fichier reçu (sur le disque du bot), consignée dans SHA256SUMS.txt (vérifiable avec `sha256sum -c`).
    const sums = [];
    for (const file of copied) {
        file.sha256 = await sha256File(safeJoin(filesDir, file.path));
        sums.push(`${file.sha256}  files/${file.path}`);
    }
    await fs.promises.writeFile(path.join(dir, 'SHA256SUMS.txt'), sums.join('\n') + (sums.length ? '\n' : ''));

    // 4. Nettoyage du site : seulement les fichiers qui ne sont pas du code, reçus en entier, dont la taille est cohérente.
    //    Le site recalcule lui-même le SHA-256 du fichier actuel et ne supprime que s'il est identique à celui du bot.
    const mode = cleanup || (test ? 'dry' : (manifest.cleanup ? 'real' : 'off'));
    const cleanSummary = { mode, candidates: 0, deleted: 0, freedBytes: 0, keptCount: 0, keptSamples: [], protectedCount: manifest.files.filter((file) => file.keep).length, changedDuringCopy: copied.filter((file) => !file.consistent).length };
    if (mode !== 'off') {
        const candidates = copied.filter((file) => !file.keep && file.consistent).map((file) => ({ path: file.path, size: file.size, sha256: file.sha256 }));
        cleanSummary.candidates = candidates.length;
        for (let index = 0; index < candidates.length;) {
            const batch = candidates.slice(index, index + 100);
            const answer = await withRetry(() => api.call('export_cleanup', { id: offer.id, files: batch, dryRun: mode === 'dry', ...extra }), { sleep });
            cleanSummary.deleted += answer.deleted;
            cleanSummary.freedBytes += answer.freedBytes;
            cleanSummary.keptCount += answer.keptCount;
            for (const kept of answer.kept) if (cleanSummary.keptSamples.length < 10) cleanSummary.keptSamples.push(kept);
            index += Math.max(1, answer.processed); // le site peut s'arrêter avant la fin du lot (limite de temps) : on reprend là
        }
        const end = await withRetry(() => api.call('export_cleanup', { id: offer.id, finish: true, dryRun: mode === 'dry', ...extra }), { sleep });
        cleanSummary.usedAfter = end.usedBytes;
        cleanSummary.percentAfter = end.percent;
    }

    const finished = now();
    const lines = [
        `${test ? 'COPIE DE TEST - ' : ''}Copie du site du tableau de bord - ${finished.toISOString()}`,
        `Stockage du site au moment de la copie : ${sizeText(offer.usedBytes)} (${offer.percent} %).`,
        `Fichiers copiés : ${summary.files} (${sizeText(summary.bytes)}), chacun vérifié par SHA-256 (voir SHA256SUMS.txt). Base : ${summary.tables} tables, ${summary.rows} enregistrements.`,
        'Jamais copiés : inc/config.php (mots de passe, à garder de ton côté) et les sessions de connexion.',
    ];
    if (manifest.truncated) lines.push('ATTENTION : le site a plus de fichiers que la limite de copie, la liste est incomplète.');
    if (summary.rowMismatch.length) lines.push(`Tables modifiées pendant la copie (normal si le site était utilisé) : ${summary.rowMismatch.join(' ; ')}`);
    if (cleanSummary.changedDuringCopy) lines.push(`${cleanSummary.changedDuringCopy} fichier(s) ont changé pendant la copie : ils n'ont PAS été supprimés du site.`);
    if (mode === 'real') lines.push(`NETTOYAGE DU SITE : ${cleanSummary.deleted} fichier(s) supprimés du site (${sizeText(cleanSummary.freedBytes)} libérés), ${cleanSummary.keptCount} gardés par prudence, ${cleanSummary.protectedCount} fichiers de code protégés. CETTE COPIE EST DÉSORMAIS LE SEUL EXEMPLAIRE des fichiers supprimés : ne la supprime pas.`);
    if (mode === 'dry') lines.push(`Nettoyage (SIMULATION, rien n'a été supprimé) : ${cleanSummary.deleted} fichier(s) seraient supprimés du site (${sizeText(cleanSummary.freedBytes)}), ${cleanSummary.protectedCount} fichiers de code protégés.`);
    if (summary.skipped.length) {
        lines.push('', `NON COPIÉS (${summary.skipped.length}) :`, ...summary.skipped.slice(0, 200).map((s) => `  ${s.path} (${sizeText(s.size)}) : ${s.reason}`));
    }
    await fs.promises.writeFile(path.join(dir, 'LISEZMOI.txt'), lines.join('\n') + '\n');
    await fs.promises.writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ startedAt: started.toISOString(), finishedAt: finished.toISOString(), usedBytes: offer.usedBytes, ...summary, skipped: summary.skipped.length, cleanup: cleanSummary }, null, 2));
    await fs.promises.rm(path.join(dir, marker), { force: true });
    if (!test) await pruneOldBackups(rootDir, KEEP_BACKUPS, log);

    // Une copie incomplète faute de place est "terminée" pour le site (sinon il relancerait des Go de transfert toutes les heures).
    const complete = summary.skipped.length === 0 && !manifest.truncated;
    const message = complete ? 'Copie complète' : `Copie incomplète : ${summary.skipped.length} fichier(s) non copié(s)${manifest.truncated ? ', liste du site tronquée' : ''}`;
    await api.call('export_done', { id: offer.id, ok: true, files: summary.files, bytes: summary.bytes, skipped: summary.skipped.length, cleanedFiles: mode === 'real' ? cleanSummary.deleted : 0, freedBytes: mode === 'real' ? cleanSummary.freedBytes : 0, message, ...extra });
    return {
        complete, dir, ...summary, skippedCount: summary.skipped.length, cleanup: cleanSummary,
        expected: { files: manifest.files.length, bytes: manifest.files.reduce((total, file) => total + file.size, 0), tables: manifest.tables.length },
        startedAt: started, finishedAt: finished,
    };
}

module.exports = { receiveExport, pruneOldBackups, safeJoin, sha256File, freeBytesOf, sizeText, KEEP_BACKUPS, MARGIN_BYTES };
