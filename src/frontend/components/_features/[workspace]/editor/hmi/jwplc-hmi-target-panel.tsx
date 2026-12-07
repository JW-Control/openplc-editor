/**
 * JW: the card of HMI Settings where the project chooses its HMI. Only the chosen one is built (see
 * `middleware/shared/utils/hmi/jwplc-hmi-target.ts`).
 */
import { useTargetCapabilities } from '@root/frontend/hooks/use-target-capabilities'
import { tr } from '@root/frontend/locales/tr'
import { useOpenPLCStore, useOpenPLCStoreApi } from '@root/frontend/store'
import { cn } from '@root/frontend/utils/cn'
import { isOpenPLCRuntimeV4Target } from '@root/frontend/utils/device'
import {
  type JwplcHmiTarget,
  type JwplcHmiTargetSupport,
  resolveJwplcHmiTarget,
} from '@root/middleware/shared/utils/hmi/jwplc-hmi-target'

import { openHmiDesignerTab } from '../hmi-designer'

type TargetOption = {
  target: JwplcHmiTarget
  label: string
  description: string
  /** Why the option cannot be chosen, or null. */
  unavailable: string | null
}

/** Whether the board has the JWPLC integrated display (`capabilities.hmiDisplay` of its VPP). */
function hasJwplcDisplay(boardInfo: unknown): boolean {
  const value = (boardInfo as { capabilities?: { hmiDisplay?: unknown } } | undefined)?.capabilities?.hmiDisplay
  return value === true || (typeof value === 'object' && value !== null)
}

/** The board's support for each HMI target. */
export function useJwplcHmiTargetSupport(): JwplcHmiTargetSupport {
  const board = useOpenPLCStore((s) => s.deviceDefinitions.configuration.deviceBoard)
  const boardInfo = useOpenPLCStore((s) => s.deviceAvailableOptions.availableBoards.get(board))
  const panel = useTargetCapabilities().hmi ?? null
  return {
    jwplcScreen: hasJwplcDisplay(boardInfo),
    // JWPLC_Web (Ethernet or WiFi) is not built into the firmware yet.
    jwplcWeb: false,
    openplc: panel !== null || isOpenPLCRuntimeV4Target(board, boardInfo),
  }
}

export function JwplcHmiTargetPanel(props: {
  chosen: JwplcHmiTarget | undefined
  onChange: (target: JwplcHmiTarget) => void
}) {
  const store = useOpenPLCStoreApi()
  const support = useJwplcHmiTargetSupport()
  const current = resolveJwplcHmiTarget(props.chosen, support)

  const options: TargetOption[] = [
    {
      target: 'jwplc-screen',
      label: tr('JWPLC screen (HMI Designer)'),
      description: tr("Screens drawn with the JW HMI Designer, on the JWPLC's own display and keys."),
      unavailable: support.jwplcScreen ? null : tr('The selected board has no JWPLC display.'),
    },
    {
      target: 'jwplc-web',
      label: tr('Web server (JWPLC_Web)'),
      description: tr('A web panel served by the JWPLC over Ethernet or WiFi, opened in a browser.'),
      unavailable: tr('Coming soon.'),
    },
    {
      target: 'openplc',
      label: tr('OpenPLC HMI'),
      description: tr("Screens written in ST: on the board's local panel or in the browser of a Runtime v4 device."),
      unavailable: support.openplc ? null : tr('The selected board has no OpenPLC HMI panel.'),
    },
  ]

  return (
    <div
      className='flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900'
      data-testid='jwplc-hmi-target'
    >
      <div>
        <h3 className='font-caption text-sm font-semibold text-neutral-950 dark:text-white'>{tr('HMI in use')}</h3>
        <p className='text-xs text-neutral-600 dark:text-neutral-400'>
          {tr('Only the chosen HMI is built and uploaded with the program.')}
        </p>
      </div>
      <div role='radiogroup' aria-label={tr('HMI in use')} className='grid gap-2 lg:grid-cols-3'>
        {options.map((option) => {
          const selected = current === option.target
          const disabled = option.unavailable !== null
          return (
            <label
              key={option.target}
              className={cn(
                'flex cursor-pointer flex-col gap-1 rounded-md border px-3 py-2 text-xs',
                selected ? 'border-brand' : 'border-neutral-300 dark:border-neutral-700',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <span className='flex items-center gap-2'>
                <input
                  type='radio'
                  name='jwplc-hmi-target'
                  value={option.target}
                  checked={selected}
                  disabled={disabled}
                  onChange={() => props.onChange(option.target)}
                  className='accent-brand'
                />
                <span className='font-medium text-neutral-850 dark:text-neutral-200'>{option.label}</span>
              </span>
              <span className='text-neutral-600 dark:text-neutral-400'>{option.description}</span>
              {option.unavailable && <span className='text-neutral-500'>{option.unavailable}</span>}
              {option.target === 'jwplc-screen' && selected && (
                <button
                  type='button'
                  onClick={() => openHmiDesignerTab(store)}
                  className='mt-1 w-fit rounded-md border border-neutral-300 px-2 py-1 text-neutral-850 hover:border-brand dark:border-neutral-700 dark:text-neutral-200'
                >
                  {tr('Open HMI Designer')}
                </button>
              )}
            </label>
          )
        })}
      </div>
    </div>
  )
}
