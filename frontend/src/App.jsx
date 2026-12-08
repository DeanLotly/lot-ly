import { SalesTabs } from './SalesTabs49.jsx'
import { rulesOf } from '../../shared/combined-shipping.js'
import { MoreFromSeller, FavoriteRows } from './SellerMore51.jsx'
import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import { flushSync } from 'react-dom'
import NativeBridge, { markEngaged, unregisterNativePush, nativePlatform } from './native.jsx'
import { InstallHint, registerServiceWorker, reloadWithWaitingWorker } from './pwa.jsx'
import { ResetPasswordPage, VerifyEmailPage, UnsubscribePage, VerifyBanner, EmailSettings, SecuritySettings } from './AuthPages.jsx'
import { TwoStepLoginModal } from './TwoStep73.jsx'
import { SiteFooter } from './SiteFooter.jsx'
import { HearthHero, HearthCategoryTiles, HearthStickyChips, HearthMarketSections, EmptyState, AwningStripe, useHearthCounts, usePastTiles } from './HearthHome.jsx'
import { PAGE_META, isInfoRoute } from './page-meta.js'
import { InformPrompt } from './Inform69.jsx'
import { SpotlightCard, withSpotlightFirst, captureInviteRef, inviteRef, clearInviteRef, loadSpotlightStatus } from './Spotlight62.jsx'

if (typeof window !== 'undefined') captureInviteRef()
import { helpStaticMeta } from '../../shared/help.js'
import {
  API,
  usePublicConfig,
  authHeaders,
  getToken,
  apiFetch,
  apiJson,
  sessionListeners,
  clearStoredSession,
  CATS,
  LIMIT,
  DEFAULT_FILTERS,
  ACCOUNT_LABELS,
  LotGrid,
  LotCard,
  SearchBox,
  RECENT_LOTS_KEY,
  RECENT_SEARCH_KEY,
  writeJsonKey,
  loadLocalRecentLots,
  pushLocalRecentLot,
  loadLocalSearches,
  pushLocalSearch,
  parseTiers,
  parsePath,
  filtersFromSearch,
  filtersActive,
  SaveSearchButton,
  uploadListingPhoto,
  browsePath,
  itemPath,
  shopPath,
  matchesItemParam,
  FilterBar,
  ListingSuccess,
  SellerPage,
  FollowingShops,
  LotDetail,
  ReportModal,
  NotificationBell,
  money,
  StatTile,
  getCatalogNotice,
  subscribeCatalogNotice,
  groupOfferChains,
  useLockBody,
  useFocusTrap,
  pageShellStyle,
  packMasonry,
  useLayoutMedia,
  SITE_ORIGIN,
} from './lib.jsx'

const HelpPages = lazy(() => import('./HelpPages.jsx').then((m) => ({ default: m.HelpPages })))
const SupportInbox = lazy(() => import('./SupportInbox.jsx').then((m) => ({ default: m.SupportInbox })))
const CreateModal = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.CreateModal })))
const CheckoutModal = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.CheckoutModal })))
const PayoutsPage = lazy(() => import('./PayoutsPages.jsx').then((m) => ({ default: m.PayoutsPage })))
import { AccountEmpty, FirstRun } from './Empty50.jsx'
import { WatchlistIcon, MessagesIcon, PhoneTabBar, InboxTabs } from './HeaderNav50.jsx'
import { CartIcon, CartPage, useCart } from './Cart60.jsx'
import { AccountSidebar, AccountListMenu, AccountHub, AccountBackBar, AccountMenu, HUB_SECTIONS } from './AccountNav.jsx'
const AdminConsole = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.AdminConsole })))
const SellerDashboard = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.SellerDashboard })))
const MyListings = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.MyListings })))
const RelistModal = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.RelistModal })))
const ReturnsPage = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.ReturnsPage })))
const OrderDetails = lazy(() => import('./Details50.jsx').then((m) => ({ default: m.OrderDetails })))
const OrderCard = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.OrderCard })))
const AddressBook = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.AddressBook })))
const NotificationsPage = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.NotificationsPage })))
const ConversationList = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.ConversationList })))
const MessageThread = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.MessageThread })))
const WalletPage = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.WalletPage })))
const OfferChainCard = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.OfferChainCard })))
const SavedSearchesPage = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.SavedSearchesPage })))
const SellerSettings = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.SellerSettings })))
import { FeedOnboardingSheet, FeedPrefsPage } from './FeedOnboarding.jsx'
import TurnstileBox from './Turnstile.jsx'
import { stockPayload } from './Variations.jsx'
import { scheduleBody } from './Listing42.jsx'
const ClaimModal = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.ClaimModal })))
const ClaimList = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.ClaimList })))
const ClaimDetail = lazy(() => import('./AccountKit.jsx').then((m) => ({ default: m.ClaimDetail })))
const Fallback = () => <div style={{ padding: 24, color: '#6b6b6b', fontSize: 14 }}>Loading…</div>

function readLotBoot() {
  if (typeof document === 'undefined') return null
  const el = document.getElementById('lot-boot')
  if (!el || !el.textContent) return null
  try {
    const data = JSON.parse(el.textContent)
    if (!data || !data.lot) return null
    const path = (window.location.pathname || '').replace(/\/+$/, '') || '/'
    if (!path.startsWith('/item/')) return null
    const id = path.slice('/item/'.length)
    if (!id || !matchesItemParam(data.lot, id)) return null
    return data
  } catch {
    return null
  }
}

// A category page opened directly (a shared link, a search result, a refresh) must start in the results view.
// Starting from the home layout and switching a moment later made the whole page jump.
function initialFilters() {
  const f = filtersFromSearch(window.location.search)
  const r = parsePath(window.location.pathname, window.location.search)
  if (r.name === 'category') f.category = r.category || ''
  return f
}

