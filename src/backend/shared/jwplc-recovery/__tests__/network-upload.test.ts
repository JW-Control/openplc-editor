import { createHash } from 'crypto'

import { type JwplcNetworkUploadDeps, type RecoveryTransport, uploadJwplcOverNetwork } from '../network-upload'
import {
  buildBegin,
  buildBlock,
  FC_REBOOT_BOOTLOADER,
  parseBlock,
  parseHistoryList,
  parseStatus,
  RECOVERY_FC,
  RecoveryPhase,
  RecoveryStatus,
  RecoveryStream,
} from '../protocol'

const sha = (d: Uint8Array) => new Uint8Array(createHash('sha256').update(d).digest())

/** A JWPLC on a fake network: the program (FC 0x4C) and JWPLC_Recovery (0x64–0x6D), with reboots that take time. */
class FakeBoard {
  mode: 'program' | 'recovery' | 'off' = 'program'
  clock = 0
  bootAt = 0
  bootTo: 'program' | 'recovery' = 'program'
  supportsReboot = true
  refuseBlockAt = -1
  phase = RecoveryPhase.IDLE
  up = { history: false, fwSize: 0, fwSha: new Uint8Array(32), projSize: 0, metaSize: 0 }
  next = [0, 0, 0]
  received: Uint8Array[] = [new Uint8Array(0), new Uint8Array(0), new Uint8Array(0)]
  written: Uint8Array | null = null
  log: string[] = []

  reboot(to: 'program' | 'recovery', afterMs: number) {
    this.mode = 'off'
    this.bootTo = to
    this.bootAt = this.clock + afterMs
  }

  tick() {
    if (this.mode === 'off' && this.clock >= this.bootAt) {
      this.mode = this.bootTo
      this.phase = RecoveryPhase.IDLE
    }
  }

  deps(): JwplcNetworkUploadDeps {
    return {
      connect: async () => {
        this.tick()
        if (this.mode === 'off') throw new Error('ECONNREFUSED')
        const transport: RecoveryTransport = {
          request: async (pdu) => this.handle(pdu),
          close: () => {},
        }
        return transport
      },
      sha256: async (d) => sha(d),
      sleep: async (ms) => {
        this.clock += ms
        this.tick()
      },
      now: () => this.clock,
    }
  }

  status(): Uint8Array {
    const r = new Uint8Array(15)
    r[0] = RECOVERY_FC.STATUS
    r[2] = this.phase
    new DataView(r.buffer).setUint32(4, this.next[1])
    new DataView(r.buffer).setUint32(8, this.up.fwSize)
    r[12] = 1
    r[13] = 1
    r[14] = 1
    return r
  }

