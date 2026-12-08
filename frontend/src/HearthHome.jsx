import { CATS, LotPicture, Countdown, PriceView, apiFetch, BidStateBadge, itemPath, lotPhotoAlt } from './lib.jsx'
import { RAIL_SIZES } from '../../shared/image-src.js'
import { HeartIcon } from './Heart50.jsx'
import { useEffect, useRef, useState } from 'react'

export const HEARTH_THEME = 'hearth'

/** Sentinel at the bottom of the category tiles. `past` is true once they have scrolled off the top. */
export function usePastTiles(active) {
  const ref = useRef(null)
  const [past, setPast] = useState(false)
  useEffect(() => {
    if (!active) {
      setPast(false)
      return
    }
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => {
      setPast(entry.boundingClientRect.bottom <= 0 && !entry.isIntersecting)
    }, { threshold: 0 })
    io.observe(el)
    return () => io.disconnect()
  }, [active])
  return [ref, past]
}

const TILE_SWATCH = {
  All: '#F4D7B0',
  Fashion: '#E8B4A2',
  Shoes: '#E08A4C',
  Electronics: '#C5D1B0',
  'Home & Design': '#E8C98A',
  'Toys & Kids': '#F0C3A3',
  Collectibles: '#D9A078',
  Books: '#B7C7B0',
  Sports: '#C8D5C0',
  Vintage: '#E0B07A',
  Art: '#D9B8A6',
  Watches: '#D7C0A6',
}

function IconAll() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
    </svg>
  )
}
function IconFashion() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M8 3 12 6l4-3 3 4-4 3v11H9V10L5 7z" />
    </svg>
  )
}
function IconShoes() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M3 15c4-1 6-5 10-5 3 0 5 2 8 2v3.5A1.5 1.5 0 0 1 19.5 17H5a2 2 0 0 1-2-2z" />
    </svg>
  )
}
function IconElectronics() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="6" width="16" height="11" rx="2" fill="currentColor" />
      <rect x="10" y="18" width="4" height="2" fill="currentColor" />
    </svg>
  )
}
function IconHome() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 11.5 12 5l8 6.5V20h-6v-5H10v5H4z" />
    </svg>
  )
}
function IconToys() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3" fill="currentColor" />
      <path fill="currentColor" d="M7 20v-6a5 5 0 0 1 10 0v6H7z" />
    </svg>
  )
}
function IconCollect() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 8h16v11H4zM7 5h10v3H7z" />
    </svg>
  )
}
function IconBooks() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3V4zm11 16V7a1 1 0 0 1 1-1h2v14h-3z" />
    </svg>
  )
}
function IconSports() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
      <path fill="none" stroke="currentColor" strokeWidth="1.6" d="M12 4c2 3 2 13 0 16M4 12c3-2 13-2 16 0M6.5 7.5c3 2 8 2 11 0M6.5 16.5c3-2 8-2 11 0" />
    </svg>
  )
}
function IconVintage() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="13" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M12 13V9M12 3v2" />
    </svg>
  )
}
function IconArt() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M5 19V6l7-3 7 3v13H5zm2-2h10V7.5L12 5.2 7 7.5V17z" />
    </svg>
  )
}
function IconWatches() {
  return (
    <svg className="cat-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M12 9v3.5l2 1.5M9 3h6M9 21h6" />
    </svg>
  )
}

const CAT_ICONS = {
  All: IconAll,
  Fashion: IconFashion,
  Shoes: IconShoes,
  Electronics: IconElectronics,
  'Home & Design': IconHome,
  'Toys & Kids': IconToys,
  Collectibles: IconCollect,
  Books: IconBooks,
  Sports: IconSports,
  Vintage: IconVintage,
  Art: IconArt,
  Watches: IconWatches,
}

export function AwningStripe() {
  const colors = ['#9E3B12', '#E08A4C', '#F4D7B0', '#2A1C12', '#9E3B12', '#E8C98A', '#E08A4C', '#F4D7B0', '#2A1C12', '#9E3B12', '#E08A4C', '#F4D7B0', '#2A1C12', '#9E3B12', '#E8C98A', '#E08A4C']
  const n = colors.length
  const w = 1600
  const step = w / n
  return (
    <svg className="hearth-awning" viewBox={`0 0 ${w} 56`} width="100%" height="56" preserveAspectRatio="none" aria-hidden="true">
      <rect width={w} height="12" fill="#2A1C12" />
      {colors.map((c, i) => {
        const x = i * step
        const mid = x + step / 2
        return <path key={i} d={`M${x} 12h${step}v22c0 14-${step / 2} 20-${step / 2} 20s-${step / 2} 0-${step / 2}-20V12z`} fill={c} />
      })}
    </svg>
  )
}

