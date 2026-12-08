import type { JwplcDiscoveredDevice } from '@root/middleware/shared/ports/device-port'
import { useDevice } from '@root/middleware/shared/providers/platform-context'
import {
  isValidIpv4,
  jwplcDiscoveryHints,
  jwplcRunModeLabel,
  type JwplcUploadInterface,
  patchJwplcNetwork,
  readJwplcOnlineAccess,
} from '@root/middleware/shared/utils/jwplc/online-access'
import { useCallback, useState } from 'react'

import { useOpenPLCStore, useOpenPLCStoreApi } from '../../../../../../../store'
import { cn } from '../../../../../../../utils/cn'
import { Label } from '../../../../../../_atoms/label'
import { JwplcBoardConfigPanel } from './jwplc-board-config'

const NETWORK_SECTION = 'network'

const buttonClass =
  'inline-flex h-[30px] items-center justify-center rounded-md border px-3 py-1 font-caption text-cp-sm font-medium outline-none disabled:cursor-not-allowed disabled:opacity-50'
const idleClass =
  'border-neutral-100 bg-white text-neutral-850 hover:bg-neutral-50 dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900'
const activeClass = 'border-brand-medium-dark bg-brand-medium-dark text-white'

/**
 * JWPLC Basic: choose how the program is loaded (USB or Ethernet / Modbus TCP) and, for Ethernet, which JWPLC on
 * the network, like a PLC IDE's online access. Writes the board's Network section (`upload_via`,
 * `upload_history`, `tcp_debug_ip_address`), which the build and the debugger read.
 */
