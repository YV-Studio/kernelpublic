'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-startup-'));

const test = require('node:test');
const assert = require('node:assert');
const { setBridge } = require('../src/services/bridge');
const { BridgeError } = require('../src/services/bridge/client');
const { siteStatus } = require('../src/services/presence');

test('message de démarrage : dit si le site est connecté, sans montrer le message technique', async () => {
    setBridge(null);
    assert.equal(await siteStatus(), 'non relié');
    setBridge({ api: { call: async () => ({ ok: true }) } });
    assert.equal(await siteStatus(), 'connecté');
    setBridge({ api: { call: async () => { throw new BridgeError('Signature invalide', 401); } } });
    assert.match(await siteStatus(), /^non connecté\. Erreur 204 : /);
    assert.doesNotMatch(await siteStatus(), /Signature/);
    setBridge(null);
});
