import { useCallback, useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useT } from '../i18n/useT'

/**
 * Advances `index` by itself every `interval` ms while `active` is true.
 * Stops while the tab is in the background and for people who asked their
 * device to reduce motion. Returns the index, a setter and pause controls.
 */
export function useAutoAdvance(count: number, interval: number, active = true) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const reducedMotion = useRef(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => { if (index >= count) setIndex(0) }, [count, index])
  useEffect(() => {
    if (!active || paused || count < 2 || reducedMotion.current) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((current) => (current + 1) % count)
    }, interval)
    return () => window.clearInterval(timer)
    // `index` is listed so a manual change restarts the countdown.
  }, [active, paused, count, interval, index])

  const go = useCallback((next: number) => setIndex(((next % count) + count) % count), [count])
  return { index: Math.min(index, Math.max(0, count - 1)), go, setPaused }
}

/** True while the element is on screen. Used to run slideshows only where the customer can see them. */
export function useInView<T extends Element>() {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') { setInView(true); return }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, inView }
}

/** Left/right swipe on touch screens. */
function useSwipe(onPrevious: () => void, onNext: () => void) {
  const startX = useRef<number | null>(null)
  return {
    onTouchStart: (event: TouchEvent) => { startX.current = event.touches[0].clientX },
    onTouchEnd: (event: TouchEvent) => {
      if (startX.current === null) return
      const distance = event.changedTouches[0].clientX - startX.current
      startX.current = null
      if (Math.abs(distance) > 40) (distance > 0 ? onPrevious : onNext)()
    },
  }
}

/**
 * Product image gallery. With more than one image it moves to the next image
 * by itself; hovering, focusing or touching it pauses the movement, and the
 * arrows, dots and thumbnails let the customer choose an image directly.
 */
export function ImageCarousel({ images, alt, interval = 4000, thumbnails = false, className = '', children }: {
  images: string[]
  alt: string
  interval?: number
  thumbnails?: boolean
  className?: string
  /** Overlay content such as a discount badge. */
  children?: ReactNode
}) {
  const t = useT()
  const [failed, setFailed] = useState<string[]>([])
  const usable = images.filter((src) => !failed.includes(src))
  const { index, go, setPaused } = useAutoAdvance(usable.length, interval)
  const swipe = useSwipe(() => go(index - 1), () => go(index + 1))
  const many = usable.length > 1

  return <div className={className}>
    <div className="group/gallery relative overflow-hidden rounded-[24px] bg-canvas" data-testid="image-carousel" data-index={index}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={(event) => { if ((event.target as HTMLElement).matches(':focus-visible')) setPaused(true) }} onBlur={() => setPaused(false)} {...swipe}>
      <div className="relative aspect-square">
        {usable.length === 0 && <div className="absolute inset-0 bg-slate-100"/>}
        {usable.map((src, position) => <img key={src} src={src} alt={position === index ? alt : ''} aria-hidden={position !== index}
          loading={position === 0 ? 'eager' : 'lazy'} onError={() => setFailed((current) => [...current, src])}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out ${position === index ? 'opacity-100' : 'opacity-0'}`}/>)}
      </div>
      {children}
      {many && <>
        <button type="button" onClick={() => go(index - 1)} aria-label={t('previous')}
          className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink shadow-card transition hover:bg-white lg:opacity-0 lg:group-hover/gallery:opacity-100 lg:focus-visible:opacity-100"><ChevronLeft size={19}/></button>
        <button type="button" onClick={() => go(index + 1)} aria-label={t('next')}
          className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink shadow-card transition hover:bg-white lg:opacity-0 lg:group-hover/gallery:opacity-100 lg:focus-visible:opacity-100"><ChevronRight size={19}/></button>
        <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
          {usable.map((src, position) => <button key={src} type="button" onClick={() => go(position)} aria-label={t('showImage', { n: position + 1 })} aria-current={position === index}
            className={`h-1.5 rounded-full transition-all duration-300 ${position === index ? 'w-6 bg-white' : 'w-1.5 bg-white/60 hover:bg-white'}`}/>)}
        </div>
        <span className="sr-only" aria-live="polite">{t('imageOf', { n: index + 1, total: usable.length })}</span>
      </>}
    </div>
    {thumbnails && many && <div className="no-scrollbar mt-3 flex gap-2.5 overflow-x-auto pb-1">
      {usable.map((src, position) => <button key={src} type="button" onClick={() => go(position)} aria-label={t('showImage', { n: position + 1 })}
        className={`h-[68px] w-[68px] shrink-0 overflow-hidden rounded-xl border-2 transition ${position === index ? 'border-brand-600' : 'border-transparent opacity-70 hover:opacity-100'}`}>
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover"/>
      </button>)}
    </div>}
  </div>
}
