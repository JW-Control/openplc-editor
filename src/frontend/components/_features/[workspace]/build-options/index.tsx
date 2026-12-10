import * as Popover from '@radix-ui/react-popover'
import { tr } from '@root/frontend/locales/tr'
import { ReactNode, useState } from 'react'

import { DownloadIcon } from '../../../../assets/icons/interface/Download'
import { useIsNinetiesTheme } from '../../../../hooks/use-nineties-theme'
import { cn } from '../../../../utils/cn'
import { ActivityBarButton } from '../../../_atoms/buttons/activity-bar'
import { RetroBuild } from '../../../_atoms/retro-icons'

export type BuildOption = 'build-only' | 'build-upload' | 'build-upload-hmi' | 'clean-upload'

type BuildOptionsPopoverProps = {
  /** Disables the trigger button entirely (e.g. compile-in-progress, simulator selected). */
  disabled?: boolean
  /** Tooltip text to show on the trigger button. */
  triggerTooltip: string
  /** Whether upload-bearing options are available. False ⇒ greyed-out with tooltip. */
  uploadAvailable: boolean
  /** Tooltip shown when an upload-bearing option is disabled. */
  uploadDisabledReason: string
  /** JW: offers «Build and upload with HMI» (boards with the JWPLC display). Null: not offered. Otherwise the reason
   *  it is disabled, or '' when it can be chosen. */
  hmiUploadDisabledReason?: string | null
  /** JW: description of «Build and upload with HMI»; by default the JW HMI flow. */
  hmiUploadDescription?: string
  onSelect: (option: BuildOption) => void
}

type OptionRowProps = {
  label: string
  description: string
  disabled: boolean
  disabledReason: string
  onClick: () => void
}

const OptionRow = ({ label, description, disabled, disabledReason, onClick }: OptionRowProps): ReactNode => {
  return (
    <button
      type='button'
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      title={disabled ? disabledReason : undefined}
      className={cn(
        'flex w-full select-none flex-col items-start rounded-md px-2 py-2 text-left outline-none',
        disabled
          ? 'cursor-not-allowed opacity-40'
          : // `focus-visible` (vs `focus`) only paints the highlight
            // when focus came from keyboard navigation.  Radix
            // Popover auto-focuses the first row on open, which
            // with plain `focus:` left "Build" looking permanently
            // selected even when the mouse was hovering "Clean
            // build" — two backgrounds visible at once.
            'cursor-pointer hover:bg-neutral-100 focus-visible:bg-neutral-100 dark:hover:bg-neutral-900 dark:focus-visible:bg-neutral-900',
      )}
    >
      <span className='font-caption text-cp-sm font-medium text-neutral-1000 dark:text-neutral-300'>{label}</span>
      <span className='font-caption text-cp-xs font-normal text-neutral-700 opacity-70 dark:text-neutral-300'>
        {description}
      </span>
    </button>
  )
}

export const BuildOptionsPopover = ({
  disabled,
  triggerTooltip,
  uploadAvailable,
  uploadDisabledReason,
  hmiUploadDisabledReason = null,
  hmiUploadDescription,
  onSelect,
}: BuildOptionsPopoverProps): ReactNode => {
  const [open, setOpen] = useState(false)

  const choose = (option: BuildOption) => {
    setOpen(false)
    onSelect(option)
  }

  const isNineties = useIsNinetiesTheme()

  return (
    <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
      <div className='flex w-full justify-center'>
        <Popover.Trigger asChild>
          <ActivityBarButton
            aria-label='Build options'
            title={open ? undefined : triggerTooltip}
            disabled={disabled}
            className={cn(disabled && 'cursor-not-allowed opacity-50 [&>*:first-child]:hover:bg-transparent')}
          >
            {isNineties ? <RetroBuild /> : <DownloadIcon />}
          </ActivityBarButton>
        </Popover.Trigger>
      </div>
      <Popover.Portal>
        <Popover.Content
          side='right'
          align='start'
          sideOffset={10}
          alignOffset={-4}
          className='box z-50 flex h-fit w-[230px] flex-col gap-1 rounded-lg bg-white p-2 dark:bg-neutral-950'
        >
          <OptionRow
            label={tr('Build only')}
            description={tr('Compile the program without uploading.')}
            disabled={false}
            disabledReason=''
            onClick={() => choose('build-only')}
          />
          <OptionRow
            label={tr('Build and upload')}
            description={
              hmiUploadDisabledReason === null
                ? tr('Compile and upload to the target device.')
                : tr('Compile and upload the program only, without the HMI.')
            }
            disabled={!uploadAvailable}
            disabledReason={uploadDisabledReason}
            onClick={() => choose('build-upload')}
          />
          {hmiUploadDisabledReason !== null && (
            <OptionRow
              label={tr('Build and upload with HMI')}
              description={
                hmiUploadDescription ?? tr('Update the HMI in the HMI Designer first, then upload it with the program.')
              }
              disabled={!uploadAvailable || hmiUploadDisabledReason !== ''}
              disabledReason={uploadAvailable ? hmiUploadDisabledReason : uploadDisabledReason}
              onClick={() => choose('build-upload-hmi')}
            />
          )}
          <OptionRow
            label={tr('Clean build and upload')}
            description={tr('Invalidate the cache, fully recompile, then upload.')}
            disabled={!uploadAvailable}
            disabledReason={uploadDisabledReason}
            onClick={() => choose('clean-upload')}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
