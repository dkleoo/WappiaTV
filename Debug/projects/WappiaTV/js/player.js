/* ============================================================
   player.js · Motor de reproducción
   ------------------------------------------------------------
   Ciclo por position, duración, sonido global/own/muted,
   volumen, precarga, crossfade y chrome del diseño TV.
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};
    var U = WApp.utils;

    var SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

    function feedSignature(feed) {
        if (!feed || !feed.items) return '';
        return feed.items.map(function (item) {
            return [
                item.id, item.imageUrl, item.audioUrl, item.soundMode,
                item.durationSeconds, item.position, item.transition,
            ].join('~');
        }).join('|');
    }

    function isAnimated(item) {
        if (!item) return false;
        if (item.animated === true) return true;
        var url = String(item.imageUrl || '');
        if (/^data:image\/gif/i.test(url)) return true;
        var clean = url.split('?')[0].split('#')[0];
        return /\.(gif|svg)$/i.test(clean);
    }

    function padTime(seconds) {
        var s = Math.max(0, Math.floor(Number(seconds) || 0));
        return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
    }

    function stripExt(name) {
        return String(name || '').replace(/\.[a-z0-9]{1,4}$/i, '');
    }

    function adTransition(item) {
        var t = item && item.transition;
        if (t === 'slide' || t === 'none') return t;
        return 'fade';
    }

    function AdPlayer(options) {
        options = options || {};
        this.onStatus = options.onStatus || function () {};
        this.onCycleEnd = options.onCycleEnd || function () {};
        this.onAudioBlocked = options.onAudioBlocked || function () {};

        this.feed = null;
        this.pending = null;
        this.index = 0;
        this.active = 0;
        this.timerId = null;
        this.raf = null;
        this.playToken = 0;
        this.started = false;
        this.storeName = '';
        this.audioUnlocked = false;
        this.startedAt = 0;
        this.currentDuration = 0;
        this.feedChangedAt = 0;
        this.segments = [];
        this.lastWholeSecond = -1;

        this._initDom();
        this._initWatchdog();
    }

    /* ---------------- DOM ---------------- */

    AdPlayer.prototype._initDom = function () {
        var self = this;

        this.stage = document.getElementById('stage');
        this.soundPill = document.getElementById('sound-pill');
        this.soundText = document.getElementById('sound-text');
        this.eq = document.getElementById('eq');
        this.seqLabel = document.getElementById('seq-label');
        this.segmentsBox = document.getElementById('segments');
        this.progressFill = document.getElementById('progress-fill');
        this.progressBox = document.querySelector('.progress');
        this.bottomGradient = document.getElementById('player-bottom-gradient');
        this.idle = document.getElementById('idle');
        this.idleName = document.getElementById('idle-name');
        this.idleBadge = document.getElementById('idle-badge-text');
        this.idleSub = document.getElementById('idle-sub');
        this.playerBrand = document.getElementById('player-brand');
        this.whatsappCard = document.getElementById('whatsapp-card');

        this.chrome = [this.soundPill, this.seqLabel ? this.seqLabel.parentNode : null, this.progressBox, this.bottomGradient]
            .filter(Boolean);

        this.layers = U.$$('#stage .layer').map(function (el) {
            return {
                el: el,
                img: el.querySelector('img'),
                ph: el.querySelector('.ph'),
                phTitle: el.querySelector('.ph-title'),
            };
        });

        this.globalAudio = new Audio();
        this.globalAudio.loop = true;
        this.globalAudio.preload = 'auto';

        this.adAudio = new Audio();
        this.adAudio.loop = true;
        this.adAudio.preload = 'auto';

        this._preloadAudio = new Audio();
        this._preloadAudio.preload = 'auto';

        this.globalAudio.addEventListener('error', function () {
            U.log('warn', 'No se pudo cargar el audio global', { src: self.globalAudio.src });
        });
        this.adAudio.addEventListener('error', function () {
            U.log('warn', 'No se pudo cargar el audio del anuncio', { src: self.adAudio.src });
        });

        this._showIdle(true);
    };

    AdPlayer.prototype.setStoreName = function (name) {
        this.storeName = name || '';
        if (this.idleName) {
            this.idleName.textContent = this.storeName || 'Tienda';
            this.idleName.classList.toggle('is-long', (this.storeName || '').length > 12);
        }
    };

    /* ---------------- Ciclo de vida ---------------- */

    AdPlayer.prototype.start = function () {
        this.started = true;
        U.keepAwake();
        if (this.feed && this.feed.items.length) {
            this._playIndex(0);
        } else {
            this._showIdle(true);
        }
    };

    AdPlayer.prototype.stop = function () {
        this.started = false;
        this._clearTimer();
        this.playToken++;
        if (this.raf) global.cancelAnimationFrame(this.raf);
        this.raf = null;
        this._setProgress(0);
        this._fadeGlobal(0, 180, true);
        this._fadeAd(0, 180, true);
    };

    AdPlayer.prototype.setIdle = function (badge, sub) {
        if (this.idleBadge && badge) this.idleBadge.textContent = badge;
        if (this.idleSub && sub) this.idleSub.textContent = sub;
    };

    /* ---------------- Feed ---------------- */

    AdPlayer.prototype.setFeed = function (feed, options) {
        options = options || {};
        var items = (feed && Array.isArray(feed.items) ? feed.items : [])
            .filter(function (item) {
                return item && item.active !== false && item.imageUrl;
            })
            .slice()
            .sort(function (a, b) {
                return (Number(a.position) || 0) - (Number(b.position) || 0);
            });

        var normalized = {
            items: items,
            settings: (feed && feed.settings) || {},
            totalSeconds: (feed && feed.totalSeconds) || 0,
        };

        if (!this.feed || options.immediate || !items.length || !this.feed.items.length) {
            this._applyFeed(normalized);
            return 'applied';
        }

        if (feedSignature(normalized) === feedSignature(this.feed)) {
            this.feed.settings = normalized.settings;
            this.feed.totalSeconds = normalized.totalSeconds;
            this._applyVolume();
            var current = this._currentItem();
            if (current) this._renderChrome(current);
            this._emit();
            return 'same';
        }

        this.pending = normalized;
        return 'pending';
    };

    AdPlayer.prototype._applyFeed = function (feed) {
        this.feed = feed;
        this.feedChangedAt = Date.now();
        this.pending = null;
        this.index = 0;

        var settingsAudio = feed.settings && feed.settings.audioUrl;
        if (settingsAudio && this.globalAudio.getAttribute('data-src') !== settingsAudio) {
            this.globalAudio.setAttribute('data-src', settingsAudio);
            this.globalAudio.src = settingsAudio;
            this.globalAudio.volume = 0;
        }

        this._buildSegments();

        if (!feed.items.length) {
            this._clearTimer();
            this.playToken++;
            this._fadeGlobal(0, 250, true);
            this._fadeAd(0, 250, true);
            this._setProgress(0);
            this._showIdle(true);
            this._emit();
            return;
        }

        this._showIdle(false);
        this._playIndex(0);
    };

    AdPlayer.prototype._currentItem = function () {
        if (!this.feed || !this.feed.items.length) return null;
        return this.feed.items[this.index] || null;
    };

    /* ---------------- Reproducción ---------------- */

    AdPlayer.prototype._playIndex = function (index) {
        var self = this;
        if (!this.started || !this.feed || !this.feed.items.length) return;

        var item = this.feed.items[index];
        if (!item) return;

        this.index = index;
        this.currentDuration = Math.max(1, Number(item.durationSeconds) || 8);
        this.lastWholeSecond = -1;

        var token = ++this.playToken;
        var nextLayer = this.layers[1 - this.active];

        this._clearTimer();
        this._renderChrome(item);

        this._prepareLayer(nextLayer, item).then(function () {
            if (token !== self.playToken) return;
            if (!self.started) return;

            self._activateLayer(nextLayer, self.layers[self.active], adTransition(item));
            self.active = 1 - self.active;
            self._startAudio(item);
            self._animateProgress(self.currentDuration);
            self.startedAt = Date.now();

            self.timerId = global.setTimeout(function () {
                self.timerId = null;
                self.advance();
            }, self.currentDuration * 1000);

            self._emit();
            self._preloadNext();
        });
    };

    AdPlayer.prototype.advance = function () {
        if (!this.started || !this.feed || !this.feed.items.length) return;

        var count = this.feed.items.length;
        var next = (this.index + 1) % count;
        var wrapped = next === 0;

        if (wrapped) {
            U.log('info', 'Ciclo completado', { anuncios: count });
            try {
                this.onCycleEnd();
            } catch (e) {
                U.log('warn', 'Error en onCycleEnd', { error: String(e) });
            }
        }

        if (this.pending) {
            var current = this._currentItem();
            var currentGone = !current || !this.pending.items.length ||
                !this.pending.items.some(function (i) {
                    return i.id === current.id;
                });
            if (wrapped || currentGone) {
                var pendingFeed = this.pending;
                this.pending = null;
                U.log('info', 'Aplicando feed actualizado', { anuncios: pendingFeed.items.length });
                this._applyFeed(pendingFeed);
                return;
            }
        }

        this._playIndex(next);
    };

    /* ---------------- Imagen ---------------- */

    AdPlayer.prototype._activateLayer = function (nextLayer, prevLayer, transition) {
        var next = nextLayer.el;
        var prev = prevLayer && prevLayer !== nextLayer ? prevLayer.el : null;

        next.style.transition = 'none';
        next.style.transform = '';
        next.style.opacity = '';

        if (prev && !prev.classList.contains('is-active')) prev = null;
        if (!prev) transition = 'none';

        var reduced = global.matchMedia &&
            global.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) transition = 'none';

        if (transition === 'slide') {
            next.style.transform = 'translateX(100%)';
            next.style.opacity = '1';
            next.classList.add('is-active');
            void next.offsetWidth;

            next.style.transition = 'transform 0.65s cubic-bezier(0.33, 1, 0.68, 1)';
            next.style.transform = 'translateX(0)';

            prev.style.transition = 'transform 0.65s cubic-bezier(0.33, 1, 0.68, 1)';
            prev.style.transform = 'translateX(-100%)';
            prev.style.opacity = '1';
            prev.classList.remove('is-active');

            global.setTimeout(function () {
                if (!prev.classList.contains('is-active')) {
                    prev.style.transition = '';
                    prev.style.transform = '';
                    prev.style.opacity = '';
                }
            }, 700);
            global.setTimeout(function () {
                if (next.classList.contains('is-active')) {
                    next.style.transition = '';
                    next.style.transform = '';
                    next.style.opacity = '';
                }
            }, 700);
            return;
        }

        if (transition === 'fade') {
            next.style.transition = 'opacity 0.75s ease';
            next.style.opacity = '0';
            next.classList.add('is-active');
            void next.offsetWidth;
            next.style.opacity = '1';

            if (prev) {
                prev.style.transition = 'opacity 0.75s ease';
                prev.style.opacity = '0';
                prev.classList.remove('is-active');
                global.setTimeout(function () {
                    if (!prev.classList.contains('is-active')) {
                        prev.style.transition = '';
                        prev.style.opacity = '';
                    }
                }, 800);
            }
            global.setTimeout(function () {
                if (next.classList.contains('is-active')) {
                    next.style.transition = '';
                    next.style.opacity = '';
                    next.style.transform = '';
                }
            }, 800);
            return;
        }

        // none
        next.style.transition = 'none';
        next.style.opacity = '1';
        next.classList.add('is-active');
        if (prev) {
            prev.style.transition = 'none';
            prev.style.opacity = '0';
            prev.style.transform = '';
            prev.classList.remove('is-active');
            global.setTimeout(function () {
                if (!prev.classList.contains('is-active')) {
                    prev.style.transition = '';
                    prev.style.opacity = '';
                    prev.style.transform = '';
                }
            }, 40);
        }
        global.setTimeout(function () {
            if (next.classList.contains('is-active')) {
                next.style.transition = '';
                next.style.opacity = '';
            }
        }, 40);
    };

    AdPlayer.prototype._prepareLayer = function (layer, item) {
        var self = this;

        return new Promise(function (resolve) {
            layer.el.style.transition = 'none';
            layer.el.style.transform = '';
            layer.el.style.opacity = '';
            layer.el.classList.remove('is-active');

            var img = layer.img;
            var ph = layer.ph;

            img.classList.remove('kenburns');
            img.hidden = false;
            ph.hidden = true;
            if (layer.phTitle) layer.phTitle.textContent = item.name || '';

            var animated = isAnimated(item);
            img.style.setProperty('--kb-dur', (self.currentDuration + 2) + 's');

            var src = item.imageUrl;
            var retried = false;
            var settled = false;

            function cleanup() {
                img.onload = null;
                img.onerror = null;
            }

            function finish(ok) {
                if (settled) return;
                settled = true;
                cleanup();
                if (ok && !animated) img.classList.add('kenburns');
                if (!ok) {
                    img.hidden = true;
                    ph.hidden = false;
                    U.log('warn', 'Imagen no disponible, se muestra marcador', {
                        id: item.id,
                        name: item.name,
                    });
                }
                resolve(ok);
            }

            img.onload = function () {
                var decode = img.decode ? img.decode().catch(function () {}) : Promise.resolve();
                decode.then(function () {
                    finish(true);
                });
            };

            img.onerror = function () {
                WApp.cache.getMediaObjectUrl(src).then(function (cachedUrl) {
                    if (settled) return;
                    if (cachedUrl && !retried) {
                        retried = true;
                        img.src = cachedUrl;
                        return;
                    }
                    if (!retried) {
                        retried = true;
                        global.setTimeout(function () {
                            if (settled) return;
                            img.src = src + (src.indexOf('?') >= 0 ? '&' : '?') + 'wappia_retry=' + Date.now();
                        }, 900);
                        return;
                    }
                    finish(false);
                }).catch(function () {
                    finish(false);
                });
            };

            img.src = src;

            global.setTimeout(function () {
                if (!settled) finish(true);
            }, 12000);
        });
    };

    AdPlayer.prototype._preloadNext = function () {
        if (!this.feed || this.feed.items.length < 2) return;
        var next = this.feed.items[(this.index + 1) % this.feed.items.length];
        if (!next) return;

        try {
            var img = new Image();
            img.src = next.imageUrl;
        } catch (e) { /* noop */ }

        if (next.soundMode === 'own' && next.audioUrl) {
            try {
                this._preloadAudio.src = next.audioUrl;
            } catch (e) { /* noop */ }
        }
    };

    /* ---------------- Audio ---------------- */

    AdPlayer.prototype._targetVolume = function () {
        var settings = (this.feed && this.feed.settings) || {};
        if (settings.muted) return 0;
        var v = settings.volume == null ? 70 : Number(settings.volume);
        if (!isFinite(v)) v = 70;
        return U.clamp(v, 0, 100) / 100;
    };

    AdPlayer.prototype._fadeGlobal = function (target, ms, pauseWhenSilent) {
        if (pauseWhenSilent && target === 0) {
            U.fadeOutAndPause(this.globalAudio, ms);
            return;
        }
        U.fadeVolume(this.globalAudio, target, ms);
    };

    AdPlayer.prototype._fadeAd = function (target, ms, pauseWhenSilent) {
        if (pauseWhenSilent && target === 0) {
            U.fadeOutAndPause(this.adAudio, ms);
            return;
        }
        U.fadeVolume(this.adAudio, target, ms);
    };

    AdPlayer.prototype._startAudio = function (item) {
        var self = this;
        var settings = (this.feed && this.feed.settings) || {};
        var mode = item.soundMode || 'global';
        var target = this._targetVolume();
        var settingsAudio = settings.audioUrl || null;

        if (mode === 'own') {
            this._fadeGlobal(0, 200, true);

            if (!item.audioUrl) {
                this._fadeAd(0, 220, true);
                return;
            }

            var ad = this.adAudio;
            if (ad.getAttribute('data-src') !== item.audioUrl) {
                ad.setAttribute('data-src', item.audioUrl);
                ad.src = item.audioUrl;
            }
            try {
                ad.currentTime = 0;
            } catch (e) { /* noop */ }
            ad.volume = 0;
            U.safePlay(ad).catch(function (err) {
                self._audioFailed(err);
            });
            U.fadeVolume(ad, target, 450);
            return;
        }

        if (mode === 'global' && settingsAudio) {
            this._fadeAd(0, 180, true);

            var glob = this.globalAudio;
            if (glob.getAttribute('data-src') !== settingsAudio) {
                glob.setAttribute('data-src', settingsAudio);
                glob.src = settingsAudio;
                glob.volume = 0;
            }
            if (glob.paused) {
                U.safePlay(glob).catch(function (err) {
                    self._audioFailed(err);
                });
            }
            U.fadeVolume(glob, target, 600);
            return;
        }

        this._fadeAd(0, 220, true);
        this._fadeGlobal(0, 220, true);
    };

    AdPlayer.prototype._applyVolume = function () {
        var target = this._targetVolume();
        var settings = (this.feed && this.feed.settings) || {};
        var item = this._currentItem();
        var mode = item ? (item.soundMode || 'global') : 'global';

        if (!this.globalAudio.paused) {
            if (target === 0) U.fadeOutAndPause(this.globalAudio, 300);
            else U.fadeVolume(this.globalAudio, target, 300);
        }
        if (!this.adAudio.paused) {
            if (target === 0) U.fadeOutAndPause(this.adAudio, 300);
            else U.fadeVolume(this.adAudio, target, 300);
        }

        if (settings.muted) {
            if (mode !== 'own') this._fadeGlobal(0, 260, true);
            if (mode !== 'global') this._fadeAd(0, 260, true);
        }
        if (item) this._renderChrome(item);
    };

    AdPlayer.prototype._audioFailed = function (err) {
        var name = err && err.name ? err.name : '';
        var message = err && err.message ? err.message : String(err);
        U.log('warn', 'Audio bloqueado o no disponible', { name: name, message: message });

        if (name === 'NotAllowedError' || /play\(\) failed|user didn't interact/i.test(message)) {
            this.audioUnlocked = false;
            try {
                this.onAudioBlocked();
            } catch (e) { /* noop */ }
        }
    };

    AdPlayer.prototype.primeAudio = function () {
        var self = this;
        var elements = [this.globalAudio, this.adAudio];

        var tasks = elements.map(function (audio) {
            var previousSrc = audio.getAttribute('data-src') || '';
            var previousVolume = audio.volume;
            audio.volume = 0;
            if (!audio.src) audio.src = SILENT_WAV;
            return U.safePlay(audio).then(function () {
                try {
                    audio.pause();
                    audio.currentTime = 0;
                } catch (e) { /* noop */ }
                if (!previousSrc) audio.removeAttribute('src');
                audio.volume = previousVolume;
                return true;
            }).catch(function () {
                audio.volume = previousVolume;
                if (!previousSrc) audio.removeAttribute('src');
                return false;
            });
        });

        return Promise.all(tasks).then(function (results) {
            self.audioUnlocked = results.some(Boolean);
            if (self.audioUnlocked) {
                U.log('info', 'Audio desbloqueado');
                var item = self._currentItem();
                if (self.started && item) self._startAudio(item);
            }
            return self.audioUnlocked;
        });
    };

    AdPlayer.prototype.retryAudio = function () {
        var item = this._currentItem();
        if (this.started && item) this._startAudio(item);
    };

    /* ---------------- Chrome ---------------- */

    AdPlayer.prototype._buildSegments = function () {
        if (!this.segmentsBox) return;
        this.segmentsBox.textContent = '';
        this.segments = [];

        var items = (this.feed && this.feed.items) || [];
        var self = this;

        items.forEach(function (item) {
            var seg = document.createElement('div');
            seg.className = 'segment';
            var fill = document.createElement('div');
            fill.className = 'segment-fill';
            seg.appendChild(fill);
            seg.style.flexGrow = String(Math.max(1, Number(item.durationSeconds) || 8));
            self.segmentsBox.appendChild(seg);
            self.segments.push(fill);
        });
    };

    AdPlayer.prototype._soundLabel = function (item) {
        var settings = (this.feed && this.feed.settings) || {};
        if (settings.muted) return 'Silencio';
        var mode = (item && item.soundMode) || 'global';
        if (mode === 'muted') return 'Sin audio';
        if (mode === 'own') return item && item.audioUrl ? 'Audio del anuncio' : 'Sin audio';
        if (settings.audioUrl) return stripExt(settings.audioName) || 'Audio de la tienda';
        return 'Sin audio';
    };

    AdPlayer.prototype._soundActive = function (item) {
        var settings = (this.feed && this.feed.settings) || {};
        if (settings.muted) return false;
        var mode = (item && item.soundMode) || 'global';
        if (mode === 'muted') return false;
        if (mode === 'own') return !!(item && item.audioUrl);
        return !!settings.audioUrl;
    };

    AdPlayer.prototype._renderChrome = function (item) {
        var count = this.feed ? this.feed.items.length : 0;
        var index = this.index;

        if (this.soundText) this.soundText.textContent = this._soundLabel(item);
        if (this.eq) this.eq.classList.toggle('is-paused', !this._soundActive(item));

        if (this.seqLabel) {
            var duration = item ? Math.max(1, Number(item.durationSeconds) || 8) : 0;
            this.seqLabel.textContent = 'Anuncio ' + (index + 1) + ' de ' + count +
                ' · 0:00 / ' + padTime(duration);
        }

        for (var i = 0; i < this.segments.length; i++) {
            var fill = this.segments[i];
            if (!fill) continue;
            fill.style.transform = i < index ? 'scaleX(1)' : 'scaleX(0)';
        }
    };

    AdPlayer.prototype._setProgress = function (ratio) {
        if (this.progressFill) {
            this.progressFill.style.transform = 'scaleX(' + U.clamp(ratio, 0, 1) + ')';
        }
    };

    AdPlayer.prototype._paintProgress = function (ratio, elapsedSeconds) {
        this._setProgress(ratio);

        var fill = this.segments[this.index];
        if (fill) fill.style.transform = 'scaleX(' + U.clamp(ratio, 0, 1) + ')';

        var whole = Math.floor(elapsedSeconds);
        if (whole !== this.lastWholeSecond) {
            this.lastWholeSecond = whole;
            if (this.seqLabel && this.feed) {
                this.seqLabel.textContent = 'Anuncio ' + (this.index + 1) + ' de ' +
                    this.feed.items.length + ' · ' + padTime(whole) + ' / ' + padTime(this.currentDuration);
            }
        }
    };

    AdPlayer.prototype._animateProgress = function (durationSeconds) {
        var self = this;
        if (this.raf) global.cancelAnimationFrame(this.raf);

        var total = durationSeconds * 1000;
        var start = (global.performance && performance.now) ? performance.now() : Date.now();
        this.lastWholeSecond = -1;
        this._paintProgress(0, 0);

        function frame(now) {
            var elapsed = (now || Date.now()) - start;
            var ratio = elapsed / total;
            self._paintProgress(U.clamp(ratio, 0, 1), elapsed / 1000);
            if (elapsed < total) {
                self.raf = global.requestAnimationFrame(frame);
            } else {
                self.raf = null;
            }
        }
        this.raf = global.requestAnimationFrame(frame);
    };

    /* ---------------- Idle ---------------- */

    AdPlayer.prototype._showIdle = function (show) {
        if (this.idle) this.idle.hidden = !show;
        for (var i = 0; i < this.chrome.length; i++) {
            if (this.chrome[i]) this.chrome[i].hidden = !!show;
        }

        var cfg = WApp.config.get();
        if (this.playerBrand) this.playerBrand.hidden = !!show || !cfg.showBrand;
        if (this.whatsappCard) this.whatsappCard.hidden = !!show || !cfg.showWhatsapp;

        if (show) this._setProgress(0);
    };

    /* ---------------- Robustez ---------------- */

    AdPlayer.prototype._clearTimer = function () {
        if (this.timerId) {
            global.clearTimeout(this.timerId);
            this.timerId = null;
        }
    };

    AdPlayer.prototype._initWatchdog = function () {
        var self = this;
        global.setInterval(function () {
            if (!self.started || !self.timerId || !self.startedAt) return;
            var elapsed = Date.now() - self.startedAt;
            if (elapsed > self.currentDuration * 1000 + 8000) {
                U.log('warn', 'Watchdog: anuncio excedió su duración, avanzando.', {
                    id: self._currentItem() ? self._currentItem().id : null,
                    elapsed: elapsed,
                });
                self._clearTimer();
                self.advance();
            }
        }, 5000);
    };

    /* ---------------- Estado ---------------- */

    AdPlayer.prototype.getState = function () {
        var item = this._currentItem();
        var settings = (this.feed && this.feed.settings) || {};
        return {
            playing: !!this.timerId,
            index: this.index,
            count: this.feed ? this.feed.items.length : 0,
            itemId: item ? item.id : null,
            itemName: item ? item.name : null,
            duration: item ? item.durationSeconds : null,
            soundMode: item ? (item.soundMode || 'global') : null,
            settings: settings,
            pending: !!this.pending,
            audioUnlocked: this.audioUnlocked,
            feedChangedAt: this.feedChangedAt,
        };
    };

    AdPlayer.prototype.getFeedInfo = function () {
        return {
            count: this.feed ? this.feed.items.length : 0,
            totalSeconds: this.feed ? this.feed.totalSeconds : 0,
        };
    };

    AdPlayer.prototype._emit = function () {
        try {
            this.onStatus(this.getState());
        } catch (e) { /* noop */ }
    };

    WApp.AdPlayer = AdPlayer;

})(window);