export function JwplcOnlineAccess() {
  const storeApi = useOpenPLCStoreApi()
  const device = useDevice()
  const vendorScreenData = useOpenPLCStore((s) => s.deviceDefinitions.configuration.vendorScreenData)
  const runtimeIpAddress = useOpenPLCStore((s) => s.deviceDefinitions.configuration.runtimeIpAddress)
  const access = readJwplcOnlineAccess(vendorScreenData)

  const [ipDraft, setIpDraft] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [results, setResults] = useState<JwplcDiscoveredDevice[]>([])
  const [searchError, setSearchError] = useState<string | null>(null)

  const write = useCallback(
    (changes: Parameters<typeof patchJwplcNetwork>[1]) => {
      const state = storeApi.getState()
      state.deviceActions.setVendorScreenData(
        NETWORK_SECTION,
        patchJwplcNetwork(state.deviceDefinitions.configuration.vendorScreenData, changes),
      )
    },
    [storeApi],
  )

  const setInterface = (value: JwplcUploadInterface) => write({ upload_via: value })

  const search = async () => {
    if (searching || !device) return
    setSearching(true)
    setSearched(true)
    setSearchError(null)
    setResults([])
    try {
      const state = storeApi.getState().deviceDefinitions.configuration
      const result = await device.discoverJwplcDevices({
        hintIps: jwplcDiscoveryHints(state.vendorScreenData, state.runtimeIpAddress),
      })
      if (!result.success) setSearchError(result.error ?? 'No se pudo buscar dispositivos JWPLC.')
      else setResults(result.devices ?? [])
    } catch (error: unknown) {
      setSearchError(error instanceof Error ? error.message : 'Error buscando dispositivos JWPLC.')
    } finally {
      setSearching(false)
    }
  }

  const commitIp = () => {
    if (ipDraft === null) return
    const ip = ipDraft.trim()
    if (ip === '' || isValidIpv4(ip)) write({ tcp_debug_ip_address: ip })
    setIpDraft(null)
  }

  const ipValue = ipDraft ?? access.deviceIp
  const ipInvalid = ipDraft !== null && ipDraft.trim() !== '' && !isValidIpv4(ipDraft)
  const jwplcResults = results.filter((d) => d.isJwplc)
  const otherResults = results.filter((d) => !d.isJwplc)

  return (
    <div id='jwplc-online-access' className='flex w-full flex-col items-start gap-3'>
      <div className='flex w-full items-center gap-2'>
        <Label className='whitespace-pre text-xs text-neutral-950 dark:text-white'>Interfaz de carga</Label>
        <div role='radiogroup' aria-label='Interfaz de carga' className='flex gap-1'>
          {(
            [
              ['usb', 'USB'],
              ['network', 'Ethernet (Modbus TCP)'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type='button'
              role='radio'
              aria-checked={access.uploadVia === value}
              onClick={() => setInterface(value)}
              className={cn(buttonClass, access.uploadVia === value ? activeClass : idleClass)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {access.uploadVia === 'network' && (
        <div className='flex w-full flex-col gap-3 rounded-md border border-neutral-100 p-3 dark:border-neutral-850'>
          {!access.networkEnabled && (
            <div className='flex flex-wrap items-center gap-2'>
              <span className='text-xs text-amber-600'>La red del JWPLC está desactivada (pestaña Network).</span>
              <button type='button' onClick={() => write({ enabled: true })} className={cn(buttonClass, idleClass)}>
                Activar red
              </button>
            </div>
          )}

          <div className='flex flex-wrap items-center gap-2'>
            <Label className='whitespace-pre text-xs text-neutral-950 dark:text-white'>Dispositivos accesibles</Label>
            <button
              type='button'
              onClick={() => void search()}
              disabled={searching}
              className={cn(buttonClass, idleClass)}
            >
              {searching ? 'Buscando...' : 'Buscar en la red'}
            </button>
            {searched && !searching && results.length > 0 && (
              <span className='text-xs text-neutral-500 dark:text-neutral-400'>
                {jwplcResults.length} JWPLC
                {otherResults.length > 0 ? ` · ${otherResults.length} otro(s) con Modbus TCP` : ''}
              </span>
            )}
          </div>

          {searchError && <span className='text-xs text-red-500'>{searchError}</span>}
          {searched && !searching && !searchError && results.length === 0 && (
            <span className='text-xs text-amber-600'>
              No se encontraron dispositivos. Si el JWPLC está en otra red que la PC, escribe su IP abajo (se ve en la
              pantalla de la placa) y vuelve a buscar: también se busca en la red de esa IP.
            </span>
          )}

          {results.length > 0 && (
            <table className='w-full max-w-[560px] text-left text-xs'>
              <thead>
                <tr className='text-neutral-500 dark:text-neutral-400'>
                  <th className='py-1 pr-2 font-medium'>IP</th>
                  <th className='py-1 pr-2 font-medium'>Equipo</th>
                  <th className='py-1 pr-2 font-medium'>MAC</th>
                  <th className='py-1 pr-2 font-medium'>Modo</th>
                </tr>
              </thead>
              <tbody>
                {results.map((d) => {
                  const selected = d.ipAddress === access.deviceIp
                  return (
                    <tr
                      key={`${d.ipAddress}:${d.port}`}
                      onClick={() => {
                        setIpDraft(null)
                        write({ tcp_debug_ip_address: d.ipAddress })
                      }}
                      aria-selected={selected}
                      className={cn(
                        'cursor-pointer text-neutral-850 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-900',
                        selected && 'bg-neutral-100 font-semibold dark:bg-neutral-900',
                      )}
                    >
                      <td className='py-1 pr-2'>{d.ipAddress}</td>
                      <td className='py-1 pr-2'>{d.isJwplc ? (d.model ?? 'JWPLC') : 'Modbus TCP'}</td>
                      <td className='py-1 pr-2'>{d.macAddress ?? '—'}</td>
                      <td className='py-1 pr-2'>{d.isJwplc ? jwplcRunModeLabel(d.runMode) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}

          <div className='flex w-full items-center gap-2'>
            <Label className='whitespace-pre text-xs text-neutral-950 dark:text-white'>IP del JWPLC</Label>
            <input
              type='text'
              value={ipValue}
              onChange={(e) => setIpDraft(e.target.value)}
              onBlur={commitIp}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitIp()
              }}
              placeholder={runtimeIpAddress || '192.168.0.50'}
              aria-invalid={ipInvalid}
              className={cn(
                'flex h-[30px] w-44 items-center rounded-md border bg-white px-2 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none focus:border-brand-medium-dark dark:bg-neutral-950 dark:text-neutral-300',
                ipInvalid ? 'border-red-500' : 'border-neutral-100 dark:border-neutral-850',
              )}
            />
            {ipInvalid && <span className='text-xs text-red-500'>IP no válida</span>}
          </div>

          <JwplcBoardConfigPanel deviceIp={access.deviceIp} />

          <label className='flex items-center gap-2 text-xs text-neutral-950 dark:text-white'>
            <input
              type='checkbox'
              checked={access.history}
              onChange={(e) => write({ upload_history: e.target.checked })}
            />
            Guardar cada carga en el historial de la microSD
          </label>

          <span className='text-xs text-neutral-500 dark:text-neutral-400'>
            La primera vez, sube por USB: así la placa queda con la tabla de particiones y la recuperación que permiten
            cargar por red.
          </span>
        </div>
      )}
    </div>
  )
}
