/**
 * JWPLC Edition — compares the network a JWPLC Basic is using (FC 0x70, `JwplcBoardConfig`) with the project's
 * Network section, and builds the patch that brings the board's network into the project. Pure.
 */

import type { JwplcBoardConfig } from '../../ports/device-port'
import { jwplcNetworkSection } from './online-access'

export interface JwplcConfigRow {
  label: string
  board: string
  project: string
  differs: boolean
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Rows "board in use" vs "project" for the network; addresses only when the project sets a fixed one. */
export function jwplcNetworkRows(
  config: JwplcBoardConfig,
  vendorScreenData: Record<string, unknown> | undefined,
): JwplcConfigRow[] {
  const network = jwplcNetworkSection(vendorScreenData)
  const projectDhcp = network.enable_dhcp !== false
  const rows: JwplcConfigRow[] = [
    {
      label: 'Modo',
      board: config.network.dhcp ? 'DHCP' : 'IP fija',
      project: projectDhcp ? 'DHCP' : 'IP fija',
      differs: config.network.dhcp !== projectDhcp,
    },
  ]
  const fields: [string, string, string][] = [
    ['IP', config.network.ipAddress, text(network.ip_address)],
    ['Máscara', config.network.subnet, text(network.subnet)],
    ['Puerta', config.network.gateway, text(network.gateway)],
    ['DNS', config.network.dns, text(network.dns)],
  ]
  for (const [label, board, project] of fields) {
    const shownProject = projectDhcp ? '(DHCP)' : project || '—'
    rows.push({
      label,
      board,
      project: shownProject,
      differs: !projectDhcp && !config.network.dhcp && board !== project,
    })
  }
  return rows
}

/** True when uploading this project would not change the network the board is using. */
export function jwplcNetworkMatchesProject(
  config: JwplcBoardConfig,
  vendorScreenData: Record<string, unknown> | undefined,
): boolean {
  return jwplcNetworkRows(config, vendorScreenData).every((row) => !row.differs)
}

/** The Network section with the board's network written into it (and the board's IP as the upload address). */
export function jwplcNetworkFromBoard(
  config: JwplcBoardConfig,
  vendorScreenData: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const network = jwplcNetworkSection(vendorScreenData)
  const next: Record<string, unknown> = {
    ...network,
    enable_dhcp: config.network.dhcp,
    tcp_debug_ip_address: config.network.ipAddress,
  }
  if (!config.network.dhcp) {
    next.ip_address = config.network.ipAddress
    next.subnet = config.network.subnet
    next.gateway = config.network.gateway
    next.dns = config.network.dns
  }
  return next
}

export function jwplcSourceLabel(source: 'board' | 'project'): string {
  return source === 'board' ? 'Placa (pantalla del JWPLC)' : 'Proyecto'
}
