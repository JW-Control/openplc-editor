/**
 * JWPLC Edition — "online access" of a JWPLC Basic in the Configuration screen: which interface the program is
 * loaded through (USB or Ethernet / Modbus TCP) and which device on the network. The choice lives in the board's
 * Network section of `vendorScreenData` (`upload_via`, `upload_history`, `tcp_debug_ip_address`), the same keys the
 * build reads (`resolve-network-upload.ts`). Pure.
 */

import { isJwplcBasicPlatform } from './resolve-network-upload'

export type JwplcUploadInterface = 'usb' | 'network'

export interface JwplcOnlineAccessState {
  networkEnabled: boolean
  uploadVia: JwplcUploadInterface
  history: boolean
  /** Address the editor uses for the debugger and the network upload ('' = none). */
  deviceIp: string
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isValidIpv4(value: string): boolean {
  return IPV4.test(value.trim())
}

/** True for a JWPLC Basic, whatever its Package Source (published or local FQBN). */
export function isJwplcBasicBoard(
  board: { platform?: string; platformOptions?: { values: { fqbn?: string }[] }[] } | undefined,
): boolean {
  if (!board) return false
  if (isJwplcBasicPlatform(board.platform)) return true
  return (board.platformOptions ?? []).some((option) => option.values.some((v) => isJwplcBasicPlatform(v.fqbn)))
}

export function jwplcNetworkSection(vendorScreenData: Record<string, unknown> | undefined): Record<string, unknown> {
  const network = vendorScreenData?.network
  return isRecord(network) ? network : {}
}

export function readJwplcOnlineAccess(vendorScreenData: Record<string, unknown> | undefined): JwplcOnlineAccessState {
  const network = jwplcNetworkSection(vendorScreenData)
  const debugIp = typeof network.tcp_debug_ip_address === 'string' ? network.tcp_debug_ip_address.trim() : ''
  const staticIp =
    network.enable_dhcp === false && typeof network.ip_address === 'string' ? network.ip_address.trim() : ''
  return {
    networkEnabled: network.enabled === true,
    uploadVia: network.upload_via === 'network' ? 'network' : 'usb',
    history: network.upload_history !== false,
    deviceIp: debugIp || staticIp,
  }
}

/** The Network section with `changes` applied; every other key is kept as stored. */
export function patchJwplcNetwork(
  vendorScreenData: Record<string, unknown> | undefined,
  changes: Partial<{
    enabled: boolean
    upload_via: JwplcUploadInterface
    upload_history: boolean
    tcp_debug_ip_address: string
  }>,
): Record<string, unknown> {
  return { ...jwplcNetworkSection(vendorScreenData), ...changes }
}

/** Addresses whose subnet the device search also sweeps (another subnet than the PC's). */
export function jwplcDiscoveryHints(
  vendorScreenData: Record<string, unknown> | undefined,
  runtimeIpAddress: string | null | undefined,
): string[] {
  const network = jwplcNetworkSection(vendorScreenData)
  const candidates = [network.tcp_debug_ip_address, network.ip_address, runtimeIpAddress]
  const hints = candidates
    .filter((ip): ip is string => typeof ip === 'string')
    .map((ip) => ip.trim())
    .filter(isValidIpv4)
  return [...new Set(hints)]
}

/** Spanish label of the mode a discovered JWPLC reports. */
export function jwplcRunModeLabel(runMode: string | undefined): string {
  if (runMode === 'recovery') return 'Recuperación'
  if (runMode === 'program' || runMode === undefined || runMode === '') return 'Programa'
  return runMode
}
