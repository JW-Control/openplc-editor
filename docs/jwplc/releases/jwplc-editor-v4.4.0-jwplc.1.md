## OpenPLC Editor – JWPLC Edition 4.4.0-jwplc.1 (borrador, sin publicar)

Editor de la JWPLC Edition sobre **OpenPLC Editor 4.4.0** de Autonomy, encima de 4.3.5-jwplc.1. Rama:
`v2.1.0-alpha.21/JWPLC-Sim/feature/upstream-4.4.0`. Sin tag ni pre-release: los publica el propietario.

### Qué se gana respecto de 4.3.5-jwplc.1

- **Ladder rediseñado (de upstream), con el zoom de JW.** Un solo lienzo por POU con los rieles dibujados una vez,
  número de escalón en el margen, acciones del escalón al pasar el mouse (comentario, duplicar, contraer, eliminar),
  menú con clic derecho, selección de varios escalones (Shift/Ctrl) y atajos: `Ctrl+D` duplicar, `Ctrl+/` comentario,
  `Ctrl+.` contraer, `Ctrl+Supr` eliminar. El fin del programa es un escalón «Fin» con «Crear escalón nuevo».
  El zoom de JW (`Ctrl` + rueda y botones) sigue funcionando: escala los escalones, los rieles y el ancho, y el riel
  derecho llega al borde visible en cualquier zoom. Lo guardado en el proyecto no depende del zoom.
- **HMI de Autonomy** (pantallas escritas en ST, diseñador dentro del editor, vista previa, cliente web en el
  Runtime v4 y panel local compilado en el firmware). Convive con el **HMI Designer de JW**. Se agregó el tamaño
  «JWPLC Basic» (320×170) a la lista de vista previa.
- **Panel inferior nuevo (de upstream):** pestañas Consola / Depurador / Buscar / Registros del PLC; se oculta con
  la «X» o `Ctrl+J` y deja una barra fina para reabrirlo. Se conserva el botón de JW para acoplarlo **a la derecha**.
- **Editor de variables más limpio:** barra de iconos (filtros de columna, tabla/código, propiedades de la POU),
  menú con clic derecho por fila (insertar arriba/abajo, subir, bajar, eliminar) y fila «+ Agregar variable».
- **Usuarios del Runtime v4 con roles** Administrador / Ingeniero / Operador / Observador.
- **Aprovisionamiento por SSH (DOPE-796)** para instalar el Runtime v4 en equipos Linux. No afecta al JWPLC.
- **Firma de VPP reforzada (DOPE-893):** el módulo de confianza se genera ofuscado en cada build; se regeneró con la
  clave `jwcontrol-2026` para que los VPP de JW sigan instalando.
- STruC++ 0.8.1 y más correcciones de upstream (489 commits entre 4.3.5 y 4.4.0).

### HMI en el JWPLC (pedido del jefe)

- **Selector «HMI en uso» en HMI Settings** con tres opciones: pantalla del JWPLC (HMI Designer de JW), servidor
  web (`JWPLC_Web`, por cable W5500 o WiFi; aparece como «Próximamente») y HMI de OpenPLC (pantallas en ST). Solo se
  compila el HMI elegido (`hmi.settings.jwplcTarget`, `utils/hmi/jwplc-hmi-target.ts`). En el JWPLC el valor por
  defecto es la pantalla del JWPLC.
- **El HMI Designer va dentro de la rama «HMI» del árbol**, junto a Settings (antes estaba en Dispositivo).
- **Subir con o sin HMI.** «Compilar y subir» sube solo el programa (la pantalla queda apagada en esa subida;
  `includeHmi: false`). «Compilar y subir con HMI» abre el HMI Designer y, al pulsar «Actualizar HMI», compila y sube
  con la pantalla incluida. «Solo compilar» y la resubida del depurador mantienen el HMI.
- **TEXT del Designer enlazado a una STRING del PLC**, sin dirección y de solo lectura: el glue copia el STRING de la
  tabla de depuración (1 byte de largo + 126 bytes UTF-8) al texto en cada scan, cortado a su capacidad sin partir un
  carácter UTF-8 (`jwplcHmiCopyText` en `shared/compile/jwplc-hmi.ts`). Necesita el Designer de
  `platform-jwplc` `v2.1.0-alpha.21/JWPLC-Sim/feature/hmi-mejora-openplc` (`a5e807a9`).
