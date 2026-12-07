import { createTestStore } from '@root/frontend/store/testing'

import { openOpenHmiStartScreen } from '../open-hmi-tab'

describe('openOpenHmiStartScreen', () => {
  it('returns null and opens nothing when the Open HMI has no screens', () => {
    const store = createTestStore()
    expect(openOpenHmiStartScreen(store)).toBeNull()
    expect(store.getState().tabs).toHaveLength(0)
  })

  it('opens the start screen named in HMI Settings', () => {
    const store = createTestStore()
    store.getState().hmiActions.create('screen', 'Overview')
    store.getState().hmiActions.create('screen', 'Alarms')
    const settings = store.getState().project.data.hmi?.settings
    if (!settings) throw new Error('no HMI settings')
    store.getState().hmiDesignerActions.applySettings({ ...settings, startScreen: 'alarms' })

    expect(openOpenHmiStartScreen(store)).toBe('Alarms')
    expect(store.getState().editor.meta.name).toBe('Alarms')
    expect(store.getState().tabs.map((t) => t.name)).toContain('Alarms')
  })
})
