/* ============================================================
   ui.js · Pantallas y componentes de la interfaz
   ------------------------------------------------------------
   Vinculación por código (nativo), pantalla de conexión,
   reproductor con el chrome del board y diagnóstico.
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};
    var U = WApp.utils;

    var toastTimer = null;
    var bannerTimer = null;

    var ui = {
        el: {},
        diagOpen: false,
        onPairSubmit: null,

        pairDigits: '',
        pairTiles: [],
        pairLocked: false,
        _pairSubmitTimer: null,
        _connTimer: null,

        /* ----------------------------------------------------- */
        init: function () {
            var e = {};
            [
                'viewport', 'boot',
                'screen-pair', 'screen-connected', 'screen-player',
                'pair-brand', 'pair-code', 'pair-error', 'pair-error-text',
                'pair-pad', 'pair-submit',
                'conn-store', 'conn-count', 'conn-bar-fill', 'connected-brand',
                'stage', 'sound-pill', 'sound-text', 'eq', 'seq-label', 'segments',
                'progress-fill', 'player-bottom-gradient', 'whatsapp-card', 'wa-phone',
                'player-brand',
                'idle', 'idle-name', 'idle-badge-text', 'idle-sub',
                'banner', 'banner-text', 'audio-hint',
                'diag', 'diag-close', 'diag-log', 'diag-refresh', 'diag-settings',
                'diag-fullscreen', 'diag-logout', 'dg-email', 'dg-uid', 'dg-role',
                'dg-owner', 'dg-token-exp', 'dg-items', 'dg-current', 'dg-sound',
                'dg-volume', 'dg-feed-source', 'dg-last-refresh', 'dg-next-refresh',
                'dg-cache', 'dg-api', 'dg-version', 'dg-error',
                'modal-settings', 'set-api', 'set-name', 'set-refresh', 'set-status', 'set-error',
                'set-save', 'set-test', 'modal-exit', 'exit-confirm',
                'toast', 'toast-text',
            ].forEach(function (id) {
                e[id] = document.getElementById(id);
            });
            this.el = e;

            var self = this;

            this._buildPairTiles();
            this.renderPairCode();

            if (e['pair-pad']) {
                e['pair-pad'].addEventListener('click', function (ev) {
                    var key = ev.target && ev.target.closest ? ev.target.closest('[data-pad]') : null;
                    if (!key) return;
                    var value = key.getAttribute('data-pad');
                    if (value === 'back') {
                        self.pairBackspace();
                    } else if (value === 'enter') {
                        if (typeof self.onPairSubmit === 'function') self.onPairSubmit();
                    } else if (value) {
                        self.appendPairDigit(value);
                    }
                });
            }

            U.$$('[data-close]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var which = btn.getAttribute('data-close');
                    if (which === 'settings') self.closeSettings();
                    if (which === 'exit') self.closeExit();
                });
            });

            if (e['diag-close']) {
                e['diag-close'].addEventListener('click', function () {
                    self.setDiag(false);
                });
            }

            U.onLog(function () {
                if (self.diagOpen) self.renderLog();
            });

            var cfg = WApp.config.get();
            document.body.classList.toggle('no-brand', !cfg.showBrand);
            if (e['whatsapp-card']) e['whatsapp-card'].hidden = !cfg.showWhatsapp;
            if (e['player-brand']) e['player-brand'].hidden = !cfg.showBrand;
        },

        ready: function () {
            document.body.classList.remove('is-booting');
        },

        /* -----------------------------------------------------
           Pantallas
           ----------------------------------------------------- */
        show: function (screen) {
            var map = {
                pair: 'screen-pair',
                connected: 'screen-connected',
                player: 'screen-player',
            };
            Object.keys(map).forEach(function (key) {
                var el = ui.el[map[key]];
                if (el) el.hidden = key !== screen;
            });

            document.body.classList.toggle('cursorless', screen === 'player');
            this.ready();

            if (screen !== 'connected') this.stopConnected();
            if (screen === 'pair') {
                this.clearPairError();
                var self = this;
                global.setTimeout(function () {
                    self.focusFirstPadKey();
                }, 60);
            }
        },

        /* -----------------------------------------------------
           Vinculación por código
           ----------------------------------------------------- */
        _buildPairTiles: function () {
            var box = this.el['pair-code'];
            if (!box) return;

            this.pairTiles = [];

            for (var i = 0; i < 6; i++) {
                if (i === 3) {
                    var dash = document.createElement('span');
                    dash.className = 'pair-dash';
                    dash.textContent = '–';
                    box.appendChild(dash);
                }
                var tile = document.createElement('span');
                tile.className = 'pair-char';
                box.appendChild(tile);
                this.pairTiles.push(tile);
            }
        },

        renderPairCode: function () {
            var digits = this.pairDigits || '';
            var nextIndex = digits.length < 6 ? digits.length : -1;
            for (var i = 0; i < this.pairTiles.length; i++) {
                this.pairTiles[i].textContent = digits.charAt(i) || '';
                this.pairTiles[i].classList.toggle('is-empty', !digits.charAt(i));
                this.pairTiles[i].classList.toggle('is-next', i === nextIndex);
            }
        },

        getPairCode: function () {
            return this.pairDigits || '';
        },

        focusFirstPadKey: function () {
            if (this.pairLocked) return;
            var first = this.el['pair-pad'] && this.el['pair-pad'].querySelector('.pad-key');
            if (first) first.focus();
        },

        appendPairDigit: function (digit) {
            if (this.pairLocked) return;
            digit = String(digit || '').replace(/\D+/g, '');
            if (!digit) return;
            if (this.pairDigits.length >= 6) return;
            this._cancelAutoSubmit();
            this.pairDigits = (this.pairDigits + digit).slice(0, 6);
            this.clearPairError();
            this.renderPairCode();
            this._scheduleAutoSubmit();
        },

        pairBackspace: function () {
            if (this.pairLocked) return;
            this._cancelAutoSubmit();
            this.pairDigits = this.pairDigits.slice(0, -1);
            this.clearPairError();
            this.renderPairCode();
        },

        _scheduleAutoSubmit: function () {
            var self = this;
            this._cancelAutoSubmit();
            if (this.pairDigits.length !== 6) return;
            this._pairSubmitTimer = global.setTimeout(function () {
                self._pairSubmitTimer = null;
                if (self.pairDigits.length === 6 && typeof self.onPairSubmit === 'function') {
                    self.onPairSubmit();
                }
            }, 220);
        },

        _cancelAutoSubmit: function () {
            if (this._pairSubmitTimer) {
                global.clearTimeout(this._pairSubmitTimer);
                this._pairSubmitTimer = null;
            }
        },

        clearPairCode: function () {
            this._cancelAutoSubmit();
            this.pairDigits = '';
            this.renderPairCode();
            this.clearPairError();
        },

        setPairError: function (message, opts) {
            opts = opts || {};
            var pill = this.el['pair-error'];
            var text = this.el['pair-error-text'];
            if (!pill || !text) return;
            if (!message) {
                this.clearPairError();
                return;
            }
            text.textContent = message;
            pill.hidden = false;
            if (this.el['pair-code']) this.el['pair-code'].classList.add('is-error');
        },

        clearPairError: function () {
            this._cancelAutoSubmit();
            if (this.el['pair-error']) this.el['pair-error'].hidden = true;
            if (this.el['pair-code']) this.el['pair-code'].classList.remove('is-error');
        },

        setPairBusy: function (busy) {
            this.pairLocked = !!busy;
            var btn = this.el['pair-submit'];
            if (!btn) return;
            btn.classList.toggle('is-busy', !!busy);
            btn.disabled = !!busy;
            var label = btn.querySelector('.pair-submit-label');
            if (label) label.textContent = busy ? 'Vinculando…' : 'Vincular pantalla';
        },

        /* -----------------------------------------------------
           Conectado
           ----------------------------------------------------- */
        showConnected: function (label) {
            this.show('connected');
            if (this.el['conn-store']) this.el['conn-store'].textContent = label || 'TV';

            var count = this.el['conn-count'];
            var fill = this.el['conn-bar-fill'];
            if (count) count.textContent = 'Iniciando publicidad en 3…';
            if (fill) fill.style.width = '0%';

            var start = Date.now();
            var self = this;
            this.stopConnected();
            this._connTimer = global.setInterval(function () {
                var elapsed = Date.now() - start;
                var ratio = Math.min(1, elapsed / 3000);
                if (fill) fill.style.width = (ratio * 100).toFixed(1) + '%';
                var left = Math.max(1, Math.ceil(3 - elapsed / 1000));
                if (count) count.textContent = 'Iniciando publicidad en ' + left + '…';
                if (ratio >= 1) self.stopConnected();
            }, 90);
        },

        stopConnected: function () {
            if (this._connTimer) {
                global.clearInterval(this._connTimer);
                this._connTimer = null;
            }
        },

        /* -----------------------------------------------------
           Toast / banner
           ----------------------------------------------------- */
        toast: function (message, tone, duration) {
            var toast = this.el.toast;
            if (!toast || !message) return;
            if (this.el['toast-text']) this.el['toast-text'].textContent = message;
            toast.className = 'toast is-open' + (tone ? ' is-' + tone : '');
            if (toastTimer) global.clearTimeout(toastTimer);
            toastTimer = global.setTimeout(function () {
                toast.classList.remove('is-open');
            }, duration || 4200);
        },

        setBanner: function (message, tone, sticky) {
            var banner = this.el.banner;
            if (!banner) return;
            if (bannerTimer) {
                global.clearTimeout(bannerTimer);
                bannerTimer = null;
            }
            if (!message) {
                banner.classList.remove('is-open');
                banner.hidden = true;
                return;
            }
            if (this.el['banner-text']) this.el['banner-text'].textContent = message;
            banner.hidden = false;
            banner.className = 'banner' + (tone ? ' is-' + tone : '');
            void banner.offsetWidth;
            banner.classList.add('is-open');
            if (!sticky) {
                bannerTimer = global.setTimeout(function () {
                    banner.classList.remove('is-open');
                }, 7000);
            }
        },

        showAudioHint: function (show) {
            if (this.el['audio-hint']) this.el['audio-hint'].hidden = !show;
        },

        /* -----------------------------------------------------
           Diagnóstico
           ----------------------------------------------------- */
        setDiag: function (open) {
            var diag = this.el.diag;
            if (!diag) return;
            this.diagOpen = !!open;
            diag.classList.toggle('is-open', !!open);
            diag.setAttribute('aria-hidden', open ? 'false' : 'true');
            if (open) {
                this.renderLog();
                if (this.el['diag-close']) this.el['diag-close'].focus();
            } else {
                if (!this.el['screen-pair'].hidden) this.focusFirstPadKey();
            }
        },

        toggleDiag: function () {
            this.setDiag(!this.diagOpen);
        },

        renderDiag: function (data) {
            if (!this.diagOpen || !data) return;
            var s = data.session || {};
            var player = data.player || {};
            var feed = data.feed || {};
            var cache = data.cache || {};
            var now = Date.now();

            setText('dg-email', s.name);
            setText('dg-uid', s.deviceId);
            setText('dg-role', s.storeId);
            setText('dg-owner', s.storeName || s.name);
            setText('dg-api', data.apiBase);
            setText('dg-token-exp', s.token ? 'dispositivo (sin caducidad)' : '—');

            setText('dg-items', feed.count ? feed.count + ' activos' : '0');
            setText('dg-current', player.itemName
                ? (player.index + 1) + '/' + (player.count || 0) + ' · ' + player.itemName
                : '—');
            setText('dg-sound', player.soundMode
                ? player.soundMode + (player.settings && player.settings.muted ? ' · silenciado' : '')
                : '—');
            setText('dg-volume', player.settings
                ? (player.settings.muted ? '0 (muted)' : (player.settings.volume == null ? 70 : player.settings.volume) + '%')
                : '—');
            setText('dg-feed-source', feed.source);
            setText('dg-last-refresh', feed.lastAt ? U.formatTime(feed.lastAt) + ' · ' + U.formatAgo(feed.lastAt) : '—');
            setText('dg-next-refresh', feed.nextAt ? (feed.nextAt > now ? 'en ' + U.formatCountdown(feed.nextAt - now) : 'ahora') : '—');

            var cacheText = '—';
            if (cache.media) {
                cacheText = cache.hasFeed
                    ? 'feed guardado ' + U.formatAgo(cache.savedAt) + ' · ' + cache.items + ' anuncios'
                    : 'sin feed guardado';
            } else {
                cacheText = cache.hasFeed
                    ? 'solo feed · ' + cache.items + ' anuncios'
                    : 'no disponible';
            }
            setText('dg-cache', cacheText);

            var err = data.error;
            if (!err) {
                setText('dg-error', 'sin errores');
            } else {
                var detail = err.code || err.message || '';
                if (err.code && err.message) detail += ' · ' + err.message;
                setText('dg-error', U.formatTime(err.at) + ' · ' + detail);
            }
        },

        renderLog: function () {
            var list = this.el['diag-log'];
            if (!list) return;
            var entries = U.getLog().slice(-60);
            var frag = document.createDocumentFragment();

            entries.forEach(function (entry) {
                var li = document.createElement('li');
                if (entry.level === 'warn') li.className = 'lv-warn';
                if (entry.level === 'error') li.className = 'lv-error';
                var time = document.createElement('time');
                time.textContent = U.formatTime(entry.t);
                var span = document.createElement('span');
                span.textContent = entry.message;
                li.appendChild(time);
                li.appendChild(span);
                frag.appendChild(li);
            });

            list.textContent = '';
            list.appendChild(frag);
            list.scrollTop = list.scrollHeight;
        },

        /* -----------------------------------------------------
           Modales
           ----------------------------------------------------- */
        anyModalOpen: function () {
            return !!document.querySelector('.modal.is-open');
        },

        closeModals: function () {
            this.closeSettings();
            this.closeExit();
        },

        openSettings: function (cfg) {
            var modal = this.el['modal-settings'];
            if (!modal) return;
            if (this.el['set-api']) this.el['set-api'].value = cfg.apiBaseUrl || '';
            if (this.el['set-name']) this.el['set-name'].value = cfg.deviceName || '';
            if (this.el['set-refresh']) this.el['set-refresh'].value = cfg.refreshMinutes || 7;
            this.settingsStatus('');
            this.settingsError('');
            modal.classList.add('is-open');
            modal.setAttribute('aria-hidden', 'false');
        },

        closeSettings: function () {
            var modal = this.el['modal-settings'];
            if (!modal) return;
            modal.classList.remove('is-open');
            modal.setAttribute('aria-hidden', 'true');
        },

        settingsStatus: function (message, tone) {
            var box = this.el['set-status'];
            if (!box) return;
            if (!message) {
                box.hidden = true;
                box.textContent = '';
                box.className = 'modal-status';
                return;
            }
            box.hidden = false;
            box.textContent = message;
            box.className = 'modal-status' + (tone ? ' is-' + tone : '');
        },

        settingsError: function (message) {
            var box = this.el['set-error'];
            if (!box) return;
            if (!message) {
                box.hidden = true;
                box.textContent = '';
                return;
            }
            box.hidden = false;
            box.textContent = message;
        },

        openExit: function () {
            var modal = this.el['modal-exit'];
            if (!modal) return;
            modal.classList.add('is-open');
            modal.setAttribute('aria-hidden', 'false');
            var btn = this.el['exit-confirm'];
            if (btn) btn.focus();
        },

        closeExit: function () {
            var modal = this.el['modal-exit'];
            if (!modal) return;
            modal.classList.remove('is-open');
            modal.setAttribute('aria-hidden', 'true');
        },
    };

    function setText(id, value) {
        var el = document.getElementById(id);
        if (!el) return;
        el.textContent = value == null || value === '' ? '—' : String(value);
    }

    WApp.ui = ui;

})(window);
