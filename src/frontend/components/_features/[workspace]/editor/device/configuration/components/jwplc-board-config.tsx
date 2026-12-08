import type { JwplcBoardConfig, JwplcProjectConfigTarget } from '@root/middleware/shared/ports/device-port'
import { useDevice } from '@root/middleware/shared/providers/platform-context'
import {
  jwplcNetworkFromBoard,
  jwplcNetworkMatchesProject,
  jwplcNetworkRows,
  jwplcSourceLabel,
} from '@root/middleware/shared/utils/jwplc/board-config-view'
import { isValidIpv4 } from '@root/middleware/shared/utils/jwplc/online-access'
import { useState } from 'react'

import { useOpenPLCStore, useOpenPLCStoreApi } from '../../../../../../../store'
import { cn } from '../../../../../../../utils/cn'
import { Label } from '../../../../../../_atoms/label'

const NETWORK_SECTION = 'network'

const buttonClass =
  'inline-flex h-[30px] items-center justify-center rounded-md border px-3 py-1 font-caption text-cp-sm font-medium outline-none disabled:cursor-not-allowed disabled:opacity-50'
const idleClass =
  'border-neutral-100 bg-white text-neutral-850 hover:bg-neutral-50 dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900'

const TARGET_TEXT: Record<JwplcProjectConfigTarget, string> = {
  network: 'la red',
  rtu: 'el Modbus RTU',
  all: 'la red y el Modbus RTU',
}

/**
 * JWPLC Basic: what the board is using (its own configuration screen or the project), read from the running
 * program, next to the project's Network section. Lets the user bring the board's network into the project or put
 * the board back on the project's settings (board PIN).
 */
