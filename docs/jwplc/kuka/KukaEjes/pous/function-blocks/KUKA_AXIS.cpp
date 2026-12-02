FUNCTION_BLOCK KUKA_AXIS
VAR_INPUT
  ENABLE : BOOL;
END_VAR
VAR_OUTPUT
  VALID : BOOL;
  ERROR : BOOL;
  A1 : REAL;
  A2 : REAL;
  A3 : REAL;
  A4 : REAL;
  A5 : REAL;
  A6 : REAL;
END_VAR
VAR
  TURNO : INT;
END_VAR
// KUKA_AXIS: lee la posición de los 6 ejes del robot ($AXIS_ACT, en grados)
// en cada ciclo en que no hay otra lectura en curso, sin mover el robot. Necesita un KUKA_CONNECT
// habilitado en el programa. VALID queda en TRUE con la última lectura buena.

// ---------------------------------------------------------------------------
// Cliente KUKAVARPROXY compartido (igual en todos los bloques KUKA_*; se define
// una sola vez). Los nombres de los pines de los bloques son macros en esta
// parte del archivo: se apartan mientras se define el cliente.
#ifndef JW_KUKA_CLIENTE
#define JW_KUKA_CLIENTE
#pragma push_macro("ENABLE")
#pragma push_macro("IP")
#pragma push_macro("PORT")
#pragma push_macro("CONNECTED")
#pragma push_macro("ERROR")
#pragma push_macro("VALID")
#pragma push_macro("A1")
#pragma push_macro("A2")
#pragma push_macro("A3")
#pragma push_macro("A4")
#pragma push_macro("A5")
#pragma push_macro("A6")
#undef ENABLE
#undef IP
#undef PORT
#undef CONNECTED
#undef ERROR
#undef VALID
#undef A1
#undef A2
#undef A3
#undef A4
#undef A5
#undef A6
#include <JWPLC_Ethernet.h>

