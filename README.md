# WappiaTV · Pantalla de publicidad para tienda

TV/Tizen que se **vincula con un código de 6 dígitos** generado en el panel
(Publicidad › Conectar TV) y reproduce la publicidad de la tienda en bucle.
Sin login de usuario: el token es de dispositivo y no cierra la sesión del panel.

La interfaz reproduce los boards de Penpot **“TV · Login (vincular)”** (adaptado
a entrada de código) y **“TV · Publicidad (reproduciendo)”** a 1920×1080, con
Roboto local y un lienzo fijo escalado al dispositivo.

---

## 1. Funcionalidad

| Requisito | Implementación |
|---|---|
| Vinculación por código | `POST /tv/pair` con `{ code, name }` (público) |
| Sin login | Se eliminó el formulario de usuario/contraseña |
| Token de dispositivo | Se guarda cifrado (AES‑GCM 256) y se reutiliza al arrancar |
| Teclado nativo de la TV | El código se escribe en un input real (numérico); se abre el teclado del sistema |
| Feed de publicidad | `GET /advertising/feed` con `Authorization: Bearer <token TV>` |
| Orden y duración | Ciclo por `position` y `durationSeconds` |
| Sonido | `global` / `own` / `muted`, volumen `0–100` y `muted` global |
| GIF animado | `<img>` directo (sin Ken Burns) |
| Precarga y transiciones | Siguiente medio precargado + crossfade |
| Refresco | Cada 7 min (1–60) y al cerrar ciclo (mín. 30 s) |
| Offline | Feed en `localStorage` + medios en Cache API |
| Pantalla completa | `viewmodes=maximized`, fullscreen, cursor oculto, pantalla encendida |
| Diagnóstico oculto | `INFO`, `Shift+D`, `F2` |

---

## 2. Flujo de vinculación

```
Panel:  GET /tv/code  (o POST para rotar)  →  { code: "482913", expiresAt, ttlSeconds: 600 }
TV:     POST /tv/pair { code: "482913", name: "TV mostrador" }
        → { token, storeId, deviceId, name }
        → guarda token cifrado → GET /advertising/feed
```

- Código de un solo uso, TTL 10 min, máximo 5 intentos (backend).
- `401 invalid_code` → “El código no es válido o expiró. Genera uno nuevo en el panel.”
- `403 module_disabled` → “La tienda no tiene el plan de ventas (POS) activo.”
- Si el token de TV deja de ser válido (TV revocada desde el panel), la app
  vuelve a la pantalla de vinculación.

**Pantalla de vinculación** (board adaptado, sin QR):

1. Abre Wappia en tu celular o computador.
2. Ve a Publicidad › Conectar TV.
3. Escribe aquí el código de 6 dígitos.

El código se escribe en 6 casillas. Interacción pensada para el control:

- **Teclado numérico en pantalla** (1-9, 0, Borrar y Vincular) con navegación
  por cuadrícula: ←/→ dentro de la fila, ↑/↓ entre filas. Sin saltos raros ni
  bloqueos.
- Los **números del control** también escriben directamente.
- Al completar los 6 dígitos se **vincula automáticamente**.
- `Borrar` retrocede un dígito; el cursor verde marca la casilla siguiente.
- No se usa el teclado/IME del sistema: evitaba que las flechas navegaran.
Al vincular se muestra “¡Televisor conectado!” y arranca la publicidad.

---

## 3. Diseño

- Lienzo fijo **1920×1080** escalado con `transform: scale()`.
- **Roboto local** (`fonts/roboto.woff2`, variable 100–900): sin Google Fonts.
- Paleta del board: `#2BD97B`, `#128C7E`, fondos `#0B3B2A→#05190F`,
  textos `#E8F5EE/#A8C9B8`, ámbar `#FBBF24`, rojo `#F87171`.
- **Sin logo de Wappia ni tarjeta/QR de WhatsApp** por decisión de diseño.
  Se pueden activar con flags en `js/config.js`:

  ```js
  showBrand: false,     // true → Wappia/TiendaBot
  showWhatsapp: false,  // true → tarjeta con QR
  ```

- Player: píldora de sonido con ecualizador, “Anuncio X de N · m:ss / m:ss”,
  segmentos proporcionales a cada duración, degradado inferior y barra de
  progreso. Estado sin anuncios con badge “Pronto nuevas promociones”.

---

## 4. Estructura

