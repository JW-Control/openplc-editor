import { RefreshIcon } from '@root/frontend/assets/icons/interface/Refresh'
import { Label } from '@root/frontend/components/_atoms/label'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@root/frontend/components/_atoms/select'
import { ToggleSwitch } from '@root/frontend/components/_atoms/toggle-switch'
import { FieldHelpIcon, TooltipProvider } from '@root/frontend/components/_atoms/tooltip'
import { boardSelectors } from '@root/frontend/hooks/use-store-selectors'
import { tr } from '@root/frontend/locales/tr'
import { useOpenPLCStore, useOpenPLCStoreApi } from '@root/frontend/store'
import { evalVisible, type VisibleCondition } from '@root/frontend/utils/vpp/eval-visible'
import { resolveFieldOptions } from '@root/frontend/utils/vpp/field-options'
import { useOptionalDevice } from '@root/middleware/shared/providers/platform-context'
import { jwplcDiscoveryHints } from '@root/middleware/shared/utils/jwplc/online-access'
import { RS485_PINS_KEY, UART_PIN_MAP_FIELD_TYPE } from '@root/middleware/shared/utils/modbus-master-profile'
import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react'

import { UartPinMapField } from '../components/uart-pin-map-field'
import type { ScreenSection } from '../index'
import { useSectionStorage } from '../use-section-storage'

type FieldDef = {
  id: string
  label: string
  type: string
  default?: unknown
  min?: number
  max?: number
  step?: number
  unit?: string
  help?: string
  options?: string[] | Array<{ value: string; label: string }>
  // Dynamic option source (VPP screen schema): a dotted path resolved against
  // per-board context, e.g. "board.serialPorts". Wins over `options` when it
  // resolves to a non-empty array; otherwise `options` is the fallback.
  optionsRef?: string
  // Honored by text-like inputs (text, password, ip-address, mac-address).
  // Mirrors the VPP screen schema's optional field props — empty strings
  // are skipped so HTML5 placeholder/maxLength/pattern stay unset when
  // the screen author didn't supply them.
  placeholder?: string
  fallbackLabel?: string
  maxLength?: number
  validation?: string
  // Optional storage-key override. Field DOM / schema id is kebab-case
  // (`client-name`); the persistence payload may need a different key
  // (`clientName`). Writers use `persistAs ?? id`; the local values map
  // the visible-condition DSL reads from stays keyed by `id`, so
  // `fields.<id>` references survive the mapping.
  persistAs?: string
  // Optional conditional-visibility clause (VPP screen schema). Fields
  // without it always render; see `evalVisible`.
  visible?: VisibleCondition
}

/** Key a field persists under in its section's state: `rs485_en_pins` for a `uart-pin-map` field, else `persistAs ?? id`. */
function storageKeyFor(field: FieldDef): string {
  if (field.type === UART_PIN_MAP_FIELD_TYPE) return RS485_PINS_KEY
  return field.persistAs && field.persistAs.length > 0 ? field.persistAs : field.id
}

// Shared input styling for every <input> branch (text, number, password,
// ip-address, mac-address). Keeping it in one place avoids style drift
// when new field types land. `disabled:` classes mirror the ToggleSwitch
// and Checkbox atoms so a section-level gate dims the whole form evenly.
const TEXT_INPUT_CLASS =
  'flex h-[30px] w-48 items-center rounded-md border border-neutral-100 bg-white px-2 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none focus:border-brand-medium-dark disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300'

/**
 * The field types this layout knows how to render. A vendor package is
 * untrusted input, so dispatch is an allowlist: a field whose type is not here
 * renders NOTHING and never enters the value map, so it cannot be persisted
 * into `vendorScreenData` or reach the generated plugin config. The previous
 * behaviour — falling back to a text input — meant an unrecognised type still
 * produced a value the device would be configured with.
 */
// JWPLC Edition: 'communication-port' and 'jwplc-device-discovery' have their own renderers below.
const SUPPORTED_FIELD_TYPES = new Set([
  'boolean',
  'number',
  'select',
  'password',
  'ip-address',
  'mac-address',
  'text',
  'communication-port',
  'jwplc-device-discovery',
  UART_PIN_MAP_FIELD_TYPE,
])

