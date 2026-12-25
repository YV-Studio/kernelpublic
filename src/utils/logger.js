'use strict';

function format(level, scope, message) {
    return `[${new Date().toISOString()}] [${level}] [${scope}] ${message}`;
}

function describe(error) {
    if (!error) return '';
    return error.stack || error.message || String(error);
}

const logger = {
    info(scope, message) {
        console.log(format('INFO', scope, message));
    },
    warn(scope, message, error) {
        console.warn(format('WARN', scope, message) + (error ? ` : ${error.message || error}` : ''));
    },
    error(scope, message, error) {
        console.error(format('ERROR', scope, message) + (error ? `\n${describe(error)}` : ''));
    },
};

module.exports = logger;
