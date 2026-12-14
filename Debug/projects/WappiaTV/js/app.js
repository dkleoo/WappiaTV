/* ============================================================
   app.js · Orquestador
   ------------------------------------------------------------
   · Vinculación de la TV con código de 6 dígitos (POST /tv/pair)
   · Token de dispositivo persistente (sin login de usuario)
   · Feed (red → caché), refresco periódico y por ciclo
   · Teclado/control remoto, diagnóstico y ajustes
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp;
    var U = WApp.utils;
    var ui = WApp.ui;

    var S = {
        session: null,
        pendingSession: null,
        connecting: false,
        pairBusy: false,
        api: null,
        player: null,
        refreshMs: 7 * 60 * 1000,
        lastFeedAt: 0,
        nextFeedAt: 0,
        dbFailures: 0,
        feedSource: '—',
        hasFeed: false,
        wasOffline: false,
        lastError: null,
        loading: false,
        refreshingToken: false,
        tickId: null,
        audioPrimed: false,
        logoutGuard: false,
    };

    /* =========================================================
       Arranque
       ========================================================= */

    function boot() {
        WApp.config.init();
        fitViewport();
        global.addEventListener('resize', fitViewport);
        global.addEventListener('orientationchange', fitViewport);

        ui.init();
        S.refreshMs = WApp.config.get().refreshMinutes * 60000;

        S.player = new WApp.AdPlayer({
            onStatus: function (state) {
                S.playerState = state;
            },
            onCycleEnd: maybeRefreshOnCycleEnd,
            onAudioBlocked: function () {
                ui.showAudioHint(true);
            },
        });
        WApp.player = S.player;

        S.api = makeApi();

        bindEvents();
        bindKeys();
        startTicks();

        S.player.setIdle('Cargando publicidad', 'Conectando con la tienda');

        U.log('info', 'WappiaTV iniciando', {
            version: WApp.config.get().version,
            api: WApp.config.get().apiBaseUrl,
            demo: WApp.config.get().demo,
        });

        if (!WApp.config.get().demo) {
            S.api.probe(WApp.config.get().apiBaseUrl).then(function (res) {
                if (res.ok) {
                    U.log('info', 'Conectividad API: HTTP ' + res.status, { url: res.url });
                } else {
                    U.log('warn', 'API no alcanzable desde la app', { url: res.url, detail: res.error });
                }
            });
        }

        WApp.session.load().then(function (saved) {
            if (saved && saved.token && saved.kind === 'device') {
                U.log('info', 'TV vinculada encontrada', {
                    deviceId: saved.deviceId,
                    nombre: saved.name,
                });
                startSession(saved);
            } else {
                if (saved && saved.token) {
                    // Sesión antigua de usuario: ya no se usa.
                    WApp.session.clear();
                }
                ui.show('pair');
            }
        }).catch(function (err) {
            U.log('warn', 'No se pudo recuperar la sesión', { error: String(err) });
            ui.show('pair');
        });

        global.setTimeout(function () {
            WApp.cache.pruneMedia();
        }, 6000);
    }

    function fitViewport() {
        var v = document.getElementById('viewport');
        if (!v) return;
        var scale = Math.min(global.innerWidth / 1920, global.innerHeight / 1080) || 1;
        v.style.setProperty('--scale', String(scale));
    }

    function makeApi() {
        var cfg = WApp.config.get();
        var api = cfg.demo ? new WApp.MockApi(cfg) : new WApp.ApiClient(cfg);

        api.onSession = function (session) {
            S.session = session;
            WApp.session.save(session);
        };
        api.onAuthLost = function (err) {
            handleAuthLost(err);
        };
        if (S.session) api.setSession(S.session);
        return api;
    }

    function storeLabel(session) {
        if (!session) return 'Tienda';
        return session.storeName || session.name || 'Tienda';
    }

    function deviceLabel(session) {
        if (!session) return 'TV';
        return session.name || 'TV';
    }

    /* =========================================================
       Vinculación
       ========================================================= */

    function handlePair() {
        if (S.pairBusy) return;

        var code = ui.getPairCode();
        if (code.length !== 6) {
            ui.setPairError('Escribe el código de 6 dígitos que aparece en el panel.');
            return;
        }

        S.pairBusy = true;
        ui.setPairBusy(true);
        ui.clearPairError();

        var name = WApp.config.get().deviceName || 'TV mostrador';

        S.api.pair(code, name).then(function (session) {
            return WApp.session.save(session).then(function () {
                S.pairBusy = false;
                ui.setPairBusy(false);
                ui.clearPairCode();

                S.pendingSession = session;
                S.connecting = true;

                var label = session.storeName
                    ? session.storeName + ' · ' + deviceLabel(session)
                    : deviceLabel(session);
                ui.showConnected(label);

                global.setTimeout(function () {
                    if (S.pendingSession !== session) return;
                    startSession(session);
                }, 3100);
            });
        }).catch(function (err) {
            S.pairBusy = false;
            ui.setPairBusy(false);
            U.log('error', 'Vinculación fallida', {
                code: err && err.code,
                status: err && err.status,
                mensaje: err && err.mensaje,
                detail: err && err.detail,
                url: err && err.url,
            });

            var message = describePairError(err);
            var codeErrors = {
                invalid_code: true,
                invalid_code_format: true,
                code_not_found: true,
                code_expired: true,
                code_locked: true,
            };
            if (err && codeErrors[err.code]) {
                ui.clearPairCode();
                ui.setPairError(message);
                ui.focusFirstPadKey();
            } else {
                ui.setPairError(message);
            }
        });
    }

    function describePairError(err) {
        if (!err) return 'Error inesperado. Intenta de nuevo.';
        switch (err.code) {
            case 'invalid_code_format':
                return 'El código debe tener 6 dígitos. Pídelo de nuevo en el panel.';
            case 'code_not_found':
                return 'El código no existe o fue regenerado. Pide uno nuevo en el panel.';
            case 'code_expired':
                return 'El código expiró (10 minutos). Pide uno nuevo en el panel.';
            case 'code_locked':
                return 'Demasiados intentos. Pide un código nuevo en el panel.';
            case 'invalid_code':
                return 'El código no es válido o expiró. Pide uno nuevo en el panel.';
            case 'invalid_token':
            case 'unauthorized':
                return 'El servidor rechazó la vinculación. Revisa que /tv/pair esté desplegado y sea público.';
            case 'module_disabled':
                return 'La tienda no tiene el plan de ventas (POS) activo.';
            case 'database_unavailable':
            case 'service_unavailable':
                return 'Servicio no disponible. Intenta de nuevo en unos segundos.';
            case 'invalid_body':
                return 'Código inválido. Escríbelo de nuevo.';
            case 'invalid_pair':
                return 'El servidor no devolvió un token de TV.';
            case 'http_404':
            case 'not_found':
                return 'El servidor no tiene desplegado /tv/pair. Actualiza el backend.';
            case 'network_error':
                return 'No se pudo conectar con el servidor.';
            case 'timeout':
                return 'El servidor tardó demasiado en responder.';
            default:
                return err.mensaje || ('Error inesperado (' + (err.code || err.status || 'desconocido') + ').');
        }
    }

    function startSession(session) {
        S.session = session;
        S.pendingSession = null;
        S.connecting = false;
        S.api = makeApi();
        S.api.setSession(session);
        S.hasFeed = false;
        S.wasOffline = false;
        S.lastError = null;
        S.feedSource = '—';
        S.lastFeedAt = 0;
        S.refreshMs = WApp.config.get().refreshMinutes * 60000;

        S.player.setStoreName(storeLabel(session));
        S.player.setFeed({ items: [], settings: {} }, { immediate: true });
        S.player.setIdle('Cargando publicidad', 'Conectando con la tienda');

        ui.show('player');
        ui.showAudioHint(false);
        S.player.start();

        requestFullscreen();
        loadFeed({ immediate: true, reason: 'start' });

        // Verificación opcional recomendada del token de TV.
        S.api.me().then(function (me) {
            if (!me || me.valid === false) {
                handleAuthLost({ status: 401, code: 'invalid_tv_token' });
                return;
            }
            if (me.storeId != null) S.session.storeId = me.storeId;
            if (me.storeName) {
                S.session.storeName = me.storeName;
                S.player.setStoreName(me.storeName);
            }
            if (me.name) S.session.name = me.name;
            WApp.session.save(S.session);
            if (ui.diagOpen) ui.renderDiag(buildDiag());
        }).catch(function (err) {
            if (err && err.status === 401) {
                handleAuthLost(err);
                return;
            }
            U.log('warn', 'No se pudo verificar /tv/me; se sigue con el feed', {
                code: err && err.code,
            });
        });

        U.log('info', 'TV vinculada y reproduciendo', {
            deviceId: session.deviceId,
            storeId: session.storeId,
            nombre: session.name,
        });

        if (WApp.config.get().demo) {
            ui.toast('Modo demo · datos de ejemplo', 'ok');
        }
    }

    function handleAuthLost(err) {
        if (S.logoutGuard) return;
        if (!S.session && !S.connecting) return;
        S.logoutGuard = true;

        var code = err && err.code;
        U.log('warn', 'TV desvinculada o sin autorización', { code: code, status: err && err.status });

        S.session = null;
        S.pendingSession = null;
        S.connecting = false;
        S.pairBusy = false;
        S.hasFeed = false;
        S.nextFeedAt = 0;
        S.lastError = { code: code || 'unauthorized', message: 'desvinculada', at: Date.now() };

        try {
            S.player.stop();
            S.player.setFeed({ items: [], settings: {} });
        } catch (e) { /* noop */ }

        WApp.session.clear();
        WApp.cache.clearFeed();
        if (S.api) S.api.setSession(null);
        ui.setBanner(null);
        ui.setDiag(false);
        ui.showAudioHint(false);
        ui.setPairBusy(false);
        ui.show('pair');
        ui.clearPairCode();

        var pairMsg = 'La TV fue desvinculada o su token ya no es válido. Pide un código nuevo en el panel.';
        ui.setPairError(pairMsg, { focus: false });

        global.setTimeout(function () {
            S.logoutGuard = false;
        }, 800);
    }

    function unpair() {
        if (!S.session && !S.connecting) {
            ui.show('pair');
            return;
        }
        U.log('info', 'Desvinculación manual de la TV');
        S.session = null;
        S.pendingSession = null;
        S.connecting = false;
        S.hasFeed = false;
        S.nextFeedAt = 0;
        if (S.api) S.api.setSession(null);
        try {
            S.player.stop();
            S.player.setFeed({ items: [], settings: {} });
        } catch (e) { /* noop */ }
        WApp.session.clear();
        WApp.cache.clearFeed();
        ui.setDiag(false);
        ui.setBanner(null);
        ui.show('pair');
        ui.clearPairCode();
        ui.clearPairError();
        ui.toast('TV desvinculada', 'ok');
    }

    /* =========================================================
       Feed
       ========================================================= */

    function loadFeed(options) {
        options = options || {};
        if (!S.session || S.loading) return;

        S.loading = true;
        var isFirst = !S.hasFeed;
        if (options.reason === 'manual') ui.toast('Actualizando contenido…');

        S.api.getFeed().then(function (feed) {
            S.loading = false;
            if (!S.session) return;

            S.lastFeedAt = Date.now();
            S.lastError = null;
            S.dbFailures = 0;

            var items = Array.isArray(feed.items) ? feed.items : [];
            S.player.setFeed(feed, { immediate: !!options.immediate || isFirst });
            S.hasFeed = true;
            WApp.cache.saveFeed(feed, { uid: S.session.storeId });

            if (items.length) {
                S.feedSource = 'red';
                S.nextFeedAt = Date.now() + S.refreshMs;
                ui.setBanner(null);
            } else {
                S.feedSource = 'red · sin anuncios';
                S.nextFeedAt = Date.now() + Math.min(S.refreshMs, 60000);
                S.player.setIdle('Pronto nuevas promociones', 'Mientras tanto, pregunta en caja por las ofertas de hoy');
                ui.setBanner(null);
            }

            if (S.wasOffline) {
                S.wasOffline = false;
                ui.setBanner('Conexión restablecida', 'ok');
            }

            WApp.cache.warmMedia(mediaUrls(feed));

            U.log('info', 'Feed actualizado', {
                anuncios: items.length,
                totalSegundos: feed.totalSeconds || 0,
                modo: options.reason || 'timer',
            });

            if (ui.diagOpen) ui.renderDiag(buildDiag());
        }).catch(function (err) {
            S.loading = false;
            handleFeedError(err, options);
        });
    }

    function handleFeedError(err, options) {
        S.loading = false;
        if (!S.session) return;

        var code = err && err.code;
        S.lastError = {
            code: code || 'error',
            message: (err && (err.mensaje || err.message)) || '',
            at: Date.now(),
        };

        U.log('error', 'No se pudo actualizar el feed', {
            code: code,
            status: err && err.status,
        });

        if (err && err.status === 401) {
            handleAuthLost(err);
            return;
        }

        if (err && err.status === 403) {
            if (code === 'module_disabled' || code === 'plan_required') {
                S.feedSource = 'bloqueado por plan';
                ui.setBanner('La publicidad requiere el plan de ventas (POS) activo.', 'error', true);
                S.player.setIdle('Publicidad no disponible', 'El plan de la tienda no incluye el módulo de ventas (POS).');
                S.nextFeedAt = Date.now() + 60000;
                if (ui.diagOpen) ui.renderDiag(buildDiag());
                return;
            }
            S.feedSource = 'sin permiso (403)';
            ui.setBanner('El servidor no autorizó la publicidad de esta TV.', 'error', true);
            S.player.setIdle('Sin autorización', 'El servidor rechazó el acceso a la publicidad.');
            S.nextFeedAt = Date.now() + 60000;
            if (ui.diagOpen) ui.renderDiag(buildDiag());
            return;
        }

        if (code === 'store_not_found') {
            S.feedSource = 'tienda no encontrada';
            ui.setBanner('La tienda asociada a esta TV no existe.', 'error', true);
            S.player.setIdle('Tienda no encontrada', 'Revisa la configuración de la TV.');
            S.nextFeedAt = Date.now() + 60000;
            if (ui.diagOpen) ui.renderDiag(buildDiag());
            return;
        }

        // 503 / base de datos: reintento con backoff 5s, 10s, 30s.
        var dbDown = !!(err && (err.status === 503 ||
            code === 'database_unavailable' || code === 'service_unavailable'));
        var delay = 0;
        if (dbDown) {
            var delays = [5000, 10000, 30000];
            var idx = Math.min(S.dbFailures || 0, delays.length - 1);
            delay = delays[idx];
            S.dbFailures = (S.dbFailures || 0) + 1;
            U.log('warn', 'Servicio no disponible; reintento con backoff', {
                delaySegundos: delay / 1000,
                intento: S.dbFailures,
            });
        }

        var cached = WApp.cache.loadFeed(S.session ? S.session.storeId : null);

        if (cached && cached.feed) {
            S.player.setFeed(cached.feed, { immediate: !S.hasFeed });
            S.hasFeed = true;
            S.feedSource = dbDown
                ? 'caché · servicio no disponible'
                : 'caché (' + U.formatAgo(cached.savedAt) + ')';
            S.wasOffline = !dbDown;
            ui.setBanner(
                dbDown ? 'Servicio no disponible · contenido guardado' : 'Sin conexión · contenido guardado',
                dbDown ? 'error' : null,
                dbDown
            );
            if (!cached.feed.items.length) {
                S.player.setIdle(dbDown ? 'Servicio no disponible' : 'Sin conexión', 'Reintentando automáticamente…');
            }
            S.nextFeedAt = Date.now() + (delay || Math.min(S.refreshMs, 30000));
            U.log('warn', 'Reproduciendo desde caché', { guardado: U.formatAgo(cached.savedAt) });
        } else {
            S.wasOffline = !dbDown;
            ui.setBanner(
                dbDown ? 'Servicio no disponible · reintentando…' : 'Sin conexión · reintentando…',
                'error',
                dbDown
            );
            S.player.setIdle(
                dbDown ? 'Servicio no disponible' : 'Sin conexión',
                dbDown
                    ? 'Reintentando automáticamente (5s, 10s, 30s)…'
                    : 'No se pudo cargar la publicidad. Reintentando…'
            );
            S.nextFeedAt = Date.now() + (delay || 15000);
        }

        if (ui.diagOpen) ui.renderDiag(buildDiag());
    }

    function maybeRefreshOnCycleEnd() {
        if (!S.session) return;
        var gap = (WApp.config.get().cycleRefreshMinSeconds || 30) * 1000;
        if (Date.now() - S.lastFeedAt < gap) return;

        var soon = Date.now() + 900;
        if (!S.nextFeedAt || soon < S.nextFeedAt) S.nextFeedAt = soon;
    }

    function mediaUrls(feed) {
        var urls = [];
        var items = (feed && feed.items) || [];
        items.forEach(function (item) {
            if (item.imageUrl && item.imageUrl.indexOf('data:') !== 0) urls.push(item.imageUrl);
            if (item.soundMode === 'own' && item.audioUrl && item.audioUrl.indexOf('data:') !== 0) {
                urls.push(item.audioUrl);
            }
        });
        if (feed && feed.settings && feed.settings.audioUrl &&
            feed.settings.audioUrl.indexOf('data:') !== 0) {
            urls.push(feed.settings.audioUrl);
        }
        return urls;
    }

    /* =========================================================
       Bucle de fondo
       ========================================================= */

    function startTicks() {
        if (S.tickId) return;
        S.tickId = global.setInterval(tick, 1000);
    }

    function tick() {
        if (ui.diagOpen) ui.renderDiag(buildDiag());

        if (S.session && !S.loading && S.nextFeedAt && Date.now() >= S.nextFeedAt) {
            loadFeed({ reason: 'timer' });
        }
    }

    function buildDiag() {
        var cfg = WApp.config.get();
        return {
            session: S.session || {},
            apiBase: cfg.apiBaseUrl + (cfg.demo ? '  ·  modo demo' : ''),
            feed: {
                count: S.player ? S.player.getFeedInfo().count : 0,
                totalSeconds: S.player ? S.player.getFeedInfo().totalSeconds : 0,
                source: S.feedSource,
                lastAt: S.lastFeedAt,
                nextAt: S.nextFeedAt,
            },
            player: S.player ? S.player.getState() : {},
            cache: WApp.cache.info(),
            error: S.lastError,
        };
    }

    /* =========================================================
       Eventos
       ========================================================= */

    function bindEvents() {
        ui.onPairSubmit = handlePair;

        ui.el['set-save'].addEventListener('click', saveSettings);
        ui.el['set-test'].addEventListener('click', testConnection);

        ui.el['exit-confirm'].addEventListener('click', exitApp);

        ui.el['diag-refresh'].addEventListener('click', function () {
            if (!S.session) {
                ui.toast('Vincula la TV para actualizar el contenido.');
                return;
            }
            loadFeed({ reason: 'manual' });
            ui.toast('Actualizando contenido…');
        });

        ui.el['diag-settings'].addEventListener('click', openSettings);
        ui.el['diag-fullscreen'].addEventListener('click', requestFullscreen);
        ui.el['diag-logout'].addEventListener('click', unpair);

        ['pointerdown', 'keydown'].forEach(function (evt) {
            document.addEventListener(evt, onFirstGesture, true);
        });

        global.addEventListener('online', function () {
            U.log('info', 'Red disponible de nuevo');
            if (S.session) S.nextFeedAt = Date.now() + 500;
        });
        global.addEventListener('offline', function () {
            U.log('warn', 'Sin conexión de red');
            if (S.session) ui.setBanner('Sin conexión · se sigue con el contenido guardado');
        });

        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') {
                if (S.player && S.player.started) S.player.retryAudio();
            }
        });

        document.addEventListener('contextmenu', function (e) {
            e.preventDefault();
        });
    }

    function onFirstGesture() {
        if (!S.player) return;
        if (!S.player.audioUnlocked) {
            S.player.primeAudio().then(function (ok) {
                if (ok) {
                    S.audioPrimed = true;
                    ui.showAudioHint(false);
                }
            });
        } else {
            S.audioPrimed = true;
            ui.showAudioHint(false);
        }
    }

    function bindKeys() {
        document.addEventListener('keydown', function (e) {
            var code = e.keyCode;
            var key = e.key || '';
            var pairVisible = ui.el['screen-pair'] && !ui.el['screen-pair'].hidden;
            var connectedVisible = ui.el['screen-connected'] && !ui.el['screen-connected'].hidden;
            var modal = ui.anyModalOpen();
            var activeEl = document.activeElement;
            var typingNative = !!(activeEl && (activeEl.tagName === 'INPUT' ||
                activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT'));

            var isInfo = code === 457 || code === 113 ||
                (e.shiftKey && (key === 'D' || key === 'd') && !typingNative) ||
                (!pairVisible && !connectedVisible && !modal && !typingNative &&
                    (key === 'i' || key === 'I' || key === 'º'));

            if (isInfo) {
                e.preventDefault();
                ui.toggleDiag();
                return;
            }

            var arrows = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
            if (arrows[code]) {
                var overlay = pairVisible || connectedVisible || modal || ui.diagOpen;
                var dir = arrows[code];

                // En el teclado numérico la navegación es por cuadrícula,
                // lo que evita saltos raros y bloqueos en 4/5.
                var onPad = activeEl && activeEl.closest && activeEl.closest('#pair-pad');
                if (onPad && !modal && !ui.diagOpen) {
                    e.preventDefault();
                    movePadFocus(dir);
                    return;
                }

                if (overlay && !(typingNative && (dir === 'left' || dir === 'right') && modal) &&
                    moveFocus(dir)) {
                    e.preventDefault();
                    return;
                }
            }

            if (code === 10182) {
                e.preventDefault();
                exitApp();
                return;
            }

            // Números del control remoto: escriben el código directamente,
            // sin necesidad de abrir el teclado del TV.
            if (pairVisible && !modal && !typingNative) {
                if (code >= 48 && code <= 57) {
                    e.preventDefault();
                    ui.appendPairDigit(String.fromCharCode(code));
                    return;
                }
                if (code >= 96 && code <= 105) {
                    e.preventDefault();
                    ui.appendPairDigit(String.fromCharCode(code - 48));
                    return;
                }
            }

            if (code === 13) {
                // Activación explícita de botones: algunos webviews de TV no
                // sintetizan el click con OK.
                if (activeEl && activeEl.tagName === 'BUTTON' && !activeEl.disabled) {
                    e.preventDefault();
                    activeEl.click();
                    return;
                }
                if (modal) return;
                if (pairVisible) {
                    if (activeEl && activeEl.tagName === 'INPUT') return;
                    e.preventDefault();
                    if (ui.getPairCode().length === 6) handlePair();
                    else ui.focusFirstPadKey();
                    return;
                }
            }

            if (code === 10009) { // RETURN de Tizen TV
                e.preventDefault();
                handleBack();
                return;
            }

            if (code === 8) {
                if (typingNative) return;
                if (modal) {
                    e.preventDefault();
                    handleBack();
                    return;
                }
                if (pairVisible) {
                    e.preventDefault();
                    ui.openExit();
                    return;
                }
                if (connectedVisible) {
                    e.preventDefault();
                    ui.openExit();
                    return;
                }
                e.preventDefault();
                handleBack();
                return;
            }

            // Suprimir (teclado físico) borra un dígito en la pantalla de código.
            if (code === 46 && pairVisible && !modal) {
                e.preventDefault();
                ui.pairBackspace();
                return;
            }

            if (code === 27) {
                e.preventDefault();
                handleBack();
            }
        });

        document.addEventListener('tizenhwkey', function (e) {
            if (e.keyName === 'back') {
                try {
                    if (e.cancelable) e.preventDefault();
                } catch (err) { /* noop */ }
                handleBack();
            } else if (e.keyName === 'menu') {
                ui.toggleDiag();
            }
        });
    }

    function handleBack() {
        if (ui.anyModalOpen()) {
            var exitModal = document.getElementById('modal-exit');
            if (exitModal && exitModal.classList.contains('is-open')) {
                // Segundo Atrás con el diálogo abierto: salir de la app.
                exitApp();
                return;
            }
            ui.closeModals();
            return;
        }
        if (ui.diagOpen) {
            ui.setDiag(false);
            return;
        }
        ui.openExit();
    }

    /* Navegación por flechas entre controles visibles */
    function visibleFocusables() {
        var scope = null;
        if (ui.anyModalOpen()) {
            scope = document.querySelector('.modal.is-open');
        } else if (ui.diagOpen) {
            scope = ui.el.diag;
        }

        return U.$$('button:not([disabled]), [tabindex]:not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"])', scope || undefined)
            .filter(function (el) {
                var r = el.getBoundingClientRect();
                if (r.width < 4 || r.height < 4) return false;
                return r.bottom > 0 && r.top < global.innerHeight &&
                    r.right > 0 && r.left < global.innerWidth;
            });
    }

    function movePadFocus(direction) {
        var pad = ui.el['pair-pad'];
        if (!pad) return false;
        var keys = Array.prototype.slice.call(pad.querySelectorAll('.pad-key'));
        if (!keys.length) return false;

        var idx = keys.indexOf(document.activeElement);
        if (idx === -1) {
            idx = 0;
        } else {
            var col = idx % 3;
            var row = Math.floor(idx / 3);
            if (direction === 'left' && col > 0) idx -= 1;
            else if (direction === 'right' && col < 2) idx += 1;
            else if (direction === 'up' && row > 0) idx -= 3;
            else if (direction === 'down' && row < 3) idx += 3;
        }

        keys[idx].focus();
        return true;
    }

    function moveFocus(direction) {        var list = visibleFocusables();
        if (!list.length) return false;

        var current = document.activeElement;
        if (!current || list.indexOf(current) === -1) {
            list[0].focus();
            return true;
        }

        var cr = current.getBoundingClientRect();
        var cx = cr.left + cr.width / 2;
        var cy = cr.top + cr.height / 2;
        var best = null;
        var bestScore = Infinity;

        list.forEach(function (el) {
            if (el === current) return;
            var r = el.getBoundingClientRect();

            var overlapX = Math.min(r.right, cr.right) - Math.max(r.left, cr.left);
            var overlapY = Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top);
            if ((direction === 'left' || direction === 'right') && overlapY <= 0) return;
            if ((direction === 'up' || direction === 'down') && overlapX <= 0) return;

            var dx = (r.left + r.width / 2) - cx;
            var dy = (r.top + r.height / 2) - cy;
            var primary = 0;
            var secondary = 0;

            if (direction === 'left') {
                if (dx > -4) return;
                primary = -dx;
                secondary = Math.abs(dy);
            } else if (direction === 'right') {
                if (dx < 4) return;
                primary = dx;
                secondary = Math.abs(dy);
            } else if (direction === 'up') {
                if (dy > -4) return;
                primary = -dy;
                secondary = Math.abs(dx);
            } else {
                if (dy < 4) return;
                primary = dy;
                secondary = Math.abs(dx);
            }

            var score = primary + secondary * 2.2;
            if (score < bestScore) {
                bestScore = score;
                best = el;
            }
        });

        if (best) {
            best.focus();
            return true;
        }
        return false;
    }

    /* =========================================================
       Ajustes
       ========================================================= */

    function openSettings() {
        ui.openSettings(WApp.config.get());
    }

    function saveSettings() {
        var apiValue = String(ui.el['set-api'].value || '').trim();
        var deviceName = String(ui.el['set-name'].value || '').trim() || 'TV mostrador';
        var minutes = Number(ui.el['set-refresh'].value);

        if (!/^https?:\/\/[^\s]+$/i.test(apiValue)) {
            ui.settingsError('Introduce una URL válida, por ejemplo https://servidor.com');
            return;
        }
        if (!isFinite(minutes) || minutes < 1 || minutes > 60) {
            ui.settingsError('El intervalo debe estar entre 1 y 60 minutos.');
            return;
        }

        var previousBase = WApp.config.get().apiBaseUrl;
        var cfg = WApp.config.save({
            apiBaseUrl: apiValue,
            refreshMinutes: minutes,
            deviceName: deviceName,
        });

        S.refreshMs = cfg.refreshMinutes * 60000;
        ui.closeSettings();
        ui.toast('Ajustes guardados', 'ok');
        U.log('info', 'Ajustes actualizados', {
            api: cfg.apiBaseUrl,
            refreshMinutes: cfg.refreshMinutes,
            deviceName: cfg.deviceName,
        });

        if (previousBase !== cfg.apiBaseUrl) {
            if (S.session) unpair();
            S.api = makeApi();
            ui.setPairError('Cambiaste el servidor. Vincula la TV de nuevo.', { focus: false });
            return;
        }

        if (S.session) S.nextFeedAt = Date.now() + 500;
    }

    function testConnection() {
        var url = String(ui.el['set-api'].value || '').trim();
        if (!/^https?:\/\/[^\s]+$/i.test(url)) {
            ui.settingsStatus('Introduce una URL válida antes de probar.', 'err');
            return;
        }
        ui.settingsStatus('Comprobando conexión…');

        S.api.probe(url).then(function (res) {
            if (res.ok) {
                var detail = res.status === 401 || res.status === 403 ? ' (responde, requiere token)' : '';
                ui.settingsStatus('Servidor accesible · HTTP ' + res.status + detail, 'ok');
            } else {
                ui.settingsStatus('No se pudo conectar' + (res.error ? ' (' + res.error + ')' : '') +
                    '. Revisa la URL, la red y el permiso <access> de config.xml.', 'err');
            }
        });
    }

    /* =========================================================
       Utilidades
       ========================================================= */

    function requestFullscreen() {
        try {
            var el = document.documentElement;
            if (el.requestFullscreen) {
                var p = el.requestFullscreen({ navigationUI: 'hide' });
                if (p && p.catch) p.catch(function () { /* requiere gesto */ });
            } else if (el.webkitRequestFullscreen) {
                el.webkitRequestFullscreen();
            }
        } catch (e) { /* noop */ }
    }

    function exitApp() {
        ui.closeModals();
        ui.setDiag(false);
        try {
            S.player.stop();
        } catch (e) { /* noop */ }

        try {
            if (global.tizen && global.tizen.application) {
                tizen.application.getCurrentApplication().exit();
            }
        } catch (e) {
            U.log('warn', 'No se pudo cerrar con tizen.application.exit()', { error: String(e) });
        }

        try {
            global.close();
        } catch (e) { /* noop */ }

        ui.toast('Si la app no se cierra, usa el botón EXIT del control de la TV.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

})(window);
