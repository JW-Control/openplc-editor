/**
 * JWPLC: pre-build checks of the Modbus RTU remote devices that share a UART with the backplane bus.
 *
 * A board whose backplane modules drive a serial bus (`exclusiveSerialPort`) runs one master on that
 * UART: the HAL serves the remote devices in the bus's turns, with the bus's line settings. The
 * manifest declares where those settings live (`moduleSystem.busLine`) and which module field is the
 * Slave ID on the bus (`busUnitId` on the config-screen field). Nothing is checked without them.
 */
import type { ModbusParity, PLCRemoteDevice } from '../../../../middleware/shared/ports/types'
import {
  DEFAULT_SLAVE_ID,
  isModbusRemoteDevice,
  rtuLineOf,
  transportOf,
} from '../../../../middleware/shared/utils/modbus-master-profile/fields'
import { resolvedSlotFields } from './generate-vendor-plugin-config'

/** Where the backplane bus keeps its line settings, as `moduleSystem.busLine` declares it. */
export interface BackplaneBusLine {
  /** Key of `vendorScreenData` holding the bus settings, e.g. `backplane_rtu`. */
  section: string
  baudField: string
  /** Field holding the format as `<data bits><N|E|O><stop bits>`, e.g. `8N2`. */
  formatField: string
  /** Speed the firmware uses when the project stores none. */
  defaultBaud: number
  /** Format the firmware uses when the project stores none. */
  defaultFormat: string
}

/** The line settings of a serial bus. */
export interface BusLineSettings {
  baudRate: number
  dataBits: number
  parity: ModbusParity
  stopBits: number
}

/** A module as the check reads it. */
export interface BackplaneBusModule {
  id: string
  name: string
  configScreenDefinition?: unknown
  exclusiveSerialPort?: string
}

export type BackplaneBusIssue =
  | {
      kind: 'line-mismatch'
      severity: 'error'
      values: { device: string; port: string; deviceLine: string; busLine: string }
    }
  | {
      kind: 'unit-id-exclusive' | 'unit-id-shared'
      severity: 'warning'
      values: { device: string; port: string; id: number; slot: number; module: string }
    }

const FORMAT_PATTERN = /^([5-8])([NEO])([12])$/

/** `8N2` as line settings, or `null` when the text is not a format. */
export function parseBusFormat(format: string, baudRate: number): BusLineSettings | null {
  const match = FORMAT_PATTERN.exec(format.trim().toUpperCase())
  if (!match) return null
  return {
    baudRate,
    dataBits: Number(match[1]),
    parity: match[2] as ModbusParity,
    stopBits: Number(match[3]),
  }
}

/** A device's stored line settings (`rtuLineOf`), each value as the project holds it. */
type StoredLine = { [K in keyof BusLineSettings]: unknown }

