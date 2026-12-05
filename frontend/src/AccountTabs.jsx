import { useEffect, useRef, useState } from 'react'

// Feature 46: the Account section pills, grouped so 22 sections are easy to scan.
// Desktop: one row per group (label + wrapping pills) so nothing is hidden and nothing moves when you switch sections.
// Phone: one swipeable row in the same order, with a soft fade (and a tap-arrow) at whichever edge has more to see.
export const ACCOUNT_GROUPS = [
  { id: 'home', label: '', items: ['overview', 'messages'] },
  { id: 'buying', label: 'Buying', items: ['orders', 'bids', 'offers', 'returns', 'claims', 'favorites', 'following', 'recent', 'searches'] },
  { id: 'selling', label: 'Selling', items: ['dashboard', 'listings', 'settings'] },
  { id: 'account', label: 'Account', items: ['wallet', 'addresses', 'preferences', 'notifications', 'email', 'security', 'support'] },
  { id: 'admin', label: 'Admin', items: ['admin'] },
]

export const groupSections = (sections) => {
  const known = new Set(ACCOUNT_GROUPS.flatMap((g) => g.items))
  const groups = ACCOUNT_GROUPS.map((g) => ({ ...g, items: g.items.filter((s) => sections.includes(s)) })).filter((g) => g.items.length)
  const extra = sections.filter((s) => !known.has(s)) // a section added later still shows up
  if (extra.length) groups.push({ id: 'more', label: 'More', items: extra })
  return groups
}

const arrowStyle = (side) => ({
  position: 'absolute', top: 0, bottom: 4, [side]: 0, width: 34, border: 'none', cursor: 'pointer', padding: 0, color: 'var(--ink, #22180F)', fontSize: 20, fontWeight: 700,
  background: `linear-gradient(to ${side === 'left' ? 'right' : 'left'}, var(--page-bg, #F3E6D4) 55%, rgba(243,230,212,0))`, display: 'flex', alignItems: 'center', justifyContent: side === 'left' ? 'flex-start' : 'flex-end',
})

export function AccountTabs({ sections, phone, render, admin }) {
  const groups = groupSections(sections)
  const ref = useRef(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  const measure = () => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }))
  }
  useEffect(() => {
    if (!phone) return
    measure()
    const el = ref.current
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(measure) : null
    if (ro) ro.observe(el)
    window.addEventListener('resize', measure)
    return () => { if (ro) ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [phone, sections.length])
  const nudge = (dir) => { const el = ref.current; if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.7), behavior: 'smooth' }) }

  if (!phone) {
    return (
      <nav className="account-tabs is-grouped" aria-label="Account sections" style={{ display: 'grid', gap: 8, marginBottom: 16, maxWidth: '100%' }}>
        {groups.map((g) => (
          <div key={g.id} className="account-tab-group" role="group" aria-label={g.label || 'Overview'} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <div className="account-tab-group-label" style={{ width: 64, flexShrink: 0, paddingTop: 11, fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: 'var(--muted, #5C4A3A)' }}>{g.label}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flex: 1, minWidth: 0 }}>{g.items.map((s) => render(s))}</div>
          </div>
        ))}
      </nav>
    )
  }
  // Phone: admins get Admin first, because the far end of a swipe row is where it used to hide.
  const flat = groups.flatMap((g) => g.items)
  const order = admin && flat.includes('admin') ? ['admin', ...flat.filter((s) => s !== 'admin')] : flat
  return (
    <div className="account-tabs-wrap" style={{ position: 'relative', marginBottom: 16 }}>
      <div ref={ref} className="account-tabs is-scroll" tabIndex={0} role="navigation" aria-label="Account sections" onScroll={measure} style={{ display: 'flex', gap: 8, overflowX: 'auto', maxWidth: '100%', WebkitOverflowScrolling: 'touch', paddingBottom: 4, scrollbarWidth: 'none' }}>
        {order.map((s) => render(s))}
      </div>
      {edge.left && <button type="button" className="account-tabs-arrow is-left" aria-label="Scroll sections left" onClick={() => nudge(-1)} style={arrowStyle('left')}>‹</button>}
      {edge.right && <button type="button" className="account-tabs-arrow is-right" aria-label="Scroll sections right" onClick={() => nudge(1)} style={arrowStyle('right')}>›</button>}
    </div>
  )
}
