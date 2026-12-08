import { getHintNetworks } from '../jwplc-device-discovery'

describe('getHintNetworks', () => {
  const local = [{ interfaceName: 'Wi-Fi', sourceAddress: '192.168.1.13', broadcastAddress: '192.168.1.255' }]

  it('adds the /24 of a hinted address on another subnet, with a unicast target', () => {
    expect(getHintNetworks(['192.168.0.87'], local)).toEqual([
      {
        interfaceName: 'routed',
        sourceAddress: '',
        broadcastAddress: '192.168.0.255',
        unicastTargets: ['192.168.0.87'],
      },
    ])
  })

  it('skips local subnets, duplicates and invalid or loopback addresses', () => {
    expect(getHintNetworks(['192.168.1.50', 'nope', '127.0.0.1', '0.0.0.0'], local)).toEqual([])
    const [net] = getHintNetworks(['10.0.0.5', '10.0.0.5', '10.0.0.9'], local)
    expect(net.unicastTargets).toEqual(['10.0.0.5', '10.0.0.9'])
  })
})
