import type { BackplaneBusIssue } from '@root/backend/shared/utils/vpp/backplane-bus-devices'
import { tr } from '@root/frontend/locales/tr'

/** The console text of a backplane bus issue, in the UI language. */
export function backplaneBusIssueText(issue: BackplaneBusIssue): string {
  switch (issue.kind) {
    case 'line-mismatch':
      return tr(
        'Remote device "{{device}}" uses {{deviceLine}} on {{port}}, but the Backplane bus on that port is set to {{busLine}}. The device would never be polled. Set the same speed and format on the device and on the Backplane bus.',
        issue.values,
      )
    case 'unit-id-exclusive':
      return tr(
        'Remote device "{{device}}" uses Slave ID {{id}} on {{port}}, the same as Backplane slot {{slot}} ({{module}}). Its requests would reach that module. Change one of the IDs.',
        issue.values,
      )
    case 'unit-id-shared':
      return tr(
        'Remote device "{{device}}" uses Slave ID {{id}} on {{port}}, like Backplane slot {{slot}} ({{module}}). If they are not the same equipment, change one of the IDs.',
        issue.values,
      )
  }
}