```
WappiaTV/
├── index.html              # Vincular, conectado, player, overlays
├── css/style.css           # Diseño 1920×1080 + escalado
├── fonts/roboto.woff2      # Roboto variable local
├── config.xml              # Manifiesto Tizen (red, privilegios, TV)
├── tizen_web_project.yaml  # Configuración de build
├── icon.png
├── images/tizen_32.png
└── js/
    ├── config.js           # API, refresco, nombre TV, flags de diseño, demo
    ├── utils.js            # DOM, fechas, fades, log, wake lock
    ├── store.js            # Token de TV cifrado (AES-GCM + IndexedDB)
    ├── api.js              # /tv/pair, feed, errores, sesión de dispositivo
    ├── cache.js            # Feed y medios offline
    ├── player.js           # Motor de reproducción + chrome del board
    ├── ui.js               # Pantallas, código, diagnóstico, ajustes
    ├── mock.js             # Demo (?demo=1)
    └── app.js              # Orquestador
```

---

## 5. Arranque rápido

```bash
python3 -m http.server 8781
# demo:  http://127.0.0.1:8781/index.html?demo=1
# real:  http://127.0.0.1:8781/index.html
```

En demo, cualquier código de 6 dígitos vincula la TV; `000000` simula
`invalid_code`.

---

## 6. Configuración

### 6.1 `js/config.js`

```js
apiBaseUrl: 'https://tiendabot-production.up.railway.app',
refreshMinutes: 7,
deviceName: 'TV mostrador',
cycleRefreshMinSeconds: 30,
requestTimeoutMs: 15000,
demo: false,
showBrand: false,
showWhatsapp: false,
```

### 6.2 Variables de entorno

```html
<script>
  window.WAPPIA_CONFIG = {
    apiBaseUrl: "https://mi-servidor.example.com",
    deviceName: "TV caja 1"
  };
</script>
```

Prioridad: `window.WAPPIA_CONFIG` > ajustes guardados en la pantalla > defectos.

### 6.3 Desde la pantalla

**Diagnóstico → Ajustes**:

- URL del servidor.
- **Nombre de la TV** (se envía en `POST /tv/pair`; para aplicarlo hay que
  vincular de nuevo).
- Minutos entre refrescos (1–60).
- Probar conexión.

---

## 7. Sesión de dispositivo

- El token de `/tv/pair` **no es un JWT de usuario**: es de larga duración y no
  expulsa el panel.
- Se guarda cifrado con AES‑GCM 256; la clave vive como `CryptoKey` no
  exportable en IndexedDB.
- No se refresca con `/auth/refresh`. Si el backend deja de aceptarlo (TV
  revocada), la app limpia la sesión y pide un código nuevo.
- “Desvincular TV” (diagnóstico) borra el token local; el panel puede revocarla
  con `DELETE /tv/devices/{id}`.

> El nombre de la tienda no viene en la respuesta de `/tv/pair`. Si se añade
> `storeName` a esa respuesta se usa en las pantallas; si no, se muestra el
> nombre del dispositivo.

---

## 8. Reproducción

```
ciclo = anuncios activos ordenados por position
repetir:
  para cada anuncio:
    mostrar imageUrl durante durationSeconds
    audio: global → pista de la tienda (loop continuo)
           own    → audioUrl del anuncio
           muted  → silencio
    settings.muted → silencio total
  al terminar el ciclo → refrescar feed si pasaron ≥30 s
```

- Crossfade de 0,75 s entre capas; Ken Burns sutil en imágenes fijas.
- GIF/SVG animado sin transformaciones.
- Imagen fallida: caché → reintento → marcador con el nombre.
- *Watchdog* cada 5 s por si el ciclo se congela.
- Cambios de feed al inicio del ciclo (o en el siguiente corte si el anuncio
  actual desapareció).

---

## 9. Estados y errores

| Situación | Comportamiento |
|---|---|
| Código inválido/expirado | Pill roja bajo las casillas + foco en el código |
| Tienda sin POS | Pill “La tienda no tiene el plan de ventas (POS) activo.” |
| Red caída al vincular | Pill “No se pudo conectar con el servidor.” |
| Token revocado | Vuelve a vincular con mensaje |
| Feed vacío | Badge “Pronto nuevas promociones” |
| Sin red (ya vinculada) | Sigue con caché + banner “Sin conexión” |
| `module_disabled` en feed | Banner persistente + reintento 60 s |

---

## 10. Diagnóstico y control

Panel oculto: dispositivo, deviceId, storeId, tienda, token, anuncios,
sonido/volumen, origen, refrescos, caché y registro.

| Acción | Teclado | Control |
|---|---|---|
| Diagnóstico | `Shift+D`, `F2`, `I` | `INFO` / `MENU` |
| Navegar | flechas | flechas |
| Seleccionar / editar | `Enter` | `OK` |
| Atrás / cerrar | `Esc`, `Backspace` | `RETURN` / `Atrás` |

