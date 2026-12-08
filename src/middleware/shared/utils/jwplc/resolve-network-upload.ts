/**
 * JWPLC Edition — does this build upload to a JWPLC Basic over the network?
 *
 * The choice lives in the board's Network screen (VPP `screens/network.json`):
 * `upload_via` = "network" with the network enabled. The target address is the
 * one the debugger dials: `tcp_debug_ip_address`, else the static `ip_address`,
 * else the device IP the caller already had. Pure; shared by the pipeline (to
 * route the upload) and the renderer (to free the connection first).
 */

export interface JwplcNetworkUploadTarget {
  ip: string
  /** Keep the upload in the board's microSD history (default on). */
  history: boolean
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ipOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const ip = value.trim()
  return IPV4.test(ip) ? ip : undefined
}

/** True for the JWPLC Basic FQBNs (published `jwplc:` and local `jwplc_local:` namespaces). */
export function isJwplcBasicPlatform(platform: unknown): boolean {
  return typeof platform === 'string' && /^jwplc(_local)?:esp32:jwplcbasic(:|$)/.test(platform)
}

/**
 * The network upload target, or `null` when this build uploads as usual (USB).
 * `error` is set when the user chose the network but no address is known.
 */
export function resolveJwplcNetworkUpload(args: {
  platform: unknown
  vendorScreenData?: Record<string, unknown>
  runtimeIpAddress?: string | null
}): (JwplcNetworkUploadTarget & { error?: undefined }) | { error: string } | null {
  if (!isJwplcBasicPlatform(args.platform)) return null
  const network = isRecord(args.vendorScreenData?.network) ? args.vendorScreenData.network : undefined
  if (!network || network.upload_via !== 'network') return null
  if (network.enabled !== true)
    return { error: 'Upload over the network needs the network enabled in the board Network settings.' }
  const ip =
    ipOf(network.tcp_debug_ip_address) ??
    (network.enable_dhcp === false ? ipOf(network.ip_address) : undefined) ??
    ipOf(args.runtimeIpAddress)
  if (!ip)
    return {
      error:
        'Upload over the network needs the JWPLC address: set "Debug IP Address" in the board Network settings (use Device Discovery).',
    }
  return { ip, history: network.upload_history !== false }
}
