'use strict';

const { economy } = require('../config');

// Un solde de 0 est valide : on ne teste donc jamais la "falsiness" du solde.
function getBalance(config, userId) {
    const balance = config.coins[userId];
    return Number.isFinite(balance) ? balance : economy.startingBalance;
}

function addCoins(config, userId, amount) {
    config.coins[userId] = Math.max(0, getBalance(config, userId) + amount);
    return config.coins[userId];
}

function setBalance(config, userId, amount) {
    config.coins[userId] = Math.max(0, amount);
    return config.coins[userId];
}

module.exports = { getBalance, addCoins, setBalance };
