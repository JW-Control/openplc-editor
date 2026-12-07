import { fireEvent, render, screen } from '@testing-library/react'

import { createStoreWrapper, createTestStore } from '../../../../../store/testing'
import { type BuildOption, BuildOptionsPopover } from '..'

function open(props: { hmiUploadDisabledReason?: string | null; uploadAvailable?: boolean }) {
  const onSelect = jest.fn<void, [BuildOption]>()
  render(
    <BuildOptionsPopover
      triggerTooltip='Build options'
      uploadAvailable={props.uploadAvailable ?? true}
      uploadDisabledReason='must be connected to the device to upload'
      hmiUploadDisabledReason={props.hmiUploadDisabledReason}
      onSelect={onSelect}
    />,
    { wrapper: createStoreWrapper(createTestStore()) },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Build options' }))
  return onSelect
}

describe('BuildOptionsPopover — upload with HMI', () => {
  it('is not offered by default', () => {
    open({})
    expect(screen.queryByText('Build and upload with HMI')).toBeNull()
    expect(screen.getByText('Compile and upload to the target device.')).toBeTruthy()
  })

  it('is offered next to a program-only upload and reports its choice', () => {
    const onSelect = open({ hmiUploadDisabledReason: '' })
    expect(screen.getByText('Compile and upload the program only, without the HMI.')).toBeTruthy()
    fireEvent.click(screen.getByText('Build and upload with HMI'))
    expect(onSelect).toHaveBeenCalledWith('build-upload-hmi')
  })

  it('is disabled with the upload when the device cannot take an upload', () => {
    const onSelect = open({ hmiUploadDisabledReason: '', uploadAvailable: false })
    const row = screen.getByText('Build and upload with HMI').closest('button')
    expect(row?.disabled).toBe(true)
    expect(row?.title).toBe('must be connected to the device to upload')
    expect(onSelect).not.toHaveBeenCalled()
  })
})