  handle(pdu: Uint8Array): Uint8Array {
    this.tick()
    if (this.mode === 'off') throw new Error('socket closed')
    const fc = pdu[0]
    this.log.push(`${this.mode}:${fc.toString(16)}`)
    if (this.mode === 'program') {
      if (fc === FC_REBOOT_BOOTLOADER && this.supportsReboot) {
        this.reboot('recovery', 2500)
        return Uint8Array.of(0x4c, 0x7e)
      }
      return Uint8Array.of(fc | 0x80, 0x01)
    }
    const dv = new DataView(pdu.buffer, pdu.byteOffset, pdu.byteLength)
    switch (fc) {
      case RECOVERY_FC.STATUS:
        return this.status()
      case RECOVERY_FC.BEGIN:
        this.up = {
          history: (pdu[5] & 1) !== 0,
          fwSize: dv.getUint32(6),
          fwSha: pdu.slice(10, 42),
          projSize: dv.getUint32(42),
          metaSize: dv.getUint16(78),
        }
        this.next = [0, 0, 0]
        this.received = [new Uint8Array(0), new Uint8Array(0), new Uint8Array(0)]
        this.phase = RecoveryPhase.RECEIVING
        return Uint8Array.of(fc, RecoveryStatus.OK)
      case RECOVERY_FC.BLOCK: {
        const stream = pdu[1]
        const offset = dv.getUint32(2)
        const reply = (st: number) => {
          const r = new Uint8Array(6)
          r[0] = fc
          r[1] = st
          new DataView(r.buffer).setUint32(2, this.next[stream])
          return r
        }
        if (offset !== this.next[stream]) return reply(RecoveryStatus.OFFSET)
        if (stream === RecoveryStream.FIRMWARE && this.refuseBlockAt >= 0 && offset >= this.refuseBlockAt)
          return reply(RecoveryStatus.FLASH)
        const data = pdu.slice(6)
        const merged = new Uint8Array(this.received[stream].length + data.length)
        merged.set(this.received[stream])
        merged.set(data, this.received[stream].length)
        this.received[stream] = merged
        this.next[stream] += data.length
        return reply(RecoveryStatus.OK)
      }
      case RECOVERY_FC.END: {
        const fw = this.received[RecoveryStream.FIRMWARE]
        if (fw.length !== this.up.fwSize || !sha(fw).every((b, i) => b === this.up.fwSha[i]))
          return Uint8Array.of(fc, RecoveryStatus.SHA)
        this.written = fw
        this.phase = RecoveryPhase.DONE
        this.reboot('program', 3000)
        return Uint8Array.of(fc, RecoveryStatus.OK)
      }
      case RECOVERY_FC.CANCEL:
        this.phase = RecoveryPhase.IDLE
        return Uint8Array.of(fc, RecoveryStatus.OK)
      default:
        return Uint8Array.of(fc | 0x80, 0x01)
    }
  }
}

const firmware = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) & 0xff)
const project = Uint8Array.from({ length: 700 }, (_, i) => (i * 13) & 0xff)

function run(board: FakeBoard, extra: Partial<Parameters<typeof uploadJwplcOverNetwork>[1]> = {}) {
  const logs: string[] = []
  return uploadJwplcOverNetwork(board.deps(), {
    ip: '192.168.0.87',
    firmware,
    project,
    meta: { proyecto: 'Test435', fecha_pc_unix: 1796745091 },
    history: true,
    log: (m) => logs.push(m),
    ...extra,
  }).then((result) => ({ result, logs }))
}

describe('uploadJwplcOverNetwork', () => {
  it('reboots the running program into recovery, uploads and waits for the new program', async () => {
    const board = new FakeBoard()
    const { result, logs } = await run(board)
    expect(result).toMatchObject({ ok: true, programBack: true })
    expect(board.written).toEqual(firmware)
    expect(board.received[RecoveryStream.PROJECT]).toEqual(project)
    expect(JSON.parse(new TextDecoder().decode(board.received[RecoveryStream.META])).proyecto).toBe('Test435')
    expect(board.up.history).toBe(true)
    expect(board.mode).toBe('program')
    expect(board.log[0]).toBe('program:67') // probe first, 0x4C only after
    expect(board.log[1]).toBe('program:4c')
    expect(logs.some((l) => l.includes('100%'))).toBe(true)
  })

  it('goes straight to the upload when the board is already in recovery', async () => {
    const board = new FakeBoard()
    board.mode = 'recovery'
    const { result } = await run(board, { history: false })
    expect(result.ok).toBe(true)
    expect(board.log).not.toContain('program:4c')
    expect(board.up.history).toBe(false)
  })

  it('tells the user to upload once over USB when the program does not know 0x4C', async () => {
    const board = new FakeBoard()
    board.supportsReboot = false
    const { result } = await run(board)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/over USB/)
  })

  it('reports an unreachable board without touching it', async () => {
    const board = new FakeBoard()
    board.mode = 'off'
    board.bootAt = Number.MAX_SAFE_INTEGER
    const { result } = await run(board)
    expect(result).toMatchObject({ ok: false })
    expect(result.error).toMatch(/No JWPLC answers on 192\.168\.0\.87/)
  })

  it('says so when the program accepts 0x4C but never restarts (no recovery partition)', async () => {
    const board = new FakeBoard()
    board.reboot = () => {} // upstream weak no-op: replies 0x7E and keeps running
    const { result } = await run(board)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/did not restart/)
    expect(board.clock).toBeLessThan(10000)
  })

  it('fails when the recovery never comes up after 0x4C', async () => {
    const board = new FakeBoard()
    const deps = board.deps()
    const original = board.reboot.bind(board)
    board.reboot = (to, ms) => original(to, to === 'recovery' ? 10 ** 9 : ms)
    const result = await uploadJwplcOverNetwork(deps, {
      ip: '192.168.0.87',
      firmware,
      meta: {},
      history: false,
      log: () => {},
      rebootTimeoutMs: 5000,
    })
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/recovery mode/)
  })

  it('cancels the session when a block is refused, so a retry starts clean', async () => {
    const board = new FakeBoard()
    board.refuseBlockAt = 2400
    const { result } = await run(board)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/flash write failed/)
    expect(board.log[board.log.length - 1]).toBe(`recovery:${RECOVERY_FC.CANCEL.toString(16)}`)
    expect(board.phase).toBe(RecoveryPhase.IDLE)
  })

  it('resumes from the offset the board asks for', async () => {
    const board = new FakeBoard()
    board.mode = 'recovery'
    const handle = board.handle.bind(board)
    let skipped = false
    board.handle = (pdu) => {
      // lose one firmware block once: the board then expects the old offset again
      if (!skipped && pdu[0] === RECOVERY_FC.BLOCK && pdu[1] === RecoveryStream.FIRMWARE && pdu[5] === 240) {
        skipped = true
        board.next[RecoveryStream.FIRMWARE] = 0
        board.received[RecoveryStream.FIRMWARE] = new Uint8Array(0)
      }
      return handle(pdu)
    }
    const { result } = await run(board)
    expect(result.ok).toBe(true)
    expect(board.written).toEqual(firmware)
  })
})