`Atrás` abre el diálogo de salida. Un segundo `Atrás` (o `OK` en “Salir”) cierra
la app. En la pantalla de código, `Atrás` ya no borra dígitos: usa la tecla
**Borrar** del pad.
| Salir | — | `EXIT` |

En la pantalla de código: los números escriben, `Borrar` retrocede, las flechas
mueven el foco por el pad (cuadrícula) y al completar 6 dígitos se envía solo.

---

## 11. Compilar e instalar en Tizen

`config.xml` incluye `<access origin="*" subdomains="true">`, privilegios
`internet` y `power`, orientación horizontal y `hwkey-event`.

1. Tizen Studio: *File → Import → Tizen Project*.
2. **Project → Clean** (obligatorio al cambiar `config.xml`) y *Build*.
3. *Run As → Tizen Web Application*.

```bash
sdb connect <IP_TV>:26101
tizen install -n WappiaTV.wgt -t <dispositivo>
```

---

## 12. Checklist de pruebas

- [ ] Sin token guardado → pantalla “Conecta este televisor”.
- [ ] Las flechas navegan por el pad numérico (incluidas 4 y 5).
- [ ] Código correcto → “¡Televisor conectado!” → player.
- [ ] Código incorrecto → mensaje y se puede reintentar.
- [ ] Recarga de la app → entra directa al player (token guardado).
- [ ] TV revocada / token inválido → vuelve a vincular.
- [ ] Nombre enviado en `POST /tv/pair` = Ajustes → Nombre de la TV.
- [ ] Ciclo, duración, segmentos, barra y transiciones.
- [ ] Modos de sonido y volumen.
- [ ] GIF animado.
- [ ] Refresco periódico y al cerrar ciclo.
- [ ] Sin red → caché; al volver, reconexión.
- [ ] Imagen inexistente → marcador, sin pantalla negra.
- [ ] `INFO` abre diagnóstico; `Atrás` confirma salida.

---

## 13. Solución de problemas

### “No se pudo conectar con el servidor” al vincular

1. `<access origin="*" subdomains="true">` debe estar en `config.xml` y el
   `.wgt` recompilado (Tizen bloquea la red sin ello).
2. Ajustes → **Probar conexión**: `HTTP 401` = red y CORS correctos.
3. Emulador sin internet → probar con su navegador.
4. Fecha/hora incorrecta en la TV → falla HTTPS.
5. El diagnóstico guarda la URL y el detalle del error.

### El teclado nativo no aparece

- Selecciona las casillas del código con `OK` (el input real recibe el foco) o
  toca la zona del código; el sistema abre su teclado.
- Si el teclado está abierto, `Enter`/`OK` del teclado envía el código.

### “La sesión no es válida”

Ese texto **no lo genera la TV**: es el mensaje del backend para un `401 invalid_token`.

- **En el panel (Publicidad › Conectar TV)**: el JWT del panel caducó o la sesión
  se revocó por otro inicio de sesión. Vuelve a iniciar sesión en el panel.
- **En la TV**:
  - Si sigues viendo la pantalla de login, estás ejecutando la versión anterior:
    recompila e instala el `.wgt` nuevo (v1.1.0; el diagnóstico lo muestra).
  - Si ya estás en la pantalla de código, el backend rechazó `POST /tv/pair`.
    Comprueba que la ruta esté desplegada y sea **pública** (sin middleware de
    JWT) y que `GET /advertising/feed` acepte tokens de dispositivo:

    ```bash
    curl -i -X POST https://tiendabot-production.up.railway.app/tv/pair \
      -H "Content-Type: application/json" \
      -d '{"code":"123456","name":"TV test"}'
    # Esperado: 200 o 401 invalid_code — NUNCA 401 invalid_token

    curl -i https://tiendabot-production.up.railway.app/advertising/feed \
      -H "Authorization: Bearer <token devuelto por /tv/pair>"
    # Esperado: 200
    ```

  - La TV muestra ahora el motivo exacto y el diagnóstico (`INFO`) guarda el
    código, el mensaje del servidor y la URL.

### Avisos RDS de Tizen Studio

Son del despliegue incremental, no de la app.

---

## 14. Limitaciones conocidas

- El panel (botón “Conectar TV”, modal y endpoints `/tv/*`) vive en la app web
  del panel; este proyecto solo consume `/tv/pair` y `/advertising/feed`.
- El nombre de la tienda no viene en la respuesta de vinculación (se usa el
  nombre del dispositivo hasta que el backend lo incluya).
- Activar `showWhatsapp` muestra una tarjeta con QR decorativo (no codifica una
  URL real).
- La precarga de medios depende de CORS del Storage.
# WappiaTV