export function HearthHero({ listedCount, auctionCount, onShop, onSell }) {
  return (
    <section className="hero-band bleed" aria-label="Welcome">
      <div className="page-shell hero-band-inner">
        <div className="hero-copy">
          <p className="hero-kicker">Buy · Sell · Bid</p>
          <h1 className="hero-title">Your neighborhood market, online.</h1>
          <p className="hero-sub">A warm market for things with a past — clothes, home goods, electronics and the odd treasure.</p>
          <div className="hero-ctas">
            <button type="button" className="hero-cta hero-cta-primary" onClick={onShop}>Start shopping</button>
            <button type="button" className="hero-cta hero-cta-secondary" onClick={onSell}>Sell an item</button>
          </div>
        </div>
        <div className="hero-motifs" aria-hidden="true">
          <svg className="hero-stamp" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="52" fill="none" stroke="#9E3B12" strokeWidth="2" strokeDasharray="3 5" />
            <circle cx="60" cy="60" r="44" fill="none" stroke="#9E3B12" strokeWidth="1" />
            <text x="60" y="56" textAnchor="middle" fill="#9E3B12" fontSize="12" fontFamily="Palatino, Liberation Serif, Georgia, serif" letterSpacing="2">EST.</text>
            <text x="60" y="74" textAnchor="middle" fill="#9E3B12" fontSize="13" fontFamily="Palatino, Liberation Serif, Georgia, serif" letterSpacing="1.5">MARKET</text>
          </svg>
          <svg className="hero-tag" viewBox="0 0 64 80">
            <path d="M32 4c3 0 6 3 6 6 0 2-1 4-3 5l.5 2H42c3 0 6 3 6 6v48c0 3-3 6-6 6H22c-3 0-6-3-6-6V23c0-3 3-6 6-6h6.5L28 15c-2-1-3-3-3-5 0-3 3-6 7-6z" fill="none" stroke="#9E3B12" strokeWidth="2.2" />
            <circle cx="32" cy="10" r="2.2" fill="#9E3B12" />
          </svg>
        </div>
        <div className="hero-stats" role="group" aria-label="Market snapshot">
          <div className="hero-stat">
            <span className="hero-stat-value">{listedCount != null ? Number(listedCount).toLocaleString() : '—'}</span>
            <span className="hero-stat-label">items listed</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-value">{auctionCount != null ? Number(auctionCount).toLocaleString() : '—'}</span>
            <span className="hero-stat-label">auctions live</span>
          </div>
        </div>
      </div>
    </section>
  )
}