// Anchor-less HTML5 patterns for the formatted text types. The schema's
// per-field `validation` (when present) is more specific and wins via the
// runtime override below, but these defaults give a sensible UX hint when
// the screen author didn't ship a regex.
const IPV4_PATTERN = '^(\\d{1,3}\\.){3}\\d{1,3}$'
const MAC_PATTERN = '^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$'
const COMMUNICATION_PORT_FALLBACK_VALUE = '__use_communication_port__'

type FormLayoutProps = {
  section: ScreenSection
  // Passed by the section-renderer when the section's `enabledWhen` evaluates
  // to false. The form still renders — values stay visible — but every input
  // is inert, so the user sees what the data would be while knowing it cannot
  // change until the gate opens.
  disabled?: boolean
}

function FormLayout({ section, disabled = false }: FormLayoutProps) {
  const declared = (section.fields ?? []) as FieldDef[]
  const fields = declared.filter((field) => typeof field?.id === 'string' && SUPPORTED_FIELD_TYPES.has(field.type))

  const device = useOptionalDevice()
  const availableCommunicationPorts = boardSelectors.useAvailableCommunicationPorts()
  const setAvailableOptions = boardSelectors.useSetAvailableOptions()
  const portsReqIdRef = useRef<number>(0)
  const [isRefreshingPorts, setIsRefreshingPorts] = useState(false)

  const [isDiscoveringJwplc, setIsDiscoveringJwplc] = useState(false)
  const [jwplcDiscoveryResults, setJwplcDiscoveryResults] = useState<
    Array<{
      ipAddress: string
      port: number
      label: string
      interfaceName: string
      sourceAddress: string
      discoveryType: 'jwplc-native' | 'modbus-tcp'
      isJwplc: boolean
      vendor?: string
      model?: string
      macAddress?: string
      networkMode?: string
    }>
  >([])
  const [jwplcDiscoveryError, setJwplcDiscoveryError] = useState<string | null>(null)
  const [hasJwplcDiscoverySearched, setHasJwplcDiscoverySearched] = useState(false)

  // Routes to the right project slice (vendorScreenData or vppExtensions) and
  // handles the read-modify-write merge; see `use-section-storage.ts`.
  const storage = useSectionStorage(section)
  const storeApi = useOpenPLCStoreApi()
  // Board context for dynamic `optionsRef` resolution (e.g. the Modbus RTU
  // serial-port picker reading `board.serialPorts`).
  const deviceBoard = useOpenPLCStore((s) => s.deviceDefinitions.configuration.deviceBoard)
  const currentBoardInfo = useOpenPLCStore((s) => s.deviceAvailableOptions.availableBoards.get(deviceBoard))

  // The local values map is keyed by `field.id` so visible-condition
  // references stay stable regardless of how the field persists on disk.
  // Reads route through `persistAs ?? id`.
  const values: Record<string, string | number | boolean> = {}
  for (const field of fields) {
    if (field.type === UART_PIN_MAP_FIELD_TYPE) continue
    const storageKey = storageKeyFor(field)
    const stored = storage.values[storageKey] as string | number | boolean | undefined
    values[field.id] = stored ?? (field.default as string | number | boolean) ?? ''
  }

  const updateField = (id: string, value: string | number | boolean | Record<string, string>) => {
    if (storage.readonly || disabled) return
    const field = fields.find((f) => f.id === id)
    if (!field) return
    // A `default` the user can see has to be a `default` the build gets.
    // Above, defaults fill `values` for rendering, but only what someone
    // actually typed was ever stored -- so a project that switched the
    // network on without opening the Interface dropdown compiled with no
    // carrier at all, and a Pico showing "17" for its chip select compiled
    // against the library's pin 10. Seed every default that is visible after
    // this edit and has nothing stored yet. Scoped to an edit the user is
    // already making in this section, so nothing is written behind their
    // back, and evaluated against the post-edit values so flipping a
    // section's switch on seeds the fields it reveals.
    const next = typeof value === 'object' ? values : { ...values, [id]: value }
    const patch: Record<string, string | number | boolean | Record<string, string>> = { [storageKeyFor(field)]: value }
    for (const other of fields) {
      if (other.id === id || other.default === undefined || other.type === UART_PIN_MAP_FIELD_TYPE) continue
      const otherKey = storageKeyFor(other)
      if (storage.values[otherKey] !== undefined) continue
      if (!evalVisible(other.visible, next)) continue
      patch[otherKey] = other.default as string | number | boolean
    }
    storage.setPayload(patch)
  }

  // Persist visible defaults when the screen is SHOWN, not only when the user
  // edits it. `updateField` seeds defaults on an edit, but a user who opens a
  // screen, agrees with every default and changes nothing left those defaults
  // unstored — so the build fell back to the library value (a Pico showing
  // "17" for chip select compiled against pin 10). Per-board storage already
  // keeps each target's data in its own bucket, so this writes into the active
  // board's bucket only. Runs on mount and whenever the section or board
  // changes; writes nothing when there is nothing new to seed, so it does not
  // dirty a project just by being viewed once everything is already stored.
  useEffect(() => {
    if (storage.readonly) return
    const patch: Record<string, string | number | boolean> = {}
    for (const field of fields) {
      if (field.default === undefined || field.type === UART_PIN_MAP_FIELD_TYPE) continue
      const storageKey = storageKeyFor(field)
      if (storage.values[storageKey] !== undefined) continue
      if (!evalVisible(field.visible, values)) continue
      patch[storageKey] = field.default as string | number | boolean
    }
    if (Object.keys(patch).length > 0) {
      storage.setPayload(patch)
    }
    // `values`/storage are derived every render; depending on them directly
    // would loop. The board key stands in for "the active bucket changed".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceBoard, storage.readonly])

  const updateFields = (updates: Record<string, string | number | boolean>) => {
    if (storage.readonly || disabled) return
    storage.setPayload(updates)
  }

  const refreshCommunicationPorts = useCallback(
    async (e?: MouseEvent<HTMLButtonElement>) => {
      e?.preventDefault()
      if (isRefreshingPorts) return

      try {
        setIsRefreshingPorts(true)

        portsReqIdRef.current += 1
        const currentReqId = portsReqIdRef.current

        if (!device) return
        const ports = await device.refreshCommunicationPorts()

        if (currentReqId === portsReqIdRef.current) {
          setAvailableOptions({ availableCommunicationPorts: ports })
        }
      } catch (error: unknown) {
        console.error(error)
      } finally {
        setIsRefreshingPorts(false)
      }
    },
    [device, setAvailableOptions, isRefreshingPorts],
  )

  const discoverJwplcDevices = useCallback(
    async (e?: MouseEvent<HTMLButtonElement>) => {
      e?.preventDefault()
      if (isDiscoveringJwplc) return

      try {
        setIsDiscoveringJwplc(true)
        setJwplcDiscoveryError(null)
        setJwplcDiscoveryResults([])
        setHasJwplcDiscoverySearched(true)

        if (!device) return
        const configuration = storeApi.getState().deviceDefinitions.configuration
        const result = await device.discoverJwplcDevices({
          hintIps: jwplcDiscoveryHints(configuration.vendorScreenData, configuration.runtimeIpAddress),
        })

        if (!result.success) {
          setJwplcDiscoveryError(result.error ?? 'No se pudo buscar dispositivos JWPLC.')
          return
        }

        setJwplcDiscoveryResults(result.devices ?? [])
      } catch (error: unknown) {
        console.error(error)
        setJwplcDiscoveryError(error instanceof Error ? error.message : 'Error buscando dispositivos JWPLC.')
      } finally {
        setIsDiscoveringJwplc(false)
      }
    },
    [device, isDiscoveringJwplc, storeApi],
  )

  return (
    <TooltipProvider>
      <div className='flex flex-col gap-3'>
        {fields.map((field) => {
          // Honor the field's conditional-visibility clause. Fields with
          // no `visible` clause always render.
          if (!evalVisible(field.visible, values)) return null
          // DOM id must be unique across the whole screen — sections can
          // reuse a field id (e.g. both modbus_rtu and modbus_tcp own an
          // `enabled` field). Scope by section.id so a label's `htmlFor`
          // can't target a same-named control in another section.
          const fieldDomId = `vendor-field-${section.id}-${field.id}`
          if (field.type === UART_PIN_MAP_FIELD_TYPE) {
            return (
              <UartPinMapField
                key={field.id}
                sectionId={section.id}
                field={field}
                storedValues={storage.values}
                storageKey={storageKeyFor(field)}
                disabled={disabled}
                inputClassName={TEXT_INPUT_CLASS}
                onCommit={(pins) => updateField(field.id, pins)}
              />
            )
          }
          return (
            <div key={field.id} className='flex items-center gap-4'>
              {field.type === 'boolean' ? (
                <>
                  <Label
                    htmlFor={fieldDomId}
                    className='min-w-32 shrink-0 whitespace-nowrap text-xs text-neutral-950 dark:text-white'
                  >
                    {field.label}
                  </Label>
                  <ToggleSwitch
                    id={fieldDomId}
                    checked={values[field.id] === true}
                    onCheckedChange={(checked) => updateField(field.id, checked)}
                    disabled={disabled}
                    aria-label={field.label}
                  />
                  {field.help && <FieldHelpIcon text={field.help} />}
                </>
              ) : (
                <>
                  <Label
                    htmlFor={fieldDomId}
                    className='min-w-32 shrink-0 whitespace-nowrap text-xs text-neutral-950 dark:text-white'
                  >
                    {field.label}
                  </Label>
                  {field.type === 'number' ? (
                    <div className='flex items-center gap-1'>
                      <input
                        id={fieldDomId}
                        type='number'
                        value={String(values[field.id] ?? '')}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        onChange={(e) => updateField(field.id, Number(e.target.value))}
                        disabled={disabled}
                        className='flex h-[30px] w-24 items-center rounded-md border border-neutral-100 bg-white px-2 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none focus:border-brand-medium-dark disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300'
                      />
                      {field.unit && (
                        <span className='text-xs text-neutral-500 dark:text-neutral-400'>{field.unit}</span>
                      )}
                    </div>
                  ) : field.type === 'jwplc-device-discovery' ? (
                    <div className='flex max-w-[520px] flex-col gap-2'>
                      <div className='flex items-center gap-2'>
                        <button
                          type='button'
                          onClick={discoverJwplcDevices}
                          disabled={disabled || isDiscoveringJwplc}
                          className='inline-flex h-[30px] items-center justify-center rounded-md border border-neutral-100 bg-white px-3 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900'
                        >
                          {isDiscoveringJwplc ? 'Buscando dispositivos...' : 'Buscar JWPLC en la red'}
                        </button>

                        {jwplcDiscoveryResults.length > 0 && (
                          <span className='text-xs text-neutral-500 dark:text-neutral-400'>
                            {jwplcDiscoveryResults.length === 1
                              ? '1 dispositivo encontrado'
                              : jwplcDiscoveryResults.length + ' dispositivos encontrados'}
                          </span>
                        )}
                      </div>

                      {jwplcDiscoveryError && <span className='text-xs text-red-500'>{jwplcDiscoveryError}</span>}

                      {jwplcDiscoveryResults.length > 0 && (
                        <div className='flex flex-col gap-1'>
                          {jwplcDiscoveryResults.map((foundDevice) => {
                            const isDhcpEnabled = values.enable_dhcp === true
                            const title = foundDevice.isJwplc
                              ? foundDevice.model || 'JWPLC Basic confirmado'
                              : 'Equipo Modbus TCP detectado'
                            const badgeText = foundDevice.isJwplc ? 'JWPLC confirmado' : 'Solo puerto 502'
                            const modeLabel =
                              foundDevice.networkMode === 'STATIC'
                                ? 'IP estatica'
                                : foundDevice.networkMode === 'DHCP'
                                  ? 'DHCP'
                                  : foundDevice.networkMode

                            const networkInfo = [
                              foundDevice.discoveryType === 'jwplc-native' ? 'Discovery nativo' : 'Fallback TCP 502',
                              foundDevice.macAddress ? 'MAC ' + foundDevice.macAddress : null,
                              modeLabel,
                              foundDevice.interfaceName,
                            ]
                              .filter(Boolean)
                              .join(' | ')

                            return (
                              <div
                                key={foundDevice.ipAddress + ':' + foundDevice.port}
                                className='flex items-center gap-2 rounded-md border border-neutral-100 px-2 py-2 dark:border-neutral-850'
                              >
                                <div className='min-w-0 flex-1'>
                                  <div className='flex items-center gap-2'>
                                    <span className='truncate text-xs font-medium text-neutral-800 dark:text-neutral-200'>
                                      {title}
                                    </span>
                                    <span
                                      className={
                                        foundDevice.isJwplc
                                          ? 'rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700 dark:bg-green-900/30 dark:text-green-300'
                                          : 'rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                      }
                                    >
                                      {badgeText}
                                    </span>
                                  </div>

                                  <div className='mt-0.5 text-xs text-neutral-600 dark:text-neutral-400'>
                                    {foundDevice.ipAddress}:{foundDevice.port}
                                  </div>

                                  {networkInfo && (
                                    <div className='mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-500'>
                                      {networkInfo}
                                    </div>
                                  )}
                                </div>

                                <button
                                  type='button'
                                  onClick={() => {
                                    if (isDhcpEnabled) {
                                      updateFields({ tcp_debug_ip_address: foundDevice.ipAddress })
                                      return
                                    }

                                    updateFields({
                                      tcp_debug_ip_address: foundDevice.ipAddress,
                                      ip_address: foundDevice.ipAddress,
                                    })
                                  }}
                                  className='inline-flex h-[26px] shrink-0 items-center justify-center rounded-md bg-brand px-2 font-caption text-xs font-medium text-white hover:opacity-90'
                                >
                                  {tr('Usar para Debug')}
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      )}

                      {!isDiscoveringJwplc &&
                        hasJwplcDiscoverySearched &&
                        jwplcDiscoveryResults.length === 0 &&
                        !jwplcDiscoveryError && (
                          <span className='text-xs text-amber-500'>
                            {tr(
                              'No se encontraron dispositivos. Verifica que el JWPLC est? encendido, conectado a la red y con Modbus TCP activo.',
                            )}
                          </span>
                        )}

                      {!isDiscoveringJwplc && !hasJwplcDiscoverySearched && !jwplcDiscoveryError && (
                        <span className='text-xs text-neutral-400 dark:text-neutral-500'>
                          {tr(
                            'Busca JWPLC Basic por discovery nativo. Si no responde, se usa respaldo por Modbus TCP puerto 502.',
                          )}
                        </span>
                      )}

                      {values.enable_dhcp === true && !String(values.tcp_debug_ip_address ?? '').trim() && (
                        <span className='text-[11px] text-neutral-400 dark:text-neutral-500'>
                          {tr('Con DHCP activo, usa Discovery o escribe la IP asignada en Debug IP Address.')}
                        </span>
                      )}
                    </div>
                  ) : field.type === 'communication-port' ? (
                    <div className='flex items-center gap-1'>
                      <Select
                        value={
                          String(values[field.id] ?? '').trim()
                            ? String(values[field.id])
                            : COMMUNICATION_PORT_FALLBACK_VALUE
                        }
                        onValueChange={(v) => updateField(field.id, v === COMMUNICATION_PORT_FALLBACK_VALUE ? '' : v)}
                        disabled={disabled}
                      >
                        <SelectTrigger
                          aria-label={field.label}
                          placeholder={field.placeholder ?? 'Select communication port'}
                          withIndicator
                          className='flex h-[30px] w-48 items-center justify-between gap-1 rounded-md border border-neutral-100 bg-white px-2 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none data-[state=open]:border-brand-medium-dark dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300'
                        />
                        <SelectContent
                          className='h-fit max-h-[200px] w-[--radix-select-trigger-width] overflow-y-auto rounded-lg border border-neutral-100 bg-white outline-none drop-shadow-lg dark:border-brand-medium-dark dark:bg-neutral-950'
                          sideOffset={5}
                          position='popper'
                          align='center'
                          side='bottom'
                        >
                          <SelectItem
                            value={COMMUNICATION_PORT_FALLBACK_VALUE}
                            className='flex w-full cursor-pointer items-center px-2 py-[6px] outline-none hover:bg-neutral-200 dark:hover:bg-neutral-850'
                          >
                            <span className='font-caption text-cp-sm font-medium text-neutral-850 dark:text-neutral-300'>
                              {field.fallbackLabel ?? 'Use Communication Port'}
                            </span>
                          </SelectItem>

                          {availableCommunicationPorts.map((port) => {
                            const portAddress = String(port.address ?? '').trim()
                            const portName = String(port.boardName ?? port.manufacturer ?? '').trim()
                            if (!portAddress) return null

                            const displayName =
                              portName && portName !== portAddress ? `${portAddress} (${portName})` : portAddress

                            return (
                              <SelectItem
                                key={portAddress}
                                value={portAddress}
                                className='flex w-full cursor-pointer items-center px-2 py-[6px] outline-none hover:bg-neutral-200 dark:hover:bg-neutral-850'
                              >
                                <span className='font-caption text-cp-sm font-medium text-neutral-850 dark:text-neutral-300'>
                                  {displayName}
                                </span>
                              </SelectItem>
                            )
                          })}
                        </SelectContent>
                      </Select>

                      <button
                        type='button'
                        onClick={refreshCommunicationPorts}
                        disabled={disabled || isRefreshingPorts}
                        aria-label='Refresh debug ports'
                        className='inline-flex h-[30px] w-[30px] items-center justify-center rounded-md text-neutral-400 hover:text-neutral-600 disabled:cursor-not-allowed disabled:opacity-50 dark:text-neutral-500 dark:hover:text-neutral-300'
                      >
                        <RefreshIcon size='sm' className={isRefreshingPorts ? 'spin-refresh' : ''} />
                      </button>
                    </div>
                  ) : field.type === 'select' ? (
                    <Select
                      value={String(values[field.id] ?? '')}
                      onValueChange={(v) => updateField(field.id, v)}
                      disabled={disabled}
                    >
                      <SelectTrigger
                        id={fieldDomId}
                        aria-label={field.label}
                        placeholder={tr('Select...')}
                        withIndicator
                        className='flex h-[30px] w-48 items-center justify-between gap-1 rounded-md border border-neutral-100 bg-white px-2 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none data-[disabled]:cursor-not-allowed data-[state=open]:border-brand-medium-dark data-[disabled]:opacity-50 dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300'
                      />
                      <SelectContent
                        className='h-fit max-h-[200px] w-[--radix-select-trigger-width] overflow-y-auto rounded-lg border border-neutral-100 bg-white outline-none drop-shadow-lg dark:border-brand-medium-dark dark:bg-neutral-950'
                        sideOffset={5}
                        position='popper'
                        align='center'
                        side='bottom'
                      >
                        {resolveFieldOptions(field, { board: currentBoardInfo }).map((opt) => {
                          const value = typeof opt === 'string' ? opt : opt.value
                          const label = typeof opt === 'string' ? opt : opt.label
                          return (
                            <SelectItem
                              key={value}
                              value={value}
                              className='flex w-full cursor-pointer items-center px-2 py-[6px] outline-none hover:bg-neutral-200 dark:hover:bg-neutral-850'
                            >
                              <span className='font-caption text-cp-sm font-medium text-neutral-850 dark:text-neutral-300'>
                                {label}
                              </span>
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  ) : field.type === 'password' ? (
                    <input
                      id={fieldDomId}
                      type='password'
                      value={String(values[field.id] ?? '')}
                      onChange={(e) => updateField(field.id, e.target.value)}
                      placeholder={field.placeholder}
                      maxLength={field.maxLength}
                      pattern={field.validation}
                      autoComplete='new-password'
                      disabled={disabled}
                      className={TEXT_INPUT_CLASS}
                    />
                  ) : field.type === 'ip-address' ? (
                    <input
                      id={fieldDomId}
                      type='text'
                      inputMode='decimal'
                      value={String(values[field.id] ?? '')}
                      onChange={(e) => updateField(field.id, e.target.value)}
                      placeholder={field.placeholder ?? '0.0.0.0'}
                      maxLength={field.maxLength ?? 15}
                      pattern={field.validation ?? IPV4_PATTERN}
                      disabled={disabled}
                      className={TEXT_INPUT_CLASS}
                    />
                  ) : field.type === 'mac-address' ? (
                    <input
                      id={fieldDomId}
                      type='text'
                      value={String(values[field.id] ?? '')}
                      onChange={(e) => updateField(field.id, e.target.value)}
                      placeholder={field.placeholder ?? 'AA:BB:CC:DD:EE:FF'}
                      maxLength={field.maxLength ?? 17}
                      pattern={field.validation ?? MAC_PATTERN}
                      disabled={disabled}
                      className={TEXT_INPUT_CLASS}
                    />
                  ) : (
                    // `text` — the only remaining allowlisted type.
                    <input
                      id={fieldDomId}
                      type='text'
                      value={String(values[field.id] ?? '')}
                      onChange={(e) => updateField(field.id, e.target.value)}
                      placeholder={field.placeholder}
                      maxLength={field.maxLength}
                      pattern={field.validation}
                      disabled={disabled}
                      className={TEXT_INPUT_CLASS}
                    />
                  )}
                  {field.help && <FieldHelpIcon text={field.help} />}
                </>
              )}
            </div>
          )
        })}
      </div>
    </TooltipProvider>
  )
}

export { FormLayout }
