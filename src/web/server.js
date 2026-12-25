'use strict';

// Petit serveur HTTP de contrôle : répond "en ligne" sur /health (utile aux hébergeurs qui surveillent un port).
// Le tableau de bord web n'est plus servi par le bot : voir kerneldash/ et src/services/bridge/.

const http = require('http');
const logger = require('../utils/logger');
const { BOT_NAME } = require('../config');

function handle(req, res) {
    const found = new URL(req.url, 'http://x').pathname === '/health';
    res.writeHead(found ? 200 : 404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(found ? `${BOT_NAME} en ligne` : 'Introuvable');
}

function startWebServer() {
    const port = Number(process.env.PORT) || 8000;
    const server = http.createServer(handle);
    server.on('error', (error) => logger.warn('web', `Serveur de contrôle indisponible (port ${port})`, error));
    server.listen(port, () => logger.info('web', `Serveur de contrôle sur le port ${port} (/health)`));
}

module.exports = { startWebServer, handle };