export function JwplcBoardConfigPanel({ deviceIp }: { deviceIp: string }) {
  const storeApi = useOpenPLCStoreApi()
  const device = useDevice()
  const vendorScreenData = useOpenPLCStore((s) => s.deviceDefinitions.configuration.vendorScreenData)

  const [reading, setReading] = useState(false)
  const [config, setConfig] = useState<JwplcBoardConfig | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [pending, setPending] = useState<JwplcProjectConfigTarget | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  const canRead = isValidIpv4(deviceIp) && !!device

  const read = async () => {
    if (!canRead || reading || !device) return
    setReading(true)
    setReadError(null)
    setMessage(null)
    try {
      const result = await device.readJwplcBoardConfig(deviceIp)
      if (result.success && result.config) setConfig(result.config)
      else {
        setConfig(null)
        setReadError(result.error ?? 'No se pudo leer la configuración de la placa.')
      }
    } finally {
      setReading(false)
    }
  }

  const applyProject = async (target: JwplcProjectConfigTarget) => {
    if (!device || pending) return
    setPending(target)
    setMessage(null)
    try {
      const result = await device.applyJwplcProjectConfig(deviceIp, target, pin)
      if (result.success) {
        setConfig(null)
        setPin('')
        setMessage({
          text: `La placa vuelve a usar ${TARGET_TEXT[target]} del proyecto y se reinicia. Vuelve a leer en unos segundos.`,
          error: false,
        })
      } else setMessage({ text: result.error ?? 'La placa no aceptó el cambio.', error: true })
    } finally {
      setPending(null)
    }
  }

  const bringNetwork = () => {
    if (!config) return
    const state = storeApi.getState()
    state.deviceActions.setVendorScreenData(
      NETWORK_SECTION,
      jwplcNetworkFromBoard(config, state.deviceDefinitions.configuration.vendorScreenData),
    )
    setMessage({ text: 'La red de la placa quedó en el proyecto (pestaña Network).', error: false })
  }

  const rows = config ? jwplcNetworkRows(config, vendorScreenData) : []
  const netMatches = config ? jwplcNetworkMatchesProject(config, vendorScreenData) : true

  return (
    <div id='jwplc-board-config' className='flex w-full flex-col gap-2'>
      <div className='flex flex-wrap items-center gap-2'>
        <Label className='whitespace-pre text-xs text-neutral-950 dark:text-white'>Configuración de la placa</Label>
        <button
          type='button'
          onClick={() => void read()}
          disabled={!canRead || reading}
          className={cn(buttonClass, idleClass)}
        >
          {reading ? 'Leyendo...' : 'Leer de la placa'}
        </button>
        {!isValidIpv4(deviceIp) && (
          <span className='text-xs text-neutral-500 dark:text-neutral-400'>Primero elige la IP del JWPLC.</span>
        )}
      </div>

      {readError && <span className='text-xs text-red-500'>{readError}</span>}

      {config && (
        <div className='flex w-full max-w-[560px] flex-col gap-2 text-xs text-neutral-850 dark:text-neutral-300'>
          <span>
            Red: <strong>{jwplcSourceLabel(config.network.source)}</strong>
            {config.network.ready ? '' : ' · sin enlace'} · MAC {config.network.macAddress}
          </span>
          <table className='w-full text-left'>
            <thead>
              <tr className='text-neutral-500 dark:text-neutral-400'>
                <th className='py-1 pr-2 font-medium' />
                <th className='py-1 pr-2 font-medium'>En la placa (en uso)</th>
                <th className='py-1 pr-2 font-medium'>En el proyecto</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className={cn(row.differs && 'text-amber-600')}>
                  <td className='py-0.5 pr-2'>{row.label}</td>
                  <td className='py-0.5 pr-2'>{row.board}</td>
                  <td className='py-0.5 pr-2'>{row.project}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {config.network.source === 'board' && (
            <span className='text-amber-600'>
              La placa usa su propia red (configurada en su pantalla): la red del proyecto no se aplica al subir.
            </span>
          )}
          {config.network.source === 'project' && !netMatches && (
            <span className='text-amber-600'>
              La red del proyecto difiere de la que corre en la placa: al subir, la placa tomará la del proyecto.
            </span>
          )}

          <span>
            Modbus RTU: <strong>{jwplcSourceLabel(config.rtu.source)}</strong>
            {config.rtu.active
              ? ` · ${config.rtu.baudRate} ${config.rtu.format} · ID ${config.rtu.slaveId}`
              : ' · no se usa en el RS-485'}
          </span>
          <span>PIN de la placa: {config.pinChanged ? 'cambiado' : 'de fábrica (0000)'}</span>

          <div className='flex flex-wrap items-center gap-2'>
            <button type='button' onClick={bringNetwork} className={cn(buttonClass, idleClass)}>
              Traer la red al proyecto
            </button>
            {(config.network.source === 'board' || config.rtu.source === 'board') && (
              <>
                {config.pinChanged && (
                  <input
                    type='password'
                    inputMode='numeric'
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder='PIN'
                    aria-label='PIN de la placa'
                    className='flex h-[30px] w-20 items-center rounded-md border border-neutral-100 bg-white px-2 py-1 font-caption text-cp-sm font-medium text-neutral-850 outline-none focus:border-brand-medium-dark dark:border-neutral-850 dark:bg-neutral-950 dark:text-neutral-300'
                  />
                )}
                {config.network.source === 'board' && (
                  <button
                    type='button'
                    onClick={() => void applyProject('network')}
                    disabled={pending !== null || (config.pinChanged && pin.length < 4)}
                    className={cn(buttonClass, idleClass)}
                  >
                    Usar la red del proyecto
                  </button>
                )}
                {config.rtu.source === 'board' && (
                  <button
                    type='button'
                    onClick={() => void applyProject('rtu')}
                    disabled={pending !== null || (config.pinChanged && pin.length < 4)}
                    className={cn(buttonClass, idleClass)}
                  >
                    Usar el RTU del proyecto
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {message && (
        <span className={cn('text-xs', message.error ? 'text-red-500' : 'text-green-600')}>{message.text}</span>
      )}
    </div>
  )
}
