import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { UtensilsCrossed, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { MEAL_END, MEAL_LABEL, MEAL_START } from '../../lib/meal'
import {
  formatDayDate,
  minutesOf,
  timeFromMinutes,
  weekdayLabel,
} from '../../lib/dates'
import { initialsOf } from '../../lib/names'
import type { OpeningHours } from '../../types'

/** Hauteur en pixels d'une heure du planning. */
const HOUR_HEIGHT = 56
const MAX_LANE_WIDTH = 38
const MAX_BAND_GAP = 4
const MEAL_COLUMN_GAP = 4
const COMPACT_MEAL_WIDTH = 56
const MEAL_WIDTH = 176
/** Coupure de lecture entre le matin et l'après-midi. */
const SPLIT_MINUTES = 13 * 60
/** Marge minimale entre l'infobulle et le bord de la fenêtre. */
const VIEWPORT_MARGIN = 8
/** Recouvrement entre l'infobulle et sa bande, pour pouvoir l'atteindre au curseur. */
const TOOLTIP_OVERLAP = 6

export interface TimelineEntry {
  id: string
  name: string
  email: string | null
  isActive: boolean
  /** Horaires de présence sur la demi-journée. */
  start: string
  end: string
  /** Journée complète sur un seul site : la bande couvre toute l'ouverture. */
  isAllDay: boolean
  /** Seule une journée complète donne droit au repas de midi. */
  isMealEligible: boolean
  mealExcluded: boolean
}

export interface TimelineDay {
  date: string
  weekday: number
  opening: OpeningHours | null
  isPast: boolean
  entries: TimelineEntry[]
}

export type MealAction = (entry: TimelineEntry, date: string) => void

interface Segment {
  key: string
  entry: TimelineEntry
  start: number
  end: number
  top: number
  height: number
  /** Deuxième moitié d'un créneau qui chevauche 13:00 : pas de rappel des initiales. */
  continuation: boolean
}

type Lane = number[]

/**
 * Empile les bandes qui se chevauchent dans des colonnes successives.
 * Un bénévole n'a au plus qu'un créneau par demi-journée, mais plusieurs
 * bénévoles peuvent se chevaucher : on minimise le nombre de colonnes.
 */
function assignLanes(placed: Segment[]): Segment[][] {
  const lanes: Lane[] = []
  const result: Segment[][] = []
  for (const item of placed) {
    let lane = 0
    while (lane < lanes.length && lanes[lane].some((end) => end > item.start)) {
      lane += 1
    }
    if (lane === lanes.length) {
      lanes.push([])
      result.push([])
    }
    lanes[lane].push(item.end)
    result[lane].push(item)
  }
  return result
}

/**
 * Découpe les présences à la coupure de 13:00 : une journée complète ne doit
 * pas apparaître comme une bande continue qui traverse le repas de midi.
 */
function buildSegments(day: TimelineDay, scale: Scale): Segment[] {
  const segments: Segment[] = []
  for (const entry of day.entries) {
    const start = minutesOf(entry.start)
    const end = minutesOf(entry.end)
    const pieces: { start: number; end: number; continuation: boolean }[] = []
    if (splitAt(scale) !== null && start < splitAt(scale)! && end > splitAt(scale)!) {
      pieces.push({ start, end: splitAt(scale)!, continuation: false })
      pieces.push({ start: splitAt(scale)!, end, continuation: true })
    } else {
      pieces.push({ start, end, continuation: false })
    }
    for (const piece of pieces) {
      segments.push({
        key: `${entry.id}-${piece.start}`,
        entry,
        start: piece.start,
        end: piece.end,
        top: ((piece.start - scale.open) / 60) * HOUR_HEIGHT,
        height: Math.max(((piece.end - piece.start) / 60) * HOUR_HEIGHT, 18),
        continuation: piece.continuation,
      })
    }
  }
  return segments.sort(
    (left, right) => left.start - right.start || right.end - left.end,
  )
}

/** Minute de la coupure matin/après-midi, si elle tombe dans la plage affichée. */
function splitAt(scale: Scale): number | null {
  const split = SPLIT_MINUTES
  return split > scale.open && split < scale.close ? split : null
}

interface Scale {
  open: number
  close: number
}

/** Bornes horaires du graphique : ouverture du site, étendue aux créneaux réels. */
function dayScale(day: TimelineDay): Scale {
  let open = day.opening ? minutesOf(day.opening.open) : 8 * 60
  let close = day.opening ? minutesOf(day.opening.close) : 18 * 60
  for (const entry of day.entries) {
    open = Math.min(open, minutesOf(entry.start))
    close = Math.max(close, minutesOf(entry.end))
  }
  // Aligne les bornes sur l'heure pleine pour des libellés lisibles.
  open = Math.floor(open / 60) * 60
  close = Math.ceil(close / 60) * 60
  if (close <= open) close = open + 60
  return { open, close }
}

function mealWindow(scale: Scale): { start: number; end: number } | null {
  const start = minutesOf(MEAL_START)
  const end = minutesOf(MEAL_END)
  if (end <= scale.open || start >= scale.close) return null
  return { start: Math.max(start, scale.open), end: Math.min(end, scale.close) }
}

function TimeAxis({ scale }: { scale: Scale }) {
  const hours = useMemo(() => {
    const marks: number[] = []
    for (let minute = scale.open; minute <= scale.close; minute += 60) {
      marks.push(minute)
    }
    return marks
  }, [scale])

  return (
    <div className="relative w-14 shrink-0" aria-hidden>
      {hours.map((minute) => (
        <div
          key={minute}
          className="absolute right-1.5 -translate-y-1/2 text-sm font-medium tabular-nums text-stone-500"
          style={{ top: ((minute - scale.open) / 60) * HOUR_HEIGHT }}
        >
          {timeFromMinutes(minute)}
        </div>
      ))}
    </div>
  )
}

/** Place l'infobulle dans la fenêtre et la retourne si elle sortirait de l'écran. */
function placeTooltip(anchor: DOMRect, { width, height }: DOMRect): { left: number; top: number } {
  const winWidth = window.innerWidth
  const winHeight = window.innerHeight

  let left = anchor.left
  // La bande est tout à droite : on décale l'infobulle vers la gauche.
  if (left + width > winWidth - VIEWPORT_MARGIN) {
    left = winWidth - VIEWPORT_MARGIN - width
  }
  left = Math.max(VIEWPORT_MARGIN, left)

  // L'infobulle chevauche la bande de quelques pixels : le curseur peut ainsi
  // glisser de la bande jusqu'au bouton « Retirer du repas » sans la perdre.
  let top = anchor.bottom - TOOLTIP_OVERLAP
  // La bande est tout en bas : on bascule l'infobulle au-dessus, avec le même
  // recouvrement depuis le haut de la bande.
  if (top + height > winHeight - VIEWPORT_MARGIN) {
    top = Math.max(VIEWPORT_MARGIN, anchor.top - height + TOOLTIP_OVERLAP)
  }

  return { left, top }
}

function BandTooltip({
  item,
  anchor,
  date,
  onRemoveMeal,
  onPointerEnter,
  onPointerLeave,
}: {
  item: Segment
  anchor: DOMRect
  date: string
  onRemoveMeal?: MealAction
  onPointerEnter: () => void
  onPointerLeave: () => void
}) {
  const entry = item.entry
  const timeLabel = `${timeFromMinutes(item.start)} – ${timeFromMinutes(item.end)}`
  const tooltipRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = tooltipRef.current
    if (!node) return
    const { left, top } = placeTooltip(anchor, node.getBoundingClientRect())
    node.style.left = `${left}px`
    node.style.top = `${top}px`
  }, [anchor, item, onRemoveMeal])

  // Rendu dans un portail : les colonnes défilent horizontalement et rognent
  // leur contenu, l'infobulle doit s'afficher par-dessus le tracé.
  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      className="fixed z-50 flex w-56 max-w-[calc(100vw-1rem)] flex-col gap-0.5 rounded-lg bg-stone-900 px-2 py-1.5 text-left text-sm leading-tight text-white shadow-xl"
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
    >
      <span className="font-semibold">{entry.name}</span>
      <span className="tabular-nums text-stone-300">{timeLabel}</span>
      {entry.email && <span className="truncate text-stone-400">{entry.email}</span>}
      {entry.isAllDay && <span className="text-brand-300">Toute la journée</span>}
      {!entry.isActive && <span className="text-amber-300">Bénévole désactivé</span>}
      {entry.mealExcluded && <span className="text-amber-300">Retiré du repas</span>}
      {onRemoveMeal && entry.isAllDay && !entry.mealExcluded && (
        <button
          type="button"
          onClick={() => onRemoveMeal(entry, date)}
          className="pointer-events-auto mt-0.5 inline-flex items-center gap-1 self-start rounded bg-white/10 px-1.5 py-0.5 text-sm font-medium text-white hover:bg-white/20"
        >
          <X className="h-2.5 w-2.5" aria-hidden />
          Retirer du repas
        </button>
      )}
    </div>,
    document.body,
  )
}

