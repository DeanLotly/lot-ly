import { useEffect, useRef, useState } from 'react'

// Feature 46: account navigation in the shape shoppers already know (see docs/ACCOUNT-NAV.md).
//  - Desktop: an avatar menu in the header (the handful of links people use daily) and, on the Account page, a plain left sidebar of seven areas.
//  - Phone: a list menu at /account that drills into an area (Purchases, Selling, Favorites, Settings), each level with a back arrow.
// Every one of the 22 section URLs still works; the four hub URLs below are new and only list their sections.

export const ACCOUNT_AREAS = [
  { id: 'overview', label: 'Overview', landing: 'overview', items: ['overview'] },
  { id: 'purchases', label: 'Purchases', hub: 'purchases', landing: 'orders', items: ['orders', 'bids', 'returns', 'claims'], blurb: 'Orders, bids and returns' },
  { id: 'selling', label: 'Selling', hub: 'selling', landing: 'sales', items: ['sales', 'dashboard', 'listings', 'settings'], blurb: 'Sales to ship, dashboard, listings and seller settings' },
  { id: 'messages', label: 'Messages', landing: 'messages', items: ['messages', 'offers'], blurb: 'Messages and offers' },
  { id: 'saved', label: 'Favorites', hub: 'saved', landing: 'favorites', items: ['favorites', 'following', 'recent', 'searches'], blurb: 'Favorites, followed sellers and saved searches' },
  { id: 'wallet', label: 'Wallet', landing: 'wallet', items: ['wallet'] },
  { id: 'settings', label: 'Settings', hub: 'settings-menu', landing: 'settings-menu', items: ['preferences', 'notifications', 'email', 'security', 'addresses', 'support'], blurb: 'Feed, notifications, email, security and addresses' },
]

export const SECTION_HELP = {
  orders: 'Track, return or review what you bought', sales: 'Orders to ship, track and review', bids: 'Auctions you are bidding on', offers: 'Offers you made and received', returns: 'Start or follow a return', claims: 'Buyer Protection claims',
  dashboard: 'Sales, orders to ship and payouts', listings: 'Edit, relist or end your listings', settings: 'Vacation mode, shipping rules and replies',
  favorites: 'Listings you saved', following: 'Sellers you follow', recent: 'Listings you looked at lately', searches: 'Searches you saved, with alerts',
  preferences: 'Tune your feed and categories', notifications: 'What you have been told about', email: 'Which emails we send you', security: 'Password, signing in and deleting your account', addresses: 'Where we ship your orders', support: 'Help and your support tickets',
}

export const HUB_SECTIONS = ACCOUNT_AREAS.filter((a) => a.hub).map((a) => a.hub)
export const areaOf = (section) => ACCOUNT_AREAS.find((a) => a.id === section || a.hub === section || a.items.includes(section)) || ACCOUNT_AREAS[0]
export const pathOf = (section) => (section === 'overview' ? '/account' : '/account/' + section)

const ink = 'var(--ink, #22180F)'
const muted = 'var(--muted, #5C4A3A)'
const accent = 'var(--accent, #9E3B12)'
const border = 'var(--card-border, #E0CDB6)'
const card = 'var(--card-bg, #FBF6EE)'

/** Small bell beside "Settings" when its badge is an unread-notifications count, so the number isn't read as a settings problem. */
const BellMark = () => (
  <svg className="account-badge-bell" aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 6, verticalAlign: '-1px', color: accent }}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
)

const Badge = ({ n, kind }) => (n > 0 ? <span className={'account-badge' + (kind ? ' is-' + kind : '')} style={{ marginLeft: 'auto', background: accent, color: '#FFF8F2', borderRadius: 999, padding: '1px 7px', fontSize: 11, fontWeight: 700, minWidth: 18, textAlign: 'center' }}>{n > 99 ? '99+' : n}{kind === 'notifications' ? <span className="sr-only-badge-label" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}> unread notifications</span> : null}</span> : null)

const kids = (area) => area.items.filter((s) => s !== area.landing || area.items.length > 1)

/** Badge counts per section and per area. */
export const badgeMaps = (counts) => {
  const bySection = { sales: counts.toShip || 0, messages: counts.messages || 0, claims: counts.claims || 0, offers: counts.offersPending || 0, notifications: counts.notifications || 0, admin: counts.admin || 0 }
  const byArea = {}
  for (const a of ACCOUNT_AREAS) byArea[a.id] = a.items.reduce((n, s) => n + (bySection[s] || 0), 0)
  return { bySection, byArea }
}

