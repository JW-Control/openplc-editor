import type { ModbusRemoteTcpConfig, PLCRemoteDevice } from '../../../../../middleware/shared/ports/types'
import {
  type BackplaneBusLine,
  type BackplaneBusModule,
  backplaneBusDeviceIssues,
  parseBusFormat,
  readBackplaneBusLine,
  resolveBusLine,
} from '../backplane-bus-devices'

const busLine: BackplaneBusLine = {
  section: 'backplane_rtu',
  baudField: 'baud_rate',
  formatField: 'serial_format',
  defaultBaud: 115200,
  defaultFormat: '8N1',
}

const remoteIo: BackplaneBusModule = {
  id: 'jwplc-basic-remote-io',
  name: 'JWPLC Basic Remote I/O',
  exclusiveSerialPort: 'Serial2',
  configScreenDefinition: {
    sections: [
      {
        fields: [
          {
            id: 'slaveId',
            type: 'number',
            defaultFromSlot: true,
            uniqueAcrossSlots: true,
            busUnitId: true,
            encoding: { byteOffset: 0, size: 1 },
          },
        ],
      },
    ],
  },
}

const genericBlock: BackplaneBusModule = {
  id: 'modbus-rtu-leer-registros',
  name: 'Modbus RTU · Leer registros',
  exclusiveSerialPort: 'Serial2',
  configScreenDefinition: {
    sections: [
      {
        fields: [
          { id: 'deviceId', type: 'number', default: 1, busUnitId: true, encoding: { byteOffset: 0, size: 1 } },
          { id: 'startAddress', type: 'number', default: 0, encoding: { byteOffset: 2, size: 2 } },
        ],
      },
    ],
  },
}

const modules = [remoteIo, genericBlock]

/** Test435's backplane: a generic block in slot 2 (Slave ID 1 by default) and a Remote I/O in slot 7 (ID 2). */
function screenData(
  bus: Record<string, unknown> = { baud_rate: '9600', serial_format: '8N2' },
): Record<string, unknown> {
  return {
    backplane_rtu: bus,
    'module-configuration': {
      slots: [
        'jwplc-basic-controller',
        'modbus-rtu-leer-registros',
        null,
        null,
        null,
        null,
        'jwplc-basic-remote-io',
        null,
      ],
      slotsConfig: { '2': { count: '4' }, '7': { slaveId: 2 } },
    },
  }
}

function rtuDevice(name: string, config: Partial<ModbusRemoteTcpConfig>): PLCRemoteDevice {
  return {
    name,
    protocol: 'modbus-tcp',
    modbusTcpConfig: {
      transport: 'rtu',
      serialPort: 'Serial2',
      baudRate: 9600,
      parity: 'N',
      dataBits: 8,
      stopBits: 2,
      slaveId: 3,
      timeout: 250,
      ioGroups: [],
      ...config,
    },
  }
}

describe('readBackplaneBusLine', () => {
  it('reads a complete declaration', () => {
    expect(readBackplaneBusLine({ ...busLine })).toEqual(busLine)
  })

  it.each([
    ['absent', undefined],
    ['without a section', { ...busLine, section: '' }],
    ['with a default format that is not one', { ...busLine, defaultFormat: '8X1' }],
    ['with a default speed that is not a number', { ...busLine, defaultBaud: '9600' }],
  ])('returns null when %s', (_label, value) => {
    expect(readBackplaneBusLine(value)).toBeNull()
  })
})

describe('resolveBusLine', () => {
  it('reads the stored speed and format', () => {
    expect(resolveBusLine(screenData(), busLine)).toEqual({ baudRate: 9600, dataBits: 8, parity: 'N', stopBits: 2 })
  })

  it('falls back to the declared defaults, as the firmware does', () => {
    expect(resolveBusLine({}, busLine)).toEqual(parseBusFormat('8N1', 115200))
  })
})

describe('backplaneBusDeviceIssues', () => {
  it('accepts a device with the bus settings and a free Slave ID', () => {
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: screenData(),
      modules,
      busLine,
      remoteDevices: [rtuDevice('rtu_sensor', {})],
    })
    expect(issues).toEqual([])
  })

  it('refuses a device whose stop bits differ from the bus', () => {
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: screenData(),
      modules,
      busLine,
      remoteDevices: [rtuDevice('rtu_sensor', { stopBits: 1 })],
    })
    expect(issues).toEqual([
      {
        kind: 'line-mismatch',
        severity: 'error',
        values: { device: 'rtu_sensor', port: 'Serial2', deviceLine: '9600 8N1', busLine: '9600 8N2' },
      },
    ])
  })

  it('compares a device that stores no line settings through their defaults', () => {
    const device: PLCRemoteDevice = {
      name: 'plain',
      protocol: 'modbus-tcp',
      modbusTcpConfig: { transport: 'rtu', serialPort: 'Serial2', slaveId: 9, timeout: 250, ioGroups: [] },
    }
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: screenData(),
      modules,
      busLine,
      remoteDevices: [device],
    })
    expect(issues.map((issue) => issue.kind)).toEqual(['line-mismatch'])
    expect(issues[0].values).toMatchObject({ deviceLine: '9600 8N1' })
  })

  it('warns when the Slave ID is the Remote I/O module one', () => {
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: screenData(),
      modules,
      busLine,
      remoteDevices: [rtuDevice('rtu_sensor', { slaveId: 2 })],
    })
    expect(issues).toEqual([
      {
        kind: 'unit-id-exclusive',
        severity: 'warning',
        values: { device: 'rtu_sensor', port: 'Serial2', id: 2, slot: 7, module: 'JWPLC Basic Remote I/O' },
      },
    ])
  })

  it('warns, more mildly, when the Slave ID is a generic block one, its default included', () => {
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: screenData(),
      modules,
      busLine,
      remoteDevices: [rtuDevice('rtu_sensor', { slaveId: 1 })],
    })
    expect(issues).toEqual([
      {
        kind: 'unit-id-shared',
        severity: 'warning',
        values: { device: 'rtu_sensor', port: 'Serial2', id: 1, slot: 2, module: 'Modbus RTU · Leer registros' },
      },
    ])
  })

  it('leaves alone a device on a UART no populated slot owns', () => {
    const noModules = { ...screenData(), 'module-configuration': { slots: ['jwplc-basic-controller'] } }
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: noModules,
      modules,
      busLine,
      remoteDevices: [rtuDevice('rtu_sensor', { stopBits: 1, slaveId: 2 })],
    })
    expect(issues).toEqual([])
  })

  it('leaves alone TCP devices', () => {
    const tcp: PLCRemoteDevice = {
      name: 'tcp_slave',
      protocol: 'modbus-tcp',
      modbusTcpConfig: { transport: 'tcp', host: '192.168.0.180', port: 502, slaveId: 2, timeout: 1000, ioGroups: [] },
    }
    const issues = backplaneBusDeviceIssues({ vendorScreenData: screenData(), modules, busLine, remoteDevices: [tcp] })
    expect(issues).toEqual([])
  })

  it('skips the line check when the manifest declares no bus line, and still checks the Slave ID', () => {
    const issues = backplaneBusDeviceIssues({
      vendorScreenData: screenData(),
      modules,
      busLine: null,
      remoteDevices: [rtuDevice('rtu_sensor', { stopBits: 1, slaveId: 2 })],
    })
    expect(issues.map((issue) => issue.kind)).toEqual(['unit-id-exclusive'])
  })
})
