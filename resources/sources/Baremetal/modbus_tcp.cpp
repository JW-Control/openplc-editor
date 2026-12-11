// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Autonomy®
/*
modbus_tcp.cpp - Modbus TCP transport (Ethernet / WiFi / ESP ETH)
*/

#include <string.h>       // memset -- wiping a discarded frame

#include "modbus_tcp.h"
#include "modbus_pdu.h"   // process_mbpacket
#include "modbus_master_config.h"

// JWPLC: Unit ID que atiende el servidor TCP. Con MBTCP_SLAVE definido (el
// editor lo emite con el Slave ID del servidor) responde a ese id, a 0 y a 255
// (los que usan los SCADA para un equipo conectado directo por TCP) y siempre
// a las funciones del editor (0x41-0x4B, que llegan con unit 0). Cualquier
// otro id se ignora sin respuesta, como JWPLC_ModbusTCP en un sketch Arduino:
// detrás de una pasarela el Client ve un timeout en lugar de datos de otro
// equipo. Sin MBTCP_SLAVE (proyectos sin servidor configurado) responde a todos.
static bool mbtcp_unit_accepted()
{
#ifdef MBTCP_SLAVE
    if (mb_frame_len < 2) return true;   // la validación por FC responde
    const uint8_t unit = mb_frame[0];
    if (unit == (uint8_t)MBTCP_SLAVE || unit == 0 || unit == 255) return true;
    return mb_pdu_is_editor_fc(mb_frame[1]);
#else
    return true;
#endif
}

// The listen port travels with the project's Modbus server. A firmware built
// before it did -- or by a toolchain that does not emit it -- keeps the IANA
// default it always listened on.
#ifndef MBTCP_PORT
    #define MBTCP_PORT 502
#endif

#if defined(MBTCP_ETHERNET) && defined(MB_TCP_ACTIVE)
#if defined(MBETH_JWPLC)
    EthernetServer mb_server(MBTCP_PORT);
#elif defined(BOARD_ESP32)
    WiFiServer mb_server(MBTCP_PORT);
	WiFiClient mb_serverClients[MAX_SRV_CLIENTS];
#else
    EthernetServer mb_server(MBTCP_PORT);
#endif
    uint8_t mb_mbap[MBAP_SIZE];
// The Ethernet route's client table. The multi-client block in handle_tcp()
// is entered for PORTENTA and PICOW alike, so both need the array; declaring it
// for only one of them is why a Pico W with an Ethernet module failed to
// compile at modbus_tcp.cpp:137 with 'mb_serverClients' was not declared.
#if defined(BOARD_PORTENTA) || defined(BOARD_PICOW)
    EthernetClient mb_serverClients[MAX_SRV_CLIENTS];
#endif
#endif

#if defined(MBTCP_WIFI) && defined(MB_TCP_ACTIVE)
    WiFiServer mb_server(MBTCP_PORT);
    uint8_t mb_mbap[MBAP_SIZE];
#if defined(BOARD_ESP8266) || defined(BOARD_ESP32) || defined(BOARD_PORTENTA) || defined(BOARD_PICOW)
    WiFiClient mb_serverClients[MAX_SRV_CLIENTS];
#endif
#endif

// Bringing the link up is the NETWORK's job, not the Modbus server's. It used
// to live under MBTCP, so a project that enabled the network without serving
// Modbus TCP compiled a firmware that never configured the interface -- fine on
// a USB board, fatal on one reached only over Ethernet.
#if defined(MBETH_JWPLC)
// JWPLC Basic: jwplc_net_configured once mbconfig_ethernet_iface() ran;
// jwplc_net_ready follows JWPLC_Ethernet.isReady(), which the runtime keeps
// retrying in the background (link down at boot, cable, W5500 reset).
static bool jwplc_net_configured = false;
static bool jwplc_net_ready = false;
static void jwplc_net_refresh(void);