/** Desktop: the left sidebar. The open area shows its sections underneath; everything else stays a single line. */
export function AccountSidebar({ section, labels, go, isAdmin, counts }) {
  const here = areaOf(section)
  const { bySection, byArea } = badgeMaps(counts || {})
  return (
    <nav className="account-sidebar" aria-label="Account" style={{ position: 'sticky', top: 12 }}>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 }}>
        {ACCOUNT_AREAS.map((a) => {
          const open = a.id === here.id
          const sub = kids(a)
          return (
            <li key={a.id}>
              <button type="button" className={'account-side-link' + (open ? ' is-active' : '')} aria-current={open && (section === a.landing || section === a.hub) ? 'page' : undefined}
                onClick={() => go(pathOf(a.landing))}>
                <span>{a.label}{a.id === 'settings' && !open && byArea.settings > 0 ? <BellMark /> : null}</span><Badge n={open ? 0 : byArea[a.id]} kind={a.id === 'settings' ? 'notifications' : undefined} />
              </button>
              {open && sub.length > 0 && (
                <ul className="account-side-sub" style={{ listStyle: 'none', margin: '2px 0 6px', padding: 0, display: 'grid', gap: 1 }}>
                  {sub.map((s) => (
                    <li key={s}>
                      <button type="button" className={'account-side-sublink' + (section === s ? ' is-active' : '')} aria-current={section === s ? 'page' : undefined} onClick={() => go(pathOf(s))}>
                        <span>{labels[s] || s}</span><Badge n={bySection[s]} kind={s === 'notifications' ? 'notifications' : undefined} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {isAdmin && (
        <div style={{ borderTop: `1px solid ${border}`, marginTop: 10, paddingTop: 10 }}>
          <button type="button" className={'account-side-link' + (section === 'admin' ? ' is-active' : '')} aria-current={section === 'admin' ? 'page' : undefined} onClick={() => go('/account/admin')}>
            <span>Admin</span><Badge n={section === 'admin' ? 0 : bySection.admin} />
          </button>
        </div>
      )}
    </nav>
  )
}

const Row = ({ title, help, badge, badgeKind, onClick, last }) => (
  <button type="button" className="account-list-row" onClick={onClick} style={{ borderBottom: last ? 'none' : `1px solid ${border}` }}>
    <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
      <span style={{ display: 'block', fontSize: 16, fontWeight: 650, color: ink }}>{title}</span>
      {help ? <span style={{ display: 'block', fontSize: 13, color: muted, marginTop: 2 }}>{help}</span> : null}
    </span>
    <Badge n={badge} kind={badgeKind} />
    <span aria-hidden="true" style={{ color: muted, fontSize: 20, marginLeft: 8 }}>›</span>
  </button>
)

/** Phone: the list menu at /account. */
export function AccountListMenu({ go, isAdmin, counts, onLogout }) {
  const { byArea, bySection } = badgeMaps(counts || {})
  const rows = ACCOUNT_AREAS.filter((a) => a.id !== 'overview')
  return (
    <nav className="account-list-menu" aria-label="Account" style={{ background: card, border: `1px solid ${border}`, borderRadius: 14, marginBottom: 16, overflow: 'hidden' }}>
      {rows.map((a, i) => (
        <Row key={a.id} title={a.id === 'settings' && byArea.settings > 0 ? <>{a.label} <BellMark /></> : a.label} help={a.blurb} badge={byArea[a.id]} badgeKind={a.id === 'settings' ? 'notifications' : undefined} onClick={() => go(pathOf(a.hub || a.landing))} last={!isAdmin && !onLogout && i === rows.length - 1} />
      ))}
      {isAdmin && <Row title="Admin" help="Queues, stats and tools" badge={bySection.admin} onClick={() => go('/account/admin')} last={!onLogout} />}
      {onLogout && <button type="button" className="account-list-row" onClick={onLogout} style={{ borderTop: `1px solid ${border}` }}><span style={{ flex: 1, textAlign: 'left', fontSize: 16, fontWeight: 650, color: ink }}>Sign out</span></button>}
    </nav>
  )
}

/** A hub: the sections of one area, in plain words. On a phone it is the second level of the drill-down; on a desktop it is the Settings page. */
export function AccountHub({ hub, labels, go, counts }) {
  const area = ACCOUNT_AREAS.find((a) => a.hub === hub)
  if (!area) return null
  const { bySection } = badgeMaps(counts || {})
  return (
    <section className="account-hub" aria-labelledby="account-hub-h" style={{ background: card, border: `1px solid ${border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 16 }}>
      <h2 id="account-hub-h" style={{ margin: 0, padding: '14px 16px 6px', fontSize: 20, fontWeight: 700, color: ink }}>{area.label}</h2>
      <div style={{ padding: '0 16px 10px', fontSize: 13, color: muted }}>{area.blurb}</div>
      {area.items.map((s, i) => <Row key={s} title={labels[s] || s} help={SECTION_HELP[s]} badge={bySection[s]} badgeKind={s === 'notifications' ? 'notifications' : undefined} onClick={() => go(pathOf(s))} last={i === area.items.length - 1} />)}
    </section>
  )
}

/** Phone: the bar above every page below the list: a back arrow named for where it goes, and the page title. */
export function AccountBackBar({ section, labels, go }) {
  if (section === 'overview') return null
  const area = areaOf(section)
  const isHub = section === area.hub
  const parent = !isHub && area.hub && area.items.includes(section) && area.items.length > 1 ? { label: area.label, to: pathOf(area.hub) } : { label: 'Account', to: '/account' }
  const title = isHub ? area.label : (labels[section] || section)
  return (
    <div className="account-backbar" style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 48, marginBottom: 8 }}>
      <button type="button" className="account-back" onClick={() => go(parent.to)} aria-label={'Back to ' + parent.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 44, padding: '0 10px 0 4px', background: 'none', border: 'none', color: accent, fontSize: 16, fontWeight: 650, cursor: 'pointer' }}>
        <span aria-hidden="true" style={{ fontSize: 26, lineHeight: 1, marginTop: -2 }}>‹</span>{parent.label}
      </button>
      <div style={{ flex: 1, textAlign: 'right', fontSize: 15, fontWeight: 700, color: ink, paddingRight: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
    </div>
  )
}

/** Header avatar menu (desktop). */
export function AccountMenu({ user, go, onLogout, unreadMessages = 0, toShip = 0, showName = true }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const btn = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e) => { if (root.current && !root.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); if (btn.current) btn.current.focus() } }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    const first = root.current && root.current.querySelector('[role="menuitem"]')
    if (first) first.focus()
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])
  const onMenuKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(root.current.querySelectorAll('[role="menuitem"]'))
    const i = items.indexOf(document.activeElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
    items[next].focus()
  }
  const name = user.name || user.email || 'Account'
  const initial = String(name).trim().charAt(0).toUpperCase() || 'A'
  const item = (label, path, extra) => (
    <button key={label} type="button" role="menuitem" className="account-menu-item" onClick={() => { setOpen(false); go(path) }}>
      <span>{label}</span>{extra}
    </button>
  )
  return (
    <div ref={root} className="account-menu" style={{ position: 'relative' }}>
      <button ref={btn} type="button" className="account-menu-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="account-avatar" aria-hidden="true" style={{ position: 'relative' }}>{initial}{toShip > 0 && <span className="account-avatar-dot" style={{ position: 'absolute', top: -3, right: -3, width: 10, height: 10, borderRadius: '50%', background: '#fff8e6', border: '2px solid var(--accent, #9E3B12)', boxSizing: 'border-box' }} />}</span>
        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>Account menu{showName ? ': ' : ''}</span>
        {showName && <span className="account-menu-name">{name}</span>}
        <span aria-hidden="true" style={{ fontSize: 10, opacity: 0.8 }}>▾</span>
      </button>
      {open && (
        <div className="account-menu-panel" role="menu" aria-label="Account" onKeyDown={onMenuKey}>
          {item('Purchases', '/account/orders')}
          {item('Sales', '/account/sales', <Badge n={toShip} />)}
          {item('Following', '/account/following')}
          {item('Favorites', '/account/favorites')}
          {item('Wallet', '/account/wallet')}
          {item('Settings', '/account/settings-menu')}
          {user.is_admin ? item('Admin', '/account/admin') : null}
          <div style={{ borderTop: `1px solid ${border}`, margin: '4px 0' }} />
          <button type="button" role="menuitem" className="account-menu-item" onClick={() => { setOpen(false); onLogout() }}>Sign out</button>
        </div>
      )}
    </div>
  )
}
