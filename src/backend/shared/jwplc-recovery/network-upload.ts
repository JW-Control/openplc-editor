/**
 * JWPLC Edition — upload a program to a JWPLC Basic over Modbus TCP.
 *
 *   1. Ask the running program to reboot into JWPLC_Recovery (upstream FC 0x4C
 *      with its magic). Skipped when the board already answers as the recovery.
 *   2. Wait for the recovery to come up at the same address.
 *   3. BEGIN → BLOCKs (metadata, project, firmware) → END. The recovery checks
 *      sizes and SHA-256, stores the upload in its microSD history when asked,
 *      and reboots into the new program.
 *   4. Wait for the new program to answer again.
 *
 * No confirmation on the board for uploads (decided 2026-12-08); the board's
 * OK/ESC is kept for restoring a version from the microSD. Transport, clock and
 * hashing are injected so the sequence is tested without sockets.
 */

import {
  buildBegin,
  buildBlock,
  buildRebootToRecovery,
  buildStatus,
  isException,
  MAX_BLOCK,
  MAX_META,
  MODE_RECOVERY,
  parseBlock,
  parseStatus,
  REBOOT_ACCEPTED,
  REBOOT_REFUSED_LOCKED,
  RECOVERY_FC,
  RecoveryPhase,
  type RecoveryState,
  RecoveryStatus,
  recoveryStatusText,
  RecoveryStream,
} from './protocol'

/** One Modbus TCP connection: sends a PDU (no MBAP) and resolves with the reply PDU. */
export interface RecoveryTransport {
  request(pdu: Uint8Array, timeoutMs?: number): Promise<Uint8Array>
  close(): void
}

export interface JwplcNetworkUploadDeps {
  connect(ip: string): Promise<RecoveryTransport>
  sha256(data: Uint8Array): Promise<Uint8Array>
  sleep(ms: number): Promise<void>
  now(): number
}

export interface JwplcNetworkUploadOptions {
  ip: string
  firmware: Uint8Array
  /** The OpenPLC project, zipped. Empty/absent = history entry without project. */
  project?: Uint8Array
  /** Free-form JSON stored with the history entry (`proyecto` names it). */
  meta: Record<string, unknown>
  history: boolean
  log(message: string, level: 'info' | 'warning' | 'error'): void
  /** How long to wait for the recovery after 0x4C, and for the program after END. */
  rebootTimeoutMs?: number
}

export interface JwplcNetworkUploadResult {
  ok: boolean
  error?: string
  /** Seconds spent sending the firmware. */
  seconds?: number
  /** True when the new program answered after the upload. */
  programBack?: boolean
}

const POLL_MS = 1000
const STATUS_TIMEOUT_MS = 3000
const BLOCK_TIMEOUT_MS = 10000
const END_TIMEOUT_MS = 30000
const WAIT_RECEIVING_MS = 70000
const NO_RESTART_MS = 6000

class UploadError extends Error {}

/**
 * Metadata stored with the board's history entry. `fecha_pc_unix` is local
 * wall-clock seconds (the board's RTC keeps local time); `snapshotMetadata`
 * is the project snapshot's JSON, read for its `projectName`.
 */
export function buildJwplcUploadMeta(args: {
  snapshotMetadata?: string
  md5?: string
  editorVersion: string
  date: Date
}): Record<string, unknown> {
  let proyecto = ''
  if (args.snapshotMetadata) {
    try {
      const parsed: unknown = JSON.parse(args.snapshotMetadata)
      if (typeof parsed === 'object' && parsed !== null && 'projectName' in parsed) {
        if (typeof parsed.projectName === 'string') proyecto = parsed.projectName
      }
    } catch {
      // informative only
    }
  }
  return {
    proyecto,
    md5: args.md5 ?? '',
    editor: args.editorVersion,
    fecha_pc_unix: Math.floor(args.date.getTime() / 1000) - args.date.getTimezoneOffset() * 60,
    fecha_pc: args.date.toISOString(),
  }
}

function encodeMeta(meta: Record<string, unknown>): Uint8Array {
  let bytes = new TextEncoder().encode(JSON.stringify(meta))
  if (bytes.length > MAX_META) {
    // Never fail an upload over its label: keep what identifies it.
    const { proyecto, fecha_pc_unix, editor } = meta
    bytes = new TextEncoder().encode(JSON.stringify({ proyecto, fecha_pc_unix, editor, recortado: true }))
  }
  return bytes
}

