'use strict';

const logger = require('../utils/logger');

const running = new Set();

// Lance une tâche périodique. Une exécution n'est jamais lancée tant que la précédente n'est pas
// terminée, et une erreur ne stoppe jamais la planification.
function startJob({ name, intervalMs, run, initialDelayMs = 0 }) {
    const execute = async () => {
        if (running.has(name)) return;
        running.add(name);
        try {
            await run();
        } catch (error) {
            logger.error('job', `La tâche "${name}" a échoué`, error);
        } finally {
            running.delete(name);
        }
    };
    setTimeout(execute, initialDelayMs);
    return setInterval(execute, intervalMs);
}

module.exports = { startJob };
