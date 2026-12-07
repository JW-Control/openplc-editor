## OpenPLC Editor – JWPLC Edition 4.3.5-jwplc.1 (borrador, sin publicar)

Primer editor de la JWPLC Edition sobre **OpenPLC Editor 4.3.5** de Autonomy (antes 4.3.3). Incluye 4.3.4 y 4.3.5
de upstream más todo lo de 4.3.3-jwplc.5. Rama: `v2.1.0-alpha.21/JWPLC-Sim/feature/upstream-4.3.5`.
Todavía no tiene tag ni pre-release: los publica el propietario cuando cierre la línea.

### Qué se gana respecto de 4.3.3-jwplc.5

- **Compilación más rápida del JWPLC:** la carpeta de build se conserva entre compilaciones y el core y las
  librerías de Arduino ya no se revisan en cada compilación: se instalan al instalar el VPP (con barra de progreso
  en el gestor de paquetes, botón «Reinstalar» y desinstalación de lo que ningún otro paquete usa).
- **Errores corregidos:**
  - compilar ST con un comentario `(*` sin cerrar ya no reescribe ni agranda la POU;
  - los diálogos de elementos Ladder/FBD y los arrays de una GVL ya no editan el elemento equivocado;
  - una librería que falta se puede quitar del proyecto;
  - las variables globales de una librería viajan con la librería compilada;
  - el aviso de «pin drift» del VPP ya no aparece en cada actualización;
  - el desplegable de rango del depurador queda por debajo de los modales;
  - sin marco verde ni huecos en los paneles durante la depuración.
- **Edición bloqueada durante la depuración:** mientras hay una sesión de depuración abierta no se puede modificar
  el proyecto (la pestaña HMI Designer queda bloqueada entera).
- **Simulador WebAssembly con bloques Python** (de upstream). El editor carga ese compilador mientras se ve la
  pantalla de inicio, por eso tarda un poco más en abrir.
- **STruC++ 0.8.0.** Cambio incompatible: la entrada `IN` del bloque IEC `RTC` pasa a llamarse `SET`. Ningún
  proyecto ni ejemplo de JW lo usa.
- Pantalla OPC-UA usable en pantallas pequeñas (filtro, «Seleccionar todo», «Quitar todo»).

### Adaptaciones propias de JW en esta fusión

- El VPP JWPLC Basic incluido en el instalador se instala **con sus dependencias** (core `jwplc:esp32` y librerías),
  una vez abierta la ventana. Sin esto, un PC nuevo no compilaba, porque el build ya no instala el core.
- `--open-project` (abrir desde JWPLC Sim) se conserva dentro del nuevo arranque del editor.
- El descubrimiento de JWPLC en la red guarda con el almacenamiento nuevo de upstream y respeta el bloqueo.
- El ajuste Alpha7 `includeLegacyGlobalLibraries` queda obsoleto: upstream instala las librerías globales una sola
  vez, en segundo plano, al abrir el editor.
- Traducción al español de los textos nuevos de upstream (`npm run i18n:check`: 0 sin traducir).

### Requisito: VPP alpha.17 o posterior

Con el VPP **2.1.0-alpha.16** la compilación falla con `expected unqualified-id before numeric constant` en
`NUM_DISCRETE_INPUT`. No es de esta versión: pasa desde 4.3.3. Usar el `JWPLC-Basic.vpp` de
`jwplc-editor-v4.3.3-jwplc.5` o uno posterior.

### Validación

| Prueba | Resultado |
|---|---|
| `tsc --noEmit`, `eslint`, `prettier --check` | Sin errores |
| `npm run validate:arch` | 4 violaciones, las mismas de `release/v2.1.x` (código HMI de JW) |
| Jest | 13 101 pasan; 7 suites fallan igual en `release/v2.1.x` (rutas `C:\`, `python3` y enlaces simbólicos en Windows) |
| `npm run build` | Correcto |
| Banco (operador, 2026-12-07) | Compilar y subir a JWPLC Basic con VPP de jwplc.5: OK. «Simular» con JWPLC Sim: compila y sube, OK |

### Pendiente antes de publicar

1. Instalación limpia (o borrar `Arduino15\packages\jwplc`) y ver que el VPP incluido instala core y librerías.
2. Descubrimiento de JWPLC en la red y servidor Modbus TCP (Unit ID) en placa real.
3. Abrir un proyecto desde JWPLC Sim (`--open-project`) con el instalador, no solo desde el repo.
4. Aviso aparte, de la PC de prueba: hay dos `Adafruit_BusIO` (en `Documents\Arduino\libraries` y en el paquete
   jwplc) y arduino-cli usa la de `Documents`.

### Siguientes pasos con upstream

- **4.4.0:** trae el HMI propio de Autonomy (pantallas en ST, diseñador en el editor), que se pisa con el HMI
  Designer de JW: decisión del jefe antes de fusionar. También el rediseño visual de Ladder (choca con zoom y
  autocompletado de JW) y la validación de firmas de VPP regenerada (hay que regenerar
  `package-trust-anchor.ts` con la clave `jwcontrol-2026` y un secreto propio en la CI).
- **4.5.0** (aún en `development`): maestro Modbus RTU/TCP en el runtime baremetal; toca `Baremetal.ino`,
  `baremetal_net.h` y `modbus_tcp.cpp`, que JW modificó. Probar en banco.

### Cómo se hizo (para repetirlo con 4.4.0)

1. Worktree aparte desde `origin/release/v2.1.x`; `git merge --no-commit v4.3.5`.
2. Los componentes que upstream solo reindentó se fusionaron con `-Xignore-space-change` y luego `prettier --write`;
   así se conservan los `tr()` y las funciones de JW.
3. En cada texto nuevo de upstream: `tr('…')` y entrada en `src/frontend/locales/es/ui.json`.
4. `npm install`, `tsc`, `eslint`, `prettier`, Jest (comparar fallos contra la base), `validate:arch`, `npm run build`.
5. Versión con `npm version <v> --no-git-tag-version` en la raíz y en `release/app`, y `APP_VERSION` igual.

### Origen

- Editor: `JW-Control/openplc-editor` `release/v2.1.x` (`1cebc5e9d`, 4.3.3-jwplc.5) + tag upstream `v4.3.5`.
- HMI Designer y VPP: sin cambios respecto de 4.3.3-jwplc.5.
