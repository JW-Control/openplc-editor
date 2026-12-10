import { ComponentProps } from 'react'

import { cn } from '../../../utils/cn'

type IJwHmiIconProps = ComponentProps<'svg'> & {
  size?: 'sm' | 'md' | 'lg'
}

const sizeClasses = {
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-12 h-12',
}

/** JW: the JW HMI (JWPLC display designed with the JW HMI Designer): a white screen marked "JW". */
export const JwHmiIcon = (props: IJwHmiIconProps) => {
  const { className, size = 'sm', ...res } = props
  return (
    <svg
      role='img'
      viewBox='0 0 28 28'
      fill='none'
      xmlns='http://www.w3.org/2000/svg'
      className={cn(`${sizeClasses[size]}`, className)}
      {...res}
    >
      <rect x='2.5' y='4' width='23' height='16' rx='3' fill='#FFFFFF' stroke='#0464FB' strokeWidth='1.8' />
      <text
        x='14'
        y='15.6'
        textAnchor='middle'
        fontFamily='Arial, Helvetica, sans-serif'
        fontSize='9'
        fontWeight='700'
        fill='#0464FB'
      >
        JW
      </text>
      <path d='M10 24h8M14 20v4' stroke='#0464FB' strokeWidth='1.8' strokeLinecap='round' />
    </svg>
  )
}
