import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface PageToolbarProps {
  children: ReactNode
  className?: string
}

/** Full-width top bar shared by the dashboard and editor. */
export function PageToolbar({ children, className }: PageToolbarProps) {
  return <div className={cn('scripture-toolbar', className)}>{children}</div>
}
