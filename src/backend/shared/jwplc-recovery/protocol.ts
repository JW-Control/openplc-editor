/**
 * JWPLC Edition — protocol of JWPLC_Recovery, the firmware in the JWPLC Basic's
 * `factory` partition that receives a program over Modbus TCP and writes it to
 * `app0` (platform-jwplc, docs/v2.1.0-alpha.21/A21_CARGA_MODBUS_TCP_PLAN_20261207.md
 * §3.2). Custom function codes, big-endian like Modbus; every reply is
 * `[FC][status]…`. Pure: no sockets, no Node APIs.
 */

export const RECOVERY_FC = {
  BEGIN: 0x64,
  BLOCK: 0x65,
  END: 0x66,
  STATUS: 0x67,
  CANCEL: 0x68,
  HIST_LIST: 0x69,
  HIST_READ: 0x6a,
  HIST_RESTORE: 0x6b,
  HIST_DELETE: 0x6c,
  BOOT_APP: 0x6d,
} as const

/** Upstream FC 0x4C (reboot into the firmware bootloader). On the JWPLC the HAL
 *  answers it by rebooting into JWPLC_Recovery. */
export const FC_REBOOT_BOOTLOADER = 0x4c
export const REBOOT_BOOTLOADER_MAGIC = [0xb0, 0x07, 0x10, 0xad] as const
/** Status bytes of the 0x4C reply (Baremetal/modbus_types.h). */
export const REBOOT_ACCEPTED = 0x7e
export const REBOOT_REFUSED_LOCKED = 0x6c

export enum RecoveryStatus {
  OK = 0,
  NEED_OK = 1,
  BUSY = 2,
  REJECTED = 3,
  SIZE = 4,
  FORMAT = 5,
  OFFSET = 6,
  SHA = 7,
  FLASH = 8,
  SD = 9,
  NO_SESSION = 10,
  NOT_FOUND = 11,
  IMAGE = 12,
}

export enum RecoveryPhase {
  IDLE = 0,
  WAIT_OK = 1,
  RECEIVING = 2,
  VERIFYING = 3,
  DONE = 4,
  ERROR = 5,
  RESTORING = 6,
  PREPARING = 7,
}

export enum RecoveryStream {
  META = 0,
  FIRMWARE = 1,
  PROJECT = 2,
}

/** Upload flag: keep this upload in the board's microSD history. */
export const FLAG_HISTORY = 0x01
/** Largest data payload of one BLOCK (the PDU limit is 253). */
export const MAX_BLOCK = 240
export const MAX_META = 2048
/** `mode` byte of STATUS when the board runs JWPLC_Recovery. */
export const MODE_RECOVERY = 1

const STATUS_TEXT: Record<number, string> = {
  [RecoveryStatus.OK]: 'OK',
  [RecoveryStatus.NEED_OK]: 'waiting for OK on the board',
  [RecoveryStatus.BUSY]: 'busy with another upload',
  [RecoveryStatus.REJECTED]: 'refused on the board',
  [RecoveryStatus.SIZE]: 'size out of range',
  [RecoveryStatus.FORMAT]: 'malformed request',
  [RecoveryStatus.OFFSET]: 'unexpected offset',
  [RecoveryStatus.SHA]: 'SHA-256 mismatch',
  [RecoveryStatus.FLASH]: 'flash write failed',
  [RecoveryStatus.SD]: 'microSD error',
  [RecoveryStatus.NO_SESSION]: 'no upload session (timed out)',
  [RecoveryStatus.NOT_FOUND]: 'version not found',
  [RecoveryStatus.IMAGE]: 'invalid firmware image',
}

export function recoveryStatusText(status: number): string {
  return STATUS_TEXT[status] ?? `status ${status}`
}

export interface RecoveryState {
  phase: RecoveryPhase
  reason: number
  done: number
  total: number
  mode: number
  app0: number
  proto: number
}

export interface HistoryEntry {
  id: number
  /** Board RTC local time, seconds since 1970 read as if UTC (0 = unknown). */
  unix: number
  firmwareSize: number
  projectSize: number
  version: number
  hasProject: boolean
  fromUsb: boolean
  current: boolean
  project: string
}

function be16(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1]
}

function be32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]
}

function put16(b: Uint8Array, o: number, v: number): void {
  b[o] = (v >>> 8) & 0xff
  b[o + 1] = v & 0xff
}

function put32(b: Uint8Array, o: number, v: number): void {
  b[o] = (v >>> 24) & 0xff
  b[o + 1] = (v >>> 16) & 0xff
  b[o + 2] = (v >>> 8) & 0xff
  b[o + 3] = v & 0xff
}

/** True when a reply is a Modbus exception (`FC | 0x80`). */
export function isException(reply: Uint8Array): boolean {
  return reply.length >= 1 && (reply[0] & 0x80) !== 0
}