/** STATUS on an open connection: the recovery's state, or null when the program (not the recovery) answers. */
async function probe(t: RecoveryTransport): Promise<RecoveryState | null> {
  const reply = await t.request(buildStatus(), STATUS_TIMEOUT_MS)
  if (isException(reply)) return null
  const state = parseStatus(reply)
  return state.mode === MODE_RECOVERY ? state : null
}

/** Connect and probe; null when nothing answers yet. */
async function tryProbe(
  deps: JwplcNetworkUploadDeps,
  ip: string,
): Promise<{ t: RecoveryTransport; recovery: RecoveryState | null } | null> {
  let t: RecoveryTransport | undefined
  try {
    t = await deps.connect(ip)
    return { t, recovery: await probe(t) }
  } catch {
    t?.close()
    return null
  }
}

async function waitFor(
  deps: JwplcNetworkUploadDeps,
  ip: string,
  want: 'recovery' | 'program',
  timeoutMs: number,
): Promise<RecoveryTransport | null> {
  const end = deps.now() + timeoutMs
  while (deps.now() < end) {
    const r = await tryProbe(deps, ip)
    if (r) {
      if ((want === 'recovery') === (r.recovery !== null)) return r.t
      r.t.close()
    }
    await deps.sleep(POLL_MS)
  }
  return null
}

async function enterRecovery(
  deps: JwplcNetworkUploadDeps,
  opts: JwplcNetworkUploadOptions,
): Promise<RecoveryTransport> {
  const timeout = opts.rebootTimeoutMs ?? 30000
  const first = await tryProbe(deps, opts.ip)
  if (!first) throw new UploadError(`No JWPLC answers on ${opts.ip}:502. Check the IP and the Ethernet cable.`)
  if (first.recovery) {
    opts.log('The JWPLC is already in recovery mode.', 'info')
    return first.t
  }

  opts.log('Asking the program to restart into recovery mode...', 'info')
  try {
    const reply = await first.t.request(buildRebootToRecovery(), STATUS_TIMEOUT_MS)
    if (isException(reply))
      throw new UploadError(
        'The program on the JWPLC cannot be updated over the network yet. Upload it once over USB with this version.',
      )
    if (reply[1] === REBOOT_REFUSED_LOCKED) throw new UploadError('The JWPLC refused: its programming lock is on.')
    if (reply[1] !== REBOOT_ACCEPTED)
      throw new UploadError(`The JWPLC refused to restart (status 0x${reply[1].toString(16)}).`)
  } finally {
    first.t.close()
  }

  // The HAL restarts ~0.3 s after accepting. A program still answering well after that never restarted: it was
  // built with a package whose partition table has no recovery (its 0x4C is the upstream no-op).
  const asked = deps.now()
  const end = asked + timeout
  let wentOffline = false
  while (deps.now() < end) {
    const r = await tryProbe(deps, opts.ip)
    if (!r) wentOffline = true
    else if (r.recovery) return r.t
    else {
      r.t.close()
      if (!wentOffline && deps.now() - asked >= NO_RESTART_MS)
        throw new UploadError(
          'The JWPLC accepted but did not restart: its program was built without the recovery partition. ' +
            'Select the JWPLC package with recovery (Package Source) and upload once over USB.',
        )
    }
    await deps.sleep(POLL_MS)
  }
  throw new UploadError(
    'The JWPLC did not come back in recovery mode. Its recovery may be missing: upload once over USB with this version.',
  )
}

async function waitReceiving(
  deps: JwplcNetworkUploadDeps,
  t: RecoveryTransport,
  log: JwplcNetworkUploadOptions['log'],
) {
  const end = deps.now() + WAIT_RECEIVING_MS
  let asked = false
  while (deps.now() < end) {
    const state = parseStatus(await t.request(buildStatus(), STATUS_TIMEOUT_MS))
    if (state.phase === RecoveryPhase.RECEIVING) return
    if (state.phase === RecoveryPhase.ERROR)
      throw new UploadError(`Upload refused: ${recoveryStatusText(state.reason)}.`)
    if (state.phase === RecoveryPhase.WAIT_OK && !asked) {
      log('Press OK on the JWPLC to accept the upload.', 'warning')
      asked = true
    }
    await deps.sleep(200)
  }
  throw new UploadError('Timed out waiting for the JWPLC to accept the upload.')
}

