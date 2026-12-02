import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

export function SectionHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="mb-6 flex items-end justify-between gap-4 sm:mb-8">
    <div className="min-w-0">
      {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
      <h2 className="font-display text-[26px] font-extrabold leading-tight tracking-[-.045em] text-ink sm:text-[34px]">{title}</h2>
    </div>
    {action}
  </div>
}

/** "View all →" link used on the right of a section heading. */
export function SectionLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="group inline-flex shrink-0 items-center gap-1.5 pb-1 text-[13px] font-bold text-brand-600 hover:text-brand-700">
    {children} <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5"/>
  </Link>
}
