/* ============================================================
   config.js · Configuración de la aplicación
   ------------------------------------------------------------
   Prioridad: window.WAPPIA_CONFIG > ajustes guardados > defaults.
   Para cambiar el servidor en producción sin tocar el código,
   define window.WAPPIA_CONFIG antes de cargar los scripts:

     <script>window.WAPPIA_CONFIG = {
       apiBaseUrl: "https://mi-servidor.example.com",
       refreshMinutes: 7
     };</script>
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};

    var STORAGE_KEY = 'wappia.settings.v1';

    var DEFAULTS = {
        // Servidor de producción (parametrizable)
        apiBaseUrl: 'https://tiendabot-production.up.railway.app',
        // Cada cuánto se pide /advertising/feed (5–10 min recomendado)
        refreshMinutes: 7,
        // Refresco al terminar cada ciclo, con separación mínima
        cycleRefreshMinSeconds: 30,
        // Tiempo máximo por petición HTTP
        requestTimeoutMs: 15000,
        // Renovar el token cuando le queden menos de N ms (solo paneles)
        tokenRefreshLeadMs: 120000,
        // Nombre que se envía al vincular la TV
        deviceName: 'TV mostrador',
        // Modo demo con datos ficticios (?demo=1)
        demo: false,
        // Logo de marca Wappia en pantalla (desactivado por decisión de diseño)
        showBrand: false,
        // Tarjeta "Pide por WhatsApp" con QR (fuera de esta versión)
        showWhatsapp: false,
        version: '1.1.6',
    };

    var state = null;

    function readOverrides() {
        var env = global.WAPPIA_CONFIG && typeof global.WAPPIA_CONFIG === 'object' ? global.WAPPIA_CONFIG : {};
        var saved = {};
        try {
            var raw = global.localStorage.getItem(STORAGE_KEY);
            if (raw) saved = JSON.parse(raw) || {};
        } catch (e) {
            saved = {};
        }
        return { env: env, saved: saved };
    }

    function sanitizeUrl(url) {
        var v = String(url || '').trim().replace(/\/+$/, '');
        if (!/^https?:\/\/[^\s]+$/i.test(v)) return null;
        return v;
    }

    var config = {
        init: function () {
            var o = readOverrides();
            var merged = {};
            var k;
            for (k in DEFAULTS) {
                if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) merged[k] = DEFAULTS[k];
            }
            for (k in o.env) {
                if (Object.prototype.hasOwnProperty.call(o.env, k)) merged[k] = o.env[k];
            }

            // Ajustes guardados desde la pantalla de ajustes
            if (sanitizeUrl(o.saved.apiBaseUrl)) merged.apiBaseUrl = sanitizeUrl(o.saved.apiBaseUrl);
            var mins = Number(o.saved.refreshMinutes);
            if (isFinite(mins) && mins >= 1 && mins <= 60) merged.refreshMinutes = Math.round(mins);
            if (o.saved.deviceName) merged.deviceName = String(o.saved.deviceName).slice(0, 40);

            merged.apiBaseUrl = sanitizeUrl(merged.apiBaseUrl) || DEFAULTS.apiBaseUrl;
            merged.refreshMinutes = Math.min(60, Math.max(1, Number(merged.refreshMinutes) || DEFAULTS.refreshMinutes));
            merged.demo = !!merged.demo || /(\?|&)demo=1\b/.test(String(global.location.search || ''));
            merged.version = String(merged.version || DEFAULTS.version);

            state = merged;
            return state;
        },

        get: function () {
            if (!state) config.init();
            return state;
        },

        /** Guarda ajustes editables por el usuario y refresca la config. */
        save: function (partial) {
            var next = {};
            if (sanitizeUrl(partial.apiBaseUrl)) next.apiBaseUrl = sanitizeUrl(partial.apiBaseUrl);
            var mins = Number(partial.refreshMinutes);
            if (isFinite(mins) && mins >= 1 && mins <= 60) next.refreshMinutes = Math.round(mins);
            if (partial.deviceName != null) {
                next.deviceName = String(partial.deviceName).trim().slice(0, 40) || DEFAULTS.deviceName;
            }

            try {
                global.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            } catch (e) {
                /* almacenamiento no disponible */
            }
            return config.init();
        },

        /** Restablece los ajustes guardados. */
        reset: function () {
            try {
                global.localStorage.removeItem(STORAGE_KEY);
            } catch (e) { /* noop */ }
            return config.init();
        },
    };

    WApp.config = config;

})(window);
