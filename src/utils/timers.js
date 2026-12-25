'use strict';

// setTimeout ne supporte pas plus de 2^31-1 ms (environ 24,8 jours) : au-delà, le callback
// se déclenche immédiatement. Cette version découpe les longues durées en plusieurs étapes.
const MAX_DELAY = 2 ** 31 - 1;

function setLongTimeout(callback, delayMs) {
    const handle = { timer: null, cleared: false };

    const schedule = (remaining) => {
        handle.timer = setTimeout(() => {
            if (handle.cleared) return;
            if (remaining > MAX_DELAY) schedule(remaining - MAX_DELAY);
            else callback();
        }, Math.min(remaining, MAX_DELAY));
    };

    schedule(Math.max(0, delayMs));
    return handle;
}

function clearLongTimeout(handle) {
    if (!handle) return;
    handle.cleared = true;
    clearTimeout(handle.timer);
}

module.exports = { setLongTimeout, clearLongTimeout };