export function HearthCategoryTiles({ active, onPick }) {
  return (
    <div className="cat-tiles bleed">
      <div className="page-shell cat-tiles-inner">
        {CATS.map((c) => {
          const Icon = CAT_ICONS[c.id] || IconAll
          const isActive = c.id === active
          return (
            <button
              key={c.id}
              type="button"
              className={'cat-tile' + (isActive ? ' is-active' : '')}
              style={{ '--tile-swatch': TILE_SWATCH[c.id] || '#F4D7B0' }}
              onClick={() => onPick(c)}
            >
              <span className="cat-tile-swatch"><Icon /></span>
              <span className="cat-tile-label">{c.id}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function HearthStickyChips({ active, onPick, visible, floating, pinned }) {
  if (!visible) return null
  return (
    <div className={'cat-bar-sticky bleed' + (floating ? ' is-floating' : '') + (pinned ? ' is-pinned' : '')}>
      <div className="page-shell cat-bar">
        {CATS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={'cat-chip' + (c.id === active ? ' is-active' : '')}
            onClick={() => onPick(c)}
          >
            {c.id}
          </button>
        ))}
      </div>
    </div>
  )
}

function lotPriceCents(lot) {
  return Number(lot && lot.current_bid != null ? lot.current_bid : 0)
}

export function collectHearthSections(lots) {
  const now = Math.floor(Date.now() / 1000)
  const active = (lots || []).filter((l) => !l.status || l.status === 'active')
  const ending = active
    .filter((l) => l.listing_type !== 'fixed' && l.ends_at && l.ends_at > now)
    .sort((a, b) => a.ends_at - b.ends_at)
    .slice(0, 8)
  const listed = active
    .slice()
    .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
    .slice(0, 8)
  const under = active
    .filter((l) => lotPriceCents(l) > 0 && lotPriceCents(l) <= 2000)
    .sort((a, b) => lotPriceCents(a) - lotPriceCents(b))
    .slice(0, 8)
  const bySeller = new Map()
  for (const l of active) {
    if (!l.seller_id) continue
    const rec = bySeller.get(l.seller_id) || { seller_id: l.seller_id, name: l.seller_name || 'Seller', rating: l.seller_rating_avg, count: l.seller_rating_count, lots: [] }
    rec.lots.push(l)
    if (l.seller_name) rec.name = l.seller_name
    if (l.seller_rating_avg) rec.rating = l.seller_rating_avg
    if (l.seller_rating_count) rec.count = l.seller_rating_count
    bySeller.set(l.seller_id, rec)
  }
  const spotlight = [...bySeller.values()].sort((a, b) => b.lots.length - a.lots.length || (b.count || 0) - (a.count || 0))[0] || null
  return { ending, listed, under, spotlight }
}

export function useHearthCounts(listedCount, skip) {
  const [auctionCount, setAuctionCount] = useState(null)
  useEffect(() => {
    if (skip) { setAuctionCount(null); return }
    let dead = false
    apiFetch('/api/lots?type=auction&limit=1')
      .then((r) => r.json())
      .then((d) => { if (!dead) setAuctionCount(d && typeof d.total === 'number' ? d.total : (d && d.lots && d.lots.length) || 0) })
      .catch(() => { if (!dead) setAuctionCount(null) })
    return () => { dead = true }
  }, [skip])
  return { listedCount, auctionCount }
}


export function HearthRail({ children }) {
  const ref = useRef(null)
  const [canL, setCanL] = useState(false)
  const [canR, setCanR] = useState(false)
  const update = () => {
    const el = ref.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    setCanL(el.scrollLeft > 8)
    setCanR(max > 8 && el.scrollLeft < max - 8)
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    if (ro) ro.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    const t = requestAnimationFrame(update)
    return () => {
      if (ro) ro.disconnect()
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      cancelAnimationFrame(t)
    }
  }, [children])
  const scrollBy = (dir) => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: dir * Math.min(el.clientWidth * 0.75, 400), behavior: 'smooth' })
  }
  return (
    <div className={'hearth-rail' + (canL ? ' has-left' : '') + (canR ? ' has-right' : '')}>
      <button type="button" className="hearth-rail-arrow is-left" aria-label="Scroll left" hidden={!canL} onClick={() => scrollBy(-1)}>‹</button>
      <div className="hearth-rail-track" ref={ref}>{children}</div>
      <button type="button" className="hearth-rail-arrow is-right" aria-label="Scroll right" hidden={!canR} onClick={() => scrollBy(1)}>›</button>
    </div>
  )
}

function RailCard({ lot, onOpen, watched, onWatch }) {
  return (
    <div className="hearth-rail-card lot-card">
      <div className="hearth-rail-photo lot-photo">
        <LotPicture keys={lot.image_keys} lot={lot} alt={lotPhotoAlt(lot, 0)} sizes={RAIL_SIZES} />
        <span className={'lot-badge ' + (lot.listing_type === 'fixed' ? 'is-buynow' : 'is-auction')}>
          {lot.listing_type === 'fixed' ? 'Buy now' : 'Auction'}
        </span>
        {lot.my_bid_state ? <span style={{ position: 'absolute', top: 36, left: 8 }}><BidStateBadge lot={lot} /></span> : null}
        {onWatch && (
          <button type="button" className={'watch-btn' + (watched ? ' is-on' : '')} aria-label={watched ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={!!watched} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onWatch(lot.id) }}>
            <HeartIcon on={watched} />
          </button>
        )}
      </div>
      <div className="hearth-rail-meta">
        <div className="lot-title"><a href={itemPath(lot)} className="lot-card-open" onClick={(e) => { e.preventDefault(); onOpen(lot) }}>{lot.title}</a></div>
        <div className="hearth-rail-price"><PriceView lot={lot} compact />{lot.listing_type !== 'fixed' ? <span className="rail-count"><Countdown endsAt={lot.ends_at} /></span> : null}</div>
      </div>
    </div>
  )
}

function RailPlaceholders() {
  return (
    <div className="hearth-rail-track" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="hearth-rail-card is-placeholder">
          <div className="hearth-rail-photo" />
          <div className="hearth-rail-meta">
            <div className="ph-line" />
            <div className="ph-line short" />
          </div>
        </div>
      ))}
    </div>
  )
}

function Band({ parchment, kicker, title, extra, children }) {
  if (!children) return null
  return (
    <section className={'hearth-band bleed ' + (parchment ? 'hearth-band-parchment' : 'hearth-band-cream')}>
      <div className="page-shell hearth-band-head">
        {kicker ? <p className="hearth-kicker">{kicker}</p> : null}
        <h2 className="hearth-heading">{title}</h2>
        {extra}
      </div>
      <div className="page-shell">{children}</div>
    </section>
  )
}

