/**
 * JWPLC Edition — the JWPLC Basic's own configuration (board screen, NVS `jwcfg`). The running program answers two
 * function codes of the JWPLC extension through the VPP HAL (`hardwareModbusExtension` in Baremetal/modbus_pdu.cpp):
 *
 *   0x70 CFG_READ         [fc] -> [fc][status][version][flags][ip 4][mask 4][gateway 4][dns 4][baud 4][format][id][mac 6]
 *   0x71 CFG_USE_PROJECT  [fc][what][n][pin n] -> [fc][status][lock seconds 2]; on OK the PLC restarts
 *
 * Network and RTU values are the ones in use. Format: platform-jwplc
 * docs/v2.1.0-alpha.21/A21_CONFIG_PLACA_PLAN_20261208.md §12. Pure apart from the transport it is given.
 */

import type {
  JwplcBoardConfig,
  JwplcBoardConfigResult,
  JwplcProjectConfigTarget,
  JwplcUseProjectConfigResult,
} from '@root/middleware/shared/ports/device-port'

import type { RecoveryTransport } from './network-upload'
import { isException } from './protocol'

export const FC_CFG_READ = 0x70
export const FC_CFG_USE_PROJECT = 0x71

export const CFG_STATUS = {
  OK: 0,
  FORMAT: 5,
  ERROR: 8,
  PIN: 14,
  LOCKED: 15,
} as const

const FLAG_NET_BOARD = 0x01
const FLAG_RTU_BOARD = 0x02
const FLAG_PIN_CHANGED = 0x04
const FLAG_DHCP = 0x08
const FLAG_RTU_ACTIVE = 0x10
const FLAG_NET_READY = 0x20

const RTU_FORMATS = ['8N1', '8E1', '8O1', '8N2', '8E2', '8O2']
const CFG_TIMEOUT_MS = 5000

export function buildCfgRead(): Uint8Array {
  return Uint8Array.of(FC_CFG_READ)
}

function ipAt(b: Uint8Array, o: number): string {
  return `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`
}

export function parseCfgRead(reply: Uint8Array): JwplcBoardConfig {
  if (reply.length < 32 || reply[0] !== FC_CFG_READ) throw new Error('Respuesta CFG_LEER mal formada.')
  if (reply[1] !== CFG_STATUS.OK) throw new Error(`La placa contestó CFG_LEER con el estado ${reply[1]}.`)
  const flags = reply[3]
  const baud = ((reply[20] << 24) | (reply[21] << 16) | (reply[22] << 8) | reply[23]) >>> 0
  const mac = Array.from(reply.subarray(26, 32), (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':')
  return {
    version: reply[2],
    network: {
      source: flags & FLAG_NET_BOARD ? 'board' : 'project',
      dhcp: (flags & FLAG_DHCP) !== 0,
      ready: (flags & FLAG_NET_READY) !== 0,
      ipAddress: ipAt(reply, 4),
      subnet: ipAt(reply, 8),
      gateway: ipAt(reply, 12),
      dns: ipAt(reply, 16),
      macAddress: mac,
    },
    rtu: {
      source: flags & FLAG_RTU_BOARD ? 'board' : 'project',
      active: (flags & FLAG_RTU_ACTIVE) !== 0,
      baudRate: baud,
      format: RTU_FORMATS[reply[24]] ?? `#${reply[24]}`,
      slaveId: reply[25],
    },
    pinChanged: (flags & FLAG_PIN_CHANGED) !== 0,
  }
}

export function buildCfgUseProject(target: JwplcProjectConfigTarget, pin: string): Uint8Array {
  const what = target === 'network' ? 1 : target === 'rtu' ? 2 : 3
  const digits = pin.trim()
  if (!/^\d{0,6}$/.test(digits)) throw new Error('El PIN son de 4 a 6 dígitos.')
  const pdu = new Uint8Array(3 + digits.length)
  pdu[0] = FC_CFG_USE_PROJECT
  pdu[1] = what
  pdu[2] = digits.length
  for (let i = 0; i < digits.length; i++) pdu[3 + i] = digits.charCodeAt(i)
  return pdu
}

export function parseCfgUseProject(reply: Uint8Array): JwplcUseProjectConfigResult {
  if (reply.length < 2 || reply[0] !== FC_CFG_USE_PROJECT) throw new Error('Respuesta CFG_PROYECTO mal formada.')
  const lockSeconds = reply.length >= 4 ? (reply[2] << 8) | reply[3] : 0
  switch (reply[1]) {
    case CFG_STATUS.OK:
      return { success: true }
    case CFG_STATUS.PIN:
      return { success: false, needPin: true, error: 'PIN equivocado o faltante.' }
    case CFG_STATUS.LOCKED:
      return { success: false, needPin: true, error: `Demasiados intentos: espera ${lockSeconds} s.` }
    case CFG_STATUS.FORMAT:
      return { success: false, error: 'Petición mal formada.' }
    default:
      return { success: false, error: `La placa no pudo guardar (estado ${reply[1]}).` }
  }
}

const OLD_PROGRAM =
  'El programa del JWPLC no informa su configuración: súbelo de nuevo con esta versión, o la placa está en recuperación.'

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Reads the configuration the running program is using. Never throws. */
export async function readJwplcBoardConfig(transport: RecoveryTransport): Promise<JwplcBoardConfigResult> {
  try {
    const reply = await transport.request(buildCfgRead(), CFG_TIMEOUT_MS)
    if (isException(reply)) return { success: false, error: OLD_PROGRAM }
    return { success: true, config: parseCfgRead(reply) }
  } catch (error: unknown) {
    return { success: false, error: errorText(error) }
  }
}

/** Puts the board back on the project's network and/or RTU; the board restarts on success. Never throws. */
export async function applyJwplcProjectConfig(
  transport: RecoveryTransport,
  target: JwplcProjectConfigTarget,
  pin: string,
): Promise<JwplcUseProjectConfigResult> {
  try {
    const reply = await transport.request(buildCfgUseProject(target, pin), CFG_TIMEOUT_MS)
    if (isException(reply)) return { success: false, error: OLD_PROGRAM }
    return parseCfgUseProject(reply)
  } catch (error: unknown) {
    return { success: false, error: errorText(error) }
  }
}
