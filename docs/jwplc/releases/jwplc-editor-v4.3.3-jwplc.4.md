## OpenPLC Editor – JWPLC Edition 4.3.3-jwplc.4 (pre-release)

Editor de la alpha **2.1.0-alpha.19** de JWPLC. Misma base que 4.3.3-jwplc.3 (OpenPLC Editor 4.3.3 de Autonomy con
lo propio de JW Control), con el HMI Designer y el VPP tomados del cierre de alpha.19 en platform-jwplc.

### Contenido

| Archivo | Qué es |
|---|---|
| `__EXE_NAME__` | Instalador de Windows x64 del editor (con el HMI Designer y el VPP JWPLC Basic incluidos) |
| `JWPLC-Basic.vpp` | El mismo paquete de placas que trae el instalador, por si se quiere importar a mano |
| `SHA256SUMS.txt` | Sumas de verificación |

### Instalación

1. Si tienes instalada la 4.3.3-jwplc.3 u otra anterior, no hace falta desinstalarla: el instalador la actualiza
   (o acepta el aviso de actualización dentro del editor).
2. Ejecuta el instalador `.exe`. No tiene firma de código: en el aviso de Windows SmartScreen pulsa
   **Más información › Ejecutar de todas formas**.
3. El VPP JWPLC Basic ya viene instalado (2.1.0-alpha.17, sin cambios).

### Qué cambia respecto de 4.3.3-jwplc.3

- **HMI Designer de alpha.19:** el código QR de Wi-Fi limita el nombre de red (SSID) a 32 caracteres y la
  contraseña a 63, que es lo que acepta el estándar Wi-Fi y lo que guardan las librerías de red de alpha.19
  (`JWPLC_WiFi`, `JWPLC_Red`).
- **Placa:** el JWPLC Basic sigue en el package `jwplc` (`jwplc:esp32:jwplcbasic`). La placa ESP32 genérica
  pasó al package aparte `jwesp` en alpha.19 y no se programa desde este editor.

### Limitaciones conocidas

- Las mismas de 4.3.3-jwplc.3: pre-release, depuración sólo por USB o red, algunos textos internos en inglés,
  RETAIN sobre FRAM para una alpha posterior, sólo Windows x64.
- Las versiones 4.3.4 y 4.3.5 de Autonomy aún no entran.

### Origen

- Editor: `JW-Control/openplc-editor` `v2.1.0-alpha.19/JWPLC-Sim/main` sobre 4.3.3-jwplc.3.
- HMI Designer y VPP: `JW-Control/platform-jwplc` `v2.1.0-alpha.19/JWPLC-Sim/main` en `bb9ffa1`
  (`PLATFORM_DESIGNER_SHA` y `PLATFORM_VPP_SHA` del workflow); el VPP es el mismo árbol que `0647a84`, firma
  verificada antes de empaquetar.
