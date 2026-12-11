import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export function Header({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) {
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const onScroll = () => setOffset(document.body.scrollTop || document.documentElement.scrollTop)
    document.addEventListener('scroll', onScroll, { passive: true })
    return () => document.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header
      className={cn('sticky top-0 z-50 h-16', offset > 10 ? 'shadow' : 'shadow-none', className)}
      {...props}
    >
      <div
        className={cn(
          'relative flex h-full items-center gap-3 p-4 sm:gap-4',
          offset > 10 &&
            'after:absolute after:inset-0 after:-z-10 after:bg-background/20 after:backdrop-blur-lg'
        )}
      >
        {children}
      </div>
    </header>
  )
}

export function Main({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <main
      className={cn('px-4 py-6 @7xl/content:mx-auto @7xl/content:w-full @7xl/content:max-w-7xl', className)}
      {...props}
    />
  )
}
