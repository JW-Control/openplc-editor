import type { OpenPLCStore } from '../../../../../store'
import { CreateEditorObjectFromTab } from '../../../../../store/slices/tabs/utils'

/**
 * JW: shows the Open HMI start screen (the one HMI Settings names, else the first screen), opening its tab if
 * needed. Returns the screen's name, or null when the project has no Open HMI screen.
 */
export function openOpenHmiStartScreen(store: OpenPLCStore): string | null {
  const { project, tabsActions, editorActions, workspaceActions } = store.getState()
  const hmi = project.data.hmi
  const screens = hmi?.screens ?? []
  const start = hmi?.settings?.startScreen?.toUpperCase()
  const screen = screens.find((s) => s.name.toUpperCase() === start) ?? screens[0]
  if (screen === undefined) return null
  const tab = { name: screen.name, path: `/hmi/${screen.name}`, elementType: { type: 'hmi-screen' as const } }
  tabsActions.updateTabs(tab)
  const model = editorActions.getEditorFromEditors(tab.name) ?? CreateEditorObjectFromTab(tab)
  editorActions.addModel(model)
  editorActions.setEditor(model)
  workspaceActions.setSelectedProjectTreeLeaf({ label: screen.name, type: 'hmi-screen' })
  return screen.name
}
