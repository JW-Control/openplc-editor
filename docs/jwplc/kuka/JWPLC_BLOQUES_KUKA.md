# Bloques KUKA en el OpenPLC Editor (alpha.20)

Pedido: que un programa del editor OpenPLC, para el JWPLC Basic, lea y escriba
variables de un robot KUKA (KR C4) por Ethernet con KUKAVARPROXY (TCP 7000),
sin C++ del usuario.

Estado (01/12/2026): `KUKA_CONNECT` y `KUKA_AXIS` hechos y probados en el
JWPLC Sim contra el KR C4 emulado. Faltan `KUKA_READ`, `KUKA_WRITE`,
`KUKA_CELDA` y `KUKA_MOVE`, que usan el mismo cliente.

## Cómo se hicieron

El editor ya compila **bloques de función escritos en C++** dentro del proyecto
(`pous/function-blocks/<NOMBRE>.cpp`): declaración IEC de pines y código C++
con `setup()` y `loop()`. arduino-cli los compila junto al runtime, así que
pueden usar las librerías de la placa (`JWPLC_Ethernet`). No hizo falta cambiar
el editor.

- Pines: BOOL, INT, REAL y STRING (`IP.c_str()`); las variables `VAR` del
  bloque son de cada instancia.
- La red del JWPLC (IP, máscara, puerta de enlace) es la de la pantalla de red
  del proyecto, la misma que usa Modbus TCP. El runtime Baremetal la levanta con
  `JWPLC_Ethernet`; el bloque solo espera `JWPLC_Ethernet.isReady()`.
- **Nunca espera dentro del ciclo.** Un cliente KUKAVARPROXY compartido por
  todos los bloques avanza un paso en cada ciclo: conecta con
  `beginConnectAsync` / `pollConnectAsync`, envía con `beginWriteAsync` y lee
  lo que haya llegado. Atiende los pedidos de los bloques por turno, de a uno;
  sin respuesta en 1 s corta y reconecta a los 2 s; cada 10 s sin pedidos lee
  `$OV_PRO` para que el proxy no corte (lo hace a los 30 s).
- El cliente está copiado igual en cada `.cpp` y se define una sola vez
  (`#ifndef JW_KUKA_CLIENTE`), así un proyecto puede llevar solo los bloques que
  use.

## Bloques

| Bloque | Entradas | Salidas |
|---|---|---|
| `KUKA_CONNECT` | `ENABLE` BOOL, `IP` STRING, `PORT` INT (7000) | `CONNECTED`, `ERROR` BOOL |
| `KUKA_AXIS` | `ENABLE` BOOL | `VALID`, `ERROR` BOOL; `A1`…`A6` REAL (grados, de `$AXIS_ACT`) |

Un solo `KUKA_CONNECT` por programa. `KUKA_AXIS` no mueve el robot: es la
primera prueba en el robot real.

## Proyecto de ejemplo: `KukaEjes`

Carpeta `docs/jwplc/kuka/KukaEjes` (ST, placa JWPLC BASIC):

```
ROBOT(ENABLE := TRUE, IP := '192.168.250.30', PORT := 7000);
EJES(ENABLE := ROBOT.CONNECTED);
```

| Salida | Qué indica |
|---|---|
| Q0_1 (H1) | conectado al KR C4 |
| Q0_2 (H2) | falla de conexión o de lectura |
| Q0_4 | lectura de los ejes válida |
| Q0_5 | robot en HOME (A2 = −90°, A3 = 90°) |

`A1`, `A2` y `A3` quedan en variables del programa: se ven en el depurador.

### 1. Abrirlo en el editor

1. Copiar la carpeta `KukaEjes` a una carpeta de trabajo (para no compilar
   dentro del repo).
2. En el editor: **Abrir proyecto** → la carpeta copiada.
3. En el árbol del proyecto aparecen `KUKA_CONNECT` y `KUKA_AXIS` (bloques de
   función en C/C++) y el programa `main`. En un programa Ladder o FBD salen en
   la biblioteca de bloques, en la sección del proyecto.

### 2. Probarlo en el JWPLC Sim (sin robot)

El Sim emula el KR C4 con KUKAVARPROXY en 192.168.250.30 (arquitectura 05). La
prueba está en `jwplc-sim/tests/openplc/kuka-bloques.jwtest.json`:

```
cd jwplc-sim
set JWSIM_PACKAGE=publicado
node cli\jwsim-cli.mjs test tests\openplc\kuka-bloques.jwtest.json
```

Pasa si a los 14 s están encendidas Q0_1, Q0_4 y Q0_5.

### 3. Probarlo con el KUKA de la UPC

Datos del robot (prueba del 01/12/2026): KR C4, KSS 8.3.36, KUKAVARPROXY 9.0.0,
KLI 172.31.1.147 / 255.255.255.0, puerto 7000 abierto en NAT.

1. Pantalla de red del proyecto: DHCP apagado, IP del JWPLC **172.31.1.50**,
   máscara **255.255.255.0** (puerta de enlace y DNS: 172.31.1.1 o vacíos).
2. En `main`: `IP := '172.31.1.147'`.
3. Compilar y subir. H1 (Q0_1) se enciende al conectar; Q0_4 al leer los ejes.
   En el depurador, `A1`…`A3` siguen al robot si se lo mueve con el smartPAD.
4. Si H2 (Q0_2) queda encendido: revisar cable, IP y máscara, que
   KukavarProxy esté corriendo y el puerto 7000 en NAT.

## Lo que sigue

1. `KUKA_READ` / `KUKA_WRITE` (cualquier variable; probar `$OV_PRO`, que cambia
   la velocidad en el smartPAD sin mover el robot), `KUKA_CELDA` y `KUKA_MOVE`
   con el programa `JW_CELDA` del robot (`jwplc-sim/docs/robot/KRL`).
2. Versión Ladder del ejemplo.
3. Pasar los bloques a una librería `.stlib` (Administrador de librerías → «+»)
   o al grupo «JWPLC Red › KUKA» de la placa, para no copiarlos en cada
   proyecto. Cuando exista `JWPLC_Kuka` en platform-jwplc, el cliente de los
   bloques pasa a llamarla.

## Notas

- En el JWPLC Sim en Windows, los proyectos OpenPLC con red no compilaban
  («variables weak sin definición fuerte»: `OPLC_DEVICE_NAME`); corregido en
  `jwplc-sim/cli/lib/weak-pe.mjs`.
- Con el `platform-jwplc` local (`main`) el Sim no compila este proyecto
  (`Adafruit_BusIO` no encuentra `Wire.h`); con el package publicado alpha.19 sí.