- El HMI de OpenPLC compilado en el firmware **no entra en la DRAM del JWPLC** (desborde de 9664 bytes, 7072 con los
  buffers reducidos): por eso existe el selector. Lo mejor de ese HMI (enlazar variables del proyecto) se va trayendo
  al HMI Designer de JW.

### Adaptaciones propias de JW en esta fusión

- Zoom de Ladder reintegrado sobre el diseño nuevo (`useCanvasZoom`, `ZoomControls`, escalado de rieles, ancho y
  escalones; la vista del editor se mide en coordenadas del escalón).
- Consola acoplable a la derecha dentro del panel nuevo: al cambiar de lado el panel se vuelve a abrir.
- La tabla de variables conserva el `memo` y los selectores de JW (rendimiento con varias POU abiertas).
- Arranque: se conservan `--open-project`/`--jwsim-close`, la instalación del VPP incluido y el idioma.
- Bloqueo de edición durante la depuración también para las pestañas HMI de upstream.
- Traducción al español de los textos nuevos (`npm run i18n:check`: 0 sin traducir).

### Validación

| Prueba | Resultado |
|---|---|
| `tsc --noEmit`, `eslint` (0 errores), `prettier` | Sin errores en el código fusionado |
| `npm run validate:arch` | 11 violaciones: las 4 de JW de siempre (HMI Designer) y 7 del corpus de pruebas Ladder que trae upstream |
| Jest | 944 suites, 17 000 pruebas pasan. 13 suites fallan solo por el entorno Windows: las 7 de siempre y 6 nuevas de 4.4.0 (`python3`, `make` con rutas `C:\`, enlaces simbólicos, separador `\`, asar de prueba). Las 10 suites que fallaban por la fusión se corrigieron (fixture `DevicePort` sin `discoverJwplcDevices`, tooltip accesible de la barra de actividad, prueba JWPLC HMI del pipeline) |
| HMI en el JWPLC | Jest de las piezas nuevas (selector, opción del menú, argumento `includeHmi`, glue TEXT ← STRING); smoke tests del Designer en verde; copia UTF-8 probada en C con g++ |
| `npm run build` | No se corrió: el operador prueba con `npm run dev` |
| Banco (`npm run dev`) | Operador, 2026-12-07: sin errores con 4.4.0; subir con HMI (lleva al Designer) y sin HMI; enlazar variables en el Designer, TEXT incluido |

### Pendiente antes de publicar

1. Banco: proyecto Ladder existente (abrir, editar, zoom, contraer, duplicar, deshacer), compilar y subir a JWPLC
   Basic, «Simular» con JWPLC Sim, consola a la derecha/abajo.
2. Traducir las pantallas del HMI de upstream (ajustes y diseñador: ~45 textos aún en inglés).
3. Lo pendiente de 4.3.5-jwplc.1 (instalación limpia, descubrimiento/Modbus TCP, `--open-project` con instalador).

4. Al empaquetar: `PLATFORM_DESIGNER_SHA` debe apuntar a un commit de `v2.1.0-alpha.21/JWPLC-Sim/main` de
   `platform-jwplc` que contenga `a5e807a9` (cuando se fusione su PR).
5. Opción «Servidor web» del selector: conectar con `JWPLC_Web`.

### Cómo se hizo

Igual que 4.3.5 (ver `jwplc-editor-v4.3.5-jwplc.1.md`): worktree desde la rama de 4.3.5, `git merge --no-commit
v4.4.0`, resolver conflictos conservando lo de JW, `tr()` + `ui.json`, lockfiles de upstream + `npm install`,
`npm version 4.4.0-jwplc.1`, `scripts/package-trust/cli.ts write-fallback`, validación.

### Origen

- Editor: `v2.1.0-alpha.21/JWPLC-Sim/feature/upstream-4.3.5` (`2866cc700`, 4.3.5-jwplc.1) + tag upstream `v4.4.0`
  (`c02676d95`).
- HMI Designer: `platform-jwplc` `v2.1.0-alpha.21/JWPLC-Sim/feature/hmi-mejora-openplc` (`a5e807a9`). VPP: sin
  cambios.