async function sendStream(
  t: RecoveryTransport,
  stream: RecoveryStream,
  data: Uint8Array,
  onProgress?: (sent: number) => void,
): Promise<void> {
  let offset = 0
  let resyncs = 0
  while (offset < data.length) {
    const chunk = data.subarray(offset, offset + MAX_BLOCK)
    const { status, next } = parseBlock(await t.request(buildBlock(stream, offset, chunk), BLOCK_TIMEOUT_MS))
    if (status === RecoveryStatus.OFFSET && next <= data.length && resyncs++ < 8) {
      offset = next // the board asks to resume from where it is
      continue
    }
    if (status !== RecoveryStatus.OK)
      throw new UploadError(`Upload failed at byte ${offset}: ${recoveryStatusText(status)}.`)
    offset = next
    onProgress?.(offset)
  }
}

export async function uploadJwplcOverNetwork(
  deps: JwplcNetworkUploadDeps,
  opts: JwplcNetworkUploadOptions,
): Promise<JwplcNetworkUploadResult> {
  const project = opts.project ?? new Uint8Array(0)
  const meta = encodeMeta(opts.meta)
  let t: RecoveryTransport | undefined
  try {
    if (opts.firmware.length === 0) throw new UploadError('No firmware to upload.')
    t = await enterRecovery(deps, opts)

    const begin = buildBegin({
      history: opts.history,
      firmwareSize: opts.firmware.length,
      firmwareSha: await deps.sha256(opts.firmware),
      projectSize: project.length,
      projectSha: await deps.sha256(project),
      metaSize: meta.length,
    })
    const reply = await t.request(begin, STATUS_TIMEOUT_MS)
    if (reply[0] !== RECOVERY_FC.BEGIN) throw new UploadError('Malformed BEGIN reply.')
    if (reply[1] !== RecoveryStatus.OK && reply[1] !== RecoveryStatus.NEED_OK)
      throw new UploadError(`Upload refused: ${recoveryStatusText(reply[1])}.`)
    await waitReceiving(deps, t, opts.log)

    const started = deps.now()
    await sendStream(t, RecoveryStream.META, meta)
    if (project.length > 0) await sendStream(t, RecoveryStream.PROJECT, project)
    let lastStep = -1
    const kb = Math.round(opts.firmware.length / 1024)
    await sendStream(t, RecoveryStream.FIRMWARE, opts.firmware, (sent) => {
      const step = Math.floor((sent * 10) / opts.firmware.length)
      if (step !== lastStep) {
        lastStep = step
        opts.log(`Sending firmware: ${step * 10}% (${Math.round(sent / 1024)} / ${kb} KB)`, 'info')
      }
    })
    const seconds = (deps.now() - started) / 1000

    const end = await t.request(Uint8Array.of(RECOVERY_FC.END), END_TIMEOUT_MS)
    if (end[1] !== RecoveryStatus.OK)
      throw new UploadError(`The JWPLC rejected the firmware: ${recoveryStatusText(end[1])}.`)
    opts.log(
      `Firmware written in ${seconds.toFixed(1)} s${opts.history ? ' and saved in the microSD history' : ''}. The JWPLC is restarting.`,
      'info',
    )
    t.close()
    t = undefined

    const back = await waitFor(deps, opts.ip, 'program', opts.rebootTimeoutMs ?? 30000)
    back?.close()
    if (back) opts.log('The new program is running.', 'info')
    else opts.log('The new program did not answer yet on the network; check the JWPLC display.', 'warning')
    return { ok: true, seconds, programBack: back !== null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (t) {
      // Leave the recovery free for a retry. Best-effort.
      try {
        await t.request(Uint8Array.of(RECOVERY_FC.CANCEL), STATUS_TIMEOUT_MS)
      } catch {
        // the connection may be gone already
      }
    }
    return { ok: false, error: message }
  } finally {
    t?.close()
  }
}
