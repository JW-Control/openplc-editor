import { setTrLanguage } from '@root/frontend/locales/tr'

import type { BackplaneBusIssue } from '../../../backend/shared/utils/vpp/backplane-bus-devices'
import { backplaneBusIssueText } from '../backplane-bus-messages'

const issues: BackplaneBusIssue[] = [
  {
    kind: 'line-mismatch',
    severity: 'error',
    values: { device: 'rtu_sensor', port: 'Serial2', deviceLine: '9600 8N1', busLine: '9600 8N2' },
  },
  {
    kind: 'unit-id-exclusive',
    severity: 'warning',
    values: { device: 'rtu_sensor', port: 'Serial2', id: 2, slot: 7, module: 'JWPLC Basic Remote I/O' },
  },
  {
    kind: 'unit-id-shared',
    severity: 'warning',
    values: { device: 'rtu_sensor', port: 'Serial2', id: 1, slot: 2, module: 'Modbus RTU · Leer registros' },
  },
]

describe('backplaneBusIssueText', () => {
  afterEach(() => setTrLanguage('en'))

  it('fills every value into the English text', () => {
    setTrLanguage('en')
    expect(backplaneBusIssueText(issues[0])).toBe(
      'Remote device "rtu_sensor" uses 9600 8N1 on Serial2, but the Backplane bus on that port is set to 9600 8N2. The device would never be polled. Set the same speed and format on the device and on the Backplane bus.',
    )
    for (const issue of issues) expect(backplaneBusIssueText(issue)).not.toContain('{{')
  })

  it('has a Spanish text for every issue', () => {
    setTrLanguage('es')
    expect(backplaneBusIssueText(issues[0])).toBe(
      'El dispositivo remoto "rtu_sensor" usa 9600 8N1 en Serial2, pero el bus del Backplane en ese puerto está en 9600 8N2. El dispositivo nunca se sondearía. Pon la misma velocidad y el mismo formato en el dispositivo y en el bus del Backplane.',
    )
    expect(backplaneBusIssueText(issues[1])).toContain('el mismo que el slot 7 del Backplane (JWPLC Basic Remote I/O)')
    expect(backplaneBusIssueText(issues[2])).toContain('Si no son el mismo equipo')
    for (const issue of issues) expect(backplaneBusIssueText(issue)).not.toContain('{{')
  })
})
