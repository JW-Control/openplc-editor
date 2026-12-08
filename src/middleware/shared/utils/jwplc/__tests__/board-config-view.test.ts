import type { JwplcBoardConfig } from '../../../ports/device-port'
import { jwplcNetworkFromBoard, jwplcNetworkMatchesProject, jwplcNetworkRows } from '../board-config-view'

function board(dhcp: boolean, ip = '192.168.0.251'): JwplcBoardConfig {
  return {
    version: 1,
    network: {
      source: 'board',
      dhcp,
      ready: true,
      ipAddress: ip,
      subnet: '255.255.255.0',
      gateway: '192.168.0.1',
      dns: '192.168.0.1',
      macAddress: 'C4:D8:D5:8D:13:83',
    },
    rtu: { source: 'project', active: true, baudRate: 19200, format: '8N1', slaveId: 1 },
    pinChanged: true,
  }
}

const fixedProject = {
  network: {
    enabled: true,
    enable_dhcp: false,
    ip_address: '192.168.0.251',
    subnet: '255.255.255.0',
    gateway: '192.168.0.1',
    dns: '192.168.0.1',
    upload_via: 'network',
  },
}

describe('JWPLC board configuration view', () => {
  it('matches a project with the same fixed network', () => {
    expect(jwplcNetworkMatchesProject(board(false), fixedProject)).toBe(true)
    const rows = jwplcNetworkRows(board(false, '192.168.0.99'), fixedProject)
    expect(rows.find((r) => r.label === 'IP')).toEqual({
      label: 'IP',
      board: '192.168.0.99',
      project: '192.168.0.251',
      differs: true,
    })
    expect(jwplcNetworkMatchesProject(board(false, '192.168.0.99'), fixedProject)).toBe(false)
  })

  it('compares only the mode when either side uses DHCP', () => {
    const dhcpProject = { network: { enabled: true } }
    expect(jwplcNetworkMatchesProject(board(true), dhcpProject)).toBe(true)
    const rows = jwplcNetworkRows(board(false), dhcpProject)
    expect(rows[0]).toMatchObject({ label: 'Modo', board: 'IP fija', project: 'DHCP', differs: true })
    expect(rows.slice(1).every((r) => !r.differs && r.project === '(DHCP)')).toBe(true)
    expect(jwplcNetworkMatchesProject(board(true), fixedProject)).toBe(false)
  })

  it('brings the board network into the project, keeping the other keys', () => {
    expect(
      jwplcNetworkFromBoard(board(false, '192.168.0.77'), { network: { enabled: true, upload_via: 'network' } }),
    ).toEqual({
      enabled: true,
      upload_via: 'network',
      enable_dhcp: false,
      tcp_debug_ip_address: '192.168.0.77',
      ip_address: '192.168.0.77',
      subnet: '255.255.255.0',
      gateway: '192.168.0.1',
      dns: '192.168.0.1',
    })
    expect(jwplcNetworkFromBoard(board(true, '10.0.0.5'), fixedProject)).toEqual({
      ...fixedProject.network,
      enable_dhcp: true,
      tcp_debug_ip_address: '10.0.0.5',
    })
  })
})
