// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Autonomy®

#ifndef MODBUS_MASTER_RTU_H
#define MODBUS_MASTER_RTU_H

#include "modbus_master.h"

#if MB_MASTER_ENABLED && MB_MASTER_RTU_ENABLED

/** Start every RTU bus afresh: on the first start its UART is begun with the bus's
 *  line settings and its RS-485 direction control prepared; nothing is in flight. A
 *  bus whose UART is the debugger's or the Modbus RTU server's, or whose line
 *  settings the core cannot apply, never polls and its read groups apply their
 *  error handling. */
void mb_master_rtu_start(void);

/** Abandon the request on every bus and return its RS-485 line to receive. */
void mb_master_rtu_stop(void);

/** One non-blocking pass over every bus: discard what the line holds before a
 *  send, send on an idle line without waiting for the UART, release the RS-485
 *  line once the request has left, take at most one buffer of the response,
 *  validate it and time it out. */
void mb_master_rtu_service(void);

#if defined(MB_MASTER_RTU_EXTERNAL) && MB_MASTER_RTU_EXTERNAL
/*
 * JWPLC Edition: external RTU engine. The board's HAL owns the UART and sends
 * each request on its own bus schedule, between its other masters' turns; the
 * master above still chooses, splits, validates and commits every request.
 * One bus at most is served (one request in flight); the others never poll.
 * Weak defaults serve no bus, so a HAL without these hooks still links.
 */
extern "C" {
/** Whether the board serves `bus` (its UART and line settings); called once per bus, on the first RUN. */
bool hardwareMbRtuBegin(const mb_master_bus_t *bus);
/** Take one request: slave id and PDU (copied). False while the previous one is still held. */
bool hardwareMbRtuSubmit(uint8_t unit, const uint8_t *pdu, uint16_t len, uint32_t timeout_ms);
/** Result of the request taken: 0 still in progress, >0 response PDU length written to `pdu`, <0 failed. */
int16_t hardwareMbRtuResult(uint8_t *pdu, uint16_t cap);
/** Drop the request taken; one already on the line finishes and its result is discarded. */
void hardwareMbRtuCancel(void);
}
#endif

#endif

#endif
