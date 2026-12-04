## OpenPLC Editor – JWPLC Edition 4.3.3-jwplc.5 (pre-release)

Editor de la alpha **2.1.0-alpha.20** de JWPLC. Misma base que 4.3.3-jwplc.4 (OpenPLC Editor 4.3.3 de Autonomy con
lo propio de JW Control). El HMI Designer y el VPP no cambian respecto de alpha.19.

### Contenido

| Archivo | Qué es |
|---|---|
| `__EXE_NAME__` | Instalador de Windows x64 del editor (con el HMI Designer y el VPP JWPLC Basic incluidos) |
| `JWPLC-Basic.vpp` | El mismo paquete de placas que trae el instalador, por si se quiere importar a mano |
| `SHA256SUMS.txt` | Sumas de verificación |

### Instalación

1. Si tienes instalada la 4.3.3-jwplc.4 u otra anterior, no hace falta desinstalarla: el instalador la actualiza
   (o acepta el aviso de actualización dentro del editor).
2. Ejecuta el instalador `.exe`. No tiene firma de código: en el aviso de Windows SmartScreen pulsa
   **Más información › Ejecutar de todas formas**.
3. El VPP JWPLC Basic ya viene instalado (2.1.0-alpha.17, sin cambios).

### Qué cambia respecto de 4.3.3-jwplc.4

- **Servidor Modbus TCP con Unit ID:** el JWPLC programado desde OpenPLC ahora responde por TCP solo a su Slave ID,
  al 0 y al 255, igual que `JWPLC_ModbusTCP` en Arduino. Antes contestaba a cualquier Unit ID, y detrás de una
  pasarela respondía por otros equipos. El campo Slave ID del servidor queda editable cuando se sirve TCP.
  **Ojo:** un SCADA que consultaba con otro Unit ID deja de recibir respuesta; pon en el SCADA el mismo Slave ID.
- Conectar y depurar desde el editor por TCP no cambia: esas funciones pasan con cualquier Unit ID.

### Limitaciones conocidas

- Las mismas de 4.3.3-jwplc.4: pre-release, depuración sólo por USB o red, algunos textos internos en inglés,
  RETAIN sobre FRAM para una alpha posterior, sólo Windows x64.
- Las versiones 4.3.4 y 4.3.5 de Autonomy aún no entran.

### Origen

- Editor: `JW-Control/openplc-editor` `v2.1.0-alpha.20/JWPLC-Sim/main` (PR #26) sobre 4.3.3-jwplc.4.
- HMI Designer y VPP: `JW-Control/platform-jwplc` en `bb9ffa1` (cierre de alpha.19), sin cambios en alpha.20.