describe('protocol encoders', () => {
  it('BEGIN is 80 bytes with the JWR1 magic and big-endian sizes', () => {
    const pdu = buildBegin({
      history: true,
      firmwareSize: 0x01020304,
      firmwareSha: new Uint8Array(32).fill(0xaa),
      projectSize: 5,
      projectSha: new Uint8Array(32).fill(0xbb),
      metaSize: 0x0102,
    })
    expect(pdu.length).toBe(80)
    expect(Array.from(pdu.subarray(0, 10))).toEqual([0x64, 0x4a, 0x57, 0x52, 0x31, 1, 1, 2, 3, 4])
    expect(pdu[78]).toBe(1)
    expect(pdu[79]).toBe(2)
  })

  it('BLOCK carries stream, offset and data; its reply gives the next offset', () => {
    const pdu = buildBlock(RecoveryStream.PROJECT, 480, Uint8Array.of(9, 8))
    expect(Array.from(pdu)).toEqual([0x65, 2, 0, 0, 1, 0xe0, 9, 8])
    expect(parseBlock(Uint8Array.of(0x65, 0, 0, 0, 1, 0xe2))).toEqual({ status: 0, next: 482 })
    expect(() => buildBlock(RecoveryStream.FIRMWARE, 0, new Uint8Array(241))).toThrow()
  })

  it('parses STATUS and HIST_LIST as the recovery sends them', () => {
    const st = parseStatus(Uint8Array.of(0x67, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2, 0, 1, 1, 1))
    expect(st).toMatchObject({ phase: RecoveryPhase.RECEIVING, done: 256, total: 512, mode: 1 })
    const name = new TextEncoder().encode('Test435')
    const entry = [0, 3, 0x6b, 0x16, 0x7b, 0x20, 0, 7, 0xd5, 0xa0, 0, 0, 3, 0x15, 0, 2, 0x05, name.length, ...name]
    const list = parseHistoryList(Uint8Array.of(0x69, 0, 1, 1, ...entry))
    expect(list.total).toBe(1)
    expect(list.entries[0]).toMatchObject({
      id: 3,
      firmwareSize: 513440,
      projectSize: 789,
      version: 2,
      hasProject: true,
      fromUsb: false,
      current: true,
      project: 'Test435',
    })
  })
})
