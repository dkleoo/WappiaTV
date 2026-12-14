/* ============================================================
   cache.js · Caché del feed y de los medios
   ------------------------------------------------------------
   - Feed: última respuesta de /advertising/feed en localStorage.
   - Medios: Cache API (precarga en segundo plano). Si el bucket
     no envía CORS, la precarga se omite y se usa la caché HTTP
     normal del webview; el reproductor reintenta vía red.
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};
    var U = WApp.utils;

    var FEED_KEY = 'wappia.feed.v1';
    var MEDIA_CACHE = 'wappia-media-v1';
    var MEDIA_TTL_MS = 24 * 60 * 60 * 1000;
    var objectUrls = {};

    function hasLocalStorage() {
        try {
            var k = '__wappia_probe__';
            global.localStorage.setItem(k, '1');
            global.localStorage.removeItem(k);
            return true;
        } catch (e) {
            return false;
        }
    }

    function saveFeed(feed, meta) {
        if (!hasLocalStorage() || !feed) return false;
        try {
            var payload = {
                savedAt: Date.now(),
                uid: meta && meta.uid != null ? meta.uid : null,
                feed: {
                    items: Array.isArray(feed.items) ? feed.items : [],
                    settings: feed.settings || {},
                    totalSeconds: feed.totalSeconds || 0,
                },
            };
            global.localStorage.setItem(FEED_KEY, JSON.stringify(payload));
            return true;
        } catch (e) {
            U.log('warn', 'No se pudo guardar el feed en caché', { error: String(e) });
            return false;
        }
    }

    function loadFeed(uid) {
        if (!hasLocalStorage()) return null;
        try {
            var raw = global.localStorage.getItem(FEED_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (!parsed || !parsed.feed || !Array.isArray(parsed.feed.items)) return null;
            if (uid != null && parsed.uid != null && String(parsed.uid) !== String(uid)) return null;
            return parsed;
        } catch (e) {
            return null;
        }
    }

    function clearFeed() {
        try {
            global.localStorage.removeItem(FEED_KEY);
        } catch (e) { /* noop */ }
    }

    function hasCacheApi() {
        return !!(global.caches && typeof global.caches.open === 'function' && global.fetch);
    }

    /** Descarga y guarda un medio. Devuelve true si quedó en caché. */
    function cacheMedia(url) {
        if (!hasCacheApi() || !url) return Promise.resolve(false);
        var opts = { mode: 'cors', credentials: 'omit', cache: 'no-store' };
        return global.caches.open(MEDIA_CACHE).then(function (cache) {
            return cache.match(url).then(function (hit) {
                if (hit) return true;
                return global.fetch(url, opts).then(function (res) {
                    if (!res || !res.ok) return false;
                    return cache.put(url, res.clone()).then(function () {
                        return true;
                    });
                });
            });
        }).catch(function () {
            return false;
        });
    }

    /** Precarga en segundo plano un conjunto de URLs con concurrencia limitada. */
    function warmMedia(urls, concurrency) {
        if (!hasCacheApi() || !urls || !urls.length) return Promise.resolve({ ok: 0, fail: 0 });
        var queue = urls.filter(Boolean).slice(0, 24);
        var limit = Math.max(1, concurrency || 3);
        var ok = 0;
        var fail = 0;
        var active = 0;
        var index = 0;

        return new Promise(function (resolve) {
            function next() {
                if (index >= queue.length && active === 0) {
                    if (ok + fail === queue.length) {
                        U.log(ok ? 'info' : 'warn', 'Precarga de medios finalizada', { ok: ok, fail: fail });
                    }
                    resolve({ ok: ok, fail: fail });
                    return;
                }
                while (active < limit && index < queue.length) {
                    (function (url) {
                        active++;
                        cacheMedia(url).then(function (saved) {
                            if (saved) ok++;
                            else fail++;
                        }).catch(function () {
                            fail++;
                        }).then(function () {
                            active--;
                            next();
                        });
                    })(queue[index++]);
                }
            }
            next();
        });
    }

    /** Devuelve un objectURL desde la caché de medios o null. */
    function getMediaObjectUrl(url) {
        if (!url) return Promise.resolve(null);
        if (objectUrls[url]) return Promise.resolve(objectUrls[url]);
        if (!hasCacheApi()) return Promise.resolve(null);

        return global.caches.open(MEDIA_CACHE).then(function (cache) {
            return cache.match(url).then(function (hit) {
                if (!hit) return null;
                return hit.blob().then(function (blob) {
                    if (!blob || !blob.size) return null;
                    var objectUrl = URL.createObjectURL(blob);
                    objectUrls[url] = objectUrl;
                    return objectUrl;
                });
            });
        }).catch(function () {
            return null;
        });
    }

    /** Borra medios antiguos (por cabecera Date o por nombre). */
    function pruneMedia() {
        if (!hasCacheApi()) return Promise.resolve(false);
        return global.caches.open(MEDIA_CACHE).then(function (cache) {
            return cache.keys().then(function (requests) {
                var cutoff = Date.now() - MEDIA_TTL_MS;
                return Promise.all(requests.map(function (req) {
                    return cache.match(req).then(function (res) {
                        if (!res) return null;
                        var date = Date.parse(res.headers.get('date') || res.headers.get('last-modified') || '');
                        if (isFinite(date) && date < cutoff) return cache.delete(req);
                        return null;
                    });
                }));
            });
        }).then(function () {
            return true;
        }).catch(function () {
            return false;
        });
    }

    function clearAll() {
        clearFeed();
        Object.keys(objectUrls).forEach(function (k) {
            try {
                URL.revokeObjectURL(objectUrls[k]);
            } catch (e) { /* noop */ }
            delete objectUrls[k];
        });
        if (hasCacheApi()) {
            return global.caches.delete(MEDIA_CACHE).catch(function () { /* noop */ });
        }
        return Promise.resolve();
    }

    function info() {
        var feed = loadFeed(null);
        return {
            hasFeed: !!feed,
            savedAt: feed ? feed.savedAt : 0,
            items: feed && feed.feed && feed.feed.items ? feed.feed.items.length : 0,
            media: hasCacheApi(),
        };
    }

    WApp.cache = {
        saveFeed: saveFeed,
        loadFeed: loadFeed,
        clearFeed: clearFeed,
        clearAll: clearAll,
        warmMedia: warmMedia,
        cacheMedia: cacheMedia,
        getMediaObjectUrl: getMediaObjectUrl,
        pruneMedia: pruneMedia,
        info: info,
    };

})(window);