function railFor(list, { onOpen, onWatch, watch }) {
  if (!list || !list.length) return null
  return (
    <HearthRail>
      {list.map((lot) => <RailCard key={lot.id} lot={lot} onOpen={onOpen} watched={watch && watch.includes(lot.id)} onWatch={onWatch} />)}
    </HearthRail>
  )
}

export function HearthMarketSections({ lots, spotlightLots, loading, onOpen, onWatch, watch, onSeller, recentLots, because }) {
  const data = collectHearthSections(lots)
  const showPlaceholders = loading && !(lots && lots.length)
  const handlers = { onOpen, onWatch, watch }
  const recent = (recentLots || []).filter((l) => l && l.id).slice(0, 8)
  const nowS = Math.floor(Date.now() / 1000)
  const spot = (spotlightLots || []).filter((l) => l && l.id && Number(l.spotlight_until) > nowS).slice(0, 12)
  const becauseLots = because && because.lots ? because.lots.filter((l) => l && l.id).slice(0, 8) : []
  return (
    <div className="hearth-sections">
      {(showPlaceholders || data.ending.length > 0) && (
        <Band kicker="Going, going" title="Ending soon">
          {showPlaceholders ? <RailPlaceholders /> : railFor(data.ending, handlers)}
        </Band>
      )}
      <Band parchment kicker="New today" title="Just listed">
        {showPlaceholders ? <RailPlaceholders /> : railFor(data.listed, handlers)}
      </Band>
      {!showPlaceholders && spot.length > 0 && (
        <Band kicker="Picked by sellers" title="Spotlight">
          {railFor(spot, handlers)}
        </Band>
      )}
      {recent.length > 0 && (
        <Band kicker="Back again" title="Recently viewed">
          {railFor(recent, handlers)}
        </Band>
      )}
      {becauseLots.length > 0 && (
        <Band parchment kicker="Picked for you" title={because.title || 'Because you favorited a listing'}>
          {railFor(becauseLots, handlers)}
        </Band>
      )}
      <Band kicker="Little finds" title="Under $20">
        {showPlaceholders ? <RailPlaceholders /> : (data.under.length ? railFor(data.under, handlers) : <div className="hearth-rail-empty">Nothing under $20 right now.</div>)}
      </Band>
      <Band
        parchment
        kicker="Featured shop"
        title={data.spotlight ? data.spotlight.name : 'Featured shop'}
        extra={data.spotlight ? (
          <button type="button" className="hearth-spotlight-link" onClick={() => onSeller && onSeller(data.spotlight.seller_id)}>
            {data.spotlight.count > 0 ? `★ ${Number(data.spotlight.rating).toFixed(1)} · ` : ''}{data.spotlight.lots.length} items in this market · Visit shop
          </button>
        ) : null}
      >
        {showPlaceholders ? <RailPlaceholders /> : (data.spotlight && data.spotlight.lots.length ? railFor(data.spotlight.lots.slice(0, 8), handlers) : null)}
      </Band>
    </div>
  )
}

export function EmptyState({ title, body, action }) {
  return (
    <div className="empty-state">
      <svg className="empty-state-art" viewBox="0 0 160 80" aria-hidden="true">
        <path d="M10 20h140v8H10z" fill="#2A1C12" />
        <path d="M18 28h20v18c0 8-10 8-10 8s-10 0-10-8V28z" fill="#9E3B12" />
        <path d="M38 28h20v18c0 8-10 8-10 8s-10 0-10-8V28z" fill="#E08A4C" />
        <path d="M58 28h20v18c0 8-10 8-10 8s-10 0-10-8V28z" fill="#F4D7B0" />
        <path d="M78 28h20v18c0 8-10 8-10 8s-10 0-10-8V28z" fill="#2A1C12" />
        <path d="M98 28h20v18c0 8-10 8-10 8s-10 0-10-8V28z" fill="#9E3B12" />
        <path d="M118 28h20v18c0 8-10 8-10 8s-10 0-10-8V28z" fill="#E8C98A" />
        <rect x="28" y="52" width="104" height="20" rx="4" fill="#FBF6EE" stroke="#E0CDB6" />
        <path d="M120 58l10 0 0 8-4 4-6 0z" fill="none" stroke="#9E3B12" strokeWidth="1.4" />
      </svg>
      {title ? <div className="empty-state-title">{title}</div> : null}
      {body ? <div className="empty-state-body">{body}</div> : null}
      {action || null}
    </div>
  )
}