// JWPLC (A21): the HAL may replace the project's network with the one edited on
// the board (NVS "jwcfg") and give the W5500 the board's own MAC when the project
// sets none. The arguments arrive filled with what the project compiled in;
// macFromProject says whether `mac` came from the project. Weak no-op default:
// without a HAL that implements it, the project's network is used as before.
extern "C" void __attribute__((weak)) hardwareNetConfig(bool macFromProject, uint8_t mac[6], bool *dhcp,
                                                        uint8_t ip[4], uint8_t dns[4], uint8_t gateway[4],
                                                        uint8_t subnet[4])
{
    (void)macFromProject; (void)mac; (void)dhcp; (void)ip; (void)dns; (void)gateway; (void)subnet;
}
#endif

#if defined(OPLC_NET_ENABLED) && defined(MBETH_JWPLC)
// ---------------------------------------------------------------------------
// JWPLC Basic network: link state and the JWPLC_DISCOVER_V1 responder.
// ---------------------------------------------------------------------------
static EthernetUDP jwplc_discovery_udp;
static bool jwplc_discovery_ready = false;
static const uint16_t JWPLC_DISCOVERY_PORT = 54880;
static const char JWPLC_DISCOVERY_REQUEST[] = "JWPLC_DISCOVER_V1";

static void jwplc_format_ip(char *buffer, size_t size, IPAddress ip)
{
    snprintf(buffer, size, "%u.%u.%u.%u", ip[0], ip[1], ip[2], ip[3]);
}