export function buildRebootToRecovery(): Uint8Array {
  return Uint8Array.from([FC_REBOOT_BOOTLOADER, ...REBOOT_BOOTLOADER_MAGIC])
}

export function buildStatus(): Uint8Array {
  return Uint8Array.of(RECOVERY_FC.STATUS)
}

export function parseStatus(reply: Uint8Array): RecoveryState {
  if (reply.length < 15 || reply[0] !== RECOVERY_FC.STATUS) throw new Error('Malformed STATUS reply')
  return {
    phase: reply[2] as RecoveryPhase,
    reason: reply[3],
    done: be32(reply, 4),
    total: be32(reply, 8),
    mode: reply[12],
    app0: reply[13],
    proto: reply[14],
  }
}

export interface BeginArgs {
  history: boolean
  firmwareSize: number
  firmwareSha: Uint8Array
  projectSize: number
  projectSha: Uint8Array
  metaSize: number
}

export function buildBegin(a: BeginArgs): Uint8Array {
  const pdu = new Uint8Array(80)
  pdu[0] = RECOVERY_FC.BEGIN
  pdu.set([0x4a, 0x57, 0x52, 0x31], 1) // "JWR1"
  pdu[5] = a.history ? FLAG_HISTORY : 0
  put32(pdu, 6, a.firmwareSize)
  pdu.set(a.firmwareSha.subarray(0, 32), 10)
  put32(pdu, 42, a.projectSize)
  pdu.set(a.projectSha.subarray(0, 32), 46)
  put16(pdu, 78, a.metaSize)
  return pdu
}

export function buildBlock(stream: RecoveryStream, offset: number, data: Uint8Array): Uint8Array {
  if (data.length > MAX_BLOCK) throw new Error('Block too large')
  const pdu = new Uint8Array(6 + data.length)
  pdu[0] = RECOVERY_FC.BLOCK
  pdu[1] = stream
  put32(pdu, 2, offset)
  pdu.set(data, 6)
  return pdu
}

/** BLOCK reply: status and the offset the board expects next. */
export function parseBlock(reply: Uint8Array): { status: number; next: number } {
  if (reply.length < 6 || reply[0] !== RECOVERY_FC.BLOCK) throw new Error('Malformed BLOCK reply')
  return { status: reply[1], next: be32(reply, 2) }
}

export function buildHistoryList(from: number): Uint8Array {
  return Uint8Array.of(RECOVERY_FC.HIST_LIST, from & 0xff)
}

export function parseHistoryList(reply: Uint8Array): { status: number; total: number; entries: HistoryEntry[] } {
  if (reply.length < 2 || reply[0] !== RECOVERY_FC.HIST_LIST) throw new Error('Malformed HIST_LIST reply')
  if (reply[1] !== RecoveryStatus.OK) return { status: reply[1], total: 0, entries: [] }
  const total = reply[2]
  const count = reply[3]
  const entries: HistoryEntry[] = []
  let p = 4
  for (let i = 0; i < count && p + 18 <= reply.length; i++) {
    const nameLen = reply[p + 17]
    const flags = reply[p + 16]
    entries.push({
      id: be16(reply, p),
      unix: be32(reply, p + 2),
      firmwareSize: be32(reply, p + 6),
      projectSize: be32(reply, p + 10),
      version: be16(reply, p + 14),
      hasProject: (flags & 0x01) !== 0,
      fromUsb: (flags & 0x02) !== 0,
      current: (flags & 0x04) !== 0,
      project: new TextDecoder().decode(reply.subarray(p + 18, p + 18 + nameLen)),
    })
    p += 18 + nameLen
  }
  return { status: RecoveryStatus.OK, total, entries }
}

export function buildHistoryRead(id: number, stream: RecoveryStream, offset: number, length: number): Uint8Array {
  const pdu = new Uint8Array(9)
  pdu[0] = RECOVERY_FC.HIST_READ
  put16(pdu, 1, id)
  pdu[3] = stream
  put32(pdu, 4, offset)
  pdu[8] = Math.min(length, MAX_BLOCK)
  return pdu
}

export function parseHistoryRead(reply: Uint8Array): { status: number; total: number; data: Uint8Array } {
  if (reply.length < 2 || reply[0] !== RECOVERY_FC.HIST_READ) throw new Error('Malformed HIST_READ reply')
  if (reply[1] !== RecoveryStatus.OK) return { status: reply[1], total: 0, data: new Uint8Array(0) }
  return { status: RecoveryStatus.OK, total: be32(reply, 2), data: reply.subarray(6) }
}

export function buildWithId(fc: number, id: number): Uint8Array {
  return Uint8Array.of(fc, (id >>> 8) & 0xff, id & 0xff)
}