/** Line settings as the messages show them, e.g. `9600 8N2`. */
export function formatBusLine(line: StoredLine): string {
  return `${String(line.baudRate)} ${String(line.dataBits)}${String(line.parity)}${String(line.stopBits)}`
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/** The manifest's `moduleSystem.busLine`, or `null` when it is absent or malformed. */
export function readBackplaneBusLine(value: unknown): BackplaneBusLine | null {
  if (typeof value !== 'object' || value === null) return null
  const section: unknown = Reflect.get(value, 'section')
  const baudField: unknown = Reflect.get(value, 'baudField')
  const formatField: unknown = Reflect.get(value, 'formatField')
  const defaultBaud: unknown = Reflect.get(value, 'defaultBaud')
  const defaultFormat: unknown = Reflect.get(value, 'defaultFormat')
  if (
    !isNonEmptyString(section) ||
    !isNonEmptyString(baudField) ||
    !isNonEmptyString(formatField) ||
    !isPositiveInteger(defaultBaud) ||
    !isNonEmptyString(defaultFormat) ||
    parseBusFormat(defaultFormat, defaultBaud) === null
  ) {
    return null
  }
  return { section, baudField, formatField, defaultBaud, defaultFormat }
}

/** The bus's settings from the project, falling back to the declared defaults; `null` if unreadable. */
export function resolveBusLine(
  vendorScreenData: Record<string, unknown>,
  busLine: BackplaneBusLine,
): BusLineSettings | null {
  const stored: unknown = vendorScreenData[busLine.section]
  const bag = typeof stored === 'object' && stored !== null ? stored : {}
  const rawBaud: unknown = Reflect.get(bag, busLine.baudField)
  const rawFormat: unknown = Reflect.get(bag, busLine.formatField)
  const baudRate = rawBaud === undefined || rawBaud === null || rawBaud === '' ? busLine.defaultBaud : Number(rawBaud)
  if (!isPositiveInteger(baudRate)) return null
  const format = isNonEmptyString(rawFormat) ? rawFormat : busLine.defaultFormat
  return parseBusFormat(format, baudRate)
}

function sameLine(a: StoredLine, b: BusLineSettings): boolean {
  return a.baudRate === b.baudRate && a.dataBits === b.dataBits && a.parity === b.parity && a.stopBits === b.stopBits
}

interface BusSlot {
  slot: number
  module: BackplaneBusModule
  unitIds: Array<{ id: number; exclusive: boolean }>
}

/** Populated slots whose module owns `port`, with the Slave IDs their `busUnitId` fields resolve to. */
function slotsOnPort(
  vendorScreenData: Record<string, unknown>,
  modules: readonly BackplaneBusModule[],
  port: string,
): BusSlot[] {
  const config: unknown = vendorScreenData['module-configuration']
  const bag = typeof config === 'object' && config !== null ? config : {}
  const slots: unknown = Reflect.get(bag, 'slots')
  const slotsConfig: unknown = Reflect.get(bag, 'slotsConfig')
  if (!Array.isArray(slots)) return []

  const result: BusSlot[] = []
  slots.forEach((moduleId: unknown, index) => {
    if (typeof moduleId !== 'string') return
    const module = modules.find((candidate) => candidate.id === moduleId)
    if (!module || module.exclusiveSerialPort !== port) return
    const slot = index + 1
    const storedRaw: unknown =
      typeof slotsConfig === 'object' && slotsConfig !== null ? Reflect.get(slotsConfig, String(slot)) : undefined
    const stored =
      typeof storedRaw === 'object' && storedRaw !== null
        ? (storedRaw as Record<string, string | number | boolean>)
        : {}
    const unitIds = resolvedSlotFields(module.configScreenDefinition, stored, slot)
      .filter((field) => field.busUnitId)
      .map((field) => ({ id: Number(field.value), exclusive: field.uniqueAcrossSlots }))
      .filter((unit) => Number.isInteger(unit.id))
    result.push({ slot, module, unitIds })
  })
  return result
}

/**
 * Issues of the Modbus RTU remote devices on a UART the backplane bus owns. A device whose line
 * settings differ from the bus's is an error: the HAL never polls it. A Slave ID equal to a module's
 * is a warning; `unit-id-exclusive` when that module's ID must be unique on the bus (a Remote I/O).
 * Devices on a UART no populated slot owns are left alone: they open the bus with their own settings.
 */
export function backplaneBusDeviceIssues(input: {
  vendorScreenData: Record<string, unknown>
  modules: readonly BackplaneBusModule[]
  busLine: BackplaneBusLine | null
  remoteDevices: readonly PLCRemoteDevice[]
}): BackplaneBusIssue[] {
  const issues: BackplaneBusIssue[] = []
  for (const device of input.remoteDevices.filter(isModbusRemoteDevice)) {
    const config = device.modbusTcpConfig
    const port = config.serialPort
    if (transportOf(config) !== 'rtu' || !isNonEmptyString(port)) continue
    const busSlots = slotsOnPort(input.vendorScreenData, input.modules, port)
    if (busSlots.length === 0) continue

    const deviceLine = rtuLineOf(config)
    const busLine = input.busLine ? resolveBusLine(input.vendorScreenData, input.busLine) : null
    if (busLine && !sameLine(deviceLine, busLine)) {
      issues.push({
        kind: 'line-mismatch',
        severity: 'error',
        values: { device: device.name, port, deviceLine: formatBusLine(deviceLine), busLine: formatBusLine(busLine) },
      })
    }

    const deviceId = config.slaveId ?? DEFAULT_SLAVE_ID
    for (const busSlot of busSlots) {
      const unit = busSlot.unitIds.find((candidate) => candidate.id === deviceId)
      if (!unit) continue
      issues.push({
        kind: unit.exclusive ? 'unit-id-exclusive' : 'unit-id-shared',
        severity: 'warning',
        values: { device: device.name, port, id: deviceId, slot: busSlot.slot, module: busSlot.module.name },
      })
    }
  }
  return issues
}