namespace jwkuka {
static const uint8_t MAX_DUENOS = 16;
static const uint16_t MAX_NOMBRE = 40;
static const uint16_t MAX_VALOR = 200;

// Pedido de un bloque (un «dueño») y su resultado.
struct Turno {
  bool usado = false;
  bool enCola = false;
  int8_t estado = 2;            // -1 esperando, 0 error, 1 listo, 2 nada
  uint8_t modo = 0;             // 0 leer, 1 escribir
  char nombre[MAX_NOMBRE + 1] = {0};
  char enviar[96] = {0};
  char valor[MAX_VALOR + 1] = {0};
};

enum Estado : uint8_t { APAGADO, ESPERA, CONECTANDO, LISTO, ENVIANDO, RECIBIENDO };

struct Cliente {
  bool habilitado = false;
  IPAddress ip;
  uint16_t puerto = 7000;
  EthernetClient cli;
  Estado est = APAGADO;
  bool fallo = false;           // el último intento de conexión o pedido falló
  uint32_t tIntento = 0, tPaso = 0, tUltimo = 0;
  uint16_t id = 0;
  uint8_t enVuelo = 0;          // dueño del pedido en vuelo (0 = mantener viva)
  uint8_t cola[MAX_DUENOS];
  uint8_t nCola = 0;
  uint8_t tx[8 + MAX_NOMBRE + 2 + 96];
  size_t ntx = 0;
  uint8_t rx[8 + MAX_VALOR + 8];
  size_t nrx = 0, total = 4;
  Turno turnos[MAX_DUENOS];
  uint32_t ultimaVuelta = 0;
};
static Cliente c;

inline uint8_t registrar() {
  for (uint8_t i = 0; i < MAX_DUENOS; i++)
    if (!c.turnos[i].usado) {
      c.turnos[i].usado = true;
      return i + 1;
    }
  return 0;
}

inline void configurar(bool en, const char *ipTxt, int puerto) {
  IPAddress nueva;
  if (ipTxt && *ipTxt) nueva.fromString(ipTxt);
  uint16_t p = puerto > 0 ? (uint16_t)puerto : 7000;
  if (en && (!(nueva == c.ip) || p != c.puerto) && c.est != APAGADO) {
    c.cli.stop();
    c.est = ESPERA;
    c.tIntento = 0;
  }
  c.ip = nueva;
  c.puerto = p;
  c.habilitado = en;
}

inline bool conectado() { return c.habilitado && c.est >= LISTO; }
inline bool fallo() { return c.fallo; }

// Pide leer (escribir = false) o escribir una variable. false si el bloque ya
// tiene un pedido en curso o no hay conexión.
inline bool pedir(uint8_t dueno, bool escribir, const char *nombre, const char *val) {
  if (!dueno || dueno > MAX_DUENOS || !conectado()) return false;
  Turno &t = c.turnos[dueno - 1];
  if (t.enCola || t.estado == -1) return false;
  t.modo = escribir ? 1 : 0;
  strncpy(t.nombre, nombre ? nombre : "", MAX_NOMBRE);
  t.nombre[MAX_NOMBRE] = 0;
  strncpy(t.enviar, val ? val : "", sizeof(t.enviar) - 1);
  t.enviar[sizeof(t.enviar) - 1] = 0;
  t.valor[0] = 0;
  t.estado = -1;
  t.enCola = true;
  if (c.nCola < MAX_DUENOS) c.cola[c.nCola++] = dueno;
  return true;
}

inline int8_t estado(uint8_t dueno) { return dueno && dueno <= MAX_DUENOS ? c.turnos[dueno - 1].estado : 2; }
inline const char *valor(uint8_t dueno) { return dueno && dueno <= MAX_DUENOS ? c.turnos[dueno - 1].valor : ""; }
inline void leido(uint8_t dueno) { if (dueno && dueno <= MAX_DUENOS) c.turnos[dueno - 1].estado = 2; }

inline void terminar(int8_t res) {
  if (c.enVuelo) {
    Turno &t = c.turnos[c.enVuelo - 1];
    t.estado = res;
    t.enCola = false;
    if (c.nCola) {
      for (uint8_t i = 1; i < c.nCola; i++) c.cola[i - 1] = c.cola[i];
      c.nCola--;
    }
  }
  c.enVuelo = 0;
}

inline void cortar(uint32_t ahora) {
  terminar(0);
  // Los que esperaban turno también fallan: sin conexión no hay respuesta.
  while (c.nCola) {
    c.enVuelo = c.cola[0];
    terminar(0);
  }
  c.cli.stop();
  c.est = ESPERA;
  c.tIntento = ahora;
  c.fallo = true;
}

inline void armarPedido(uint8_t modo, const char *nombre, const char *val) {
  uint16_t ln = strlen(nombre), lv = modo ? strlen(val) : 0;
  uint16_t cuerpo = 1 + 2 + ln + (modo ? 2 + lv : 0);
  c.id++;
  size_t n = 0;
  c.tx[n++] = c.id >> 8;
  c.tx[n++] = c.id & 0xFF;
  c.tx[n++] = cuerpo >> 8;
  c.tx[n++] = cuerpo & 0xFF;
  c.tx[n++] = modo;
  c.tx[n++] = ln >> 8;
  c.tx[n++] = ln & 0xFF;
  memcpy(c.tx + n, nombre, ln);
  n += ln;
  if (modo) {
    c.tx[n++] = lv >> 8;
    c.tx[n++] = lv & 0xFF;
    memcpy(c.tx + n, val, lv);
    n += lv;
  }
  c.ntx = n;
}

// Avanza la máquina de estados. Se llama en cada ciclo (desde cualquier
// bloque); trabaja como mucho una vez por milisegundo y nunca espera.
inline void avanzar() {
  uint32_t ahora = millis();
  if (ahora == c.ultimaVuelta && c.est != RECIBIENDO) return;
  c.ultimaVuelta = ahora;
  if (!c.habilitado) {
    if (c.est != APAGADO) {
      cortar(ahora);
      c.est = APAGADO;
      c.fallo = false;
    }
    return;
  }
  if (!JWPLC_Ethernet.isReady()) {
    if (c.est >= CONECTANDO) cortar(ahora);
    return;
  }
  switch (c.est) {
    case APAGADO:
    case ESPERA: {
      if (c.tIntento && ahora - c.tIntento < 2000) return;  // reintento cada 2 s
      c.tIntento = ahora;
      int r = c.cli.beginConnectAsync(c.ip, c.puerto);
      if (r < 0) { c.fallo = true; c.est = ESPERA; return; }
      c.est = r > 0 ? LISTO : CONECTANDO;
      c.tPaso = c.tUltimo = ahora;
      if (r > 0) c.fallo = false;
      return;
    }
    case CONECTANDO: {
      int r = c.cli.pollConnectAsync();
      if (r > 0) { c.est = LISTO; c.fallo = false; c.tUltimo = ahora; }
      else if (r < 0 || ahora - c.tPaso > 3000) { c.cli.cancelConnectAsync(); c.est = ESPERA; c.tIntento = ahora; c.fallo = true; }
      return;
    }
    case LISTO: {
      if (!c.cli.connected()) { cortar(ahora); return; }
      if (c.nCola) {
        c.enVuelo = c.cola[0];
        Turno &t = c.turnos[c.enVuelo - 1];
        armarPedido(t.modo, t.nombre, t.enviar);
      } else if (ahora - c.tUltimo > 10000) {
        // KUKAVARPROXY corta a los 30 s sin pedidos: una lectura para mantenerla.
        c.enVuelo = 0;
        armarPedido(0, "$OV_PRO", "");
      } else return;
      while (c.cli.available()) c.cli.read();  // restos de una respuesta vieja
      int w = c.cli.beginWriteAsync(c.tx, c.ntx);
      if (w < 0) { cortar(ahora); return; }
      c.est = w > 0 ? RECIBIENDO : ENVIANDO;
      c.nrx = 0;
      c.total = 4;
      c.tPaso = ahora;
      return;
    }
    case ENVIANDO: {
      int w = c.cli.pollWriteAsync();
      if (w > 0) { c.est = RECIBIENDO; c.tPaso = ahora; }
      else if (w < 0 || ahora - c.tPaso > 1000) cortar(ahora);
      return;
    }
    case RECIBIENDO: {
      // Respuesta: [id 2][largo 2] y luego «largo» bytes:
      // [modo 1][largo valor 2][valor][3 bytes; el último 1 = correcto].
      while (c.nrx < c.total && c.cli.available()) {
        int b = c.cli.read();
        if (b < 0) break;
        if (c.nrx < sizeof(c.rx)) c.rx[c.nrx] = (uint8_t)b;
        c.nrx++;
        if (c.nrx == 4) c.total = 4 + ((c.rx[2] << 8) | c.rx[3]);
      }
      if (c.nrx >= c.total && c.total > 4) {
        bool ok = c.total <= sizeof(c.rx) && ((c.rx[0] << 8) | c.rx[1]) == c.id && c.rx[c.total - 1] == 1;
        if (c.enVuelo) {
          Turno &t = c.turnos[c.enVuelo - 1];
          uint16_t lv = (c.rx[5] << 8) | c.rx[6];
          uint16_t n = 0;
          for (uint16_t i = 0; i < lv && 7 + i < c.total - 3 && n < MAX_VALOR; i++) t.valor[n++] = (char)c.rx[7 + i];
          t.valor[n] = 0;
        }
        terminar(ok ? 1 : 0);
        c.est = LISTO;
        c.tUltimo = ahora;
        c.fallo = !ok;
      } else if (ahora - c.tPaso > 1000 || !c.cli.connected()) {
        cortar(ahora);  // sin respuesta: se cierra y se reconecta en 2 s
      }
      return;
    }
  }
}
}  // namespace jwkuka

