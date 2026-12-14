/* ============================================================
   api.js · Cliente HTTP de la API de publicidad
   ------------------------------------------------------------
   Endpoints:
     POST /auth/login
     POST /auth/refresh
     GET  /advertising/feed
     GET  /advertising/{id}/media   (opcional)

   - Envía Authorization: Bearer <token> en llamadas autenticadas.
   - Renueva el token de forma proactiva y también tras un 401.
   - Una sola renovación concurrente (single-flight).
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};
    var U = WApp.utils;

    function apiError(status, code, mensaje, extra) {
        var err = new Error(mensaje || code || ('HTTP ' + status));
        err.name = 'ApiError';
        err.status = status || 0;
        err.code = code || 'unknown_error';
        err.mensaje = mensaje || '';
        err.isApiError = true;
        if (extra) {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) err[k] = extra[k];
            }
        }
        return err;
    }

    function ApiClient(config) {
        this.config = config || WApp.config.get();
        this.session = null;
        this.device = false;
        this._refreshPromise = null;
        this.onSession = null;   // function(session)
        this.onAuthLost = null;  // function(err)
    }

    ApiClient.prototype.baseUrl = function () {
        return String(this.config.apiBaseUrl || '').replace(/\/+$/, '');
    };

    ApiClient.prototype.setSession = function (session) {
        this.session = session || null;
        this.device = !!(session && session.kind === 'device');
        return this;
    };

    ApiClient.prototype.token = function () {
        return this.session && this.session.token ? this.session.token : null;
    };

    ApiClient.prototype._authLost = function (err) {
        if (typeof this.onAuthLost === 'function') {
            try {
                this.onAuthLost(err);
            } catch (e) {
                U.log('error', 'Error en onAuthLost', { error: String(e) });
            }
        }
    };

    /**
     * Petición base.
     * opts: { method, body, auth, attempts }
     */
    ApiClient.prototype.request = function (path, opts) {
        var self = this;
        opts = opts || {};
        var url = this.baseUrl() + path;
        var method = (opts.method || 'GET').toUpperCase();
        var attempts = opts.attempts != null ? opts.attempts : (method === 'GET' ? 2 : 1);
        var used = 0;

        function run() {
            used++;
            var controller = null;
            var timer = null;
            try {
                controller = new AbortController();
                timer = global.setTimeout(function () {
                    try {
                        controller.abort();
                    } catch (e) { /* noop */ }
                }, self.config.requestTimeoutMs || 15000);
            } catch (e) {
                controller = null;
            }

            var headers = { 'Accept': 'application/json' };
            if (opts.body != null) headers['Content-Type'] = 'application/json';
            if (opts.auth !== false && self.token()) headers['Authorization'] = 'Bearer ' + self.token();

            var init = {
                method: method,
                headers: headers,
                cache: 'no-store',
                mode: 'cors',
                credentials: 'omit',
            };
            if (opts.body != null) init.body = JSON.stringify(opts.body);
            if (controller) init.signal = controller.signal;

            return global.fetch(url, init).then(function (res) {
                if (timer) global.clearTimeout(timer);
                return res.text().then(function (text) {
                    var data = null;
                    if (text) {
                        try {
                            data = JSON.parse(text);
                        } catch (e) {
                            data = null;
                        }
                    }
                    if (res.ok) return data;

                    var code = (data && data.error) || ('http_' + res.status);
                    var mensaje = (data && data.mensaje) || '';
                    throw apiError(res.status, code, mensaje, { data: data });
                });
            }).catch(function (err) {
                if (timer) global.clearTimeout(timer);
                if (err && err.isApiError) throw err;

                var aborted = err && (err.name === 'AbortError');
                var detail = err && err.message
                    ? String(err.message)
                    : (err && err.name ? String(err.name) : 'fetch failed');
                var netErr = apiError(0, aborted ? 'timeout' : 'network_error',
                    aborted ? 'La red no respondió a tiempo.' : 'Sin conexión con el servidor.',
                    { network: true, cause: err, detail: detail, url: url });

                if (used < attempts) {
                    var delay = 500 * used + Math.round(Math.random() * 300);
                    return U.sleep(delay).then(run);
                }
                throw netErr;
            });
        }

        return run();
    };

    /** Renueva el token usando POST /auth/refresh. */
    ApiClient.prototype.refresh = function (force) {
        var self = this;
        if (this.device) {
            return Promise.reject(apiError(400, 'device_session', 'La sesión de TV no se renueva.'));
        }
        if (this._refreshPromise) return this._refreshPromise;
        if (!this.token()) {
            return Promise.reject(apiError(401, 'missing_token', 'No hay token para renovar.'));
        }

        this._refreshPromise = this.request('/auth/refresh', { method: 'POST', auth: true, attempts: 2 })
            .then(function (data) {
                if (!data || !data.token) {
                    throw apiError(500, 'invalid_refresh', 'Respuesta de renovación inválida.');
                }
                var merged = {};
                var k;
                if (self.session) {
                    for (k in self.session) {
                        if (Object.prototype.hasOwnProperty.call(self.session, k)) merged[k] = self.session[k];
                    }
                }
                for (k in data) {
                    if (Object.prototype.hasOwnProperty.call(data, k)) merged[k] = data[k];
                }
                self.session = merged;
                if (typeof self.onSession === 'function') {
                    try {
                        self.onSession(merged);
                    } catch (e) {
                        U.log('warn', 'No se pudo persistir la sesión renovada', { error: String(e) });
                    }
                }
                var exp = U.jwtExpiry(merged.token);
                U.log('info', 'Token renovado', { expira: exp ? new Date(exp).toISOString() : '—' });
                return merged;
            })
            .then(function (result) {
                self._refreshPromise = null;
                return result;
            }, function (err) {
                self._refreshPromise = null;
                if (force) U.log('warn', 'Renovación de token fallida', { code: err && err.code });
                throw err;
            });

        return this._refreshPromise;
    };

    /** Renueva sólo si el token está por expirar. */
    ApiClient.prototype.ensureFreshToken = function () {
        if (this.device || (this.session && this.session.kind === 'device')) {
            return Promise.resolve(this.session);
        }
        var exp = U.jwtExpiry(this.token());
        var lead = this.config.tokenRefreshLeadMs || 120000;
        if (!exp || exp - Date.now() > lead) return Promise.resolve(this.session);
        return this.refresh(false).catch(function (err) {
            // Si falla por red se sigue usando el token actual.
            if (err && (err.code === 'network_error' || err.code === 'timeout')) {
                U.log('warn', 'No se pudo renovar el token (red).', { code: err.code });
                return null;
            }
            throw err;
        });
    };

    /** Petición autenticada con reintento en 401 (renueva y repite). */
    ApiClient.prototype.authed = function (path, opts) {
        var self = this;
        var options = {};
        var k;
        for (k in opts || {}) {
            if (Object.prototype.hasOwnProperty.call(opts, k)) options[k] = opts[k];
        }
        options.auth = true;
        options._retried = false;

        return this.ensureFreshToken().then(function () {
            return self.request(path, options);
        }).catch(function (err) {
            var isAuth = err && (err.status === 401 || err.status === 403);
            if (!isAuth || options._retried) {
                if (err && err.status === 401) self._authLost(err);
                throw err;
            }
            // La sesión de TV (token de dispositivo) no se renueva:
            // si el token deja de ser válido, hay que volver a vincular.
            if (self.device || (self.session && self.session.kind === 'device')) {
                if (err.status === 401) self._authLost(err);
                throw err;
            }
            options._retried = true;
            return self.refresh(true).then(function () {
                return self.request(path, options);
            }).catch(function (err2) {
                if (err2 && (err2.status === 401 || err2.status === 403)) self._authLost(err2);
                throw err2;
            });
        });
    };

    /* ---------------- Endpoints ---------------- */

    /** Vincula la TV con el código generado en el panel. */
    ApiClient.prototype.pair = function (code, name) {
        var self = this;
        return this.request('/tv/pair', {
            method: 'POST',
            auth: false,
            body: { code: String(code || ''), name: String(name || 'TV') },
        }).then(function (data) {
            if (!data || !data.token) {
                throw apiError(500, 'invalid_pair', 'El servidor no devolvió un token de TV.');
            }
            var session = {
                token: data.token,
                storeId: data.storeId,
                deviceId: data.deviceId,
                name: data.name || name || 'TV',
                storeName: data.storeName || data.store || null,
                kind: 'device',
            };
            self.session = session;
            self.device = true;
            U.log('info', 'TV vinculada', {
                deviceId: session.deviceId,
                storeId: session.storeId,
                nombre: session.name,
            });
            return session;
        });
    };

    ApiClient.prototype.login = function (correo, password) {
        var self = this;
        return this.request('/auth/login', {
            method: 'POST',
            auth: false,
            body: { correo: correo, password: password },
        }).then(function (data) {
            if (!data || !data.token) {
                throw apiError(500, 'invalid_response', 'El servidor no devolvió un token.');
            }
            self.session = data;
            var exp = U.jwtExpiry(data.token);
            U.log('info', 'Sesión iniciada', { uid: data.uid, correo: data.correo, expira: exp ? new Date(exp).toISOString() : '—' });
            return data;
        });
    };

    ApiClient.prototype.getFeed = function () {
        return this.authed('/advertising/feed').then(function (data) {
            if (!data || !Array.isArray(data.items)) {
                throw apiError(500, 'invalid_feed', 'El feed recibido no tiene el formato esperado.');
            }
            return data;
        });
    };

    /** Verifica el token de TV y devuelve storeId/validez. */
    ApiClient.prototype.me = function () {
        return this.authed('/tv/me');
    };

    ApiClient.prototype.getMedia = function (id) {
        return this.authed('/advertising/' + encodeURIComponent(id) + '/media');
    };

    /** Comprobación de conectividad sin sesión (para ajustes y diagnóstico). */
    ApiClient.prototype.probe = function (baseUrl) {
        var url = String(baseUrl || '').replace(/\/+$/, '') + '/advertising/feed';
        var controller = null;
        var timer = null;

        try {
            controller = new AbortController();
            timer = global.setTimeout(function () {
                try {
                    controller.abort();
                } catch (e) { /* noop */ }
            }, 8000);
        } catch (e) {
            controller = null;
        }

        var init = { method: 'GET', cache: 'no-store', mode: 'cors', credentials: 'omit' };
        if (controller) init.signal = controller.signal;

        return global.fetch(url, init).then(function (res) {
            if (timer) global.clearTimeout(timer);
            return { ok: true, status: res.status, url: url };
        }, function (err) {
            if (timer) global.clearTimeout(timer);
            return {
                ok: false,
                status: 0,
                url: url,
                error: err && err.message ? String(err.message) : 'fetch failed',
            };
        });
    };

    WApp.ApiClient = ApiClient;
    WApp.apiError = apiError;

})(window);