function Band({
  item,
  date,
  gap,
  label,
  onRemoveMeal,
}: {
  item: Segment
  date: string
  gap: number
  label: 'inline' | 'stacked' | 'hidden'
  onRemoveMeal?: MealAction
}) {
  const entry = item.entry
  const active = entry.isActive
  const compact = item.height < 34
  const initials = item.continuation || label === 'hidden' ? '' : initialsOf(entry.name)
  const timeLabel = `${timeFromMinutes(item.start)} – ${timeFromMinutes(item.end)}`
  const anchorRef = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const tooltipVisible = anchor !== null

  const closeTimer = useRef<number | null>(null)

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [])

  const show = useCallback(() => {
    cancelClose()
    const node = anchorRef.current
    if (node) setAnchor(node.getBoundingClientRect())
  }, [cancelClose])

  // Fermeture différée : le curseur met quelques millisecondes à passer de la
  // bande à l'infobulle qui la chevauche.
  const hide = useCallback(() => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      setAnchor(null)
    }, 120)
  }, [cancelClose])

  useEffect(() => cancelClose, [cancelClose])

  // Le panneau défile : on recalcule la position pour garder l'infobulle
  // collée à sa bande et dans la fenêtre.
  useEffect(() => {
    if (!tooltipVisible) return
    const update = () => {
      const node = anchorRef.current
      if (node) setAnchor(node.getBoundingClientRect())
    }
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [tooltipVisible])

  return (
    <div
      ref={anchorRef}
      className="group absolute z-10"
      style={{ top: item.top, height: item.height, insetInline: gap / 2 }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      tabIndex={0}
    >
      <div
        className={cn(
          'h-full w-full overflow-hidden transition',
          label === 'hidden' ? 'rounded-sm' : 'rounded-md border px-0.5 shadow-sm',
          active && entry.isAllDay && (label === 'hidden'
            ? 'bg-brand-500/80' : 'border-brand-200 bg-brand-100/80'),
          active && !entry.isAllDay && (label === 'hidden'
            ? 'bg-sky-500/80' : 'border-sky-200 bg-sky-100/80'),
          !active && (label === 'hidden'
            ? 'bg-stone-400' : 'border-dashed border-stone-300 bg-stone-50 opacity-70'),
          'group-hover:ring-2 group-hover:ring-stone-900/30 group-focus-visible:ring-2 group-focus-visible:ring-brand-600',
        )}
        aria-label={`${entry.name}, ${timeLabel}`}
      >
        {initials && (
          <p
            aria-hidden
            className={cn(
              'text-center font-bold tracking-tight',
              label === 'stacked' ? 'flex flex-col text-[9px] leading-none' : 'text-[10px] leading-tight',
              compact ? 'pt-0.5' : 'pt-1',
              active && entry.isAllDay && 'text-brand-800',
              active && !entry.isAllDay && 'text-sky-900',
              !active && 'text-stone-500',
            )}
          >
            {label === 'stacked'
              ? Array.from(initials, (initial, index) => <span key={index}>{initial}</span>)
              : initials}
          </p>
        )}
      </div>
      {anchor && (
        <BandTooltip
          item={item}
          anchor={anchor}
          date={date}
          onRemoveMeal={onRemoveMeal}
          onPointerEnter={show}
          onPointerLeave={hide}
        />
      )}
    </div>
  )
}

function MealBlock({
  date,
  entries,
  scale,
  meal,
  compact,
  onRemoveMeal,
}: {
  date: string
  entries: TimelineEntry[]
  scale: Scale
  meal: { start: number; end: number }
  compact: boolean
  onRemoveMeal?: MealAction
}) {
  // Comme dans la vue Liste, seuls les bénévoles présents toute la journée sont
  // comptés au repas ; une bande de demi-journée n'est jamais un convive.
  const eligible = entries.filter((entry) => entry.isMealEligible)
  const included = eligible.filter((entry) => !entry.mealExcluded)
  const excluded = eligible.filter((entry) => entry.mealExcluded)
  const top = ((meal.start - scale.open) / 60) * HOUR_HEIGHT
  const height = ((meal.end - meal.start) / 60) * HOUR_HEIGHT
  const single = included.length === 1 ? included[0] : null
  const mealLabel = single
    ? `Repas : ${single.name}`
    : included.length === 0
      ? 'Repas : personne'
      : `Repas : ${included.length} personnes`

  return (
    // Le bloc ne prend que la largeur de son texte : étiré sur toute la largeur du
    // graphique, il donnait l'impression de remplir la journée.
    <div
      className="absolute left-0 z-20 max-w-full"
      style={{ top, height }}
      title={
        included.length === 0
          ? `Repas ${MEAL_LABEL} — personne`
          : `Repas ${MEAL_LABEL} — ${included.length} personne${
              included.length > 1 ? 's' : ''
            }${single ? ` : ${single.name}` : ''}${
              excluded.length > 0
                ? ` (${excluded.length} sans repas : ${excluded
                    .map((entry) => entry.name)
                    .join(', ')})`
                : ''
            }`
      }
    >
      <div
        className={cn(
          'inline-flex h-full max-w-full items-center rounded-md border border-amber-200 bg-amber-50/95 shadow-sm',
          compact ? 'flex-col justify-center gap-0.5 px-1' : 'gap-1.5 px-2 py-1',
        )}
      >
        {!compact && <UtensilsCrossed className="h-3 w-3 shrink-0 text-amber-700" aria-hidden />}
        <span className={cn('text-sm font-semibold leading-tight text-amber-900', compact ? 'text-center' : 'truncate')}>
          {compact ? <>Repas <span className="block">{included.length}</span></> : mealLabel}
        </span>
        {single?.mealExcluded === false && onRemoveMeal && (
          <button
            type="button"
            onClick={() => onRemoveMeal(single, date)}
            className="rounded p-0.5 text-amber-700/70 transition hover:bg-amber-100 hover:text-amber-900"
            aria-label={`Retirer ${single.name} du repas`}
            title={`Retirer ${single.name} du repas`}
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  )
}

function DayTimeline({
  day,
  onRemoveMeal,
}: {
  day: TimelineDay
  onRemoveMeal?: MealAction
}) {
  const scale = useMemo(() => dayScale(day), [day])
  const placed = useMemo(() => buildSegments(day, scale), [day, scale])

  const lanes = useMemo(() => assignLanes(placed), [placed])
  const chartRef = useRef<HTMLDivElement>(null)
  const [chartWidth, setChartWidth] = useState<number>()

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const observer = new ResizeObserver(([entry]) => setChartWidth(entry.contentRect.width))
    observer.observe(chart)
    return () => observer.disconnect()
  }, [])

  const meal = mealWindow(scale)
  const compactMeal = chartWidth !== undefined && chartWidth < 440
  const mealWidth = meal ? (compactMeal ? COMPACT_MEAL_WIDTH : MEAL_WIDTH) : 0
  const availableWidth = (chartWidth ?? Infinity) - (meal ? mealWidth + MEAL_COLUMN_GAP : 0)
  const laneCount = Math.max(lanes.length, 1)
  const laneWidth = Math.min(MAX_LANE_WIDTH, Math.max(0, availableWidth) / laneCount)
  const bandGap = Math.min(MAX_BAND_GAP, laneWidth / 4)
  const label = laneWidth >= 28 ? 'inline' : laneWidth >= 14 ? 'stacked' : 'hidden'

  const height = ((scale.close - scale.open) / 60) * HOUR_HEIGHT
  const hours = Math.round((scale.close - scale.open) / 60)
  const split = splitAt(scale)
  const splitTop = split === null ? 0 : ((split - scale.open) / 60) * HOUR_HEIGHT

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-stone-200 bg-white">
      <header className="border-b border-stone-200 bg-stone-50/70 px-3 py-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-stone-500">
          {weekdayLabel(day.weekday)}
        </p>
        <p className="text-base font-semibold leading-tight text-stone-900">
          {formatDayDate(day.date)}
        </p>
        <p className="mt-0.5 text-sm text-stone-500">
          {day.opening
            ? `Ouvert de ${day.opening.open} à ${day.opening.close}`
            : 'Horaires non définis'}
        </p>
      </header>

      <div className="flex gap-1 px-2 py-3 sm:px-3">
        <TimeAxis scale={scale} />

        <div ref={chartRef} className="relative flex min-w-0 flex-1" style={{ height, gap: MEAL_COLUMN_GAP }}>
          {/* Grille horaire */}
          {Array.from({ length: hours + 1 }, (_, index) => (
            <div
              key={index}
              className="absolute inset-x-0 border-t border-stone-100"
              style={{ top: index * HOUR_HEIGHT }}
              aria-hidden
            />
          ))}

          {/* Coupure matin / après-midi */}
          {split !== null && (
            <div
              className="absolute inset-x-0 border-t border-dashed border-stone-300"
              style={{ top: splitTop }}
              aria-hidden
            >
              <span className="absolute -top-5 right-0 text-sm font-medium text-stone-500">
                13:00
              </span>
            </div>
          )}

          <div
            className="grid min-w-0"
            style={{
              flexBasis: laneCount * MAX_LANE_WIDTH,
              gridTemplateColumns: `repeat(${laneCount}, minmax(0, 1fr))`,
            }}
          >
            {lanes.map((lane, laneIndex) => (
              <div key={laneIndex} className="relative">
                {lane.map((segment) => (
                  <Band
                    key={segment.key}
                    item={segment}
                    date={day.date}
                    gap={bandGap}
                    label={label}
                    onRemoveMeal={onRemoveMeal}
                  />
                ))}
              </div>
            ))}
          </div>
          {meal && (
            <div className="relative shrink-0" style={{ width: mealWidth }}>
              <MealBlock
                date={day.date}
                entries={day.entries}
                scale={scale}
                meal={meal}
                compact={compactMeal}
                onRemoveMeal={onRemoveMeal}
              />
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

export function DayTimelinePlanning({
  days,
  onRemoveMeal,
}: {
  days: TimelineDay[]
  onRemoveMeal?: MealAction
}) {
  if (days.length === 0) return null

  return (
    <div className="overflow-x-auto">
      <div
        className="grid gap-3"
        style={{
          gridTemplateColumns: days.length === 1
            ? 'minmax(0, 1fr)'
            : `repeat(${days.length}, minmax(15rem, 1fr))`,
        }}
      >
        {days.map((day) => (
          <DayTimeline
            key={day.date}
            day={day}
            onRemoveMeal={day.isPast ? undefined : onRemoveMeal}
          />
        ))}
      </div>
    </div>
  )
}