export default function App() {
  const [lots, setLots] = useState([])
  const [spotlightLots, setSpotlightLots] = useState([])
  const [ended, setEnded] = useState([])
  const [myLots, setMyLots] = useState([])
  const [myBids, setMyBids] = useState([])
  const [offers, setOffers] = useState([])
  const [orders, setOrders] = useState([])
  const [ordersLoaded, setOrdersLoaded] = useState(false)
  const [convs, setConvs] = useState([])
  const [convsLoaded, setConvsLoaded] = useState(false)
  const [unreadTotal, setUnreadTotal] = useState(0)
  const [showingArchived, setShowingArchived] = useState(false)
  const showingArchivedRef = useRef(false)
  const [swUpdate, setSwUpdate] = useState(null)
  const [claims, setClaims] = useState([])
  const [claimsLoaded, setClaimsLoaded] = useState(false)
  const [openClaimId, setOpenClaimId] = useState(null)
  const [claimOrder, setClaimOrder] = useState(null)
  const [adminClaims, setAdminClaims] = useState([])
  const [stats, setStats] = useState(null)
  const [statsLoaded, setStatsLoaded] = useState(false)
  const [selected, setSelected] = useState(() => (readLotBoot() && readLotBoot().lot) || null)
  const [similarLots, setSimilarLots] = useState(() => (readLotBoot() && readLotBoot().similar) || [])
  const [moreFromSeller, setMoreFromSeller] = useState(() => (readLotBoot() && readLotBoot().more_from_seller) || [])
  const [recentLots, setRecentLots] = useState(() => loadLocalRecentLots())
  const [becauseRail, setBecauseRail] = useState(null)
  const [wallet, setWallet] = useState(null)
  const [likerOffer, setLikerOffer] = useState(null)
  const [acceptedOffer, setAcceptedOffer] = useState(null)
  const [recentSearches, setRecentSearches] = useState(() => loadLocalSearches())
  const [watch, setWatch] = useState(() => {
    try { return JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { return [] }
  })
  const [watchLots, setWatchLots] = useState([])
  const [toast, setToast] = useState('')
  const [checkout, setCheckout] = useState(null)
  const [bundleSeed, setBundleSeed] = useState(null)
  const [shopBundleCart, setShopBundleCart] = useState(null)
  const [bundleQuote, setBundleQuote] = useState(null)
  const [bundleQuoteError, setBundleQuoteError] = useState('')
  const [reportTarget, setReportTarget] = useState(null)
  const [adminReports, setAdminReports] = useState([])
  const [adminView, setAdminView] = useState('claims')
  const [loc, setLoc] = useState(() => window.location.pathname + window.location.search)
  const [filters, setFilters] = useState(() => initialFilters())
  const [searchInput, setSearchInput] = useState(() => initialFilters().q || '')
  const [lotTotal, setLotTotal] = useState(0)
  const [lotHasMore, setLotHasMore] = useState(false)
  const [lotCursor, setLotCursor] = useState(null)
  const lotCursorRef = useRef(null)
  const [lotsLoading, setLotsLoading] = useState(true)
  const [lotsLoadingMore, setLotsLoadingMore] = useState(false)
  const [itemError, setItemError] = useState('')
  const sentinelRef = useRef(null)
  const lotSeq = useRef(0)
  const route = parsePath(loc.split('?')[0] || '/', loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
  const tab = (route.name === 'search' || route.name === 'category') ? 'home' : (route.name === 'shop' ? 'seller' : route.name)
  const hearthCounts = useHearthCounts(lotTotal, tab === 'item' || tab === 'seller')
  const accountSection = route.name === 'account' ? route.section : 'overview'
  const orderDetailId = route.name === 'account' && route.section === 'orders' ? (route.orderId || null) : null
  const [detailExtra, setDetailExtra] = useState(null)
  const cat = (CATS.find(c => (c.slugs || [])[0] === filters.category) || {}).id || (filters.category ? filters.category : 'All')
  const showTiles = tab === 'home' && !filtersActive(filters)
  const [tilesSentinelRef, pastTiles] = usePastTiles(showTiles)
  const showChips = (tab === 'home' || tab === 'following' || tab === 'watchlist') && (filtersActive(filters) || !showTiles || pastTiles)
  const chipsFloating = showTiles && pastTiles
  const [showCreate, setShowCreate] = useState(false)
  const [listingSuccess, setListingSuccess] = useState(null)
  const [relistTarget, setRelistTarget] = useState(null)
  const [editLot, setEditLot] = useState(null)
  const [savedSearches, setSavedSearches] = useState([])
  const [user, setUser] = useState(null)
  const cart = useCart({ user, onToast: (m) => { setToast(m); setTimeout(() => setToast(''), 3000) } })
  const [homeFeed, setHomeFeed] = useState(() => {
    try { return sessionStorage.getItem('lotly-home-feed') === 'newest' ? 'newest' : 'for_you' } catch { return 'for_you' }
  })
  const [feedLots, setFeedLots] = useState([])
  const [feedTotal, setFeedTotal] = useState(0)
  const [feedHasMore, setFeedHasMore] = useState(false)
  const [feedLoading, setFeedLoading] = useState(false)
  const [feedLoadingMore, setFeedLoadingMore] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [gridMinH, setGridMinH] = useState(0)
  const gridSlotRef = useRef(null)
  const holdLotsRef = useRef(null)
  const browseLotsRef = useRef([])
  const useFeedRef = useRef(false)
  const [holdRev, setHoldRev] = useState(0)
  const feedCursorRef = useRef(null)
  const feedSeq = useRef(0)
  const [showAuth, setShowAuth] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifItems, setNotifItems] = useState([])
  const [notifLoaded, setNotifLoaded] = useState(false)
  const [notifHasMore, setNotifHasMore] = useState(false)
  const [notifPage, setNotifPage] = useState(1)
  const [notifLoadingMore, setNotifLoadingMore] = useState(false)
  const [unreadNotifs, setUnreadNotifs] = useState(0)
  // Feature 48: paid orders the member still has to ship. Set from /api/orders (right after a sale or a shipment) and from the notification poll.
  const [toShip, setToShip] = useState(0)
  const [offersPending, setOffersPending] = useState(0)
  const [offersFresh, setOffersFresh] = useState(false)
  const [catalogNotice, setCatalogNotice] = useState(getCatalogNotice())
  useEffect(() => subscribeCatalogNotice(setCatalogNotice), [])
  useLockBody(!!showAuth)
  const authRef = useRef(null)
  useFocusTrap(!!showAuth, authRef, { onEscape: () => setShowAuth(false) })
  useEffect(() => {
    const onClear = () => {
      setUser(null)
      setWatch([])
      setWatchLots([])
      setOrders([])
      setOrdersLoaded(false)
      setOffers([])
      setMyLots([])
      setMyBids([])
      setConvs([])
      setStats(null)
      setStatsLoaded(false)
      setClaims([])
      setUnreadTotal(0)
      setUnreadNotifs(0)
      setToShip(0)
      setOffersPending(0)
      setOffersFresh(false)
      setNotifItems([])
      setNotifOpen(false)
      setSavedSearches([]); setBecauseRail(null)
      setEditLot(null)
      setWallet(null)
      setLikerOffer(null)
      setRecentLots(loadLocalRecentLots())
    }
    sessionListeners.add(onClear)
    return () => sessionListeners.delete(onClear)
  }, [])
  const [authMode, setAuthMode] = useState('login')
  const [authIntent, setAuthIntent] = useState('default')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authName, setAuthName] = useState('')
  const [tsToken, setTsTokenState] = useState('')
  const tsRef = useRef('')
  const setTsToken = (v) => { tsRef.current = v; setTsTokenState(v) }
  const [tsNonce, setTsNonce] = useState(0)
  const publicCfg = usePublicConfig({ defer: true })
  const tsKey = (publicCfg && publicCfg.turnstile_site_key) || ''
  const [authError, setAuthError] = useState('')
  const [twoStepChallenge, setTwoStepChallenge] = useState('')

  const itemBgRef = useRef(null)

  const go = (path, replace = false) => {
    const next = path || '/'
    if ((window.location.pathname + window.location.search) === next) {
      setLoc(next)
      return
    }
    const fromItem = /^\/item\//.test(window.location.pathname)
    const toItem = /^\/item\//.test((next.split('?')[0] || '/'))
    if (fromItem && toItem) replace = true
    let state = { fromApp: true }
    if (toItem) {
      const prev = window.history.state || {}
      const bg = fromItem
        ? (prev.itemBg || itemBgRef.current)
        : { path: window.location.pathname + window.location.search || '/', scroll: window.scrollY || window.pageYOffset || 0 }
      if (!fromItem) itemBgRef.current = bg
      state = { fromApp: true, lotOverlay: true, itemBg: bg }
    }
    window.history[replace ? 'replaceState' : 'pushState'](state, '', next)
    setLoc(next)
  }

  const applyFilters = (next, replace = false) => {
    const f = { ...DEFAULT_FILTERS, ...next }
    const jump = tab === 'home' && filtersActive(filters) !== filtersActive(f)
    const apply = () => {
      setFilters(f)
      setSearchInput(f.q || '')
      go(browsePath(f), replace)
    }
    if (jump) {
      if (gridSlotRef.current) setGridMinH(gridSlotRef.current.offsetHeight)
      holdLotsRef.current = browseLotsRef.current
      if (filtersActive(f)) feedSeq.current += 1 // ignore any in-flight For you response
      flushSync(apply)
      window.scrollTo(0, 0)
    } else {
      apply()
    }
  }

  useEffect(() => {
    const onPop = () => setLoc(window.location.pathname + window.location.search)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    const path = (loc.split('?')[0] || '')
    if (path === '/bundle' || path === '/bundles') go('/cart', true)
  }, [loc])
  // Feature 61: move a leftover bundle tray into the cart, once, then forget it.
  const trayMigrated = useRef(false)
  useEffect(() => {
    if (trayMigrated.current) return
    let raw = null
    try { raw = sessionStorage.getItem('lotly-bundle-tray') } catch { trayMigrated.current = true; return }
    if (!raw) { trayMigrated.current = true; return }
    trayMigrated.current = true
    let v = null
    try { v = JSON.parse(raw) } catch { v = null }
    try { sessionStorage.removeItem('lotly-bundle-tray') } catch {}
    setShopBundleCart(null)
    const items = (v && Array.isArray(v.items)) ? v.items : []
    if (!items.length) return
    ;(async () => {
      for (const it of items) {
        if (!it || !it.id) continue
        await cart.add({
          id: it.id, title: it.title, image_keys: it.image_keys, seller_id: v.sellerId, seller_name: v.sellerName,
          current_bid: it.current_bid != null ? it.current_bid : it.price, listing_type: 'fixed', status: 'active',
        }, { variantId: it.variant_id })
      }
    })()
  }, [cart])

  useEffect(() => {
    if (route.name === 'home' || route.name === 'search' || route.name === 'category') {
      const f = filtersFromSearch(loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
      if (route.name === 'category') f.category = route.category || ''
      const jump = (route.name === 'home' || route.name === 'search' || route.name === 'category') && filtersActive(filters) !== filtersActive(f)
      if (jump) {
        if (gridSlotRef.current) setGridMinH(gridSlotRef.current.offsetHeight)
        holdLotsRef.current = browseLotsRef.current
        if (filtersActive(f)) feedSeq.current += 1
        flushSync(() => { setFilters(f); setSearchInput(f.q || '') })
        window.scrollTo(0, 0)
      } else {
        setFilters(f)
        setSearchInput(f.q || '')
      }
    }
  }, [loc, route.name, route.category])

  useEffect(() => {
    if (route.name === 'account' && !getToken()) setShowAuth(true)
  }, [route.name])

  useEffect(() => {
    if (route.name === 'account' && /[?&]payment=(success|cancelled)/.test(loc)) {
      const q = new URLSearchParams(loc.slice(loc.indexOf('?')))
      if (q.get('payment') === 'success') {
        setToast('Thanks! Your payment is being confirmed. This order will update in a moment.')
        ;[0, 3000, 7000, 12000].forEach(ms => setTimeout(() => loadOrders(), ms))
      } else setToast('Payment cancelled. You can finish it any time from Orders with Pay now.')
      setTimeout(() => setToast(''), 5000)
      go('/account/orders', true)
    }
    // Feature 48: the seller's order list is Selling > Sales now. An old /account/orders?view=selling link lands there.
    if (route.name === 'account' && route.section === 'orders' && /[?&]view=(selling|sales)\b/.test(loc)) go('/account/sales', true)
    if (route.name === 'home' && loc.includes('forgot=1')) { setAuthMode('forgot'); setShowAuth(true); go('/', true) }
  }, [loc])

  // The debounce below must read the filters as they are when it fires, not when typing started: a quick filter
  // click (Buy now, a price cap) in between would otherwise be overwritten by the stale copy.
  const liveSearchRef = useRef({})
  liveSearchRef.current = { filters, routeName: route.name }
  useEffect(() => {
    const t = setTimeout(() => {
      const { filters: cur, routeName } = liveSearchRef.current
      if ((searchInput || '') === (cur.q || '')) return
      if (routeName === 'account' || routeName === 'watchlist' || routeName === 'seller' || routeName === 'shop') {
        applyFilters({ ...DEFAULT_FILTERS, q: searchInput }, true)
        return
      }
      applyFilters({ ...cur, q: searchInput }, true)
    }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  const openLot = (lotOrId) => {
    const id = typeof lotOrId === 'string' ? lotOrId : lotOrId && lotOrId.id
    if (!id) return
    if (typeof lotOrId === 'object') setSelected(lotOrId)
    go(typeof lotOrId === 'object' ? itemPath(lotOrId) : '/item/' + encodeURIComponent(id))
  }

  const closeLot = () => {
    setSelected(null)
    setItemError('')
    const st = window.history.state || {}
    const bg = st.itemBg || itemBgRef.current
    if (bg && bg.path) itemBgRef.current = bg
    const dest = (bg && bg.path) || '/'
    if (st.lotOverlay && st.fromApp && st.itemBg && window.history.length > 1) window.history.back()
    else go(dest, true)
  }

  const slimBundleLot = (lot) => ({
    id: lot.id,
    title: lot.title,
    image_keys: lot.image_keys,
    current_bid: lot.current_bid,
    variant_id: lot.variant_id || null,
    variant_label: lot.variant_label || null,
    shipping_type: lot.shipping_type,
    shipping_cents: lot.shipping_cents,
    seller_id: lot.seller_id,
    listing_type: lot.listing_type,
    status: lot.status || 'active',
  })
  const bundleVariants = (cart) => {
    const out = {}
    for (const i of (cart && cart.items) || []) if (i.variant_id) out[i.id] = i.variant_id
    return Object.keys(out).length ? out : undefined
  }
  const showToast = (msg, ms) => { setToast(msg); setTimeout(() => setToast(''), ms || 2500) }
  const setBundleAndPersist = (next) => {
    setShopBundleCart(next)
    try {
      if (next && next.sellerId) sessionStorage.setItem('lotly-bundle-tray', JSON.stringify(next))
      else sessionStorage.removeItem('lotly-bundle-tray')
    } catch {}
  }
  const clearBundleCart = () => { setBundleAndPersist(null); setBundleQuote(null); setBundleQuoteError('') }
  const startSellerBundle = (info) => {
    if (!user) { setShowAuth(true); return }
    setShopBundleCart((prev) => {
      const next = (prev && prev.sellerId === info.sellerId)
        ? { ...prev, sellerName: info.sellerName || prev.sellerName, tiers: info.tiers || prev.tiers, shippingCents: info.shippingCents != null ? info.shippingCents : prev.shippingCents, combined: info.combined !== undefined ? info.combined : prev.combined }
        : { sellerId: info.sellerId, sellerName: info.sellerName, tiers: info.tiers || [], shippingCents: info.shippingCents != null ? info.shippingCents : null, combined: info.combined || null, items: [] }
      try { sessionStorage.setItem('lotly-bundle-tray', JSON.stringify(next)) } catch {}
      return next
    })
  }
  const toggleBundleItem = (lot, extra = {}) => {
    if (!user) { setShowAuth(true); return }
    if (!lot || lot.listing_type !== 'fixed' || (lot.status && lot.status !== 'active') || lot.seller_is_demo || lot.seller_away) {
      showToast("Only active buy-now items can be added to a bundle")
      return
    }
    if (user.id === lot.seller_id) return
    // Feature 41: a listing with variations goes in the bundle as the chosen option.
    const inCart = shopBundleCart && (shopBundleCart.items || []).some((i) => i.id === lot.id)
    if (!inCart && Array.isArray(lot.variant_dims) && lot.variant_dims.length && !extra.variantId) {
      showToast('Choose ' + lot.variant_dims.map((d) => d.toLowerCase()).join(' and ') + ' first')
      return
    }
    if (!inCart && lot.sold_out) { showToast('This item is sold out'); return }
    setShopBundleCart((prev) => {
      const item = slimBundleLot(extra.variantId ? { ...lot, variant_id: extra.variantId, variant_label: extra.variantLabel, current_bid: extra.unit != null ? extra.unit : lot.current_bid } : lot)
      let next
      if (prev && prev.sellerId && prev.sellerId !== lot.seller_id) {
        setTimeout(() => showToast('Started a new bundle with ' + (lot.seller_name || extra.sellerName || 'this seller')), 0)
        next = { sellerId: lot.seller_id, sellerName: lot.seller_name || extra.sellerName, tiers: parseTiers(lot.seller_bundle_tiers || extra.tiers), shippingCents: extra.shippingCents != null ? extra.shippingCents : (lot.seller_bundle_ship_cents != null ? lot.seller_bundle_ship_cents : null), combined: rulesOf(lot.seller_combined_ship) || extra.combined || null, items: [item] }
      } else if (prev && (prev.items || []).some((i) => i.id === lot.id)) {
        next = { ...prev, items: prev.items.filter((i) => i.id !== lot.id) }
        if (!next.items.length) next = { ...next, items: [] }
      } else {
        const items = [...((prev && prev.items) || []), item]
        if (items.length > 20) { setTimeout(() => showToast('A bundle can have up to 20 items'), 0); return prev }
        next = {
          sellerId: lot.seller_id,
          sellerName: (prev && prev.sellerName) || lot.seller_name || extra.sellerName,
          tiers: (prev && prev.tiers && prev.tiers.length) ? prev.tiers : parseTiers(lot.seller_bundle_tiers || extra.tiers),
          shippingCents: prev && prev.shippingCents != null ? prev.shippingCents : (extra.shippingCents != null ? extra.shippingCents : (lot.seller_bundle_ship_cents != null ? lot.seller_bundle_ship_cents : null)),
          combined: (prev && prev.combined) || rulesOf(lot.seller_combined_ship) || extra.combined || null,
          items,
        }
      }
      try {
        if (next) sessionStorage.setItem('lotly-bundle-tray', JSON.stringify(next))
        else sessionStorage.removeItem('lotly-bundle-tray')
      } catch {}
      return next
    })
  }
  const removeBundleItem = (id) => {
    setShopBundleCart((prev) => {
      if (!prev) return prev
      const next = { ...prev, items: (prev.items || []).filter((i) => i.id !== id) }
      try { sessionStorage.setItem('lotly-bundle-tray', JSON.stringify(next)) } catch {}
      return next
    })
  }
  const shopBundle = (lot) => {
    if (!lot || !lot.seller_id) return
    setSelected(null)
    setItemError('')
    go(shopPath({ id: lot.seller_id, username: lot.seller_username }))
  }

  useEffect(() => {
    const cart = shopBundleCart
    if (!cart || !cart.items || cart.items.length < 2 || !getToken()) { setBundleQuote(null); setBundleQuoteError(''); return }
    let cancelled = false
    apiFetch('/api/bundles/quote', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_ids: cart.items.map((i) => i.id), seller_id: cart.sellerId }) })
      .then(async (r) => ({ status: r.status, d: await r.json() }))
      .then(({ status, d }) => {
        if (cancelled) return
        if (d.error) {
          const drop = d.unavailable_ids || (d.lot_id ? [d.lot_id] : [])
          if (drop.length) {
            setShopBundleCart((prev) => {
              if (!prev) return prev
              const next = { ...prev, items: (prev.items || []).filter((i) => !drop.includes(i.id)) }
              try { sessionStorage.setItem('lotly-bundle-tray', JSON.stringify(next)) } catch {}
              return next
            })
            showToast(d.error)
          }
          setBundleQuote(null)
          setBundleQuoteError(d.error)
          return
        }
        setBundleQuoteError('')
        setBundleQuote(d)
      })
      .catch(() => { if (!cancelled) setBundleQuoteError('Could not refresh the bundle total') })
    return () => { cancelled = true }
  }, [shopBundleCart && shopBundleCart.sellerId, shopBundleCart && (shopBundleCart.items || []).map((i) => i.id).join(',')])

  const openSeller = (lotOrId) => {
    if (lotOrId && typeof lotOrId === 'object') {
      const id = lotOrId.seller_id || lotOrId.id
      if (!id && !lotOrId.username && !lotOrId.seller_username) return
      go(shopPath({ id, username: lotOrId.seller_username || lotOrId.username }))
      return
    }
    const id = lotOrId
    if (!id) return
    go('/seller/' + encodeURIComponent(id))
  }

  useEffect(() => {
    if (!selected) return
    pushLocalRecentLot(selected)
    if (!getToken()) setRecentLots(loadLocalRecentLots())
    let seen = []
    try { seen = JSON.parse(sessionStorage.getItem('lotly-viewed') || '[]') } catch {}
    if (seen.includes(selected.id)) return
    sessionStorage.setItem('lotly-viewed', JSON.stringify([...seen, selected.id]))
    const t = window.setTimeout(() => {
      apiFetch('/api/lots/' + selected.id + '/view', { method: 'POST', headers: authHeaders() }).catch(() => {})
    }, 2500)
    return () => window.clearTimeout(t)
  }, [selected && selected.id])

  useEffect(() => {
    if (!user) return
    if (accountSection === 'dashboard' || accountSection === 'sales') loadOrders()
    if (accountSection === 'listings') loadMyLots()
    if (accountSection === 'offers') loadOffers()
    if (accountSection === 'searches') loadSavedSearches()
    if (accountSection === 'wallet' || accountSection === 'overview') loadWallet()
  }, [accountSection, user && user.id])

  const loadConvs = (opts) => {
    if (!getToken()) { setConvs([]); setUnreadTotal(0); setConvsLoaded(true); return }
    const archived = opts && 'archived' in opts ? !!opts.archived : showingArchivedRef.current
    apiFetch('/api/conversations' + (archived ? '?archived=1' : ''))
      .then(r => r.json()).then(d => { if (d.conversations) { setConvs(d.conversations); if (typeof d.unread_total === 'number') setUnreadTotal(d.unread_total); setConvsLoaded(true) } }).catch(() => {}).finally(() => setConvsLoaded(true))
  }
  const setInboxView = (archived) => {
    showingArchivedRef.current = !!archived
    setShowingArchived(!!archived)
    setConvsLoaded(false)
    loadConvs({ archived: !!archived })
  }
  const toggleArchive = async (convId, archived) => {
    const action = archived ? 'archive' : 'unarchive'
    await apiFetch('/api/conversations/' + encodeURIComponent(convId) + '/' + action, { method: 'POST', headers: authHeaders(true), body: '{}' })
    loadConvs()
  }

  const loadNotifs = (append = false) => {
    if (!getToken()) return Promise.resolve('')
    const page = append ? notifPage + 1 : 1
    if (append) setNotifLoadingMore(true)
    // Resolves to a short signature (newest id + unread count) so the background poll can tell whether anything changed.
    return apiJson('/api/notifications?limit=20&page=' + page).then(d => {
      if (!d.notifications) return ''
      setUnreadNotifs(d.unread_count || 0)
      if (typeof d.to_ship === 'number') setToShip(d.to_ship)
      if (typeof d.offers_pending === 'number') setOffersPending(d.offers_pending)
      setNotifItems(prev => append ? [...prev, ...d.notifications] : d.notifications)
      setNotifPage(page)
      setNotifHasMore(!!d.has_more)
      setNotifLoaded(true)
      return (d.notifications[0] ? d.notifications[0].id : '') + ':' + (d.unread_count || 0)
    }).catch(() => '').finally(() => setNotifLoadingMore(false))
  }

  const openNotification = async (n) => {
    if (n && n.id && !n.read_at && getToken()) {
      await apiFetch('/api/notifications/' + encodeURIComponent(n.id) + '/read', { method: 'POST', json: true, body: '{}' })
      setNotifItems(prev => prev.map(x => x.id === n.id ? { ...x, read_at: x.read_at || Math.floor(Date.now() / 1000) } : x))
      setUnreadNotifs(c => Math.max(0, c - 1))
    }
    setNotifOpen(false)
    if (n && n.link) go(n.link)
    else go('/account/notifications')
  }

  const markAllNotifs = async () => {
    if (!getToken()) return
    await apiFetch('/api/notifications/read-all', { method: 'POST', json: true, body: '{}' })
    setNotifItems(prev => prev.map(x => ({ ...x, read_at: x.read_at || Math.floor(Date.now() / 1000) })))
    setUnreadNotifs(0)
  }

  useEffect(() => {
    if (!user) return
    loadConvs()
    loadClaims()
    let lastSig = ''
    loadNotifs().then(s => { lastSig = s })
    if (user.is_admin) loadAdminClaims()
    // Background refresh costs a Worker request each, so it is one cheap request every 2 minutes (only while the tab is
    // visible). Conversations and claims reload when the notification signature changes, and every 10 minutes regardless.
    let tick = 0
    const id = setInterval(async () => {
      if (document.hidden) return
      tick++
      const s = await loadNotifs()
      if (s !== lastSig || tick % 5 === 0) { lastSig = s; loadConvs(); loadClaims() }
    }, 120000)
    return () => clearInterval(id)
  }, [user && user.id])

  const loadOrders = () => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    apiFetch('/api/orders', { headers: { Authorization: 'Bearer ' + token } })
      .then(r => r.json()).then(d => { const list = d.orders || []; setOrders(list); setToShip(list.filter(o => o.role === 'seller' && o.status === 'pending').length); setOrdersLoaded(true) }).catch(() => { setOrdersLoaded(true) })
    loadStats()
  }

  const loadStats = () => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    apiFetch('/api/stats', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(d => setStats(d)).catch(() => {}).finally(() => setStatsLoaded(true))
    // balance changes when a buyer confirms receipt, so refresh the user too
    apiFetch('/api/me', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(d => { if (d.user) setUser(d.user) }).catch(() => {})
    loadMyLots()
  }

  const loadWallet = () => {
    if (!getToken()) return
    apiJson('/api/wallet').then(d => { if (!d.error) setWallet(d) }).catch(() => {})
  }

  const clearRecentViews = async () => {
    writeJsonKey(RECENT_LOTS_KEY, [])
    setRecentLots([])
    if (getToken()) {
      const d = await apiJson('/api/recent-views', { method: 'DELETE', headers: authHeaders() })
      if (d && d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500) }
    }
  }

  const loadOffers = () => {
    if (!getToken()) return
    apiJson('/api/offers').then(o => { if (o.offers) { setOffers(o.offers); setOffersFresh(true) } }).catch(() => {}).finally(() => setOffersFresh(true))
  }

  // Once the offers list has been opened, answer the Inbox badge from it (no request); until then the notification poll supplies the number.
  useEffect(() => {
    if (!user || !offersFresh) return
    setOffersPending(offers.filter(o => o.status === 'pending' && (o.buyer_id === user.id ? o.from_role === 'seller' : o.from_role !== 'seller')).length)
  }, [offers, offersFresh, user && user.id])

  const loadSavedSearches = () => {
    if (!getToken()) return
    apiFetch('/api/saved-searches', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.searches) setSavedSearches(d.searches) }).catch(() => {})
  }

  const saveSearch = async (name, f) => {
    if (!getToken()) { setShowAuth(true); return false }
    const d = await (await apiFetch('/api/saved-searches', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ name, filters: f || filters }) })).json()
    if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return false }
    loadSavedSearches()
    return true
  }

  const loadMyLots = () => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    apiFetch('/api/my-lots', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(d => setMyLots(d.lots || [])).catch(() => {})
  }

  const loadLots = async ({ append } = {}) => {
    if (append && (lotsLoadingMore || !lotHasMore)) return
    const seq = append ? lotSeq.current : ++lotSeq.current
    if (append) setLotsLoadingMore(true)
    else {
      setLotsLoading(true)
      lotCursorRef.current = null
    }
    const qs = new URLSearchParams()
    qs.set('limit', String(LIMIT))
    if (filters.q) qs.set('q', filters.q)
    if (filters.category) qs.set('category', filters.category)
    if (filters.min_price) qs.set('min_price', filters.min_price)
    if (filters.max_price) qs.set('max_price', filters.max_price)
    if (filters.condition) qs.set('condition', filters.condition)
    if (filters.size) qs.set('size', filters.size)
    if (filters.brand) qs.set('brand', filters.brand)
    if (filters.color) qs.set('color', filters.color)
    if (filters.material) qs.set('material', filters.material)
    if (filters.type) qs.set('type', filters.type)
    if (filters.sort && filters.sort !== 'newest') qs.set('sort', filters.sort)
    if (tab === 'following') qs.set('following', '1')
    const cursor = lotCursorRef.current
    if (append && cursor) qs.set('cursor', cursor)
    else if (append) qs.set('page', String(Math.floor(lots.length / LIMIT) + 1 || 2))
    else qs.set('page', '1')
    try {
      const r = await apiFetch('/api/lots?' + qs.toString(), { headers: authHeaders() })
      const d = await r.json()
      if (seq !== lotSeq.current) return
      const next = d.lots || []
      // Spotlight: page 1 of Newest comes with a few Spotlight listings to show first (in the same response, so nothing jumps).
      if (!append) setSpotlightLots(d.spotlight || [])
      setLots(prev => {
        if (!append) return withSpotlightFirst(d.spotlight, next)
        const seen = new Set(prev.map((l) => l.id))
        return [...prev, ...next.filter((l) => !seen.has(l.id))]
      })
      setLotTotal(d.total || 0)
      setLotHasMore(!!d.has_more)
      const nextCursor = d.next_cursor || null
      lotCursorRef.current = nextCursor
      setLotCursor(nextCursor)
    } catch {
      if (seq === lotSeq.current && !append) setLots([])
    }
    if (seq === lotSeq.current) {
      setLotsLoading(false)
      setLotsLoadingMore(false)
      if (!append && holdLotsRef.current && !useFeedRef.current) {
        holdLotsRef.current = null
        setHoldRev((n) => n + 1)
        setGridMinH(0)
      }
    }
  }

  const loadFeed = async ({ append } = {}) => {
    if (!getToken()) return
    if (append && (feedLoadingMore || !feedHasMore)) return
    const seq = append ? feedSeq.current : ++feedSeq.current
    if (append) setFeedLoadingMore(true)
    else {
      setFeedLoading(true)
      feedCursorRef.current = null
    }
    const qs = new URLSearchParams()
    qs.set('limit', String(LIMIT))
    if (filters.q) qs.set('q', filters.q)
    if (filters.category) qs.set('category', filters.category)
    if (filters.min_price) qs.set('min_price', filters.min_price)
    if (filters.max_price) qs.set('max_price', filters.max_price)
    if (filters.condition) qs.set('condition', filters.condition)
    if (filters.size) qs.set('size', filters.size)
    if (filters.brand) qs.set('brand', filters.brand)
    if (filters.color) qs.set('color', filters.color)
    if (filters.material) qs.set('material', filters.material)
    if (filters.type) qs.set('type', filters.type)
    if (user && user.is_admin) qs.set('explain', '1')
    const cursor = feedCursorRef.current
    if (append && cursor) qs.set('cursor', cursor)
    try {
      const r = await apiFetch('/api/feed?' + qs.toString(), { headers: authHeaders() })
      const d = await r.json()
      if (seq !== feedSeq.current) return
      if (d.error) {
        if (!append) setFeedLots([])
        setFeedHasMore(false)
      } else {
        const next = d.lots || []
        setFeedLots(prev => append ? [...prev, ...next] : next)
        setFeedTotal(d.total || 0)
        setFeedHasMore(!!d.has_more)
        feedCursorRef.current = d.next_cursor || null
      }
    } catch {
      if (seq === feedSeq.current && !append) setFeedLots([])
    }
    if (seq === feedSeq.current) {
      setFeedLoading(false)
      setFeedLoadingMore(false)
      if (!append && holdLotsRef.current && useFeedRef.current) {
        holdLotsRef.current = null
        setHoldRev((n) => n + 1)
      }
      setGridMinH(0)
    }
  }

  const switchHomeFeed = (next) => {
    if (next === homeFeed) return
    if (gridSlotRef.current) setGridMinH(gridSlotRef.current.offsetHeight)
    setHomeFeed(next)
    try { sessionStorage.setItem('lotly-home-feed', next) } catch {}
  }

  const maybeOnboard = (u, { justSignedUp } = {}) => {
    if (!u || !u.feed_prefs || u.feed_prefs.onboarded !== false) return
    // After a first signup, wait until the next visit so the covering sheet does not land on a new shopper.
    if (justSignedUp) {
      try { sessionStorage.setItem('lotly-signup-session', '1') } catch {}
      return
    }
    try { if (sessionStorage.getItem('lotly-signup-session') === '1') return } catch {}
    setShowOnboarding(true)
  }

  const showListed = (lot, extras = {}) => {
    if (!lot || !lot.id) return
    markEngaged()
    setToast('')
    setListingSuccess({
      id: lot.id,
      title: lot.title || extras.title || '',
      image_keys: lot.image_keys || lot.image_key || extras.image_keys || '',
      current_bid: lot.current_bid != null ? lot.current_bid : (lot.starting_bid != null ? lot.starting_bid : extras.price),
      starting_bid: lot.starting_bid != null ? lot.starting_bid : extras.price,
    })
  }

  const openRelist = (lot) => setRelistTarget(lot)
  const confirmRelist = async (lot, body) => {
    const res = await apiFetch('/api/lots/' + lot.id + '/relist', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })
    const data = await res.json().catch(() => ({ error: 'Could not relist' }))
    if (data.error) return data
    setRelistTarget(null)
    toastMsg('Relisted')
    loadMyLots()
    loadStats()
    loadLots({ append: false })
    if (data.id) openLot(data.id)
    return data
  }

  const toastMsg = (m) => { setToast(m); setTimeout(() => setToast(''), 2500) }

  // Import from another site: the drafts are already saved. One draft opens in the editor; several go to My listings.
  const importedDrafts = (lots, opts) => {
    loadMyLots()
    setShowCreate(false)
    if (lots.length === 1 && (!opts || opts.single !== false)) {
      setEditLot(lots[0])
      toastMsg('Draft saved. Check it, then publish')
    } else {
      setEditLot(null)
      toastMsg(lots.length + ' drafts saved')
      go('/account/listings')
    }
  }

  const duplicateLot = async (lot) => {
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/duplicate', { method: 'POST', headers: authHeaders(true) }).then(r => r.json()).catch(() => ({ error: 'Could not duplicate' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Draft created — sell similar')
    loadMyLots()
    if (res.lot) setEditLot(res.lot)
    go('/account/listings')
  }

  const deleteLot = async (lot) => {
    if (!window.confirm('Delete "' + (lot.title || 'this listing') + '"? This cannot be undone.')) return
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id), { method: 'DELETE', headers: authHeaders() }).then(r => r.json()).catch(() => ({ error: 'Could not delete' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Listing deleted')
    loadMyLots()
    loadLots({ append: false })
    if (selected && selected.id === lot.id) closeLot()
  }

  const markSoldElsewhere = async (lot) => {
    if (!window.confirm('Mark "' + (lot.title || 'this listing') + '" as sold elsewhere? It will leave the shop.')) return
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/sold-elsewhere', { method: 'POST', headers: authHeaders(true) }).then(r => r.json()).catch(() => ({ error: 'Could not update' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Marked sold elsewhere')
    loadMyLots()
    loadLots({ append: false })
    if (res.lot && selected && selected.id === lot.id) setSelected(res.lot)
  }

  const unpublishLot = async (lot) => {
    if (lot.status === 'scheduled') {
      const r = await apiFetch('/api/lots/' + encodeURIComponent(lot.id), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ unschedule: true }) }).then(x => x.json()).catch(() => ({ error: 'Could not move to drafts' }))
      if (r.error) return toastMsg(r.error)
      toastMsg('Moved to drafts')
      loadMyLots()
      return
    }
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/unpublish', { method: 'POST', headers: authHeaders(true) }).then(r => r.json()).catch(() => ({ error: 'Could not move to drafts' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Moved to drafts')
    loadMyLots()
    loadLots({ append: false })
  }

  const bulkLots = async (payload) => {
    const res = await apiFetch('/api/my-lots/bulk', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(payload) }).then(r => r.json()).catch(() => ({ error: 'Could not update listings' }))
    if (res.error) toastMsg(res.error)
    else if (res.errors && res.errors.length && (!res.updated || !res.updated.length)) toastMsg(res.errors[0].error)
    else toastMsg((res.updated && res.updated.length ? res.updated.length + ' updated' : 'Updated') + (res.price_dropped ? ' · price-drop alerts sent' : ''))
    loadMyLots()
    loadLots({ append: false })
    return res
  }

  const exportLots = async () => {
    try {
      const res = await apiFetch('/api/my-lots.csv', { headers: authHeaders() })
      if (!res.ok) { toastMsg('Could not export'); return }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'lot-ly-listings.csv'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch { toastMsg('Could not export') }
  }

  const publishLot = async (lot) => {
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/publish', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({}) }).then(r => r.json()).catch(() => ({ error: 'Could not publish' }))
    if (res.error) {
      toastMsg(res.error)
      if (lot.can_edit) setEditLot(lot)
      return
    }
    loadMyLots()
    loadLots({ append: false })
    if (res.lot) showListed(res.lot)
    else toastMsg('Listing published')
  }

  // Feature 50: Order details. The list is already loaded for Purchases; an order that isn't in it (older ones) is fetched on its own.
  useEffect(() => {
    if (!orderDetailId || !user) { setDetailExtra(null); return }
    loadOrders()
    let alive = true
    apiJson('/api/orders/' + encodeURIComponent(orderDetailId)).then((d) => {
      if (!alive) return
      setDetailExtra(d && d.order ? { ...d.order, role: d.order.role || (d.order.buyer_id === user.id ? 'buyer' : 'seller') } : { id: orderDetailId, error: (d && d.error) || 'We could not find that order.' })
    }).catch(() => { if (alive) setDetailExtra({ id: orderDetailId, error: 'We could not load that order.' }) })
    return () => { alive = false }
  }, [orderDetailId, user && user.id])

  const orderAction = async (orderId, action, body) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    try {
      const res = await apiFetch('/api/orders/' + orderId + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) })
      const data = await res.json()
      setToast(data.error || ({ ship: 'Marked as shipped', deliver: 'Marked as delivered', confirm: 'Receipt confirmed', pickup: 'Marked as picked up', label: 'Label request sent', cancel: 'Order cancelled and refunded', 'cancel-request': 'Cancellation request sent', 'cancel-decline': 'Request declined', 'cancel-unpaid': 'Unpaid order cancelled' })[action])
    } catch {
      setToast('Could not update order')
    }
    setTimeout(() => setToast(''), 2500)
    loadOrders()
  }

  useEffect(() => {
    let cancelled = false
    const boot = async () => {
      if (!getToken()) return
      const res = await apiFetch('/api/me')
      const d = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok || !d.user) return
      setUser(d.user)
      maybeOnboard(d.user)
      migrateAndLoadFavorites()
      loadConvs()
      loadOrders()
      loadNotifs()
      apiJson('/api/my-bids').then(b => { if (b.lots) setMyBids(b.lots) }).catch(() => {})
      loadOffers()
      loadSavedSearches()
    }
    boot()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (tab === 'account' || tab === 'watchlist' || tab === 'seller' || tab === 'item' || tab === 'cart') return
    loadLots({ append: false })
  }, [filters.q, filters.category, filters.min_price, filters.max_price, filters.condition, filters.size, filters.brand, filters.color, filters.material, filters.type, filters.sort, tab])

  useEffect(() => {
    if (!getToken()) return
    if (tab === 'account' || tab === 'watchlist' || tab === 'seller' || tab === 'item' || tab === 'following' || tab === 'cart') return
    if (filters.type === 'sold') return // sold history comes from the plain list, not the personalised feed
    if (filtersActive(filters)) return // category and search use the catalog list, not For you
    loadFeed({ append: false })
  }, [filters.q, filters.category, filters.min_price, filters.max_price, filters.condition, filters.size, filters.brand, filters.color, filters.material, filters.type, tab, user && user.id, user && user.is_admin])

  useEffect(() => {
    if (!user) return
    if (tab === 'account' || tab === 'watchlist' || tab === 'seller' || tab === 'item' || tab === 'cart') return
    loadLots({ append: false })
  }, [user && user.id])

  useEffect(() => {
    const itemOpen = route.name === 'item' && !itemError
    document.body.classList.toggle('item-overlay-open', itemOpen)
    if (!itemOpen) {
      document.body.classList.remove('item-boot-open')
      document.documentElement.classList.remove('item-boot-open')
    }
    return () => {
      document.body.classList.remove('item-overlay-open')
      document.body.classList.remove('item-boot-open')
      document.documentElement.classList.remove('item-boot-open')
    }
  }, [route.name, itemError])

  useEffect(() => {
    if (route.name !== 'item') {
      if (selected) setSelected(null)
      setItemError('')
      setLikerOffer(null)
      const bg = itemBgRef.current
      const here = window.location.pathname + window.location.search
      if (bg && typeof bg.scroll === 'number' && here === bg.path) {
        const y = bg.scroll
        requestAnimationFrame(() => {
          window.scrollTo(0, y)
          requestAnimationFrame(() => window.scrollTo(0, y))
        })
      }
      itemBgRef.current = null
      return
    }
    setItemError('')
    // A slow item response must not reopen the overlay after the shopper already left (Message seller, shop link, back).
    let stale = false
    const cached = lots.find(l => matchesItemParam(l, route.id)) || myLots.find(l => matchesItemParam(l, route.id)) || watchLots.find(l => matchesItemParam(l, route.id))
    if (cached) setSelected(cached)
    apiFetch('/api/lots/' + encodeURIComponent(route.id), { headers: authHeaders() })
      .then(r => r.json())
      .then(d => {
        if (stale) return
        if (d.lot) {
          setSelected(d.bid_history ? { ...d.lot, bid_history: d.bid_history } : d.lot)
          setLikerOffer(d.liker_offer || null)
          setAcceptedOffer(d.accepted_offer || null)
          setSimilarLots(d.similar || [])
          setMoreFromSeller(d.more_from_seller || [])
        } else { setSelected(null); setSimilarLots([]); setMoreFromSeller([]); setLikerOffer(null); setItemError(d.error || 'Listing not found') }
      })
      .catch(() => { if (!stale) setItemError('Could not load listing') })
    return () => { stale = true }
  }, [route.name, route.id])

  useEffect(() => {
    if (!user) { setRecentLots(loadLocalRecentLots()); setRecentSearches(loadLocalSearches()); setBecauseRail(null); return }
    const local = loadLocalRecentLots()
    ;(async () => {
      if (local.length) {
        await apiFetch('/api/recent-views', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_ids: local.map(l => l.id) }) }).catch(() => {})
        writeJsonKey(RECENT_LOTS_KEY, [])
      }
      const d = await apiFetch('/api/recent-views', { headers: authHeaders() }).then(r => r.json()).catch(() => ({}))
      if (d.lots) setRecentLots(d.lots)
    })()
    apiFetch('/api/home-personal', { headers: authHeaders() }).then(r => r.json()).then(d => { setBecauseRail(d && d.because && d.because.lots && d.because.lots.length ? d.because : null) }).catch(() => setBecauseRail(null))
    loadSavedSearches()
    apiFetch('/api/recent-searches', { headers: authHeaders() }).then(r => r.json()).then(d => {
      if (!d.searches) return
      const merged = [...d.searches.map(x => x.query), ...loadLocalSearches()]
      const seen = new Set()
      const out = []
      for (const q of merged) { const k = String(q).toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(q) }
      setRecentSearches(out.slice(0, 12))
    }).catch(() => {})
  }, [user && user.id])

  useEffect(() => {
    const q = (filters.q || '').trim()
    if (q.length < 2) return
    const t = setTimeout(() => {
      pushLocalSearch(q)
      setRecentSearches(loadLocalSearches())
      if (getToken()) apiFetch('/api/recent-searches', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ query: q }) }).catch(() => {})
    }, 800)
    return () => clearTimeout(t)
  }, [filters.q])

  useEffect(() => {
    let title = PAGE_META.home.title
    let desc = PAGE_META.home.description
    let path = '/'
    if (route.name === 'item' && selected && matchesItemParam(selected, route.id)) {
      const gone = selected.status && selected.status !== 'active'
      title = gone
        ? ((selected.status === 'sold' || selected.status === 'deleted' || selected.status === 'hidden' || selected.status === 'removed') ? 'This item has sold' : 'This item has ended') + ' — ' + (selected.title || 'Listing') + ' | Lot-ly'
        : selected.title + ' — $' + (selected.current_bid / 100).toFixed(2) + ' | Lot-ly'
      desc = gone
        ? 'This item has sold. See similar items on Lot-ly.'
        : String(selected.description || title).slice(0, 240)
      path = itemPath(selected)
    } else if (route.name === 'seller' || route.name === 'shop') {
      title = 'Shop | Lot-ly'
      desc = 'Shop this seller’s listings on Lot-ly.'
      path = route.name === 'shop' ? '/shop/' + encodeURIComponent(route.id) : '/seller/' + encodeURIComponent(route.id)
    } else if (route.name === 'category') {
      const label = (CATS.find(c => (c.slugs || []).includes(route.category)) || {}).id || route.category
      title = label + ' — Lot-ly'
      desc = 'Shop secondhand ' + label + ' on Lot-ly, a secondhand marketplace.'
      path = '/c/' + encodeURIComponent(route.category) + (loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
    } else if (route.name === 'search') {
      title = (filters.q ? ('“' + filters.q + '” · ') : '') + 'Search | Lot-ly'
      desc = filters.q ? ('Search results for “' + filters.q + '” on Lot-ly, a secondhand marketplace.') : PAGE_META.search.description
      path = '/search' + (loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
    } else if (route.name === 'help') {
      const pagePath = (loc.split('?')[0] || '/help')
      const meta = helpStaticMeta(pagePath)
      title = (meta && meta.title) || 'Lot-ly Help Center'
      desc = (meta && meta.description) || PAGE_META.help.description
      path = (meta && meta.path) || pagePath
    } else if (PAGE_META[route.name]) {
      title = PAGE_META[route.name].title
      desc = PAGE_META[route.name].description
      path = route.name === 'home' ? '/' : '/' + route.name
    } else if (route.name === 'account') {
      title = (ACCOUNT_LABELS[route.section] || 'Account') + ' — Account | Lot-ly'
      path = '/account' + (route.section && route.section !== 'overview' ? '/' + route.section : '')
    } else if (route.name === 'payouts') { title = 'Payout setup | Lot-ly'; path = '/payouts/' + route.kind }
    else if (route.name === 'watchlist') { title = 'Favorites | Lot-ly'; path = '/watchlist' }
    else if (route.name === 'cart') { title = 'Your cart | Lot-ly'; path = '/cart' }
    else if (route.name === 'following') { title = 'Following | Lot-ly'; path = '/following' }
    else if (route.name === 'notfound') { title = 'Page not found | Lot-ly'; desc = 'That page is not here.'; path = window.location.pathname }
    document.title = title
    const origin = SITE_ORIGIN
    const url = origin + path
    let link = document.querySelector('link[rel="canonical"]')
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link) }
    link.href = url
    let md = document.querySelector('meta[name="description"]')
    if (!md) { md = document.createElement('meta'); md.setAttribute('name', 'description'); document.head.appendChild(md) }
    md.setAttribute('content', desc)
    let robots = document.querySelector('meta[name="robots"]')
    const gone = route.name === 'item' && selected && matchesItemParam(selected, route.id) && selected.status && selected.status !== 'active'
    const thinPage = route.name === 'search' || route.name === 'following'
    if (gone || thinPage || route.name === 'notfound' || route.name === 'account' || route.name === 'payouts' || route.name === 'cart' || route.name === 'seller-info') {
      if (!robots) { robots = document.createElement('meta'); robots.setAttribute('name', 'robots'); document.head.appendChild(robots) }
      robots.setAttribute('content', (route.name === 'account' || route.name === 'payouts' || route.name === 'cart' || route.name === 'seller-info') ? 'noindex, nofollow' : 'noindex, follow')
    } else if (robots && !/^\/(account|cart|payouts|reset-password|verify-email|unsubscribe)/.test(window.location.pathname)) {
      robots.setAttribute('content', 'index, follow')
    }
  }, [route.name, route.id, route.section, route.category, selected, filters.q, loc])

  useEffect(() => {
    if (route.name !== 'item' || !selected || !matchesItemParam(selected, route.id)) return
    const want = itemPath(selected)
    if (window.location.pathname !== want) go(want + window.location.search, true)
  }, [route.name, route.id, selected && selected.id, selected && selected.title])

  useEffect(() => {
    if (route.name !== 'watchlist' && route.name !== 'account') return
    if (!getToken()) { if (route.name === 'watchlist') setWatchLots([]); return }
    apiFetch('/api/favorites', { headers: authHeaders() }).then(r => r.json()).then(d => {
      const rows = d.lots || []
      setWatchLots(rows)
      setWatch(rows.map(l => l.id))
    }).catch(() => {})
  }, [route.name, user && user.id])

  useEffect(() => {
    const personal = tab === 'home' && user && homeFeed === 'for_you' && filters.type !== 'sold' && !filtersActive(filters)
    const more = personal ? feedHasMore : lotHasMore
    const loading = personal ? (feedLoading || feedLoadingMore) : (lotsLoading || lotsLoadingMore)
    if (!more || loading || (tab !== 'home' && tab !== 'following')) return
    const el = sentinelRef.current
    if (!el) return
    const io = new IntersectionObserver((entries) => { if (entries[0].isIntersecting) { if (personal) loadFeed({ append: true }); else loadLots({ append: true }) } }, { rootMargin: '500px' })
    io.observe(el)
    return () => io.disconnect()
  }, [lotHasMore, lotsLoading, lotsLoadingMore, lots.length, feedHasMore, feedLoading, feedLoadingMore, feedLots.length, tab, homeFeed, user])

  const [forgotSent, setForgotSent] = useState(false)
  const [forgotBusy, setForgotBusy] = useState(false)
  const doForgot = async () => {
    setAuthError('')
    if (!authEmail.trim()) { setAuthError('Enter your email'); return }
    setForgotBusy(true)
    try {
      const fr = await apiFetch('/api/auth/forgot', { method: 'POST', auth: false, json: true, body: JSON.stringify({ email: authEmail.trim(), ...(tsKey ? { turnstile_token: tsRef.current } : {}) }) })
      if (tsKey) { setTsToken(''); setTsNonce(n => n + 1) }
      const fd = await fr.json().catch(() => ({}))
      if (fd && fd.turnstile) { setAuthError(fd.error || 'Please complete the security check and try again.'); setForgotBusy(false); return }
      setForgotSent(true)
    } catch { setAuthError('Network error. Try again.') }
    setForgotBusy(false)
  }

  const doAuth = async () => {
    setAuthError('')
    // Give the invisible check a moment to hand over its token; the API decides whether one is required.
    if (authMode === 'register' && tsKey) for (let i = 0; i < 15 && !tsRef.current; i++) await new Promise(r => setTimeout(r, 200))
    const endpoint = authMode === 'login' ? '/api/login' : '/api/register'
    const body = authMode === 'login' 
      ? { email: authEmail, password: authPassword }
      : { email: authEmail, password: authPassword, name: authName, ...(inviteRef() ? { ref: inviteRef() } : {}), ...(tsKey ? { turnstile_token: tsRef.current } : {}) }
    if (authMode === 'register' && authPassword.length < 8) { setAuthError('Password must be at least 8 characters.'); return }
    const res = await apiFetch(endpoint, { method: 'POST', auth: false, json: true, body: JSON.stringify(body) })
    const data = await res.json()
    if (authMode === 'register' && tsKey) { setTsToken(''); setTsNonce(n => n + 1) }
    if (data.error) { setAuthError(data.error); return }
    if (data.two_step && data.challenge) { setTwoStepChallenge(data.challenge); return }
    finishAuth(data)
  }

  const finishAuth = (data) => {
    setTwoStepChallenge('')
    if (authMode === 'register') clearInviteRef()
    localStorage.setItem('lotly-token', data.token)
    setUser(data.user)
    setShowAuth(false)
    setAuthEmail(''); setAuthPassword(''); setAuthName('')
    migrateAndLoadFavorites(data.token)
    maybeOnboard(data.user, { justSignedUp: authMode === 'register' })
    if (tab === 'home') loadFeed({ append: false })
  }

  const logout = () => {
    const token = (typeof localStorage !== 'undefined' && localStorage.getItem('lotly-token')) || ''
    unregisterNativePush()
    if (token) apiFetch('/api/logout', { method: 'POST' }).catch(() => {})
    clearStoredSession()
    setUser(null)
    setFeedLots([])
    setShowOnboarding(false)
    setListingSuccess(null)
    setWatch([])
    setWatchLots([])
    setNotifOpen(false)
    setUnreadNotifs(0)
    setNotifItems([])
  }

  const migrateAndLoadFavorites = async (token) => {
    const t = token || localStorage.getItem('lotly-token')
    if (!t) return
    let local = []
    try { local = JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { local = [] }
    try {
      if (local.length) {
        const d = await (await apiFetch('/api/favorites/migrate', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ lot_ids: local }) })).json()
        const rows = d.lots || []
        setWatchLots(rows)
        setWatch(rows.map(l => l.id))
        localStorage.removeItem('lotly-watch')
        return
      }
      const d = await (await apiFetch('/api/favorites', { headers: { Authorization: 'Bearer ' + t } })).json()
      const rows = d.lots || []
      setWatchLots(rows)
      setWatch(rows.map(l => l.id))
    } catch {}
  }

  const toggleWatch = async (id) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const on = watch.includes(id)
    setWatch(w => on ? w.filter(x => x !== id) : [...w, id])
    try {
      const res = on
        ? await apiFetch('/api/favorites/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })
        : await apiFetch('/api/favorites', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_id: id }) })
      const d = await res.json()
      if (d.error) {
        setWatch(w => on ? [...w, id] : w.filter(x => x !== id))
        setToast(d.error)
        setTimeout(() => setToast(''), 2000)
        return
      }
      setLots(prev => prev.map(l => l.id === id ? { ...l, favorited: d.favorited, favorite_count: d.favorite_count } : l))
      setFeedLots(prev => prev.map(l => l.id === id ? { ...l, favorited: d.favorited, favorite_count: d.favorite_count } : l))
      setSelected(prev => prev && prev.id === id ? { ...prev, favorited: d.favorited, favorite_count: d.favorite_count } : prev)
      if (on) setWatchLots(prev => prev.filter(l => l.id !== id))
    } catch {
      setWatch(w => on ? [...w, id] : w.filter(x => x !== id))
    }
  }

  const submitReview = async (orderId, rating, body, photoKey, subRatings) => {
    try {
      const res = await apiFetch('/api/reviews', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ order_id: orderId, rating, body, photo_key: photoKey || undefined, sub_ratings: subRatings && Object.values(subRatings).some(Boolean) ? subRatings : undefined }) })
      const d = await res.json()
      if (!d.error) loadOrders()
      return d
    } catch {
      return { error: 'Could not submit the review' }
    }
  }

  const openClaim = (order) => {
    if (!getToken()) { setShowAuth(true); return }
    setClaimOrder(order)
  }

  const loadClaims = () => {
    if (!getToken()) return
    apiFetch('/api/claims', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.claims) { setClaims(d.claims); setClaimsLoaded(true) } }).catch(() => {})
  }

  const loadAdminClaims = () => {
    apiFetch('/api/admin/claims', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.claims) setAdminClaims(d.claims) }).catch(() => {})
    apiFetch('/api/admin/reports?status=open', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.reports) setAdminReports(d.reports) }).catch(() => {})
  }

  const claimsChanged = () => { loadClaims(); loadOrders(); if (user && user.is_admin) loadAdminClaims() }

  const respondOffer = async (offerId, action, amount) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    const body = { offer_id: offerId, action }
    if (amount != null && amount !== '') body.amount = amount
    const res = await apiFetch('/api/offers/respond', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json()
    if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); loadOffers(); return d }
    const msg = action === 'accepted' ? (d.reserved ? 'Offer accepted. The item is reserved for the buyer for 24 hours.' : 'Offer accepted') : action === 'declined' ? 'Offer declined' : action === 'countered' || action === 'counter' ? 'Counter-offer sent' : action === 'withdrawn' || action === 'withdraw' ? 'Offer withdrawn' : 'Offer updated'
    setToast(msg)
    setTimeout(() => setToast(''), 2000)
    loadOffers()
    if (action === 'accepted' && d.order_id) loadOrders()
    return d
  }

  // Step two of an accepted offer: the buyer presses Buy, and checkout opens at the accepted price.
  const buyOffer = async (offerId) => {
    if (!offerId) return null
    if (!getToken()) { setShowAuth(true); return null }
    const res = await apiFetch('/api/offers/buy', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ offer_id: offerId }) })
    const d = await res.json()
    if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 3500); loadOffers(); setAcceptedOffer(null); return d }
    setAcceptedOffer(null)
    loadOffers(); loadOrders()
    if (d.order_id) { closeLot(); openCheckout({ orderId: d.order_id }) }
    return d
  }

  const acceptLikerOffer = async (offer) => {
    if (!offer || !offer.id) return
    if (!getToken()) { setShowAuth(true); return }
    const d = await respondOffer(offer.id, 'accepted')
    if (d && d.order_id) { closeLot(); openCheckout({ orderId: d.order_id }) }
  }

  const sendLikerOffer = async (lot, amount, expiresHours) => {
    if (!lot || !amount) return false
    if (!getToken()) { setShowAuth(true); return false }
    const d = await apiJson('/api/lots/' + encodeURIComponent(lot.id) + '/offer-to-likers', {
      method: 'POST', headers: authHeaders(true), body: JSON.stringify({ amount: Number(amount), expires_hours: expiresHours }),
    })
    if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return false }
    setToast(d.count === 1 ? 'Offer sent to 1 liker' : 'Offer sent to ' + d.count + ' likers')
    setTimeout(() => setToast(''), 2500)
    return true
  }

  const sendMessage = (lot) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    if (user && lot.seller_id === user.id) { setToast("That's your own listing"); setTimeout(() => setToast(''), 2000); return }
    const convId = lot.id + '.' + lot.seller_id
    go('/account/messages/' + encodeURIComponent(convId))
  }

  const placePurchase = (lot, opts = {}) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setAuthIntent('checkout'); setShowAuth(true); return }
    const id = typeof lot === 'string' ? lot : lot.id
    setToast('')
    setCheckout({ lotId: id, variantId: opts.variantId || undefined, quantity: opts.quantity > 1 ? opts.quantity : undefined })
  }

  const openCheckout = (opts) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setAuthIntent('checkout'); setShowAuth(true); return }
    setToast('')
    setCheckout(opts)
  }

  const openReport = (target) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    setReportTarget(target)
  }

  const toggleBlock = async (seller) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const id = seller.id || seller
    if (seller.blocked) {
      await apiFetch('/api/blocks/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })
      setToast('Unblocked')
    } else {
      const d = await (await apiFetch('/api/blocks', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ user_id: id }) })).json()
      setToast(d.error || 'Blocked. You won\u2019t see their listings, and you can\u2019t message, offer, or buy from each other.')
    }
    setTimeout(() => setToast(''), 2500)
    loadLots({ append: false })
  }

  const placeOffer = async (lotId, amount, opts) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    if (!amount) return
    const payload = (opts && opts.lotIds && opts.lotIds.length >= 2)
      ? { lot_ids: opts.lotIds, seller_id: opts.sellerId, amount, variants: opts.variants || undefined }
      : { lot_id: lotId, amount, variant_id: (opts && opts.variantId) || undefined }
    const res = await apiFetch('/api/offers', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(payload) })
    const data = await res.json()
    if (opts && opts.onResult) opts.onResult(data)
    const autoAccepted = !data.error && data.auto_accepted && data.order_id
    const autoReserved = !data.error && data.auto_accepted && !data.order_id && data.reserved
    setToast(data.error || (autoReserved ? 'Your offer was accepted. It is reserved for you for 24 hours. Press Buy to finish.' : autoAccepted ? 'Your offer was accepted. Complete checkout to finish.' : (payload.lot_ids ? 'Bundle offer sent' : 'Offer sent')))
    setTimeout(() => setToast(''), data.error ? (data.can_resend ? 9000 : 4500) : 2500)
    if (autoReserved) {
      closeLot(); loadOffers()
      go('/account/offers')
      return true
    }
    if (autoAccepted) {
      closeLot(); loadOffers(); loadOrders()
      openCheckout({ orderId: data.order_id })
      return true
    }
    if (!data.error) {
      if (!opts || !opts.stay) closeLot()
      loadOffers()
      if (payload.lot_ids) {
        const offer = data.offer || {}
        const sellerId = offer.seller_id || payload.seller_id
        const firstLot = offer.lot_id || payload.lot_ids[0]
        if (sellerId && firstLot) go('/account/messages/' + encodeURIComponent(firstLot + '.' + sellerId))
      }
    }
    return !data.error
  }

  // Feature 39: Buy It Now on an auction ends it on the spot and goes straight to checkout.
  // Feature 40: "Lower to $X" on a price-above-market nudge. This is the ordinary price-drop edit (PUT with a new price),
  // so people watching the listing get the usual price-drop notice.
  const lowerPrice = async (lot, cents) => {
    try {
      const d = await apiFetch('/api/lots/' + encodeURIComponent(lot.id), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ starting_bid: cents }) }).then(r => r.json())
      if (d.error) { showToast(d.error, 4000); return false }
      const price = '$' + (cents / 100).toLocaleString(undefined, { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })
      showToast(d.price_dropped ? `Lowered to ${price}. People watching it were told.` : `Price set to ${price}.`, 3500)
      loadStats()
      if (d.lot && selected && selected.id === d.lot.id) setSelected(d.lot)
      return true
    } catch { showToast('Could not change the price', 3000); return false }
  }
  const refreshListing = async (lot) => {
    try {
      const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/refresh', { method: 'POST', headers: authHeaders(true) })
      const d = await res.json().catch(() => ({ error: 'Could not refresh' }))
      if (d.error) { showToast(d.error, 4000); loadMyLots(); if (selected && selected.id === lot.id && d.refresh_label) setSelected({ ...selected, can_refresh: false, refresh_next_at: d.refresh_next_at, refresh_remaining: d.refresh_remaining, refresh_label: d.refresh_label }); return false }
      showToast('Your listing is back at the top of Newest.', 3000)
      loadMyLots()
      if (selected && selected.id === lot.id) {
        setSelected({ ...selected, bumped_at: d.bumped_at, can_refresh: false, refresh_next_at: d.refresh_next_at, refresh_remaining: d.refresh_remaining, refresh_label: d.refresh_label })
      }
      return true
    } catch { showToast('Could not refresh this listing', 3000); return false }
  }
  const buyItNow = async (lot) => {
    if (!getToken()) { setShowAuth(true); return }
    const d = await apiJson('/api/lots/' + encodeURIComponent(lot.id) + '/buy-it-now', { method: 'POST', headers: authHeaders(true), body: '{}' })
    if (d.error) {
      setToast(d.error); setTimeout(() => setToast(''), 4500)
      apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '?fresh=1&_=' + Date.now(), { headers: authHeaders() }).then(r => r.json()).then(x => { if (x.lot) setSelected(x.bid_history ? { ...x.lot, bid_history: x.bid_history } : x.lot) }).catch(() => {})
      return d
    }
    setToast('You bought it. Complete checkout to finish.'); setTimeout(() => setToast(''), 3500)
    closeLot(); loadOrders(); loadLots({ append: false })
    if (d.order_id) openCheckout({ orderId: d.order_id })
    return d
  }

  const placeBid = async (lotId, amount) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    if (!amount) return
    const res = await apiFetch('/api/bids', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_id: lotId, amount }) })
    const data = await res.json()
    const okMsg = data.my_bid_state === 'winning' ? "You're winning — your max is private" : (data.my_bid_state === 'outbid' ? "Outbid. The current bid is below your max." : 'Bid placed')
    setToast(data.error || (data.extended ? okMsg + ' · Time extended' : okMsg))
    setTimeout(() => setToast(''), 3200)
    if (!data.error) {
      apiFetch('/api/lots/' + encodeURIComponent(lotId), { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.lot) setSelected(d.bid_history ? { ...d.lot, bid_history: d.bid_history } : d.lot) }).catch(() => {})
      loadLots({ append: false })
    }
  }

  const usingForYou = tab === 'home' && !!user && homeFeed === 'for_you' && filters.type !== 'sold' && !filtersActive(filters)
  useFeedRef.current = usingForYou
  const browsing = filtersActive(filters)
  const rawLots = tab === 'watchlist' ? watchLots : (usingForYou ? feedLots : lots)
  const heldLots = holdLotsRef.current
  void holdRev
  const holding = !!(heldLots && heldLots.length && (lotsLoading || feedLoading))
  const browseLots = tab === 'watchlist' ? watchLots : (holding ? heldLots : rawLots)
  browseLotsRef.current = rawLots
  // One element reserves the grid space while the first page loads, so swapping in cards never pushes the footer.
  const gridLoading = tab === 'home' && !holding && (usingForYou ? (feedLoading && !feedLots.length) : (lotsLoading && !lots.length))
  const { cols: colCount, narrow, phone, gutter, width } = useLayoutMedia()
  const cols = (tab === 'home' || tab === 'watchlist' || tab === 'following')
    ? packMasonry(browseLots, colCount, { width, gutter })
    : Array.from({ length: colCount }, () => [])


  useEffect(() => {
    return registerServiceWorker({ onUpdate: (reg) => setSwUpdate(reg) })
  }, [])

  const inboxCount = (unreadTotal || 0) + (offersPending || 0)
  // Account overview: hold its cards until the welcome card and stats are known, so nothing drops in and pushes them down.
  const overviewReady = statsLoaded && ordersLoaded && convsLoaded && offersFresh
  const navCounts = { messages: unreadTotal || 0, offersPending: offersPending || 0, claims: (claims || []).filter(c => c.needs_action).length, notifications: unreadNotifs || 0, toShip: toShip || 0, admin: (user && user.is_admin) ? (adminClaims.length + adminReports.length) : 0 }
  return (
    <div className={'app-root' + (tab === 'account' && accountSection === 'overview' ? ' is-account-overview' : '')}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      {catalogNotice ? (
        <div className="stale-note" role="status" aria-live="polite">
          <div className="page-shell" style={pageShellStyle(gutter)}>
            {catalogNotice === 'stale'
              ? 'Some info may be out of date. Showing saved listings while Lot-ly catches up.'
              : 'Listings are taking a moment to load. Please try again in a minute.'}
          </div>
        </div>
      ) : null}
      <header className="site-header bleed bleed-dark" style={{ color: '#fff', padding: '16px 0 0' }}>
        <div className="page-shell" style={pageShellStyle(gutter)}>
        <div className={'header-row' + (phone ? ' is-phone' : '')}>
          <a href="/" className="site-wordmark" onClick={(e) => { e.preventDefault(); go('/') }} aria-label="Lot-ly home" title="Lot-ly home" style={{ fontSize: narrow ? 26 : 32, fontWeight: 700, letterSpacing: '-0.8px', cursor: 'pointer', color: 'inherit', textDecoration: 'none', flex: 'none' }}>Lot-ly</a>
          {!phone && (
            <SearchBox
              inline
              value={searchInput}
              onChange={setSearchInput}
              onSubmit={(q) => applyFilters({ ...(tab === 'home' ? filters : DEFAULT_FILTERS), q }, true)}
              onPickLot={(id) => openLot(id)}
              onPickFilters={(f) => applyFilters({ ...(tab === 'home' ? filters : DEFAULT_FILTERS), ...f }, true)}
              recent={recentSearches}
              onClearRecent={() => { writeJsonKey(RECENT_SEARCH_KEY, []); setRecentSearches([]); if (getToken()) apiFetch('/api/recent-searches', { method: 'DELETE', headers: authHeaders() }).catch(() => {}) }}
            />
          )}
          <div className="header-actions" role="group" aria-label="Your Lot-ly">
            {!phone && <button type="button" className="btn-sell" onClick={() => user ? setShowCreate(true) : setShowAuth(true)}>Sell</button>}
            <WatchlistIcon active={route.name === 'watchlist'} onGo={() => go('/watchlist')} />
            <CartIcon count={cart.count} active={route.name === 'cart'} onGo={() => go('/cart')} />
            {user ? (
              <>
                {!phone && <MessagesIcon count={inboxCount} active={route.name === 'account' && (accountSection === 'messages' || accountSection === 'offers')} onGo={() => go('/account/messages')} />}
                <NotificationBell unread={unreadNotifs} items={notifItems} loaded={notifLoaded} open={notifOpen} onToggle={setNotifOpen} onOpen={openNotification} onSeeAll={() => { setNotifOpen(false); go('/account/notifications') }} onMarkAll={markAllNotifs} />
                {!phone && <AccountMenu user={user} go={go} onLogout={logout} toShip={toShip} showName={false} />}
              </>
            ) : (
              <button className="btn-signin" onClick={() => { setAuthIntent('default'); setShowAuth(true); setAuthMode('login') }}>Sign in</button>
            )}
          </div>
        </div>
        {phone && (
          <SearchBox
            value={searchInput}
            onChange={setSearchInput}
            onSubmit={(q) => applyFilters({ ...(tab === 'home' ? filters : DEFAULT_FILTERS), q }, true)}
            onPickLot={(id) => openLot(id)}
            onPickFilters={(f) => applyFilters({ ...(tab === 'home' ? filters : DEFAULT_FILTERS), ...f }, true)}
            recent={recentSearches}
            onClearRecent={() => { writeJsonKey(RECENT_SEARCH_KEY, []); setRecentSearches([]); if (getToken()) apiFetch('/api/recent-searches', { method: 'DELETE', headers: authHeaders() }).catch(() => {}) }}
          />
        )}
        </div>
        <AwningStripe />
      </header>
      <main id="main-content" tabIndex={-1}>

      {tab === 'home' && !filtersActive(filters) && (
        <HearthHero
          listedCount={lotsLoading && !lotTotal ? null : lotTotal}
          auctionCount={hearthCounts.auctionCount}
          onShop={() => {
            const el = document.getElementById('hearth-market')
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
          onSell={() => user ? setShowCreate(true) : setShowAuth(true)}
        />
      )}
      {showTiles && (
        <>
          <HearthCategoryTiles
            active={cat}
            onPick={(c) => applyFilters({ ...filters, category: c.id === 'All' ? '' : (c.slugs[0] || '') })}
          />
          <div ref={tilesSentinelRef} className="tiles-sentinel" aria-hidden="true" />
        </>
      )}
      <HearthStickyChips
        visible={showChips}
        floating={chipsFloating}
        pinned={tab === 'home' && filtersActive(filters)}
        active={cat}
        onPick={(c) => applyFilters({ ...DEFAULT_FILTERS, ...(tab === 'home' ? filters : {}), category: c.id === 'All' ? '' : (c.slugs[0] || '') })}
      />

      <div className={'bleed bleed-cream' + (showTiles ? '' : ' content-below-awning') + (browsing ? ' is-results' : '')} style={{ padding: phone ? '16px 0 calc(88px + env(safe-area-inset-bottom, 0px))' : '0 0 40px', paddingTop: showTiles ? (phone ? 16 : 0) : 56 }}>
        {tab === 'home' && !filtersActive(filters) && (
          <HearthMarketSections lots={lots} spotlightLots={spotlightLots} loading={lotsLoading} onOpen={openLot} onWatch={toggleWatch} watch={watch} onSeller={(id) => openSeller(id)} recentLots={user ? recentLots : []} because={user ? becauseRail : null} />
        )}
        <div className="page-shell" style={pageShellStyle(gutter)}>
        <Suspense fallback={<Fallback />}>
        <div className="page-main">
        {isInfoRoute(route.name) && <Suspense fallback={<div style={{ minHeight: 920 }}><Fallback /></div>}><div style={{ minHeight: 920 }}><HelpPages page={route.name} path={(loc.split('?')[0] || '/')} onGo={go} user={user} onNeedAuth={() => setShowAuth(true)} /></div></Suspense>}
        {route.name === 'notfound' && (
          <EmptyState title="We couldn’t find that page" body="The link may be old, or the listing may have been taken down."
            action={<div className="empty-actions"><button type="button" className="empty-cta" onClick={() => go('/')}>Back to the market</button></div>} />
        )}
        {user && !!user.suspended && (
          <div style={{ margin: '0 0 12px', padding: '12px 14px', background: '#fdecea', border: '1px solid #f3c0b8', borderRadius: 10, fontSize: 13, color: '#7a1f16' }}>
            This account is suspended{user.suspend_reason ? ': ' + user.suspend_reason : '.'}
          </div>
        )}
        {user && !user.email_verified && route.name !== 'verify-email' && route.name !== 'reset-password' && <VerifyBanner user={user} api={apiFetch} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />}
        {route.name === 'payouts' && <Suspense fallback={<div style={{ minHeight: 320 }} />}><PayoutsPage kind={route.kind} onGo={go} /></Suspense>}
        {route.name === 'reset-password' && <ResetPasswordPage token={route.token} api={apiFetch} onGo={go} onDone={(d) => { localStorage.setItem('lotly-token', d.token); setUser(d.user); migrateAndLoadFavorites(d.token); setToast('Password updated — you are signed in'); setTimeout(() => setToast(''), 3000); go('/account') }} />}
        {route.name === 'verify-email' && <VerifyEmailPage token={route.token} api={apiFetch} onGo={go} onVerified={() => setUser(u => u ? { ...u, email_verified: true } : u)} />}
        {route.name === 'unsubscribe' && <UnsubscribePage params={route} api={apiFetch} onGo={go} />}
        {tab === 'account' && user && (
          <div className="account-shell" data-phone={phone ? '1' : '0'}>
            {!phone && <AccountSidebar section={accountSection} labels={ACCOUNT_LABELS} go={go} isAdmin={!!user.is_admin} counts={navCounts} />}
            <div className="account-content">
              {phone && accountSection !== 'overview' && <AccountBackBar section={accountSection} labels={ACCOUNT_LABELS} go={go} />}
              {phone && accountSection === 'overview' && <AccountListMenu go={go} isAdmin={!!user.is_admin} counts={navCounts} onLogout={logout} />}
              {HUB_SECTIONS.includes(accountSection) && <AccountHub hub={accountSection} labels={ACCOUNT_LABELS} go={go} counts={navCounts} />}
        {tab === 'account' && user && accountSection === 'overview' && (
          <div className="account-overview" style={{ marginBottom: 16 }}>
            {overviewReady && (<>
            {stats && !stats.error && !(stats.sales || stats.active || stats.sold_listings || stats.ended) && orders.length === 0 && convsLoaded && convs.length === 0 && offers.length === 0
              ? <FirstRun name={user.name} onBrowse={() => go('/')} onAddress={() => go('/account/addresses')} onSell={() => setShowCreate(true)} /> : null}
            <div onClick={() => go('/account/wallet')} style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid #eee', cursor: 'pointer' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={{ fontSize: 13, color: '#6b6b6b' }}>Available</div>
                <div style={{ fontSize: 13, color: '#666' }}>Wallet →</div>
              </div>
              <div style={{ fontSize: 28, fontWeight: 700 }}>{money((wallet && wallet.available != null) ? wallet.available : (user.available_balance != null ? user.available_balance : user.balance))}</div>
              <div style={{ fontSize: 13, color: '#666', marginTop: 6 }}>Pending {money((wallet && wallet.pending != null) ? wallet.pending : (user.pending_balance || 0))} · held until buyers confirm</div>
            </div>
            {stats && !stats.error ? (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 6 }}>
                  <StatTile label="Sales" value={stats.sales || 0} onClick={() => go('/account/dashboard')} />
                  <StatTile label="Active listings" value={stats.active || 0} onClick={() => go('/account/listings')} />
                  <StatTile label="Revenue" value={money(stats.revenue, 0)} onClick={() => go('/account/dashboard')} />
                  <StatTile label="Pending offers" value={stats.pendingOffers || 0} onClick={() => go('/account/offers')} />
                </div>
                <div onClick={() => go('/account/dashboard')} style={{ fontSize: 12, color: '#666', cursor: 'pointer', textAlign: 'right' }}>Seller dashboard →</div>
              </div>
            ) : null}
            {(() => {
              const needs = []
              const checkoutDue = orders.filter(o => o.needs_checkout)
              const toShip = orders.filter(o => o.role === 'seller' && o.status === 'pending')
              const reviewDue = orders.filter(o => o.can_review)
              const claimDue = claims.filter(c => c.needs_action)
              checkoutDue.forEach(o => needs.push({ key: 'co-' + o.id, text: 'Complete checkout for “' + o.title + '”', go: () => { setOrderView('buying'); go('/account/orders') } }))
              toShip.forEach(o => needs.push({ key: 'ship-' + o.id, text: 'Ship “' + o.title + '”', go: () => { go('/account/sales') } }))
              claimDue.forEach(c => needs.push({ key: 'cl-' + c.id, text: 'Respond to a claim on “' + (c.lot_title || 'an order') + '”', go: () => { setOpenClaimId(c.id); go('/account/claims') } }))
              if (stats && stats.pendingOffers > 0) needs.push({ key: 'offers', text: stats.pendingOffers + (stats.pendingOffers === 1 ? ' pending offer' : ' pending offers') + ' to review', go: () => go('/account/offers') })
              reviewDue.forEach(o => needs.push({ key: 'rev-' + o.id, text: 'Leave a review for “' + o.title + '”', go: () => { go(o.role === 'seller' ? '/account/sales' : '/account/orders') } }))
              if (needs.length === 0) return null
              return (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Needs attention</div>
                  {needs.map(n => (
                    <div key={n.key} onClick={n.go} style={{ background: '#fff8e6', border: '1px solid #f0d58a', borderRadius: 10, padding: 12, marginBottom: 8, fontSize: 13, cursor: 'pointer' }}>{n.text} →</div>
                  ))}
                </div>
              )
            })()}
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Recent orders</div>
                <div onClick={() => go('/account/orders')} style={{ fontSize: 12, color: '#666', cursor: 'pointer' }}>View all</div>
              </div>
              {orders.length === 0 ? (
                <div style={{ color: '#6b6b6b', fontSize: 14 }}>No orders yet.</div>
              ) : orders.slice(0, 3).map(o => (
                <div key={o.id} onClick={() => { go(o.role === 'seller' ? '/account/sales' : '/account/orders') }} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }}>
                  <div>
                    <div style={{ fontSize: 14 }}>{o.title}</div>
                    <div style={{ fontSize: 12, color: '#6b6b6b' }}>{o.role === 'seller' ? 'Sold' : 'Bought'} · {o.status === 'awaiting_checkout' ? 'Awaiting checkout' : (o.status === 'awaiting_payment' ? 'Awaiting payment' : o.status)}</div>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: o.role === 'seller' ? '#2a7' : '#111' }}>${((o.role === 'seller' ? o.amount : o.total) / 100).toFixed(2)}</div>
                </div>
              ))}
            </div>
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Recent messages</div>
                <div onClick={() => go('/account/messages')} style={{ fontSize: 12, color: '#666', cursor: 'pointer' }}>View all</div>
              </div>
              {convs.length === 0 ? (
                <div style={{ color: '#6b6b6b', fontSize: 14 }}>No messages yet.</div>
              ) : convs.slice(0, 3).map(c => (
                <div key={c.id} onClick={() => go('/account/messages/' + encodeURIComponent(c.id))} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
                  <div style={{ fontSize: 14, fontWeight: c.unread > 0 ? 700 : 500 }}>{c.other_name}</div>
                  <div style={{ fontSize: 12, color: '#6b6b6b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_body}</div>
                </div>
              ))}
            </div>
            </>)}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'messages' && (
          <div style={{ marginBottom: 16 }}>
            {!route.convId && <InboxTabs active="messages" unread={unreadTotal} pending={offersPending} go={go} />}
            {route.convId
              ? <MessageThread convId={route.convId} onBack={() => { go('/account/messages'); loadConvs() }} onChanged={loadConvs} user={user} onRespondOffer={respondOffer} onBuyOffer={buyOffer} onBuy={(lot) => openCheckout({ lotId: lot.id })} onMakeOffer={(lot, amount) => placeOffer(lot.id, amount, { stay: true })} onViewOrder={() => go('/account/orders')} onReport={openReport} onBlock={toggleBlock} onOpenLot={(id) => openLot(id)} onCheckoutOrder={openCheckout} />
              : <ConversationList convs={convs} loaded={convsLoaded} onOpen={(id) => go('/account/messages/' + encodeURIComponent(id))} showingArchived={showingArchived} onToggleView={setInboxView} onArchive={toggleArchive} onBrowse={() => go('/')} />}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'listings' && (<>
          <InformPrompt user={user} onGo={go} />
          <SpotlightCard onToast={(m) => showToast(m, 4000)} />
          <MyListings
            onToast={(m) => { showToast(m, 3500); loadSpotlightStatus() }}
            lots={myLots}
            onReload={loadMyLots}
            onOpen={openLot}
            onEdit={(lot) => setEditLot(lot)}
            onCreate={() => setShowCreate(true)}
            onDuplicate={duplicateLot}
            onDelete={deleteLot}
            onSoldElsewhere={markSoldElsewhere}
            onPublish={publishLot}
            onUnpublish={unpublishLot}
            onRelist={openRelist}
            onRefresh={refreshListing}
            onBulk={bulkLots}
            onExport={exportLots}
          />
        </>)}
        {tab === 'account' && user && accountSection === 'dashboard' && (
          <SellerDashboard stats={stats} myLots={myLots} onLowerPrice={lowerPrice} reloadKey={stats} onNav={(sec, view) => { go('/account/' + (sec === 'orders' && view === 'selling' ? 'sales' : sec)) }} onSell={() => setShowCreate(true)} onRelist={openRelist} onOpenLot={(id) => openLot(id)} onReloadLots={loadMyLots} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />
        )}
        {tab === 'account' && user && accountSection === 'returns' && (
          <ReturnsPage />
        )}
        {tab === 'account' && user && accountSection === 'claims' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, color: '#1b6b45', marginBottom: 8 }}>🛡 Buyer Protection: claims hold the seller's payout until resolved.</div>
            {openClaimId
              ? <ClaimDetail claimId={openClaimId} onBack={() => { setOpenClaimId(null); claimsChanged() }} onChanged={claimsChanged} />
              : <ClaimList claims={claims} loaded={claimsLoaded} onOpen={setOpenClaimId} />}
          </div>
        )}
        {tab === 'account' && user && !!user.is_admin && accountSection === 'admin' && (
          openClaimId
            ? <ClaimDetail claimId={openClaimId} admin onBack={() => { setOpenClaimId(null); claimsChanged() }} onChanged={claimsChanged} />
            : <AdminConsole claims={adminClaims} reports={adminReports} onOpenClaim={setOpenClaimId} onReloadReports={loadAdminClaims} />
        )}
        {tab === 'account' && user && accountSection === 'addresses' && <AddressBook />}
        {tab === 'account' && user && accountSection === 'orders' && orderDetailId && (() => {
          const fromList = orders.find(o => o.id === orderDetailId)
          const extra = detailExtra && detailExtra.id === orderDetailId ? detailExtra : null
          const order = fromList || (extra && !extra.error ? extra : null)
          if (order && order.role === 'seller') return <OrderDetails order={null} error="That order is one you sold. Find it under Sales." onBack={() => go('/account/sales')} />
          return (
            <OrderDetails order={order} loading={!extra} error={extra && extra.error} onBack={() => go('/account/orders')}
              onAction={orderAction} onClaim={openClaim} onViewClaim={(id) => { setOpenClaimId(id); go('/account/claims') }} onReview={submitReview} onCheckout={openCheckout} onReload={loadOrders}
              onMessageSeller={(o) => go('/account/messages/' + encodeURIComponent(o.lot_id + '.' + o.seller_id))}
              onOpenLot={(o) => go('/item/' + encodeURIComponent(o.lot_id))} onViewReturns={() => go('/account/returns')} />
          )
        })()}
        {tab === 'account' && user && (accountSection === 'orders' || accountSection === 'sales') && !orderDetailId && (() => {
          const selling = accountSection === 'sales'
          const mine = orders.filter(o => o.role === (selling ? 'seller' : 'buyer'))
          const otherCount = orders.filter(o => o.role === (selling ? 'buyer' : 'seller')).length
          const toShipNow = selling ? mine.filter(o => o.status === 'pending').length : 0
          return (
            <div className={selling ? 'sales-page' : 'purchases-page'} style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{selling ? 'Sales' : 'Purchases'} ({mine.length})</h2>
                {selling && toShipNow > 0 && <span className="sales-to-ship" style={{ fontSize: 13, fontWeight: 600, color: '#9E3B12' }}>{toShipNow} to ship</span>}
              </div>
              {mine.length === 0 && !ordersLoaded && <div role="status" style={{ padding: '24px 0', color: '#5C4A3A', fontSize: 14 }}>{selling ? 'Loading sales…' : 'Loading purchases…'}</div>}
              {mine.length === 0 && ordersLoaded && (selling
                ? <AccountEmpty title="Nothing sold yet" body="When something sells it shows up here, ready to ship. Clear photos and an honest description help it sell." primary={{ label: 'Sell an item', onClick: () => setShowCreate(true) }} secondary={{ label: 'See your listings', onClick: () => go('/account/listings') }} />
                : <AccountEmpty title="No purchases yet" body="When you buy something you can follow it here, from payment to your doorstep." primary={{ label: 'Browse listings', onClick: () => go('/') }} secondary={{ label: 'Check your offers', onClick: () => go('/account/offers') }} />)}
              {selling && mine.length > 0
                ? <SalesTabs orders={mine} onChanged={loadOrders} renderCard={o => (
                    <OrderCard key={o.id} order={o} onAction={orderAction} onClaim={openClaim} onViewClaim={(id) => { setOpenClaimId(id); go('/account/claims') }} onReview={submitReview} onCheckout={openCheckout} onReload={loadOrders} />
                  )} />
                : mine.map(o => (
                    <OrderCard key={o.id} onDetails={(ord) => go('/account/orders/' + encodeURIComponent(ord.id))} order={o} onAction={orderAction} onClaim={openClaim} onViewClaim={(id) => { setOpenClaimId(id); go('/account/claims') }} onReview={submitReview} onCheckout={openCheckout} onReload={loadOrders} />
                  ))}
              {otherCount > 0 && (
                <button type="button" className="orders-switch" onClick={() => go(selling ? '/account/orders' : '/account/sales')} style={{ background: 'none', border: 'none', color: '#9E3B12', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: '8px 0', textDecoration: 'underline' }}>
                  {selling ? 'Looking for things you bought? Go to Purchases' : 'Selling something? Go to Sales'}
                </button>
              )}
            </div>
          )
        })()}
        {tab === 'account' && user && accountSection === 'following' && (
          <FollowingShops onOpenShop={(s) => go(s.path || ('/shop/' + encodeURIComponent(s.username || s.id)))} empty={<AccountEmpty title="You're not following any shops" body="Follow a seller from their shop page and their new listings show up in your feed." primary={{ label: 'Browse listings', onClick: () => go('/') }} />} />
        )}
        {tab === 'account' && user && accountSection === 'favorites' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Favorites</div>
            {watchLots.length === 0 && <AccountEmpty title="No favorites yet" body="Tap the heart on a listing and it lands here. We'll tell you if the price drops." primary={{ label: 'Find something you like', onClick: () => go('/') }} />}
            {watchLots.length > 0 && <FavoriteRows lots={watchLots} onOpen={openLot} />}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'recent' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>Recently viewed</div>
              {recentLots.length > 0 && (
                <button type="button" onClick={clearRecentViews} style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Clear history</button>
              )}
            </div>
            {recentLots.length === 0 ? (
              <div style={{ color: '#6b6b6b', fontSize: 14, padding: '20px 0' }}>Listings you open will show up here.</div>
            ) : (
              <LotGrid cols={packMasonry(recentLots, colCount, { width, gutter })}>
                {(lot) => (
                  <LotCard key={lot.id} lot={lot} onClick={() => openLot(lot)} watched={watch.includes(lot.id)} onWatch={toggleWatch} canRelist={!!(user && lot.seller_id === user.id && myLots.some(l => l.id === lot.id && l.can_relist))} onRelist={openRelist} />
                )}
              </LotGrid>
            )}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'wallet' && (
          <WalletPage wallet={wallet} onReload={loadWallet} onOpenOrder={(id) => { go('/account/sales') }} />
        )}
        {tab === 'account' && user && accountSection === 'bids' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Your bids</div>
            {myBids.length === 0 && <AccountEmpty title="No bids yet" body="Auctions you bid on show up here, with whether you're winning." primary={{ label: 'See live auctions', onClick: () => go('/?type=auction') }} />}
            {myBids.map(l => (
              <div key={l.id} onClick={() => openLot(l)} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{l.title}</div>
                <div style={{ fontSize: 13, color: '#6b6b6b' }}>Your bid: ${(l.my_bid / 100).toFixed(2)} · Current: ${(l.current_bid / 100).toFixed(2)}</div>
              </div>
            ))}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'offers' && (
          <div style={{ marginBottom: 16 }}>
            <InboxTabs active="offers" unread={unreadTotal} pending={offersPending} go={go} />
            {(() => {
              const received = groupOfferChains(offers.filter(o => o.buyer_id !== user.id))
              const sent = groupOfferChains(offers.filter(o => o.buyer_id === user.id))
              if (offers.length === 0) return <AccountEmpty title="No offers yet" body="Offers you make or get are kept here. On any item with a fixed price, tap Make an offer." primary={{ label: 'Browse listings', onClick: () => go('/') }} />
              return (
                <>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Received ({received.length})</div>
                  {received.length === 0 ? <div style={{ color: '#6b6b6b', fontSize: 14, marginBottom: 16 }}>No offers received yet</div> : received.map(chain => <OfferChainCard key={chain[0].chain_id || chain[0].id} chain={chain} user={user} onRespond={respondOffer} onBuy={buyOffer} />)}
                  <div style={{ fontSize: 14, fontWeight: 600, margin: '16px 0 8px' }}>Sent ({sent.length})</div>
                  {sent.length === 0 ? <div style={{ color: '#6b6b6b', fontSize: 14 }}>No offers sent yet</div> : sent.map(chain => <OfferChainCard key={chain[0].chain_id || chain[0].id} chain={chain} user={user} onRespond={respondOffer} onBuy={buyOffer} />)}
                </>
              )
            })()}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'searches' && (
          <SavedSearchesPage
            searches={savedSearches}
            onOpen={(s) => {
              applyFilters({ ...DEFAULT_FILTERS, ...(s.filters || {}) })
              // Opening a search starts its "new matches" count again from zero.
              if (s.new_matches > 0) {
                setSavedSearches(prev => prev.map(x => x.id === s.id ? { ...x, new_matches: 0 } : x))
                apiFetch('/api/saved-searches/' + encodeURIComponent(s.id), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ seen: true }) }).catch(() => {})
              }
            }}
            onDelete={async (id) => {
              const d = await (await apiFetch('/api/saved-searches/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })).json()
              if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return }
              setSavedSearches(prev => prev.filter(x => x.id !== id))
            }}
            onGo={go}
            onUpdate={async (id, patch) => {
              const d = await (await apiFetch('/api/saved-searches/' + encodeURIComponent(id), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify(patch) })).json()
              if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return }
              setSavedSearches(prev => prev.map(x => x.id === id ? { ...x, alerts: d.search.alerts, email_digest: d.search.email_digest } : x))
            }}
            onRename={async (id, name) => {
              const d = await (await apiFetch('/api/saved-searches/' + encodeURIComponent(id), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ name }) })).json()
              if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return }
              loadSavedSearches()
            }}
          />
        )}
        {tab === 'account' && user && accountSection === 'preferences' && (
          <FeedPrefsPage
            prefs={user.feed_prefs}
            onSaved={(prefs) => { setUser((u) => u ? { ...u, feed_prefs: prefs } : u); loadFeed({ append: false }) }}
            onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }}
          />
        )}
        {tab === 'account' && user && accountSection === 'settings' && <SellerSettings user={user} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />}
        {tab === 'account' && user && accountSection === 'notifications' && (
          <NotificationsPage items={notifItems} loaded={notifLoaded} hasMore={notifHasMore} loadingMore={notifLoadingMore} onOpen={openNotification} onLoadMore={() => loadNotifs(true)} onMarkAll={markAllNotifs} unread={unreadNotifs} />
        )}
        {tab === 'account' && user && accountSection === 'email' && <EmailSettings user={user} api={apiFetch} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />}
        {tab === 'account' && user && accountSection === 'security' && <SecuritySettings api={apiFetch} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} onLoggedOut={logout} go={go} />}
        {tab === 'account' && user && accountSection === 'support' && <Suspense fallback={<Fallback />}><SupportInbox user={user} ticketId={route.ticketId} onGo={go} /></Suspense>}
            </div>
          </div>
        )}
        {tab === 'account' && !user && (
          <EmptyState
            title="Sign in to see your account"
            body="Sign in to see orders, listings, messages and your wallet."
            action={<button onClick={() => setShowAuth(true)} style={{ background: '#111', color: '#fff', border: 'none', padding: '12px 24px', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Sign in</button>}
          />
        )}
        {tab === 'seller' && route.id && (
          <SellerPage sellerId={route.id} shopTab={route.shopTab} onShopTab={(next) => { const path = window.location.pathname; go(path + (next && next !== 'listings' ? '?tab=' + next : ''), true) }} onOpenLot={openLot} watched={watch} onWatch={toggleWatch} user={user} myLots={myLots} onRelist={openRelist} onNeedAuth={() => setShowAuth(true)} onReport={openReport} onBlock={toggleBlock} bundleSeed={bundleSeed} onBundleSeedUsed={() => setBundleSeed(null)} bundle={shopBundleCart} onToggleBundleItem={toggleBundleItem} onStartBundle={startSellerBundle} onBundleCheckout={(sellerId, lotIds) => openCheckout({ bundle: { sellerId, lotIds } })} cart={cart} onViewCart={() => { setSelected(null); setItemError(''); go('/cart') }} onMessage={(seller, lot) => { if (lot && lot.id) sendMessage({ ...lot, seller_id: seller.id }); else { setToast('This shop has no active listings to message about yet.'); setTimeout(() => setToast(''), 2500) } }} onResolved={(seller) => { const want = shopPath(seller); const q = (route.shopTab && route.shopTab !== 'listings') ? '?tab=' + route.shopTab : ''; if (window.location.pathname + window.location.search !== want + q) go(want + q, true) }} />
        )}
        {(tab === 'home') && (
          <div className={'browse-toolbar' + (browsing ? ' is-results' : '')} id={browsing ? 'hearth-market' : undefined}>
            {browsing && (
              <h2 className="browse-toolbar-title">{filters.type === 'sold' ? 'Recently sold' : 'Matching items'}</h2>
            )}
            <FilterBar
              filters={filters}
              total={usingForYou ? (feedLoading ? undefined : feedTotal) : (lotsLoading && browsing ? undefined : (lotsLoading && !lots.length && !holding ? undefined : lotTotal))}
              onChange={(f) => applyFilters(f)}
              onClear={() => applyFilters({ ...DEFAULT_FILTERS, q: filters.q })}
              saveSlot={browsing ? (
                <SaveSearchButton
                  filters={filters}
                  searches={savedSearches}
                  signedIn={!!user}
                  onNeedAuth={() => setShowAuth(true)}
                  onSave={saveSearch}
                />
              ) : null}
            />
          </div>
        )}
        {tab === 'home' && !browsing && (
          <div className="market-feed-head" id="hearth-market">
            <h2>In the market</h2>
            <div className="market-feed-actions">
            {user && filters.type !== 'sold' && (
              <div className="home-feed-tabs">
                <button type="button" className={'home-feed-tab' + (homeFeed === 'for_you' ? ' is-on' : '')} onClick={() => switchHomeFeed('for_you')}>For you</button>
                <button type="button" className={'home-feed-tab' + (homeFeed === 'newest' ? ' is-on' : '')} onClick={() => switchHomeFeed('newest')}>Newest</button>
                <button type="button" className="home-feed-tune" onClick={() => go('/account/preferences')}>Tune your feed</button>
              </div>
            )}
            </div>
          </div>
        )}
        {tab === 'cart' && <CartPage user={user} cart={cart} onOpenLot={(id) => openLot(id)} onSeller={(id) => openSeller(id)} onCheckout={() => openCheckout({ cart: true })} onNeedAuth={() => { setAuthIntent('checkout'); setAuthMode('login'); setShowAuth(true) }} onBrowse={() => go('/')} />}
        {tab === 'watchlist' && <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Favorites</div>}
        {tab === 'following' && <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Following</div>}
        {tab === 'following' && lotsLoading && !lots.length && <div style={{ textAlign: 'center', color: '#6b6b6b', padding: 40, fontSize: 14 }}>Loading listings…</div>}
        {tab === 'following' && !user && !lotsLoading && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#6b6b6b' }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#333', marginBottom: 8 }}>Follow sellers you like</div>
            <div style={{ marginBottom: 16 }}>Sign in to see new listings from people you follow.</div>
            <button onClick={() => setShowAuth(true)} style={{ background: '#111', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Sign in</button>
          </div>
        )}
        {tab === 'following' && user && !lotsLoading && browseLots.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#6b6b6b' }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#333', marginBottom: 8 }}>No listings from people you follow</div>
            <div>Open a seller’s page and tap Follow to see their new items here.</div>
          </div>
        )}
        {tab === 'home' && !(usingForYou ? feedLoading : lotsLoading) && browseLots.length === 0 && (
          <EmptyState
            title={filters.type === 'sold' ? 'No sold items here yet' : filtersActive(filters) ? 'No matches' : (usingForYou ? 'Nothing in For you yet' : 'No listings yet')}
            body={filters.type === 'sold' ? 'Completed sales show up here, with their sold price and date. Try a broader search or another category.' : filtersActive(filters) ? 'Try clearing a filter or searching for something else.' : (usingForYou ? 'Like a few items, follow a shop, or tune your feed to help us pick items for you. Newest is still just below.' : 'Be the first to list something with a past.')}
            action={filtersActive(filters)
              ? <button onClick={() => applyFilters(DEFAULT_FILTERS)} style={{ background: '#111', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Clear filters</button>
              : <button onClick={() => setShowCreate(true)} style={{ background: '#111', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>List an item</button>}
          />
        )}
        {tab === 'watchlist' && watchLots.length === 0 && (
          <EmptyState title="No favorites yet" body={user ? 'Tap the heart on something you like and it will land here.' : 'Sign in to save your favorites.'} />
        )}
        {(tab === 'home' || tab === 'watchlist' || (tab === 'following' && user && browseLots.length > 0)) && (
        <div className="market-grid-slot" ref={gridSlotRef} aria-busy={gridLoading ? 'true' : undefined} style={gridLoading ? { minHeight: narrow ? 560 : 640 } : (gridMinH ? { minHeight: gridMinH } : undefined)}>
        <LotGrid cols={cols}>
              {(lot) => (
                <LotCard key={lot.id} lot={lot} onClick={() => openLot(lot)} watched={watch.includes(lot.id)} onWatch={toggleWatch} canRelist={!!(user && lot.seller_id === user.id && myLots.some(l => l.id === lot.id && l.can_relist))} onRelist={openRelist} priority={tab === 'home' && filtersActive(filters) && browseLots[0] && browseLots[0].id === lot.id} />
              )}
        </LotGrid>
        </div>
        )}
        </div>
        {(tab === 'home' || tab === 'following') && (usingForYou ? feedHasMore : lotHasMore) && (
          <div ref={sentinelRef} style={{ textAlign: 'center', margin: '16px 0 24px' }}>
            <button type="button" onClick={() => usingForYou ? loadFeed({ append: true }) : loadLots({ append: true })} disabled={usingForYou ? feedLoadingMore : lotsLoadingMore} style={{ padding: '12px 20px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{(usingForYou ? feedLoadingMore : lotsLoadingMore) ? 'Loading…' : 'Load more'}</button>
          </div>
        )}
        </Suspense>
        </div>
      </div>
      </main>
        <SiteFooter onGo={go} />

      {phone && (
        <PhoneTabBar
          route={route} accountSection={accountSection}
          inbox={inboxCount} profile={(unreadNotifs || 0) + (toShip || 0) + (claims || []).filter(c => c.needs_action).length}
          onHome={() => go('/')}
          onSearch={() => { window.scrollTo({ top: 0, behavior: 'auto' }); const el = document.getElementById('site-search'); if (el) el.focus() }}
          onSell={() => user ? setShowCreate(true) : setShowAuth(true)}
          onInbox={() => user ? go('/account/messages') : setShowAuth(true)}
          onProfile={() => user ? go('/account') : setShowAuth(true)}
        />
      )}

      <Suspense fallback={null}>
      {claimOrder && <ClaimModal order={claimOrder} onClose={() => setClaimOrder(null)} onDone={(c) => { setClaimOrder(null); setToast('Claim opened. The seller has been notified.'); setTimeout(() => setToast(''), 2500); setOpenClaimId(c.id); go('/account/claims'); claimsChanged() }} />}
      {/* Feature 61: the cart is the one way to buy several items. The bundle tray is no longer shown.
          /api/bundles and checkout-from-a-bundle-link still work for older orders and bookmarks. */}
      {checkout && <CheckoutModal cart={checkout.cart} lotId={checkout.lotId} orderId={checkout.orderId} bundle={checkout.bundle} variantId={checkout.variantId} quantity={checkout.quantity} onClose={() => setCheckout(null)} onDone={(d) => { setCheckout(null); if (checkout.bundle) clearBundleCart(); if (checkout.cart) { cart.reload(); setToast(d.orders && d.orders.length > 1 ? ('Placed ' + d.orders.length + ' orders. Total ' + money(d.totals.total)) : ('Purchased! Total ' + money(d.totals.total))); setTimeout(() => setToast(''), 3000); loadOrders(); loadLots({ append: false }); go('/account/orders'); return } setToast(d.status === 'payment_required' ? 'Order saved. Open Orders and choose Pay now to finish paying by card.' : (d.status === 'checked_out' ? 'Checkout complete. The seller can ship now.' : ('Purchased! Total ' + money(d.total)))); setTimeout(() => setToast(''), 2500); loadOrders(); loadLots({ append: false }); if (!checkout.bundle) closeLot(); go('/account/orders') }} />}
      {reportTarget && <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} onDone={() => { setReportTarget(null); setToast('Report submitted. Thanks, our team will review it.'); setTimeout(() => setToast(''), 2500); if (user && user.is_admin) loadAdminClaims() }} />}
      {route.name === 'item' && itemError && !selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={closeLot}>
          <div style={{ background: '#fff', borderRadius: 20, padding: 28, maxWidth: 360, width: '100%', textAlign: 'center' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Listing not found</div>
            <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>{itemError}</div>
            <button onClick={closeLot} style={{ padding: '12px 20px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 600, cursor: 'pointer' }}>Back to Lot-ly</button>
          </div>
        </div>
      )}
      <LotDetail onNeedAuth={() => setShowAuth(true)} lot={selected} pending={route.name === 'item' && !itemError} onShopBundle={shopBundle} onAddToBundle={toggleBundleItem} bundle={shopBundleCart} onClose={closeLot} onBid={placeBid} onBuyItNow={buyItNow} onLowerPrice={lowerPrice} onOffer={placeOffer} onPurchase={placePurchase} onMessage={sendMessage} onReport={openReport} user={user} onRelist={openRelist} onSeller={openSeller} canRelist={!!(selected && user && selected.seller_id === user.id && (selected.can_relist || myLots.some(l => l.id === selected.id && l.can_relist)))} watched={selected && watch.includes(selected.id)} onWatch={toggleWatch} onEdit={(lot) => setEditLot(lot)} similar={similarLots} moreFromSeller={moreFromSeller} moreFromSellerSlot={selected ? <MoreFromSeller lot={selected} items={moreFromSeller} cart={cart} onOpen={openLot} onSeeAll={() => go(shopPath({ id: selected.seller_id, username: selected.seller_username }))} /> : null} onOpen={openLot} likerOffer={likerOffer} acceptedOffer={acceptedOffer} onBuyOffer={buyOffer} onAcceptLikerOffer={acceptLikerOffer} onSendLikerOffer={sendLikerOffer} onRefresh={refreshListing} onSpotlight={(l) => { setSelected((s) => (s && s.id === l.id ? { ...s, spotlight_until: l.spotlight_until } : s)); loadMyLots() }} onToast={(m) => showToast(m, 3500)} cart={cart} onViewCart={() => { setSelected(null); setItemError(''); go('/cart') }} />
      {toast && !checkout && !listingSuccess && <div className="site-toast" role="status" aria-live="polite" aria-atomic="true" style={{ position: 'fixed', bottom: phone ? 'calc(72px + env(safe-area-inset-bottom, 0px))' : 24, left: '50%', transform: 'translateX(-50%)', background: '#22180F', color: '#F8F0E4', padding: '12px 20px', borderRadius: 12, zIndex: 400, maxWidth: 'calc(100vw - 24px)', textAlign: 'center' }}>{toast}</div>}
      <NativeBridge user={user} go={go} pushOn={!!(publicCfg && publicCfg.push && publicCfg.push[nativePlatform()])} />
      {swUpdate && (
        <div className="site-toast" role="status" style={{ position: 'fixed', bottom: phone ? 'calc(128px + env(safe-area-inset-bottom, 0px))' : 88, left: '50%', transform: 'translateX(-50%)', background: '#2A1C12', color: '#F8F0E4', padding: '12px 16px', borderRadius: 12, zIndex: 400, maxWidth: 'calc(100vw - 24px)', textAlign: 'center', display: 'flex', gap: 10, alignItems: 'center' }}>
          <span>New version available, reload</span>
          <button type="button" onClick={() => reloadWithWaitingWorker(swUpdate)} style={{ background: '#E08A4C', color: '#2A1C12', border: 'none', borderRadius: 8, fontWeight: 700, padding: '8px 12px', cursor: 'pointer' }}>Reload</button>
        </div>
      )}
      <InstallHint />
      {listingSuccess && (
        <ListingSuccess
          lot={listingSuccess}
          onView={() => { const lot = listingSuccess; setListingSuccess(null); openLot(lot) }}
          onListAnother={() => { setListingSuccess(null); setShowCreate(true) }}
          onMyListings={() => { setListingSuccess(null); go('/account/listings') }}
        />
      )}
      <FeedOnboardingSheet
        open={!!showOnboarding && !!user && !checkout && tab !== 'cart'}
        initial={user && user.feed_prefs}
        onClose={() => setShowOnboarding(false)}
        onSaved={(prefs) => { setUser((u) => u ? { ...u, feed_prefs: prefs } : u); loadFeed({ append: false }) }}
      />
      {showAuth && twoStepChallenge && <TwoStepLoginModal challenge={twoStepChallenge} onDone={finishAuth} onCancel={() => { setTwoStepChallenge(''); setAuthPassword('') }} />}
      {showAuth && !twoStepChallenge && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => setShowAuth(false)}>
          <div ref={authRef} className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" style={{ background: '#fff', borderRadius: 20, maxWidth: 380, width: '100%', padding: 28 }} onClick={e => e.stopPropagation()}>
            <div id="auth-title" style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>{authMode === 'forgot' ? 'Reset your password' : authMode === 'login' ? (authIntent === 'checkout' ? 'Sign in to check out' : 'Sign in') : (authIntent === 'checkout' ? 'Create an account to check out' : 'Create account')}</div>
            <div style={{ fontSize: 14, color: '#6b6b6b', marginBottom: 20 }}>{authMode === 'forgot' ? "Enter your email and we'll send a reset link." : authMode === 'login' ? (authIntent === 'checkout' ? 'Your cart is saved. Create an account if you are new.' : 'Sign in to buy and sell') : (authIntent === 'checkout' ? 'Your cart comes with you.' : 'Join to buy and sell')}</div>
            {authMode === 'register' && (
              <input placeholder="Name" aria-label="Name" value={authName} onChange={e => setAuthName(e.target.value)} style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15 }} />
            )}
            <input type="email" placeholder="Email" aria-label="Email" value={authEmail} aria-invalid={!!authError} aria-describedby={authError ? 'auth-error' : undefined} onChange={e => setAuthEmail(e.target.value)} style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15 }} />
            {authMode !== 'forgot' && <input type="password" placeholder="Password" aria-label="Password" value={authPassword} onChange={e => setAuthPassword(e.target.value)} style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: authMode === 'login' ? 6 : 16, fontSize: 15 }} />}
            {(authMode === 'register' || authMode === 'forgot') && tsKey && <TurnstileBox siteKey={tsKey} onToken={setTsToken} resetKey={tsNonce} />}
            {authMode === 'login' && <div style={{ textAlign: 'right', marginBottom: 14 }}><button type="button" onClick={() => { setAuthError(''); setForgotSent(false); setAuthMode('forgot') }} style={{ background: 'none', border: 'none', fontSize: 13, color: '#5C4A3A', cursor: 'pointer', textDecoration: 'underline', padding: '12px 4px', margin: '-12px -4px' }}>Forgot password?</button></div>}
            {authMode === 'forgot' && forgotSent && <div style={{ background: '#e6f6ea', color: '#1a7a36', borderRadius: 10, padding: '10px 12px', fontSize: 13, marginBottom: 12 }}>If that email has a Lot-ly account, a reset link is on its way. It expires in 1 hour.</div>}
            {authError && <div id="auth-error" role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 12 }}>{authError}</div>}
            <button onClick={authMode === 'forgot' ? doForgot : doAuth} disabled={authMode === 'forgot' && forgotBusy} style={{ width: '100%', padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, marginBottom: 12, opacity: forgotBusy ? 0.6 : 1 }}>{authMode === 'forgot' ? (forgotBusy ? 'Sending…' : forgotSent ? 'Send again' : 'Send reset link') : authMode === 'login' ? 'Sign in' : 'Create account'}</button>
            {authMode === 'forgot' ? <div style={{ textAlign: 'center', fontSize: 13, color: '#6b6b6b' }}><span onClick={() => setAuthMode('login')} style={{ color: '#111', fontWeight: 600, cursor: 'pointer' }}>Back to sign in</span></div> : <div style={{ textAlign: 'center', fontSize: 13, color: '#6b6b6b' }}>
              {authMode === 'login' ? "Don't have an account? " : 'Already have an account? '}
              <span onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} style={{ color: '#111', fontWeight: 600, cursor: 'pointer' }}>{authMode === 'login' ? 'Sign up' : 'Sign in'}</span>
            </div>}
          </div>
        </div>
      )}
      {relistTarget && <Suspense fallback={null}><RelistModal lot={relistTarget} onClose={() => setRelistTarget(null)} onConfirm={confirmRelist} /></Suspense>}
      {(showCreate || editLot) && <CreateModal key={editLot ? editLot.id : 'new'} lot={editLot || undefined} limits={user && user.limits} onImported={importedDrafts} onClose={() => { setShowCreate(false); setEditLot(null) }} onCreate={async ({ buyNow, autoAccept, autoDecline, title, brand, bid, hours, photos, listingType, autoRelist, description, category, condition, size, color, material, measurements, gender, ageGroup, shipping, shippingType, shippingCost, shippingPresetId, pickupCity, handlingDays, returnPolicy, packagePreset, pkgLen, pkgWid, pkgHt, pkgWt, reserve, minOffer, stock, edit, lotId, draft, publish, schedule, wasScheduled }) => {
        const keys = []
        const alts = []
        const photoKeys = {}
        let photoWidth, photoHeight
        const rememberDims = (w, h) => {
          if (photoWidth || !w || !h) return
          photoWidth = w
          photoHeight = h
        }
        for (const ph of photos || []) {
          if (ph.key) { keys.push(ph.key); alts.push(ph.alt || ''); photoKeys[ph.id] = ph.key; rememberDims(ph.width || ph.image_width, ph.height || ph.image_height); continue }
          const upData = await uploadListingPhoto(ph.file, authHeaders())
          if (upData.error) { setToast(upData.error); setTimeout(() => setToast(''), 2500); return { error: upData.error } }
          if (upData.key) { keys.push(upData.key); alts.push(ph.alt || ''); photoKeys[ph.id] = upData.key; rememberDims(upData.width, upData.height) }
        }
        const stockFields = listingType === 'fixed' && stock ? stockPayload(stock, photoKeys) : {}
        const shippingCents = shippingType === 'flat' && shippingCost ? Math.round(parseFloat(shippingCost) * 100) : 0
        const minOfferVal = minOffer === '' || minOffer == null ? null : Math.round(parseFloat(minOffer) * 100)
        if (edit && lotId) {
          const body = { title, brand, description, category, condition, size, color, material, measurements, gender: gender || '', age_group: ageGroup || '', shipping, shipping_type: shippingType, shipping_cents: shippingCents, pickup_city: pickupCity, handling_days: handlingDays ? parseInt(handlingDays, 10) : null, return_policy: returnPolicy || 'none', package_preset: packagePreset || null, package_length_in: pkgLen ? parseFloat(pkgLen) : null, package_width_in: pkgWid ? parseFloat(pkgWid) : null, package_height_in: pkgHt ? parseFloat(pkgHt) : null, package_weight_oz: pkgWt ? parseFloat(pkgWt) : null, starting_bid: Math.round(parseFloat(bid) * 100), hours: parseInt(hours, 10) || undefined }
          body.shipping_preset_id = shippingPresetId || ''
          if (listingType === 'fixed') body.min_offer_cents = Number.isFinite(minOfferVal) ? minOfferVal : null
          const toCents = (v) => (v === '' || v == null || !Number.isFinite(parseFloat(v))) ? null : Math.round(parseFloat(v) * 100)
          if (listingType === 'fixed') { body.auto_accept_cents = toCents(autoAccept); body.auto_decline_cents = toCents(autoDecline) }
          else body.buy_now_cents = toCents(buyNow)
          if (listingType === 'auction') body.auto_relist_max = parseInt(autoRelist, 10) || 0
          else body.auto_relist_max = 0
          if (keys.length) { body.image_keys = keys.join(','); body.image_alts = alts }
          else if (alts.some(Boolean)) body.image_alts = alts
          if (photoWidth && photoHeight) { body.image_width = photoWidth; body.image_height = photoHeight }
          if (publish) body.publish = true
          const sb = scheduleBody(schedule)
          if (sb) Object.assign(body, sb)
          else if (wasScheduled) body.unschedule = true
          Object.assign(body, stockFields)
          const updated = await apiFetch('/api/lots/' + encodeURIComponent(lotId), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify(body) }).then(r => r.json())
          if (updated.error) {
            setToast(updated.error)
            setTimeout(() => setToast(''), 4000)
            return updated
          }
          setEditLot(null)
          loadMyLots()
          loadLots({ append: false })
          if (publish) {
            const keysJoined = keys.join(',')
            showListed(updated.lot || { id: lotId }, { title, image_keys: keysJoined, price: Math.round(parseFloat(bid) * 100) || 0 })
          } else {
            setToast(sb ? 'Listing scheduled' : (wasScheduled ? 'Moved to drafts' : 'Listing updated'))
            setTimeout(() => setToast(''), 2000)
            if (updated.lot) setSelected(updated.lot)
          }
          return updated
        }
        const ends_at = Math.floor(Date.now() / 1000) + (parseInt(hours) * 3600)
        const reserveCents = listingType === 'auction' && reserve && parseFloat(reserve) > 0 ? Math.round(parseFloat(reserve) * 100) : null
        const payload = { title, brand, description, category, condition, size, color, material, measurements, gender: gender || '', age_group: ageGroup || '', shipping, shipping_type: shippingType, shipping_cents: shippingCents, pickup_city: pickupCity, handling_days: handlingDays ? parseInt(handlingDays, 10) : null, return_policy: returnPolicy || 'none', package_preset: packagePreset || null, package_length_in: pkgLen ? parseFloat(pkgLen) : null, package_width_in: pkgWid ? parseFloat(pkgWid) : null, package_height_in: pkgHt ? parseFloat(pkgHt) : null, package_weight_oz: pkgWt ? parseFloat(pkgWt) : null, starting_bid: Math.round(parseFloat(bid) * 100) || 100, ends_at: draft ? null : (listingType === 'fixed' ? null : ends_at), image_key: keys.join(','), image_alts: alts, listing_type: listingType, reserve_price: reserveCents, draft: !!draft }
        if (photoWidth && photoHeight) { payload.image_width = photoWidth; payload.image_height = photoHeight }
        if (shippingPresetId) payload.shipping_preset_id = shippingPresetId
        if (listingType === 'fixed' && Number.isFinite(minOfferVal) && minOfferVal > 0) payload.min_offer_cents = minOfferVal
        {
          const cents = (v) => (v === '' || v == null || !Number.isFinite(parseFloat(v)) || parseFloat(v) <= 0) ? null : Math.round(parseFloat(v) * 100)
          if (listingType === 'fixed') { if (cents(autoAccept)) payload.auto_accept_cents = cents(autoAccept); if (cents(autoDecline)) payload.auto_decline_cents = cents(autoDecline) }
          else if (cents(buyNow)) payload.buy_now_cents = cents(buyNow)
        }
        if (listingType === 'auction') payload.auto_relist_max = parseInt(autoRelist, 10) || 0
        Object.assign(payload, stockFields)
        const createSb = draft ? null : scheduleBody(schedule)
        if (createSb) { Object.assign(payload, createSb); payload.ends_at = listingType === 'fixed' ? null : Math.floor(Date.now() / 1000) + (parseInt(hours) * 3600) }
        const created = await apiFetch('/api/lots', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(payload) }).then(r => r.json())
        if (created.error) {
          setToast(created.error)
          setTimeout(() => setToast(''), 4000)
          return created
        }
        setShowCreate(false)
        loadMyLots()
        loadLots({ append: false })
        if (created.id && !draft && !createSb) {
          const keysJoined = keys.join(',')
          showListed(created, { title, image_keys: keysJoined || created.image_keys, price: Math.round(parseFloat(bid) * 100) || 0 })
        } else {
          setToast(draft ? 'Draft saved' : 'Listing scheduled')
          setTimeout(() => setToast(''), 2000)
          if (draft || createSb) go('/account/listings')
        }
        return created
      }} />}
      </Suspense>
    </div>
  )
}
