// Feature 50: the simple header, in the shape Vinted and Etsy use (see docs/HEADER.md).
//  - Desktop: logo, search, Sell, then icon buttons (Watchlist, Messages, Notifications) and the avatar menu.
//  - Phone: logo with Watchlist and Notifications on top, and a bottom bar: Home, Search, Sell, Inbox, Profile.
// Offers are not a separate icon: they live under Messages (the Offers tab), and the Messages badge counts unread messages
// plus offers that wait on you. Every icon is a real button with an aria-label and a tooltip; badges are plain numbers that
// come from data the app already polls, so this adds no requests.

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }
const svg = (children) => <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...P}>{children}</svg>

export const Icons = {
  heart: svg(<path d="M12 20.2s-7.5-4.4-7.5-10.1A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.5c0 5.7-7.5 10.1-7.5 10.1Z" />),
  chat: svg(<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H8l-4 3.5V6.5Z" />),
  bell: svg(<><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>),
  home: svg(<path d="M4 11 12 4l8 7v8.5a.5.5 0 0 1-.5.5H15v-5.5H9V20H4.5a.5.5 0 0 1-.5-.5V11Z" />),
  search: svg(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>),
  plus: svg(<><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></>),
  user: svg(<><circle cx="12" cy="8.5" r="3.7" /><path d="M4.8 20c.9-3.5 3.8-5.3 7.2-5.3s6.3 1.8 7.2 5.3" /></>),
}

export const countLabel = (n) => (n > 99 ? '99+' : String(n))

/** One icon button: tooltip (title), aria-label that includes the count, and a small number badge when there is one. */
export function HeaderIcon({ label, count = 0, countWord = 'new', active, onClick, children, className = '', ...rest }) {
  const aria = count > 0 ? `${label}, ${count} ${countWord}` : label
  return (
    <button type="button" className={'hdr-icon ' + className + (active ? ' is-active' : '')} aria-label={aria} title={label} aria-current={active ? 'page' : undefined} onClick={onClick} {...rest}>
      {children}
      {count > 0 && <span className="hdr-badge" aria-hidden="true">{countLabel(count)}</span>}
    </button>
  )
}

/** Desktop and phone: the Watchlist heart. Signed-in extras (Messages) come next to it. */
export function WatchlistIcon({ active, onGo }) {
  return <HeaderIcon label="Favorites" className="hdr-watch" active={active} onClick={onGo}>{Icons.heart}</HeaderIcon>
}

export function MessagesIcon({ count, active, onGo }) {
  return <HeaderIcon label="Messages" countWord="need you" className="hdr-msgs" count={count} active={active} onClick={onGo}>{Icons.chat}</HeaderIcon>
}

/** The phone bottom bar. Items keep the .tab-item class the tests and the Hearth theme already style. */
export function PhoneTabBar({ route, accountSection, inbox, profile, onHome, onSearch, onSell, onInbox, onProfile }) {
  const onInboxPage = route.name === 'account' && (accountSection === 'messages' || accountSection === 'offers')
  const items = [
    { key: 'Home', icon: Icons.home, on: onHome, active: route.name === 'home' || route.name === 'search' || route.name === 'category' },
    { key: 'Search', icon: Icons.search, on: onSearch, active: false },
    { key: 'Sell', icon: Icons.plus, on: onSell, active: false },
    { key: 'Inbox', icon: Icons.chat, on: onInbox, active: onInboxPage, badge: inbox, word: 'need you' },
    { key: 'Profile', icon: Icons.user, on: onProfile, active: route.name === 'account' && !onInboxPage, badge: profile, word: 'to look at' },
  ]
  return (
    <nav className="tabbar" aria-label="Primary">
      {items.map((it) => (
        <button type="button" key={it.key} className={'tab-item' + (it.active ? ' is-active' : '')} onClick={it.on} aria-current={it.active ? 'page' : undefined}>
          <span className="tab-icon" aria-hidden="true">{it.icon}{it.badge > 0 && <span className="hdr-badge">{countLabel(it.badge)}</span>}</span>
          <span className="tab-label">{it.key}</span>
          {/* The count is read after the visible word (no aria-label), so the spoken name starts with what sighted users see. */}
          {it.badge > 0 && <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>, {it.badge} {it.word}</span>}
        </button>
      ))}
    </nav>
  )
}

/** The two tabs at the top of the inbox: Messages and Offers (offers are a part of the inbox, not a separate icon). */
export function InboxTabs({ active, unread = 0, pending = 0, go }) {
  const tab = (id, label, n, word, path) => (
    <button type="button" className={active === id ? 'is-active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => go(path)}
      aria-label={n > 0 ? `${label}, ${n} ${word}` : label}>
      {label}{n > 0 && <span className="conv-unread" aria-hidden="true">{countLabel(n)}</span>}
    </button>
  )
  return (
    <nav className="inbox-tabs" aria-label="Inbox">
      {tab('messages', 'Messages', unread, 'unread', '/account/messages')}
      {tab('offers', 'Offers', pending, 'waiting on you', '/account/offers')}
    </nav>
  )
}
