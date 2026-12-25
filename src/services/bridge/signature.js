'use strict';

const crypto = require('crypto');

// Signature d'une requête du bot vers le site : HMAC-SHA256 du moment, d'un aléa (une requête ne peut pas être rejouée), de la méthode, de la route et de l'empreinte du corps.
// Même formule que bridge_signature() dans kerneldash/inc/bootstrap.php.
function sign(secret, time, nonce, method, route, body) {
    const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
    return crypto.createHmac('sha256', secret).update(`${time}\n${nonce}\n${method.toUpperCase()}\n${route}\n${bodyHash}`).digest('hex');
}

module.exports = { sign };