#pragma pop_macro("A6")
#pragma pop_macro("A5")
#pragma pop_macro("A4")
#pragma pop_macro("A3")
#pragma pop_macro("A2")
#pragma pop_macro("A1")
#pragma pop_macro("VALID")
#pragma pop_macro("ERROR")
#pragma pop_macro("CONNECTED")
#pragma pop_macro("PORT")
#pragma pop_macro("IP")
#pragma pop_macro("ENABLE")
#endif  // JW_KUKA_CLIENTE
// ---------------------------------------------------------------------------

void setup()
{
}

void loop()
{
  jwkuka::avanzar();
  if ((int)TURNO == 0) TURNO = (int)jwkuka::registrar();
  uint8_t turno = (uint8_t)(int)TURNO;
  if (!ENABLE || !jwkuka::conectado()) {
    VALID = false;
    ERROR = ENABLE && jwkuka::fallo();
    return;
  }
  int8_t st = jwkuka::estado(turno);
  if (st == 1) {
    // «{E6AXIS: A1 0.0, A2 -90.0, A3 90.0, A4 0.0, A5 0.0, A6 0.0, E1 …}»
    const char *v = jwkuka::valor(turno);
    float eje[6];
    bool todos = true;
    for (int k = 0; k < 6; k++) {
      char clave[6];
      snprintf(clave, sizeof(clave), " A%d ", k + 1);
      const char *p = strstr(v, clave);
      if (!p) { todos = false; break; }
      eje[k] = (float)atof(p + strlen(clave));
    }
    if (todos) {
      A1 = eje[0]; A2 = eje[1]; A3 = eje[2]; A4 = eje[3]; A5 = eje[4]; A6 = eje[5];
    }
    VALID = todos;
    ERROR = !todos;
    jwkuka::leido(turno);
  } else if (st == 0) {
    VALID = false;
    ERROR = true;
    jwkuka::leido(turno);
  }
  // Una lectura nueva cada vez que no hay otra en curso.
  if (jwkuka::estado(turno) != -1) jwkuka::pedir(turno, false, "$AXIS_ACT", "");
}
END_FUNCTION_BLOCK
