'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { errorCode, describeError } = require('../src/utils/errorCodes');

const error = (fields) => Object.assign(new Error('secret'), fields);

test('codes d\'erreur : chaque cause connue a son numéro', () => {
    assert.equal(errorCode(error({ code: 50013, status: 403 })), 101);
    assert.equal(errorCode(error({ code: 30005, status: 400 })), 111);
    assert.equal(errorCode(error({ code: 12345, status: 400 })), 113);
    assert.equal(errorCode(error({ status: 503 })), 114);
    assert.equal(errorCode(error({ cause: { code: 'ENOTFOUND' } })), 201);
    assert.equal(errorCode(error({ name: 'TimeoutError', code: 23 })), 202);
    assert.equal(errorCode(error({ name: 'BridgeError', status: 401 })), 204);
    assert.equal(errorCode(error({ code: 'ENOSPC' })), 301);
});

test('codes d\'erreur : un bug donne un code qui retrouve le fichier', () => {
    const file = path.join(__dirname, '..', 'src', 'commands', 'repop.js');
    const code = errorCode(error({ stack: `TypeError: x\n    at Map.get (node:internal:1:1)\n    at execute (${file}:16:9)\n    at a (${path.join(__dirname, '..', 'src', 'index.js')}:1:1)` }));
    const script = path.join(__dirname, '..', 'src', 'utils', 'errorCodes.js');
    assert.ok(code >= 500 && code < 999);
    assert.equal(execFileSync(process.execPath, [script, String(code)], { encoding: 'utf8' }).trim(), 'commands/repop.js');
});

test('codes d\'erreur : toujours 3 chiffres, jamais le message technique', () => {
    for (const value of [undefined, null, 'texte', error({ stack: '' })]) assert.equal(describeError(value), 'Erreur 999 : bug du bot.');
    assert.doesNotMatch(describeError(error({ code: 50001 })), /secret/);
});
