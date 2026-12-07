import { hmiSettingsSchema } from '../settings'
import { resolveJwplcHmiTarget } from '../jwplc-hmi-target'

const JWPLC = { jwplcScreen: true, jwplcWeb: false, openplc: false }
const JWPLC_WITH_PANEL = { jwplcScreen: true, jwplcWeb: false, openplc: true }
const RUNTIME_V4 = { jwplcScreen: false, jwplcWeb: false, openplc: true }

describe('resolveJwplcHmiTarget', () => {
  it('defaults to the JWPLC screen on a board with the JWPLC display, otherwise to the OpenPLC HMI', () => {
    expect(resolveJwplcHmiTarget(undefined, JWPLC)).toBe('jwplc-screen')
    expect(resolveJwplcHmiTarget(undefined, RUNTIME_V4)).toBe('openplc')
  })

  it('keeps the choice when the board offers it', () => {
    expect(resolveJwplcHmiTarget('openplc', JWPLC_WITH_PANEL)).toBe('openplc')
    expect(resolveJwplcHmiTarget('jwplc-screen', JWPLC_WITH_PANEL)).toBe('jwplc-screen')
  })

  it('falls back to the default when the board does not offer the choice', () => {
    expect(resolveJwplcHmiTarget('openplc', JWPLC)).toBe('jwplc-screen')
    expect(resolveJwplcHmiTarget('jwplc-web', JWPLC)).toBe('jwplc-screen')
    expect(resolveJwplcHmiTarget('jwplc-screen', RUNTIME_V4)).toBe('openplc')
  })
})

describe('HMI settings jwplcTarget', () => {
  it('is optional and kept when valid', () => {
    expect(hmiSettingsSchema.parse({}).jwplcTarget).toBeUndefined()
    expect(hmiSettingsSchema.parse({ jwplcTarget: 'openplc' }).jwplcTarget).toBe('openplc')
    expect(hmiSettingsSchema.safeParse({ jwplcTarget: 'other' }).success).toBe(false)
  })
})
