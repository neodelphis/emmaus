import logoEmmaus from '../../assets/logo-emmaus.png'
import { cn } from '../../lib/cn'

export function Logo({
  variant = 'light',
  compact = false,
  size = 'md',
  subtitleSize = 'xs',
}: {
  variant?: 'light' | 'dark'
  compact?: boolean
  /** `lg` sert à aligner le bloc sur un titre `text-4xl` (page de connexion). */
  size?: 'md' | 'lg'
  subtitleSize?: 'xs' | 'sm'
}) {
  const large = size === 'lg'

  return (
    <div className={cn('flex items-center', large ? 'gap-4' : 'gap-3')}>
      {/* Le logo fourni est carré et porte son propre fond vert : il n'est pas
          recoloré, seul le cadre arrondi et l'ombre s'adaptent au fond de page. */}
      <img
        src={logoEmmaus}
        alt=""
        aria-hidden
        className={cn(
          'shrink-0 rounded-xl object-cover',
          large ? 'h-16 w-16 rounded-2xl sm:h-[4.5rem] sm:w-[4.5rem]' : 'h-10 w-10',
          variant === 'light'
            ? 'ring-1 ring-white/25'
            : 'ring-1 ring-black/5 shadow-sm',
        )}
      />
      {!compact && (
        <div>
          <p
            className={cn(
              'font-bold leading-tight',
              large ? 'text-3xl sm:text-4xl' : 'text-base',
              variant === 'light' ? 'text-white' : 'text-stone-900',
            )}
          >
            Emmaüs
          </p>
          <p
            className={cn(
              'leading-tight',
              large ? 'text-lg sm:text-xl' : subtitleSize === 'sm' ? 'text-sm' : 'text-xs',
              variant === 'light' ? 'text-brand-100' : 'text-stone-500',
            )}
          >
            Disponibilités
          </p>
        </div>
      )}
    </div>
  )
}
