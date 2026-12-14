/* ============================================================
   utils.js · Utilidades compartidas
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};

    function $(sel, root) {
        return (root || document).querySelector(sel);
    }

    function $$(sel, root) {
        return Array.prototype.slice.call((root || document).querySelectorAll(sel));
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function pad2(n) {
        return n < 10 ? '0' + n : '' + n;
    }

    function formatClock(date) {
        var d = date || new Date();
        return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }

    function formatTime(ts) {
        if (!ts) return '—';
        var d = new Date(ts);
        return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    }

    function formatAgo(ts) {
        if (!ts) return '—';
        var s = Math.max(0, Math.round((Date.now() - ts) / 1000));
        if (s < 60) return 'hace ' + s + ' s';
        var m = Math.floor(s / 60);
        if (m < 60) return 'hace ' + m + ' min';
        var h = Math.floor(m / 60);
        return 'hace ' + h + ' h';
    }

    function formatCountdown(ms) {
        var s = Math.max(0, Math.ceil(ms / 1000));
        if (s < 60) return s + ' s';
        var m = Math.floor(s / 60);
        var r = s % 60;
        return r ? (m + ' min ' + r + ' s') : (m + ' min');
    }

    function formatDuration(seconds) {
        var s = Math.max(0, Number(seconds) || 0);
        return s + ' s';
    }

    function sleep(ms) {
        return new Promise(function (resolve) {
            global.setTimeout(resolve, ms);
        });
    }

    /** Decodifica un JWT (payload) sin validar la firma. */
    function jwtPayload(token) {
        try {
            var part = String(token || '').split('.')[1];
            if (!part) return null;
            var padded = part.replace(/-/g, '+').replace(/_/g, '/');
            while (padded.length % 4) padded += '=';
            var raw = global.atob(padded);
            var bytes = new Uint8Array(raw.length);
            for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            var json = new TextDecoder('utf-8').decode(bytes);
            return JSON.parse(json);
        } catch (e) {
            return null;
        }
    }

    /** Expiración del token en ms (epoch) o null. */
    function jwtExpiry(token) {
        var payload = jwtPayload(token);
        if (!payload || !payload.exp) return null;
        return Number(payload.exp) * 1000;
    }

    /** Rampa de volumen suave (HTMLMediaElement.volume no anima solo). */
    function fadeVolume(media, target, ms) {
        if (!media) return 0;
        var id = (media.__fadeId || 0) + 1;
        media.__fadeId = id;
        var to = clamp(Number(target) || 0, 0, 1);
        var from = clamp(Number(media.volume) || 0, 0, 1);
        var dur = Math.max(1, ms || 260);
        var t0 = (global.performance && performance.now) ? performance.now() : Date.now();

        function step(now) {
            if (media.__fadeId !== id) return;
            var t = clamp(((now || Date.now()) - t0) / dur, 0, 1);
            var eased = t * t * (3 - 2 * t);
            media.volume = clamp(from + (to - from) * eased, 0, 1);
            if (t < 1) global.requestAnimationFrame(step);
        }

        global.requestAnimationFrame(step);
        return id;
    }

    function fadeOutAndPause(media, ms) {
        if (!media) return;
        var id = fadeVolume(media, 0, ms || 200);
        global.setTimeout(function () {
            if (media.__fadeId !== id) return; // otra operación tomó el control
            if (media.volume > 0.01) return;
            try {
                media.pause();
            } catch (e) { /* noop */ }
        }, (ms || 200) + 60);
    }

    /** Espera a que un elemento de audio esté "desbloqueado". */
    function safePlay(media) {
        if (!media) return Promise.reject(new Error('media_missing'));
        try {
            var p = media.play();
            if (p && typeof p.then === 'function') return p;
            return Promise.resolve();
        } catch (e) {
            return Promise.reject(e);
        }
    }

    /** Mantiene la pantalla encendida (Tizen / Wake Lock API). */
    var wakeLock = null;

    function keepAwake() {
        try {
            if (global.tizen && global.tizen.power) {
                tizen.power.request('SCREEN', 'SCREEN_NORMAL');
            }
        } catch (e) { /* noop */ }

        if (global.navigator && 'wakeLock' in global.navigator) {
            var acquire = function () {
                global.navigator.wakeLock.request('screen').then(function (lock) {
                    wakeLock = lock;
                    lock.addEventListener('release', function () {
                        wakeLock = null;
                        global.setTimeout(acquire, 1500);
                    });
                }).catch(function () { /* noop */ });
            };
            acquire();
            document.addEventListener('visibilitychange', function () {
                if (document.visibilityState === 'visible' && !wakeLock) acquire();
            });
        }
    }

    /* ---------------------------------------------------------
       Log en memoria para el panel de diagnóstico
       --------------------------------------------------------- */
    var logEntries = [];
    var logListeners = [];

    function log(level, message, data) {
        var entry = {
            t: Date.now(),
            level: level || 'info',
            message: String(message || ''),
            data: data,
        };
        logEntries.push(entry);
        if (logEntries.length > 300) logEntries.shift();

        var fn = level === 'error' ? console.error : (level === 'warn' ? console.warn : console.log);
        try {
            if (data !== undefined) fn('[WappiaTV]', message, data);
            else fn('[WappiaTV]', message);
        } catch (e) { /* noop */ }

        for (var i = 0; i < logListeners.length; i++) {
            try {
                logListeners[i](entry);
            } catch (e) { /* noop */ }
        }
    }

    function getLog() {
        return logEntries.slice();
    }

    function onLog(fn) {
        if (typeof fn === 'function') logListeners.push(fn);
    }

    WApp.utils = {
        $: $,
        $$: $$,
        clamp: clamp,
        pad2: pad2,
        formatClock: formatClock,
        formatTime: formatTime,
        formatAgo: formatAgo,
        formatCountdown: formatCountdown,
        formatDuration: formatDuration,
        sleep: sleep,
        jwtPayload: jwtPayload,
        jwtExpiry: jwtExpiry,
        fadeVolume: fadeVolume,
        fadeOutAndPause: fadeOutAndPause,
        safePlay: safePlay,
        keepAwake: keepAwake,
        log: log,
        getLog: getLog,
        onLog: onLog,
    };

})(window);
