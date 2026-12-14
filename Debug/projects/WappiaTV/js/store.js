/* ============================================================
   store.js · Sesión persistente
   ------------------------------------------------------------
   El token se guarda cifrado con AES-GCM. La clave se crea en
   el dispositivo y se almacena como CryptoKey NO exportable en
   IndexedDB: aunque alguien copie el localStorage, no puede
   descifrar el token sin la clave del dispositivo.
   Si WebCrypto / IndexedDB no están disponibles (webviews muy
   antiguos) se degrada a un guardado ofuscado y se registra un
   aviso en el log.
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};
    var U = WApp.utils;

    var LS_KEY = 'wappia.session.v1';
    var DB_NAME = 'wappia-secure-v1';
    var DB_STORE = 'keys';
    var KEY_ID = 'session-key';

    var dbPromise = null;
    var keyPromise = null;
    var degradedWarned = false;

    function hasCrypto() {
        return !!(global.crypto && global.crypto.subtle && global.crypto.getRandomValues && global.indexedDB);
    }

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve, reject) {
            var req = global.indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
            };
            req.onsuccess = function () {
                resolve(req.result);
            };
            req.onerror = function () {
                reject(req.error || new Error('idb_open_failed'));
            };
        });
        return dbPromise;
    }

    function idbGet(key) {
        return openDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(DB_STORE, 'readonly');
                var req = tx.objectStore(DB_STORE).get(key);
                req.onsuccess = function () {
                    resolve(req.result);
                };
                req.onerror = function () {
                    reject(req.error);
                };
            });
        });
    }

    function idbPut(key, value) {
        return openDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(DB_STORE, 'readwrite');
                tx.objectStore(DB_STORE).put(value, key);
                tx.oncomplete = function () {
                    resolve(true);
                };
                tx.onerror = function () {
                    reject(tx.error);
                };
            });
        });
    }

    function getKey() {
        if (keyPromise) return keyPromise;
        keyPromise = idbGet(KEY_ID).then(function (existing) {
            if (existing) return existing;
            return global.crypto.subtle.generateKey(
                { name: 'AES-GCM', length: 256 },
                false, // no exportable
                ['encrypt', 'decrypt']
            ).then(function (key) {
                return idbPut(KEY_ID, key).then(function () {
                    return key;
                });
            });
        });
        return keyPromise;
    }

    function toB64(bytes) {
        var bin = '';
        var arr = new Uint8Array(bytes);
        for (var i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
        return global.btoa(bin);
    }

    function fromB64(str) {
        var bin = global.atob(str);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function encodeUtf8(text) {
        return new TextEncoder().encode(text);
    }

    function decodeUtf8(bytes) {
        return new TextDecoder('utf-8').decode(bytes);
    }

    function warnDegraded() {
        if (degradedWarned) return;
        degradedWarned = true;
        U.log('warn', 'Cifrado no disponible en este dispositivo: la sesión se guarda ofuscada.');
    }

    function degradedSave(session) {
        warnDegraded();
        var payload = { d: true, value: global.btoa(unescape(encodeURIComponent(JSON.stringify(session)))) };
        global.localStorage.setItem(LS_KEY, JSON.stringify(payload));
        return true;
    }

    function degradedLoad() {
        try {
            var raw = global.localStorage.getItem(LS_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (parsed && parsed.d && parsed.value) {
                return JSON.parse(decodeURIComponent(escape(global.atob(parsed.value))));
            }
        } catch (e) { /* noop */ }
        return null;
    }

    var session = {
        /** Guarda la sesión (token de TV + datos del dispositivo). */
        save: function (data) {
            if (!data || !data.token) return Promise.resolve(false);
            var clean = {};
            for (var key in data) {
                if (Object.prototype.hasOwnProperty.call(data, key)) clean[key] = data[key];
            }
            clean.savedAt = Date.now();

            if (!hasCrypto()) {
                degradedSave(clean);
                return Promise.resolve(true);
            }

            return getKey().then(function (key) {
                var iv = global.crypto.getRandomValues(new Uint8Array(12));
                return global.crypto.subtle.encrypt(
                    { name: 'AES-GCM', iv: iv },
                    key,
                    encodeUtf8(JSON.stringify(clean))
                ).then(function (cipher) {
                    var payload = {
                        v: 1,
                        iv: toB64(iv),
                        data: toB64(cipher),
                        savedAt: clean.savedAt,
                    };
                    global.localStorage.setItem(LS_KEY, JSON.stringify(payload));
                    return true;
                });
            }).catch(function (err) {
                U.log('warn', 'No se pudo cifrar la sesión, se guarda ofuscada.', { error: String(err) });
                return degradedSave(clean);
            });
        },

        /** Recupera la sesión guardada o null. */
        load: function () {
            var raw = null;
            try {
                raw = global.localStorage.getItem(LS_KEY);
            } catch (e) {
                return Promise.resolve(null);
            }
            if (!raw) return Promise.resolve(null);

            var parsed = null;
            try {
                parsed = JSON.parse(raw);
            } catch (e) {
                return Promise.resolve(null);
            }
            if (!parsed) return Promise.resolve(null);

            if (parsed.d) return Promise.resolve(degradedLoad());
            if (!hasCrypto()) return Promise.resolve(null);

            return getKey().then(function (key) {
                return global.crypto.subtle.decrypt(
                    { name: 'AES-GCM', iv: fromB64(parsed.iv) },
                    key,
                    fromB64(parsed.data)
                ).then(function (plain) {
                    return JSON.parse(decodeUtf8(new Uint8Array(plain)));
                });
            }).catch(function () {
                // Clave perdida o payload corrupto: descartar sesión.
                session.clear();
                return null;
            });
        },

        clear: function () {
            try {
                global.localStorage.removeItem(LS_KEY);
            } catch (e) { /* noop */ }
        },
    };

    WApp.session = session;

})(window);
