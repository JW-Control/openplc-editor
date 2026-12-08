import {
  isJwplcBasicBoard,
  jwplcDiscoveryHints,
  jwplcRunModeLabel,
  patchJwplcNetwork,
  readJwplcOnlineAccess,
} from '../online-access'

describe('JWPLC online access', () => {
  it('recognizes the JWPLC Basic by its platform or a Package Source option', () => {
    expect(isJwplcBasicBoard({ platform: 'jwplc:esp32:jwplcbasic' })).toBe(true)
    expect(
      isJwplcBasicBoard({
        platform: 'other:esp32:x',
        platformOptions: [{ values: [{ fqbn: 'jwplc_local:esp32:jwplcbasic' }] }],
      }),
    ).toBe(true)
    expect(isJwplcBasicBoard({ platform: 'arduino:avr:uno' })).toBe(false)
    expect(isJwplcBasicBoard(undefined)).toBe(false)
  })

  it('reads USB by default and the debug IP, else the static IP', () => {
    expect(readJwplcOnlineAccess(undefined)).toEqual({
      networkEnabled: false,
      uploadVia: 'usb',
      history: true,
      deviceIp: '',
    })
    expect(
      readJwplcOnlineAccess({
        network: {
          enabled: true,
          upload_via: 'network',
          upload_history: false,
          enable_dhcp: false,
          ip_address: '10.0.0.5',
        },
      }),
    ).toEqual({ networkEnabled: true, uploadVia: 'network', history: false, deviceIp: '10.0.0.5' })
    expect(
      readJwplcOnlineAccess({
        network: { tcp_debug_ip_address: ' 192.168.0.87 ', enable_dhcp: false, ip_address: '1.1.1.1' },
      }).deviceIp,
    ).toBe('192.168.0.87')
  })

  it('patches the Network section keeping every other key', () => {
    const vsd = { network: { enabled: true, mac_address: 'x', dns: '8.8.8.8' } }
    expect(patchJwplcNetwork(vsd, { upload_via: 'network', tcp_debug_ip_address: '192.168.0.87' })).toEqual({
      enabled: true,
      mac_address: 'x',
      dns: '8.8.8.8',
      upload_via: 'network',
      tcp_debug_ip_address: '192.168.0.87',
    })
  })

  it('hints the known addresses once, valid ones only', () => {
    expect(
      jwplcDiscoveryHints({ network: { tcp_debug_ip_address: '192.168.0.87', ip_address: 'abc' } }, '192.168.0.87'),
    ).toEqual(['192.168.0.87'])
    expect(jwplcDiscoveryHints(undefined, null)).toEqual([])
  })

  it('labels the run mode', () => {
    expect(jwplcRunModeLabel('recovery')).toBe('Recuperación')
    expect(jwplcRunModeLabel(undefined)).toBe('Programa')
  })
})
