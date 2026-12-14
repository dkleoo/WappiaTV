/* ============================================================
   mock.js · Datos de demostración (solo modo demo)
   ------------------------------------------------------------
   Creatividades 1920×1080 inspiradas en el board de Penpot.
   Se activa con ?demo=1 o config.demo = true.
   ============================================================ */
(function (global) {
    'use strict';

    var WApp = global.WApp = global.WApp || {};
    var U = WApp.utils;

    function esc(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    /* ---------- Ilustraciones ---------- */

    function cone(cx, cy, s, scoop, sprinkles) {
        var top = cy + 118 * s;
        var tip = cy + 470 * s;
        var half = 108 * s;
        var d = 0.4;

        var sprinklesSvg = (sprinkles || []).map(function (p) {
            return '<circle cx="' + (cx + p[0] * s) + '" cy="' + (cy + p[1] * s) + '" r="' + (7 * s) + '" fill="' + p[2] + '"/>';
        }).join('');

        return '' +
            '<g>' +
            '<path d="M' + (cx - half) + ' ' + top + ' L' + (cx + half) + ' ' + top + ' L' + cx + ' ' + tip + ' Z" fill="#E7AB52"/>' +
            '<path d="M' + (cx - half + 8) + ' ' + top + ' L' + (cx - 18 * s) + ' ' + tip + '" stroke="#B8792C" stroke-width="' + (4 * s) + '" opacity="0.55"/>' +
            '<path d="M' + (cx + half - 8) + ' ' + top + ' L' + (cx + 18 * s) + ' ' + tip + '" stroke="#B8792C" stroke-width="' + (4 * s) + '" opacity="0.55"/>' +
            '<path d="M' + (cx - half * 0.55) + ' ' + (top + 110 * s) + ' L' + (cx + half * 0.55) + ' ' + (top + 110 * s) + '" stroke="#B8792C" stroke-width="' + (4 * s) + '" opacity="0.45"/>' +
            '<path d="M' + (cx - half * 0.32) + ' ' + (top + 200 * s) + ' L' + (cx + half * 0.32) + ' ' + (top + 200 * s) + '" stroke="#B8792C" stroke-width="' + (4 * s) + '" opacity="0.45"/>' +
            '<path d="M' + (cx - half * 0.5) + ' ' + (top + 30 * s) + ' L' + (cx + half * 0.5) + ' ' + (top + 160 * s) + '" stroke="#B8792C" stroke-width="' + (3 * s) + '" opacity="0.35"/>' +
            '<path d="M' + (cx + half * 0.5) + ' ' + (top + 30 * s) + ' L' + (cx - half * 0.5) + ' ' + (top + 160 * s) + '" stroke="#B8792C" stroke-width="' + (3 * s) + '" opacity="0.35"/>' +
            '<ellipse cx="' + cx + '" cy="' + (cy + 112 * s) + '" rx="' + (142 * s) + '" ry="' + (36 * s) + '" fill="' + scoop + '"/>' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="' + (128 * s) + '" fill="' + scoop + '"/>' +
            '<circle cx="' + (cx - 42 * s) + '" cy="' + (cy - 40 * s) + '" r="' + (26 * s) + '" fill="rgba(255,255,255,0.20)"/>' +
            sprinklesSvg +
            '<circle cx="' + cx + '" cy="' + (cy - 145 * s) + '" r="' + (26 * s) + '" fill="#E23B3B"/>' +
            '<path d="M' + cx + ' ' + (cy - 168 * s) + ' C ' + (cx + 18 * s) + ' ' + (cy - 220 * s) + ', ' + (cx + 62 * s) + ' ' + (cy - 226 * s) + ', ' + (cx + 74 * s) + ' ' + (cy - 208 * s) + '" stroke="#2F8F4E" stroke-width="' + (7 * s) + '" fill="none" stroke-linecap="round"/>' +
            '</g>';
    }

    function ringArt(animated) {
        var spin = animated
            ? '<animateTransform attributeName="transform" type="rotate" from="360" to="0" dur="14s" repeatCount="indefinite"/>'
            : '';
        var spin2 = animated
            ? '<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="9s" repeatCount="indefinite"/>'
            : '';

        return '' +
            '<g transform="translate(1470 505)">' +
            '<g>' + spin2 + '<circle r="420" fill="none" stroke="rgba(103,232,249,0.85)" stroke-width="8" stroke-linecap="round" stroke-dasharray="200 2440"/></g>' +
            '<g>' + spin + '<circle r="320" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="3" stroke-linecap="round" stroke-dasharray="90 1920"/></g>' +
            '<circle r="360" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2"/>' +
            '<circle r="240" fill="url(#glow)"/>' +
            '<circle r="86" fill="rgba(255,255,255,0.92)"/>' +
            '<path d="M-18 -30 L34 0 L-18 30 Z" fill="#082F49" transform="translate(-4 0)"/>' +
            '</g>';
    }

    /* ---------- Póster 1920×1080 ---------- */

    function poster(o) {
        var lineSize = o.line1.length > 9 ? 150 : (o.line1.length > 6 ? 176 : 232);
        var art = '';
        if (o.art === 'icecream2') {
            art = cone(1215, 470, 1, '#F49AC2', [
                [-70, 52, '#F7D046'], [42, 86, '#6FD3C7'], [66, 24, '#F7D046'],
                [-20, 96, '#8EC5FF'], [-78, -6, '#FFFFFF'], [30, 54, '#F7D046']
            ]) + cone(1550, 500, 0.94, '#7A4A2B', [
                [-56, 60, '#E9C46A'], [36, 30, '#F4A261'], [60, 92, '#8EC5FF'],
                [-30, 8, '#FFFFFF'], [12, 78, '#E9C46A']
            ]);
        } else if (o.art === 'icecream1') {
            art = cone(1470, 520, 1.18, o.scoop || '#5A3A22', [
                [-66, 52, '#E9C46A'], [40, 84, '#F4F1DE'], [58, 18, '#DDB892'],
                [-18, 100, '#8EC5FF'], [16, 46, '#E9C46A']
            ]);
        } else {
            art = ringArt(o.art === 'ringsAnimated');
        }

        var svg = '' +
            '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">' +
            '<defs>' +
            '<linearGradient id="bg" x1="0.5" y1="0" x2="0.5" y2="1">' +
            '<stop offset="0" stop-color="' + o.bg1 + '"/>' +
            '<stop offset="1" stop-color="' + o.bg2 + '"/>' +
            '</linearGradient>' +
            '<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">' +
            '<stop offset="0" stop-color="' + o.accent + '" stop-opacity="0.55"/>' +
            '<stop offset="1" stop-color="' + o.accent + '" stop-opacity="0"/>' +
            '</radialGradient>' +
            '</defs>' +
            '<rect width="1920" height="1080" fill="url(#bg)"/>' +
            '<circle cx="1470" cy="505" r="470" fill="none" stroke="' + o.accent + '" stroke-opacity="0.28" stroke-width="3"/>' +
            '<circle cx="1470" cy="505" r="610" fill="none" stroke="#FFFFFF" stroke-opacity="0.07" stroke-width="2"/>' +
            '<ellipse cx="1470" cy="520" rx="430" ry="430" fill="url(#glow)" opacity="0.55"/>' +
            art +
            '<g font-family="Roboto, Helvetica, Arial, sans-serif">' +
            '<rect x="140" y="170" width="' + o.kickerW + '" height="64" rx="32" fill="' + o.accent + '" fill-opacity="0.18" stroke="' + o.accent + '" stroke-opacity="0.6" stroke-width="2"/>' +
            '<text x="168" y="214" font-size="32" font-weight="600" fill="' + o.accent + '">' + esc(o.kicker) + '</text>' +
            '<text x="134" y="452" font-size="' + lineSize + '" font-weight="700" fill="#E8F5EE" letter-spacing="-6">' + esc(o.line1) + '</text>' +
            '<text x="134" y="596" font-size="120" font-weight="700" fill="' + o.accent + '" letter-spacing="-2">' + esc(o.line2) + '</text>' +
            '<text x="140" y="676" font-size="44" font-weight="400" fill="#A8C9B8">' + esc(o.sub) + '</text>' +
            '<text x="136" y="812" font-size="112" font-weight="700" fill="#E8F5EE" letter-spacing="-3">' + esc(o.price) + '</text>' +
            (o.oldPrice
                ? '<text x="523" y="796" font-size="40" font-weight="400" fill="#9CA3AF" text-decoration="line-through">' + esc(o.oldPrice) + '</text>'
                : '') +
            '</g>' +
            '</svg>';

        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    /* ---------- Audio de ambiente sintético (demo) ---------- */
    var padCache = null;

    function makePad() {
        if (padCache) return padCache;
        try {
            var sr = 16000;
            var dur = 3.2;
            var n = Math.floor(sr * dur);
            var buf = new ArrayBuffer(44 + n * 2);
            var view = new DataView(buf);

            function str(offset, text) {
                for (var i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
            }

            str(0, 'RIFF');
            view.setUint32(4, 36 + n * 2, true);
            str(8, 'WAVE');
            str(12, 'fmt ');
            view.setUint32(16, 16, true);
            view.setUint16(20, 1, true);
            view.setUint16(22, 1, true);
            view.setUint32(24, sr, true);
            view.setUint32(28, sr * 2, true);
            view.setUint16(32, 2, true);
            view.setUint16(34, 16, true);
            str(36, 'data');
            view.setUint32(40, n * 2, true);

            var freqs = [220, 277.18, 329.63, 440];
            for (var i2 = 0; i2 < n; i2++) {
                var t = i2 / sr;
                var env = Math.min(1, t / 0.7) * Math.min(1, (dur - t) / 0.7);
                var s = 0;
                for (var f = 0; f < freqs.length; f++) {
                    s += Math.sin(2 * Math.PI * freqs[f] * t + Math.sin(2 * Math.PI * 0.13 * t) * 0.4) / (f + 1.4);
                }
                s *= env * 0.14;
                view.setInt16(44 + i2 * 2, Math.max(-1, Math.min(1, s)) * 32767, true);
            }

            var bytes = new Uint8Array(buf);
            var bin = '';
            for (var j = 0; j < bytes.length; j += 0x8000) {
                bin += String.fromCharCode.apply(null, bytes.subarray(j, j + 0x8000));
            }
            padCache = 'data:audio/wav;base64,' + global.btoa(bin);
            return padCache;
        } catch (e) {
            return null;
        }
    }

    /* ---------- Mock API ---------- */

    function MockApi(config) {
        this.config = config || WApp.config.get();
        this.session = null;
        this.onSession = null;
        this.onAuthLost = null;
        this._feed = null;
    }

    MockApi.prototype.setSession = function (session) {
        this.session = session || null;
        return this;
    };

    MockApi.prototype.ensureFreshToken = function () {
        return Promise.resolve(this.session);
    };

    MockApi.prototype.login = function (correo, password) {
        var self = this;
        return U.sleep(650).then(function () {
            if (!correo || !password) {
                throw WApp.apiError(400, 'invalid_body', 'Correo y contraseña son obligatorios.');
            }
            if (/403/.test(correo)) {
                throw WApp.apiError(403, 'module_disabled', 'La publicidad requiere el plan de ventas (POS).');
            }
            if (/wrong/.test(correo)) {
                throw WApp.apiError(401, 'invalid_credentials', 'Correo o contraseña incorrectos.');
            }
            var token = 'demo.' + global.btoa(JSON.stringify({
                sub: 42,
                exp: Math.floor(Date.now() / 1000) + 15 * 60,
            })).replace(/=+$/, '') + '.sig';

            self.session = {
                token: token,
                uid: 42,
                correo: correo,
                nombre: 'Pantalla Tienda',
                isAdmin: false,
                role: 'delivery',
                ownerNombre: 'Heladería Wappia',
            };
            U.log('info', 'Modo demo: sesión simulada', { correo: correo });
            return self.session;
        });
    };

    /** Vinculación de la TV por código (demo: cualquier código de 6 dígitos). */
    MockApi.prototype.pair = function (code, name) {
        var self = this;
        return U.sleep(750).then(function () {
            var clean = String(code || '').replace(/\D+/g, '');
            if (clean.length !== 6) {
                throw WApp.apiError(400, 'invalid_code', 'El código no es válido o expiró.');
            }
            if (clean === '000000') {
                throw WApp.apiError(401, 'invalid_code', 'El código no es válido o expiró.');
            }

            self.session = {
                token: 'dev_demo_' + Math.random().toString(36).slice(2) + Date.now().toString(36),
                storeId: 12,
                deviceId: 3,
                name: name || 'TV mostrador',
                storeName: 'Heladería Wappia',
                kind: 'device',
            };
            U.log('info', 'Modo demo: TV vinculada', {
                deviceId: self.session.deviceId,
                storeId: self.session.storeId,
            });
            return self.session;
        });
    };

    MockApi.prototype.refresh = function () {
        return Promise.resolve(this.session);
    };

    MockApi.prototype.getFeed = function () {
        var self = this;
        if (this._feed) return Promise.resolve(this._feed);

        return U.sleep(700).then(function () {
            var pad = makePad();
            var feed = {
                items: [
                    {
                        id: 12,
                        name: '2x1 en helados',
                        imageUrl: poster({
                            kicker: '2x1 en helados · Hoy',
                            kickerW: 356,
                            line1: '2x1',
                            line2: 'en helados',
                            sub: 'Lleva dos y paga uno, en todos los sabores',
                            price: '$8.000',
                            oldPrice: 'antes $16.000',
                            bg1: '#4A2508',
                            bg2: '#170B03',
                            accent: '#FBBF24',
                            art: 'icecream2'
                        }),
                        audioUrl: null,
                        soundMode: 'global',
                        durationSeconds: 8,
                        transition: 'fade',
                        position: 1,
                        active: true
                    },
                    {
                        id: 13,
                        name: 'Cono Doble Oreo',
                        imageUrl: poster({
                            kicker: 'Nueva receta',
                            kickerW: 300,
                            line1: 'Cono Doble',
                            line2: 'Oreo',
                            sub: 'Doble porción de galleta y crema',
                            price: '$4.500',
                            oldPrice: 'antes $6.000',
                            bg1: '#2A1A0C',
                            bg2: '#0D0805',
                            accent: '#D9B382',
                            art: 'icecream1',
                            scoop: '#5A3A22'
                        }),
                        audioUrl: pad,
                        soundMode: 'own',
                        durationSeconds: 10,
                        transition: 'slide',
                        position: 2,
                        active: true
                    },
                    {
                        id: 14,
                        name: 'Combo Familiar',
                        imageUrl: poster({
                            kicker: 'Para compartir',
                            kickerW: 322,
                            line1: 'Combo',
                            line2: 'Familiar',
                            sub: '2 conos + 2 malteadas + toppings',
                            price: '$18.000',
                            oldPrice: 'antes $24.000',
                            bg1: '#0B2E24',
                            bg2: '#04130E',
                            accent: '#34D399',
                            art: 'rings'
                        }),
                        audioUrl: null,
                        soundMode: 'muted',
                        durationSeconds: 5,
                        transition: 'none',
                        position: 3,
                        active: true
                    },
                    {
                        id: 15,
                        name: 'Tropical Suave',
                        imageUrl: poster({
                            kicker: 'Temporada',
                            kickerW: 268,
                            line1: 'Tropical',
                            line2: 'Suave',
                            sub: 'Mango, maracuyá y coco',
                            price: 'Nuevo',
                            bg1: '#082F49',
                            bg2: '#041722',
                            accent: '#67E8F9',
                            art: 'ringsAnimated'
                        }),
                        audioUrl: null,
                        soundMode: 'global',
                        durationSeconds: 10,
                        transition: 'fade',
                        position: 4,
                        active: true
                    }
                ],
                settings: {
                    audioUrl: pad,
                    audioName: 'Tropical suave.mp3',
                    volume: 60,
                    muted: false
                },
                totalSeconds: 33
            };

            feed.items[3].animated = true;
            self._feed = feed;
            return feed;
        });
    };

    MockApi.prototype.getMedia = function (id) {
        return this.getFeed().then(function (feed) {
            var found = null;
            for (var i = 0; i < feed.items.length; i++) {
                if (String(feed.items[i].id) === String(id)) found = feed.items[i];
            }
            if (!found) throw WApp.apiError(404, 'ad_not_found', 'Anuncio no encontrado.');
            return found;
        });
    };

    MockApi.prototype.probe = function () {
        return Promise.resolve({ ok: true, status: 200 });
    };

    MockApi.prototype.me = function () {
        return Promise.resolve({
            storeId: 12,
            valid: true,
            storeName: 'Heladería Wappia',
        });
    };

    WApp.MockApi = MockApi;

})(window);
