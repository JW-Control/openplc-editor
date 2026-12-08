import type { RecoveryTransport } from '../network-upload'
import {
  buildCfgRead,
  buildCfgUseProject,
  CFG_STATUS,
  FC_CFG_READ,
  FC_CFG_USE_PROJECT,
  parseCfgRead,
  parseCfgUseProject,
  readJwplcBoardConfig,
  applyJwplcProjectConfig,
} from '../board-config'

/** The reply the VPP HAL builds for CFG_READ (same byte layout as jwplcCfgRead()). */
function cfgReply(flags: number): Uint8Array {
  const r = new Uint8Array(32)
  r[0] = FC_CFG_READ
  r[1] = CFG_STATUS.OK
  r[2] = 1
  r[3] = flags
  r.set([192, 168, 0, 251], 4)
  r.set([255, 255, 255, 0], 8)
  r.set([192, 168, 0, 1], 12)
  r.set([8, 8, 8, 8], 16)
  r.set([0, 0, 0x4b, 0x00], 20) // 19200
  r[24] = 1 // 8E1
  r[25] = 7
  r.set([0xc4, 0xd8, 0xd5, 0x8d, 0x13, 0x83], 26)
  return r
}

function transport(reply: Uint8Array | Error, sent: Uint8Array[] = []): RecoveryTransport {
  return {
    request(pdu: Uint8Array) {
      sent.push(pdu)
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)
    },
    close() {},
  }
}

describe('JWPLC board configuration (FC 0x70 / 0x71)', () => {
  it('parses what the board is using and where it comes from', () => {
    expect(buildCfgRead()).toEqual(Uint8Array.of(0x70))
    const c = parseCfgRead(cfgReply(0x01 | 0x04 | 0x10 | 0x20))
    expect(c.network).toEqual({
      source: 'board',
      dhcp: false,
      ready: true,
      ipAddress: '192.168.0.251',
      subnet: '255.255.255.0',
      gateway: '192.168.0.1',
      dns: '8.8.8.8',
      macAddress: 'C4:D8:D5:8D:13:83',
    })
    expect(c.rtu).toEqual({ source: 'project', active: true, baudRate: 19200, format: '8E1', slaveId: 7 })
    expect(c.pinChanged).toBe(true)
    const d = parseCfgRead(cfgReply(0x02 | 0x08))
    expect(d.network.source).toBe('project')
    expect(d.network.dhcp).toBe(true)
    expect(d.network.ready).toBe(false)
    expect(d.rtu.source).toBe('board')
    expect(d.rtu.active).toBe(false)
    expect(d.pinChanged).toBe(false)
  })

  it('refuses short, foreign and failed replies', () => {
    expect(() => parseCfgRead(cfgReply(0).subarray(0, 20))).toThrow()
    const other = cfgReply(0)
    other[0] = 0x67
    expect(() => parseCfgRead(other)).toThrow()
    const failed = cfgReply(0)
    failed[1] = CFG_STATUS.ERROR
    expect(() => parseCfgRead(failed)).toThrow(/estado 8/)
  })

  it('builds USE_PROJECT with the target and the PIN digits', () => {
    expect(buildCfgUseProject('network', '')).toEqual(Uint8Array.of(0x71, 1, 0))
    expect(buildCfgUseProject('rtu', '0001')).toEqual(Uint8Array.of(0x71, 2, 4, 0x30, 0x30, 0x30, 0x31))
    expect(buildCfgUseProject('all', ' 123456 ')).toEqual(Uint8Array.of(0x71, 3, 6, 49, 50, 51, 52, 53, 54))
    expect(() => buildCfgUseProject('rtu', '12a4')).toThrow()
    expect(() => buildCfgUseProject('rtu', '1234567')).toThrow()
  })

  it('maps the USE_PROJECT status', () => {
    expect(parseCfgUseProject(Uint8Array.of(FC_CFG_USE_PROJECT, 0, 0, 0))).toEqual({ success: true })
    expect(parseCfgUseProject(Uint8Array.of(FC_CFG_USE_PROJECT, 14, 0, 0))).toMatchObject({
      success: false,
      needPin: true,
    })
    expect(parseCfgUseProject(Uint8Array.of(FC_CFG_USE_PROJECT, 15, 0, 60)).error).toMatch(/60 s/)
    expect(parseCfgUseProject(Uint8Array.of(FC_CFG_USE_PROJECT, 5, 0, 0)).success).toBe(false)
    expect(parseCfgUseProject(Uint8Array.of(FC_CFG_USE_PROJECT, 8, 0, 0)).error).toMatch(/estado 8/)
    expect(() => parseCfgUseProject(Uint8Array.of(0x70, 0))).toThrow()
  })

  it('reads and writes over a transport without throwing', async () => {
    const sent: Uint8Array[] = []
    const ok = await readJwplcBoardConfig(transport(cfgReply(0x21), sent))
    expect(ok.success).toBe(true)
    expect(ok.config?.network.ipAddress).toBe('192.168.0.251')
    expect(sent[0]).toEqual(Uint8Array.of(0x70))

    const old = await readJwplcBoardConfig(transport(Uint8Array.of(0xf0, 0x01)))
    expect(old).toMatchObject({ success: false })
    expect(old.error).toMatch(/súbelo de nuevo/)

    const down = await readJwplcBoardConfig(transport(new Error('ETIMEDOUT')))
    expect(down).toEqual({ success: false, error: 'ETIMEDOUT' })

    const use = await applyJwplcProjectConfig(transport(Uint8Array.of(0x71, 0, 0, 0), sent), 'rtu', '0001')
    expect(use).toEqual({ success: true })
    expect(sent[1]).toEqual(Uint8Array.of(0x71, 2, 4, 48, 48, 48, 49))
    expect(await applyJwplcProjectConfig(transport(Uint8Array.of(0x71, 0, 0, 0)), 'rtu', 'abc')).toMatchObject({
      success: false,
    })
  })
})