static void jwplc_format_mac(char *buffer, size_t size, const uint8_t *mac)
{
    if (mac == NULL)
    {
        snprintf(buffer, size, "00:00:00:00:00:00");
        return;
    }
    snprintf(buffer, size, "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
}

static void jwplc_discovery_task()
{
    if (!jwplc_discovery_ready)
        return;

    int packetSize = jwplc_discovery_udp.parsePacket();
    if (packetSize <= 0)
        return;

    char request[40];
    int len = jwplc_discovery_udp.read(request, sizeof(request) - 1);
    if (len <= 0)
        return;

    request[len] = '\0';
    for (int i = 0; i < len; i++)
    {
        if (request[i] == '\r' || request[i] == '\n')
        {
            request[i] = '\0';
            break;
        }
    }

    if (strncmp(request, JWPLC_DISCOVERY_REQUEST, strlen(JWPLC_DISCOVERY_REQUEST)) != 0)
        return;

    char ipBuffer[16];
    char macBuffer[18];
    jwplc_format_ip(ipBuffer, sizeof(ipBuffer), JWPLC_Ethernet.localIP());
    jwplc_format_mac(macBuffer, sizeof(macBuffer), JWPLC_Ethernet.mac());

    const char *mode = (JWPLC_Ethernet.mode() == JWPLC_ETH_MODE_DHCP) ? "DHCP" : "STATIC";

    #ifdef MBTCP
        const int modbusTcp = 1;
    #else
        const int modbusTcp = 0;
    #endif

    char response[220];
    snprintf(
        response,
        sizeof(response),
        "JWPLC_DEVICE_V1;vendor=JW Control;model=JWPLC BASIC [2.0.0];ip=%s;mac=%s;modbusTcp=%d;port=%u;mode=%s",
        ipBuffer,
        macBuffer,
        modbusTcp,
        (unsigned)MBTCP_PORT,
        mode);

    jwplc_discovery_udp.beginPacket(jwplc_discovery_udp.remoteIP(), jwplc_discovery_udp.remotePort());
    jwplc_discovery_udp.write((const uint8_t *)response, strlen(response));
    jwplc_discovery_udp.endPacket();
}

void jwplc_net_service(void)
{
    jwplc_net_refresh();
    if (!jwplc_net_ready)
        return;

    jwplc_discovery_task();

    static uint32_t lastMaintainMs = 0;
    uint32_t nowMs = millis();
    if ((uint32_t)(nowMs - lastMaintainMs) >= 1000UL)
    {
        JWPLC_Ethernet.maintain();
        lastMaintainMs = nowMs;
    }
}
#endif  // OPLC_NET_ENABLED && MBETH_JWPLC

#if defined(OPLC_NET_ENABLED)
void mbconfig_ethernet_iface(uint8_t *mac, uint8_t *ip, uint8_t *dns, uint8_t *gateway, uint8_t *subnet)
{
    #ifdef MBTCP_ETHERNET
        #if defined(MBETH_JWPLC)
            // JWPLC Basic: W5500 on the shared SPI bus. Never ETH.begin() nor a
            // direct Ethernet.begin(): JWPLC_Ethernet sets up CS, SPI, timeouts,
            // DHCP/static IP, link and W5500 state.
            jwplc_net_configured = false;
            jwplc_net_ready = false;
            jwplc_discovery_ready = false;

            uint8_t defaultMac[] = { 0xDE, 0xAD, 0xBE, 0xEF, 0x00, 0x01 };
            bool ethOk = false;

        #if defined(JWPLC_MBTCP_DEBUG)
            Serial.begin(115200);
            delay(300);
            Serial.println();
            Serial.println("[JWPLC][NET] Starting Ethernet...");
        #endif

            // The project's network, with the same defaults as before, then the
            // HAL's chance to replace it (board config, board MAC).
            uint8_t netMac[6];
            memcpy(netMac, mac != NULL ? mac : defaultMac, sizeof(netMac));
            bool netDhcp = (ip == NULL);
            uint8_t netIp[4] = { 0, 0, 0, 0 };
            if (ip != NULL) memcpy(netIp, ip, 4);
            uint8_t netDns[4];
            memcpy(netDns, dns != NULL ? dns : netIp, 4);
            uint8_t netGateway[4];
            memcpy(netGateway, gateway != NULL ? gateway : netIp, 4);
            uint8_t netSubnet[4] = { 255, 255, 255, 0 };
            if (subnet != NULL) memcpy(netSubnet, subnet, 4);
            hardwareNetConfig(mac != NULL, netMac, &netDhcp, netIp, netDns, netGateway, netSubnet);

            if (netDhcp)
            {
                JWPLC_Ethernet.useDHCP();
                ethOk = JWPLC_Ethernet.begin(netMac);
            }
            else
            {
                JWPLC_Ethernet.setMac(netMac);
                ethOk = JWPLC_Ethernet.begin(IPAddress(netIp), IPAddress(netDns), IPAddress(netGateway),
                                             IPAddress(netSubnet));
            }

            bool hasIp = (JWPLC_Ethernet.localIP() != IPAddress(0, 0, 0, 0));

        #if defined(JWPLC_MBTCP_DEBUG)
            Serial.print("[JWPLC][NET] ethOk: ");
            Serial.println(ethOk ? "true" : "false");
            Serial.print("[JWPLC][NET] IP: ");
            Serial.println(JWPLC_Ethernet.localIP());
            Serial.print("[JWPLC][NET] Status: ");
            Serial.println(JWPLC_Ethernet.statusString());
        #endif

            (void)ethOk;
            (void)hasIp;
            // begin() fails fast with the link still down; the runtime retries
            // with this same config, so readiness is tracked in jwplc_net_refresh().
            jwplc_net_configured = true;
            jwplc_net_refresh();
            return;

        #elif defined(BOARD_ESP32)

            ETH.begin();

            if (ip != NULL && subnet != NULL && gateway != NULL)
                (ETH.config(ip, gateway, subnet, dns));

        #else
            // The module's chip select, when the board says where it is. Both
            // libraries default to pin 10 (the Uno shield's wiring), which is
            // wrong on every board that is not an Uno -- the Pico's SPI0 CS is
            // 17. Must precede begin(), which is what talks to the chip.
            #ifdef MBTCP_ETH_CS
                Ethernet.init(MBTCP_ETH_CS);
            #endif
            if (ip == NULL)
                Ethernet.begin(mac);
            else if (dns == NULL)
                Ethernet.begin(mac, IPAddress(ip));
            else if (gateway == NULL)
                Ethernet.begin(mac, IPAddress(ip), IPAddress(dns));
            else if (subnet == NULL)
                Ethernet.begin(mac, IPAddress(ip), IPAddress(dns), IPAddress(gateway));
            else
                Ethernet.begin(mac, IPAddress(ip), IPAddress(dns), IPAddress(gateway), IPAddress(subnet));
        #endif

//        int num_tries = 0;
//        while (!ETH.linkUp())
//        {
//            delay(500);
//            num_tries++;
//            if (num_tries == 20) break;
//        }

    #endif
    #ifdef MBTCP_WIFI
        #if defined(BOARD_ESP8266) || defined(BOARD_ESP32)
            if (ip != NULL && gateway != NULL && subnet != NULL && dns != NULL)
            {
                uint8_t secondaryDNS[] = {8, 8, 8, 8};
                WiFi.config(IPAddress(ip), IPAddress(gateway), IPAddress(subnet), IPAddress(dns), IPAddress(secondaryDNS));
            }
        #elif defined(BOARD_PORTENTA)
            if (ip != NULL && subnet != NULL && gateway != NULL)
            {
                WiFi.config(IPAddress(ip), IPAddress(subnet), IPAddress(gateway));
            }
        #else
            if (ip != NULL)
            {
                if (dns == NULL)
                    WiFi.config(IPAddress(ip));
                else if (gateway == NULL)
                    WiFi.config(IPAddress(ip), IPAddress(dns));
                else if (subnet == NULL)
                    WiFi.config(IPAddress(ip), IPAddress(dns), IPAddress(gateway));
                else
                    WiFi.config(IPAddress(ip), IPAddress(dns), IPAddress(gateway), IPAddress(subnet));
            }
        #endif
        WiFi.begin(MBTCP_SSID, MBTCP_PWD);
        #if defined(BOARD_ESP32) && MB_MASTER_TCP_ENABLED
            WiFi.setSleep(false);
        #endif
        int num_tries = 0;
        while (WiFi.status() != WL_CONNECTED)
        {
            delay(500);
            num_tries++;
            if (num_tries == 10) break;
        }
    #endif

}

#endif  // OPLC_NET_ENABLED

#if defined(MBETH_JWPLC)
#ifdef MB_TCP_ACTIVE
static bool jwplc_mbtcp_wanted = false;
#endif

/** Open the discovery socket and the Modbus listener when JWPLC_Ethernet becomes
 *  ready, and forget them when it stops being ready (a W5500 reset closes every
 *  socket, so they are reopened on the next READY). */
static void jwplc_net_refresh(void)
{
    if (!jwplc_net_configured)
        return;

    const bool up = JWPLC_Ethernet.isReady();
    if (up == jwplc_net_ready)
        return;

    jwplc_net_ready = up;
    #if defined(OPLC_NET_ENABLED)
        jwplc_discovery_ready = up && (jwplc_discovery_udp.begin(JWPLC_DISCOVERY_PORT) == 1);
    #endif
    #ifdef MB_TCP_ACTIVE
        if (up && jwplc_mbtcp_wanted)
            mb_server.begin();
    #endif
}
#endif

#if defined(MBETH_JWPLC) && defined(MB_TCP_ACTIVE)
#ifndef JWPLC_MBTCP_FRAME_TIMEOUT_MS
    #define JWPLC_MBTCP_FRAME_TIMEOUT_MS 1000UL
#endif

/* Per-socket MBAP reassembly. TCP is a byte stream: a request can arrive in
 * several segments, and reading only what is available drops it and leaves the
 * rest of the stream misaligned. Each W5500 socket keeps its partial ADU here. */
typedef struct {
    uint8_t  buf[MBAP_SIZE + MAX_MB_FRAME];
    uint16_t len;
    uint16_t port;      /* remote port: a reused socket starts a new stream */
    uint32_t last_ms;
} jwplc_mbtcp_rx_t;

static jwplc_mbtcp_rx_t jwplc_mbtcp_rx[MAX_SOCK_NUM];

static void jwplc_handle_tcp_client(EthernetClient &client)
{
    const uint8_t sock = client.getSocketNumber();
    if (sock >= MAX_SOCK_NUM)
        return;

    jwplc_mbtcp_rx_t &rx = jwplc_mbtcp_rx[sock];
    const uint32_t now = millis();
    const uint16_t port = client.remotePort();
    if (rx.len > 0 && (rx.port != port || (uint32_t)(now - rx.last_ms) >= JWPLC_MBTCP_FRAME_TIMEOUT_MS))
        rx.len = 0;   // stale partial frame: other connection, or abandoned
    rx.port = port;
    rx.last_ms = now;

    uint16_t need = MBAP_SIZE;
    for (;;)
    {
        if (rx.len >= MBAP_SIZE)
        {
            const uint16_t pid = (uint16_t)(rx.buf[2] << 8 | rx.buf[3]);
            const uint16_t len = (uint16_t)(rx.buf[4] << 8 | rx.buf[5]);
            if (pid != 0 || len < 2 || len > MAX_MB_FRAME)
            {
                rx.len = 0;      // not Modbus/TCP: the stream cannot be resynced
                client.stop();
                return;
            }
            need = (uint16_t)(MBAP_SIZE + len);
        }
        if (rx.len >= need)
            break;
        const int avail = client.available();
        if (avail <= 0)
            return;      // wait for the rest of the ADU
        uint16_t chunk = (uint16_t)(need - rx.len);
        if ((uint16_t)avail < chunk)
            chunk = (uint16_t)avail;
        const int got = client.read(&rx.buf[rx.len], chunk);
        if (got <= 0)
            return;
        rx.len = (uint16_t)(rx.len + got);
    }

    memcpy(mb_mbap, rx.buf, MBAP_SIZE);
    mb_frame_len = (uint16_t)(need - MBAP_SIZE);
    memcpy(mb_frame, &rx.buf[MBAP_SIZE], mb_frame_len);
    rx.len = 0;

    if (!mbtcp_unit_accepted())
        return;
    process_mbpacket();
    mb_mbap[4] = (mb_frame_len) >> 8;
    mb_mbap[5] = (mb_frame_len) & 0x00FF;

    uint8_t sendbuffer[MAX_MB_FRAME + MBAP_SIZE];
    memcpy(sendbuffer, mb_mbap, MBAP_SIZE);
    memcpy(&sendbuffer[MBAP_SIZE], mb_frame, mb_frame_len);
    client.write(sendbuffer, mb_frame_len + MBAP_SIZE);
}
#endif

#ifdef MB_TCP_ACTIVE
/** Start listening for Modbus TCP. Separate from the link bring-up above
 *  because a board can have a network without serving Modbus over it -- the
 *  debugger, the ethernet upload, OPC-UA and S7Comm all use the same link. */
void mbtcp_server_begin(void)
{
    #if defined(MBETH_JWPLC)
        // Without a link yet, jwplc_net_refresh() opens it on the next READY.
        jwplc_mbtcp_wanted = true;
        if (!jwplc_net_ready) return;
    #endif
    #if defined(MBTCP_WIFI) && (defined(BOARD_ESP8266) || defined(BOARD_ESP32))
        mb_server.setNoDelay(true);
    #endif
    mb_server.begin();
}

void handle_tcp()
{
    #ifdef MBTCP_ETHERNET
        #if defined(MBETH_JWPLC)
            jwplc_net_refresh();
            if (!jwplc_net_ready) return;
            EthernetClient client = mb_server.available();
            if (client) jwplc_handle_tcp_client(client);
            return;
        #elif defined(BOARD_ESP32)
            WiFiClient client = mb_server.available();
        #else
            EthernetClient client = mb_server.available();
        #endif
    #endif

    #if defined(MBTCP_WIFI) && !defined(BOARD_ESP8266) && !defined(BOARD_ESP32)
        WiFiClient client = mb_server.available();
    #endif

    //ESP and Portenta boards have a slightly different implementation of the WiFi/Ethernet API - therefore their specific
    //code lies below
    #if !defined(MBETH_JWPLC) && ((defined(BOARD_ESP8266) || defined(BOARD_ESP32) || defined(BOARD_PORTENTA)) || defined(BOARD_PICOW) && (defined(MBTCP_WIFI) || defined(MBTCP_ETHERNET)))


        #if defined(BOARD_PORTENTA) || defined(BOARD_PICOW) || (defined(BOARD_ESP32) && defined(MBTCP_ETHERNET))
        if (client)
        #else
        if (mb_server.hasClient())
        #endif
        {
            for (int i = 0; i < MAX_SRV_CLIENTS; i++)
            {
                if (!mb_serverClients[i]) //equivalent to !serverClients[i].connected()
                {
                    #if defined(BOARD_PORTENTA) || defined(BOARD_PICOW) || defined(BOARD_ESP32) && defined(MBTCP_ETHERNET)
                    mb_serverClients[i] = client;
                    #else
                    mb_serverClients[i] = mb_server.available();
                    #endif
                    break;
                }
            }
        }

        //search all clients for data
        for (int i = 0; i < MAX_SRV_CLIENTS; i++)
        {
            int j = 0;


            if (mb_serverClients[i].connected() && mb_serverClients[i].available())

            {
                //Read packet


                while (mb_serverClients[i].available())
                {
                    mb_mbap[j] = mb_serverClients[i].read();
                    j++;
                    if (j==MBAP_SIZE) break;  //MBAP has 6 bytes (we use UnitID as SlaveID)
                }

                mb_frame_len = mb_mbap[4] << 8 | mb_mbap[5];

                if (mb_mbap[2] !=0 || mb_mbap[3] !=0) return;   //Not a MODBUSIP packet
                // Smallest legal frame is [unit][fc] = 2. The old floor of 6 was
                // the minimum for a standard DATA request ([unit][fc][addr:2]
                // [qty:2]), so it silently dropped any request SHORTER than that
                // before process_mbpacket() ever saw it:
                //
                //   0x41 debug-info   len 2  dropped
                //   0x46 status       len 2  dropped  (run/stop state + switch)
                //   0x47 version      len 2  dropped
                //   0x48 board id     len 2  dropped  (Connect's verification)
                //   0x4b run/stop     len 3  dropped  (the Stop/Run button)
                //   0x44 get-list     len 4+3n  passed
                //   0x45 md5          len 6     passed
                //
                // Which is why this went unnoticed for so long: a debug SESSION
                // only uses 0x44 and 0x45, so debugging over Modbus TCP worked
                // fine, while Connect and run/stop over TCP could never work. The
                // floor predates the split of the ModbusSlave monolith (it was in
                // there twice, verbatim) and was harmless until function codes
                // with no payload were introduced.
                //
                // Per-FC shape is validated in process_mbpacket(); over TCP the
                // MBAP length is authoritative, there being no CRC to check.
                if (mb_frame_len < 2 || mb_frame_len > MAX_MB_FRAME) return;      //Packet is too small or too big

                j = 0;
                while (mb_serverClients[i].available())
                {
                    mb_frame[j] = mb_serverClients[i].read();
                    j++;
                    if (j==mb_frame_len) break;
                }

                //Safety check - discard packages that lie about their size
                if (j != mb_frame_len) return;

                //Process packet and write back
                if (!mbtcp_unit_accepted())
                    return;
                process_mbpacket();
                //Calculate packet length for MBAP header (mb_frame_len + 1)
                mb_mbap[4] = (mb_frame_len) >> 8;
                mb_mbap[5] = (mb_frame_len) & 0x00FF;

                uint8_t sendbuffer[mb_frame_len + MBAP_SIZE];

                //MBAP
                for (j = 0 ; j < MBAP_SIZE ; j++)
                    sendbuffer[j] = mb_mbap[j];

                //PDU Frame
                for (j = 0 ; j < mb_frame_len ; j++)
                    sendbuffer[j+MBAP_SIZE] = mb_frame[j];

                //Write back
                mb_serverClients[i].write(sendbuffer, mb_frame_len + MBAP_SIZE);
            }
        }

    //If this is not an ESP board or Portenta board, then here is the default code
    #else
        if (client)
        {
            if (client.connected())
            {
                int i = 0;
                while (client.available())
                {
                    mb_mbap[i] = client.read();
                    i++;
                    if (i==MBAP_SIZE) break;  //MBAP has 6 bytes (we use UnitID as SlaveID)
                }

                mb_frame_len = mb_mbap[4] << 8 | mb_mbap[5];

                if (mb_mbap[2] !=0 || mb_mbap[3] !=0) return;   //Not a MODBUSIP packet
                // Smallest legal frame is [unit][fc] = 2. The old floor of 6 was
                // the minimum for a standard DATA request ([unit][fc][addr:2]
                // [qty:2]), so it silently dropped any request SHORTER than that
                // before process_mbpacket() ever saw it:
                //
                //   0x41 debug-info   len 2  dropped
                //   0x46 status       len 2  dropped  (run/stop state + switch)
                //   0x47 version      len 2  dropped
                //   0x48 board id     len 2  dropped  (Connect's verification)
                //   0x4b run/stop     len 3  dropped  (the Stop/Run button)
                //   0x44 get-list     len 4+3n  passed
                //   0x45 md5          len 6     passed
                //
                // Which is why this went unnoticed for so long: a debug SESSION
                // only uses 0x44 and 0x45, so debugging over Modbus TCP worked
                // fine, while Connect and run/stop over TCP could never work. The
                // floor predates the split of the ModbusSlave monolith (it was in
                // there twice, verbatim) and was harmless until function codes
                // with no payload were introduced.
                //
                // Per-FC shape is validated in process_mbpacket(); over TCP the
                // MBAP length is authoritative, there being no CRC to check.
                if (mb_frame_len < 2 || mb_frame_len > MAX_MB_FRAME) return;      //Packet is too small or too big

                i = 0;
                while (client.available())
                {
                    mb_frame[i] = client.read();
                    i++;
                    if (i==mb_frame_len || i==MAX_MB_FRAME) break;
                }

                //Safety check - discard packages that lie about their size
                if (i != mb_frame_len)
                {
                    // Wipe what the liar wrote. The bytes are already in
                    // mb_frame, and process_mbpacket() dispatches on the buffer
                    // rather than on the read length, so leaving them let a
                    // SHORT follow-up frame execute on this frame's operands —
                    // which is how a rejected frame carrying the 0x4C magic
                    // could arm a later bare reboot request. There is a
                    // per-FC length guard in process_mbpacket() now too; this
                    // is the other half, so no stale operand survives the
                    // request that carried it.
                    memset(mb_frame, 0, i);
                    mb_frame_len = 0;
                    return;
                }

                //Process packet and write back
                if (!mbtcp_unit_accepted())
                    return;
                process_mbpacket();
                //Calculate packet length for MBAP header (mb_frame_len + 1)
                mb_mbap[4] = (mb_frame_len) >> 8;
                mb_mbap[5] = (mb_frame_len) & 0x00FF;

                uint8_t sendbuffer[mb_frame_len + MBAP_SIZE];

                //MBAP
                for (i = 0 ; i < MBAP_SIZE ; i++)
                    sendbuffer[i] = mb_mbap[i];

                //PDU Frame
                for (i = 0 ; i < mb_frame_len ; i++)
                    sendbuffer[i+MBAP_SIZE] = mb_frame[i];

                //Write back
                client.write(sendbuffer, mb_frame_len + MBAP_SIZE);
            }
        }
    #endif
}
#endif
