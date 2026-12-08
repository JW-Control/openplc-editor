import { isJwplcBasicPlatform, resolveJwplcNetworkUpload } from '../resolve-network-upload'

const FQBN = 'jwplc:esp32:jwplcbasic'

describe('resolveJwplcNetworkUpload', () => {
  it('recognizes the published and local JWPLC Basic FQBNs only', () => {
    expect(isJwplcBasicPlatform(FQBN)).toBe(true)
    expect(isJwplcBasicPlatform('jwplc_local:esp32:jwplcbasic:PartitionScheme=x')).toBe(true)
    expect(isJwplcBasicPlatform('esp32:esp32:esp32')).toBe(false)
    expect(isJwplcBasicPlatform('jwplc:esp32:jwplcbasicplus')).toBe(false)
    expect(isJwplcBasicPlatform(undefined)).toBe(false)
  })

  it('keeps the USB upload unless the Network screen asks for the network', () => {
    expect(resolveJwplcNetworkUpload({ platform: FQBN })).toBeNull()
    expect(resolveJwplcNetworkUpload({ platform: FQBN, vendorScreenData: { network: { enabled: true } } })).toBeNull()
    expect(
      resolveJwplcNetworkUpload({
        platform: 'arduino:avr:uno',
        vendorScreenData: { network: { enabled: true, upload_via: 'network', tcp_debug_ip_address: '10.0.0.2' } },
      }),
    ).toBeNull()
  })

  it('refuses when the network is disabled or no address is known', () => {
    expect(
      resolveJwplcNetworkUpload({ platform: FQBN, vendorScreenData: { network: { upload_via: 'network' } } }),
    ).toMatchObject({ error: expect.stringMatching(/network enabled/) })
    expect(
      resolveJwplcNetworkUpload({
        platform: FQBN,
        vendorScreenData: {
          network: { enabled: true, upload_via: 'network', enable_dhcp: true, ip_address: '1.2.3.4' },
        },
      }),
    ).toMatchObject({ error: expect.stringMatching(/Debug IP Address/) })
  })

  it('picks the debug IP, then the static IP, then the device IP', () => {
    const network = { enabled: true, upload_via: 'network', enable_dhcp: false, ip_address: '192.168.0.50' }
    expect(
      resolveJwplcNetworkUpload({
        platform: FQBN,
        vendorScreenData: { network: { ...network, tcp_debug_ip_address: ' 192.168.0.87 ' } },
      }),
    ).toEqual({ ip: '192.168.0.87', history: true })
    expect(resolveJwplcNetworkUpload({ platform: FQBN, vendorScreenData: { network } })).toEqual({
      ip: '192.168.0.50',
      history: true,
    })
    expect(
      resolveJwplcNetworkUpload({
        platform: FQBN,
        vendorScreenData: { network: { ...network, enable_dhcp: true, upload_history: false } },
        runtimeIpAddress: '192.168.0.9',
      }),
    ).toEqual({ ip: '192.168.0.9', history: false })
  })
})
