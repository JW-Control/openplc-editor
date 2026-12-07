/**
 * JW: where a project's HMI runs, chosen in HMI Settings.
 *
 * - `jwplc-screen`: the JWPLC's own screen, designed with the JW HMI Designer (`hmi/JWPLC_HMI_Generated.h`), built
 *   into the firmware with the program.
 * - `jwplc-web`: the JWPLC's web panel (`JWPLC_Web` over Ethernet or WiFi). Not built yet: no HMI goes into the firmware.
 * - `openplc`: the OpenPLC HMI (screens in ST): local panel of a board that declares `capabilities.hmi`, or the browser
 *   client of a Runtime v4 device.
 *
 * Only the chosen HMI is built: the other two are left out of the firmware.
 */
export const JWPLC_HMI_TARGETS = ['jwplc-screen', 'jwplc-web', 'openplc'] as const
export type JwplcHmiTarget = (typeof JWPLC_HMI_TARGETS)[number]

/** Whether the board offers each target. */
export interface JwplcHmiTargetSupport {
  /** The board has the JWPLC integrated display (`capabilities.hmiDisplay`). */
  jwplcScreen: boolean
  /** The board can run the JWPLC web panel. */
  jwplcWeb: boolean
  /** The board has an OpenPLC HMI panel (`capabilities.hmi`) or is a Runtime v4 device. */
  openplc: boolean
}

/** The target a project uses: its choice when the board offers it, otherwise the board's default. */
export function resolveJwplcHmiTarget(
  chosen: JwplcHmiTarget | undefined,
  support: JwplcHmiTargetSupport,
): JwplcHmiTarget {
  const offered = (target: JwplcHmiTarget): boolean =>
    target === 'jwplc-screen' ? support.jwplcScreen : target === 'jwplc-web' ? support.jwplcWeb : support.openplc
  if (chosen !== undefined && offered(chosen)) return chosen
  return support.jwplcScreen ? 'jwplc-screen' : 'openplc'
}
