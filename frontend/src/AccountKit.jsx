import { DeliveryChoice, HowThisWorks, FEE_LINE } from './CheckoutExplain49.jsx'
import { SpotlightAction } from './Spotlight62.jsx'
import { useLiveShipRate, ShipRateNote } from './ShipQuote74.jsx'
import { wantsLiveShipRate } from './ship-quote74.js'
import { smallPhotoCount, smallPhotoText, readImageSize } from './photo-size74.js'
import { markEngaged } from './native.jsx'
import { AcceptItem, sellerPayoutLine } from './Accept67.jsx'
import { NEW_SELLER_SALES, NEW_SELLER_HOLD_DAYS, priceCapText } from '../../shared/new-seller-limits.js'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { CLAIM_HELP } from '../../shared/help.js'
import { AccountEmpty } from './Empty50.jsx'
import { AdminTickets } from './SupportInbox.jsx'
import NotificationPrefs from './NotificationPrefs.jsx'
import { lotPhotoAlt } from '../../shared/notify-prefs.js'
import { cancelReasonLabel, cancelledSummary } from '../../shared/cancel.js'
import AdminOverview from './AdminOverview.jsx'
import { SalesTaxAdmin, SalesTaxCheckoutNote, SalesTaxLine } from './SalesTax71.jsx'
import { ReviewQueue } from './ReviewQueue67.jsx'
import { HealthAdmin, AdminTwoStepNotice } from './TwoStep73.jsx'
import { InformAdmin } from './Inform69.jsx'
import { DmcaAdmin } from './Copyright69.jsx'
const ImportFromSite = lazy(() => import('./ImportFromSite66.jsx'))
const AnalyticsAdmin = lazy(() => import('./Analytics72.jsx').then(m => ({ default: m.AnalyticsAdmin })))
import {
  API,
  IMG_ORIGIN,
  authHeaders,
  apiFetch,
  apiJson,
  StarRating,
  lotImageSrc,
  lotImageList,
  ensurePhotoVariants,
  MAX_PHOTOS,
  useMedia,
  useLockBody,
  useFocusTrap,
  detectCarrier,
  trackingUrl,
  returnPolicyLabel,
  formatShipAddr,
  PACKAGE_PRESETS,
  PriceSuggest,
  money,
  timeAgo,
  lotThumb,
  StatTile,
  miniBtn,
  miniBtnDark,
  NotificationList,
  defaultSearchName,
  usePublicConfig,
  PriceNudgeCard,
  refreshLabel,
} from './lib.jsx'
import { SALES_RANGES, DEFAULT_RANGE_DAYS } from '../../shared/insights.js'
import { ShopSalePanel } from './ShopSale58.jsx'
import { US_STATES, US_EXTRA_STATES, normalizeUsState, normalizeZip, isUsCountry, MAX_SAVED_ADDRESSES } from '../../shared/address.js'
import { checkZipState } from '../../shared/zip-state.js'
import { ShipFromCard, ShipFromNote, useShipFrom, ReplyLine } from './Away45.jsx'
import { ReplyQueue } from './ReplyQueue47.jsx'
import { LabelPreviewButton } from './LabelPreview47.jsx'
import { ShipLabelPanel } from './ShipLabel72.jsx'
import { AutoReplyEditor, CombinedShippingCard } from './Away46.jsx'
import { ShippingPresets, PresetPicker, BulkPresetPanel, useShippingPresets } from './ShippingPresets.jsx'
import { BuyerChip } from './Trust44.jsx'
import { StockEditor, initialStock } from './Variations.jsx'
import { ReservePanel } from './Reserve.jsx'
import { CartCheckoutSummary, CartTotals, RemovedNotes } from './Cart60.jsx'
import { BuyerProtections, SecondChanceSection, SecondChanceThread, SalesExport } from './Protections.jsx'
import { SubRatingInputs, SubRatingLine, ScheduleFields, initialSchedule, fmtWhen } from './Listing42.jsx'
import { CONDITIONS, COLORS, MATERIALS, usesMaterial, sizeSetForCategory, SIZE_SETS, CATALOG_BRANDS, normalizeCondition } from './catalog.js'

export function RelistModal({ lot, onClose, onConfirm }) {
  const origHours = (() => {
    const created = Number(lot.created_at) || 0
    const orig = Number(lot.original_ends_at || lot.ends_at) || 0
    if (created && orig > created) {
      const h = Math.round((orig - created) / 3600)
      if (h >= 1 && h <= 90 * 24) return String(h)
    }
    return lot.listing_type === 'fixed' ? '2160' : '24'
  })()
  const [listingType, setListingType] = useState(lot.listing_type === 'fixed' ? 'fixed' : 'auction')
  const [hours, setHours] = useState(origHours)
  const [price, setPrice] = useState(String(((lot.starting_bid || lot.current_bid || 0) / 100)))
  const [autoRelist, setAutoRelist] = useState(lot.auto_relist_max ? String(lot.auto_relist_max) : '0')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    setBusy(true); setErr('')
    const body = { listing_type: listingType, hours: parseInt(hours, 10) || undefined, starting_bid: Math.round(parseFloat(price) * 100) }
    if (listingType === 'auction') body.auto_relist_max = parseInt(autoRelist, 10) || 0
    try {
      const d = await onConfirm(lot, body)
      if (d && d.error) setErr(d.error)
      else onClose()
    } catch { setErr('Could not relist') }
    setBusy(false)
  }
  const field = { padding: '12px 14px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none', width: '100%', boxSizing: 'border-box' }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 80, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: '16px 16px 0 0', padding: 20, width: '100%', maxWidth: 480, maxHeight: '90vh', overflow: 'auto' }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Relist</div>
        <div style={{ fontSize: 13, color: '#666', marginBottom: 14 }}>{lot.title || 'This listing'} — same details, a fresh listing.</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button type="button" onClick={() => setListingType('auction')} style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: '1px solid #ddd', background: listingType === 'auction' ? '#111' : '#fff', color: listingType === 'auction' ? '#fff' : '#111', fontWeight: 600, cursor: 'pointer' }}>Auction</button>
          <button type="button" onClick={() => setListingType('fixed')} style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: '1px solid #ddd', background: listingType === 'fixed' ? '#111' : '#fff', color: listingType === 'fixed' ? '#fff' : '#111', fontWeight: 600, cursor: 'pointer' }}>Buy now</button>
        </div>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{listingType === 'fixed' ? 'Price' : 'Starting bid'}
          <input type="number" step="0.01" min="0.01" value={price} onChange={e => setPrice(e.target.value)} style={{ ...field, marginTop: 6 }} />
        </label>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, margin: '12px 0 6px' }}>Duration
          <select value={hours} onChange={e => setHours(e.target.value)} style={{ ...field, marginTop: 6 }}>
            <option value="24">24 hours</option>
            <option value="72">3 days</option>
            <option value="120">5 days</option>
            <option value="168">7 days</option>
            <option value="240">10 days</option>
            {listingType === 'fixed' ? <option value="2160">90 days</option> : null}
            {origHours && !['24','72','120','168','240','2160'].includes(origHours) ? <option value={origHours}>Same as before</option> : null}
          </select>
        </label>
        {listingType === 'auction' && (
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, margin: '12px 0 6px' }}>Auto-relist if it ends unsold
            <select value={autoRelist} onChange={e => setAutoRelist(e.target.value)} style={{ ...field, marginTop: 6 }}>
              <option value="0">Off</option>
              {[1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>Up to {n} time{n === 1 ? '' : 's'}</option>)}
            </select>
          </label>
        )}
        {err && <div style={{ color: '#a11', fontSize: 13, marginTop: 8 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={{ flex: 1, padding: '12px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
          <button type="button" disabled={busy} onClick={submit} style={{ flex: 1, padding: '12px', borderRadius: 12, border: 'none', background: '#111', color: '#fff', fontWeight: 600, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>{busy ? 'Relisting…' : 'Relist'}</button>
        </div>
      </div>
    </div>
  )
}

export function MyListings({ onToast, lots, onEdit, onOpen, onDuplicate, onDelete, onSoldElsewhere, onPublish, onUnpublish, onRelist, onRefresh, onCreate, onBulk, onExport, onReload }) {
  const [tab, setTab] = useState('active')
  const [selected, setSelected] = useState(() => new Set())
  const [priceOpen, setPriceOpen] = useState(false)
  const [presetOpen, setPresetOpen] = useState(false)
  const bulkPresets = useShippingPresets(presetOpen)
  const [priceMode, setPriceMode] = useState('set')
  const [priceVal, setPriceVal] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const groups = {
    active: (lots || []).filter(l => l.status === 'active'),
    scheduled: (lots || []).filter(l => l.status === 'scheduled'),
    drafts: (lots || []).filter(l => l.status === 'draft'),
    sold: (lots || []).filter(l => l.status === 'sold'),
    ended: (lots || []).filter(l => l.status === 'ended'),
    review: (lots || []).filter(l => l.status === 'hidden' && l.review_state),
  }
  const tabs = [
    ['active', 'Active', groups.active.length],
    ...(groups.scheduled.length ? [['scheduled', 'Scheduled', groups.scheduled.length]] : []),
    ['drafts', 'Drafts', groups.drafts.length],
    ['sold', 'Sold', groups.sold.length],
    ['ended', 'Ended', groups.ended.length],
    ...(groups.review.length ? [['review', 'In review', groups.review.length]] : []),
  ]
  const list = groups[tab] || []
  const allIds = list.map(l => l.id)
  const selectedList = list.filter(l => selected.has(l.id))
  const toggle = (id) => setSelected(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  const toggleAll = () => setSelected(prev => {
    const allOn = allIds.every(id => prev.has(id))
    return allOn ? new Set() : new Set(allIds)
  })
  const clearSel = () => setSelected(new Set())
  const runBulk = async (action, extra) => {
    if (!selectedList.length || !onBulk) return
    setBusy(action); setErr('')
    const d = await onBulk({ action, ids: selectedList.map(l => l.id), ...extra })
    setBusy('')
    if (d && d.error) { setErr(d.error); return }
    if (d && d.errors && d.errors.length) setErr([...new Set(d.errors.map(e => e.error))].join(' · '))
    else { setPriceOpen(false); setPresetOpen(false) }
    clearSel()
  }
  const preview = priceOpen && priceVal !== '' && selectedList.length ? selectedList.map(l => {
    const oldP = Number(l.current_bid) || 0
    const newP = priceMode === 'percent' ? Math.max(1, Math.round(oldP * (100 - Number(priceVal)) / 100)) : Math.round(parseFloat(priceVal) * 100)
    return { ...l, oldP, newP }
  }) : []
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>My listings</div>
        <div style={{ display: 'flex', gap: 8 }}>
          {onExport && <button type="button" onClick={onExport} style={miniBtn}>Export CSV</button>}
          {onCreate && <button type="button" onClick={onCreate} style={{ padding: '8px 14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>List an item</button>}
        </div>
      </div>
      <ShopSalePanel lots={lots} onChanged={onReload} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, overflowX: 'auto' }}>
        {tabs.map(([id, label, n]) => (
          <button key={id} type="button" onClick={() => { setTab(id); clearSel(); setPriceOpen(false); setPresetOpen(false); setErr('') }} style={{ padding: '8px 12px', borderRadius: 16, border: '1px solid #eee', background: tab === id ? '#111' : '#fff', color: tab === id ? '#fff' : '#333', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>{label} {n}</button>
        ))}
      </div>
      {!!list.length && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={allIds.length > 0 && allIds.every(id => selected.has(id))} onChange={toggleAll} />
            {selectedList.length ? `${selectedList.length} selected` : 'Select'}
          </label>
          {selectedList.length > 0 && (
            <>
              {(tab === 'active' || tab === 'drafts') && <button type="button" disabled={!!busy} onClick={() => { setPriceOpen(v => !v); setPresetOpen(false); setErr('') }} style={miniBtn}>Change price</button>}
              {(tab === 'active' || tab === 'drafts' || tab === 'scheduled') && <button type="button" className="bulk-preset-btn" disabled={!!busy} onClick={() => { setPresetOpen(v => !v); setPriceOpen(false); setErr('') }} style={miniBtn}>Shipping preset</button>}
              {tab === 'active' && <button type="button" disabled={!!busy} onClick={() => { if (window.confirm('Mark ' + selectedList.length + ' listing' + (selectedList.length === 1 ? '' : 's') + ' as sold elsewhere?')) runBulk('sold_elsewhere') }} style={miniBtn}>Sold elsewhere</button>}
              {tab === 'active' && <button type="button" disabled={!!busy} onClick={() => runBulk('draft')} style={miniBtn}>Move to drafts</button>}
              <button type="button" disabled={!!busy} onClick={() => { if (window.confirm('Delete ' + selectedList.length + ' listing' + (selectedList.length === 1 ? '' : 's') + '? This cannot be undone.')) runBulk('delete') }} style={{ ...miniBtn, color: '#a11' }}>Delete</button>
            </>
          )}
        </div>
      )}
      {priceOpen && selectedList.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Change price</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            <label style={{ fontSize: 13 }}><input type="radio" checked={priceMode === 'set'} onChange={() => setPriceMode('set')} /> Set to $</label>
            <label style={{ fontSize: 13 }}><input type="radio" checked={priceMode === 'percent'} onChange={() => setPriceMode('percent')} /> Decrease by %</label>
            <input type="number" min="0" step={priceMode === 'set' ? '0.01' : '1'} value={priceVal} onChange={e => setPriceVal(e.target.value)} placeholder={priceMode === 'set' ? '12.00' : '10'} style={{ padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 8, width: 100 }} />
            <button type="button" disabled={!!busy || !preview.length || preview.some(x => !x.newP)} onClick={() => runBulk('price', { price: priceMode === 'percent' ? { mode: 'percent', percent: Number(priceVal) } : { mode: 'set', amount: Number(priceVal) } })} style={miniBtnDark}>{busy === 'price' ? 'Saving…' : 'Apply'}</button>
          </div>
          {preview.length > 0 && (
            <div style={{ fontSize: 12, color: '#555' }}>
              {preview.slice(0, 8).map(x => (
                <div key={x.id}>{x.title}: {money(x.oldP)} → {Number.isFinite(x.newP) ? money(x.newP) : '—'}</div>
              ))}
              {preview.length > 8 ? <div>and {preview.length - 8} more…</div> : null}
            </div>
          )}
        </div>
      )}
      {presetOpen && selectedList.length > 0 && (
        <BulkPresetPanel count={selectedList.length} presets={bulkPresets.presets} loaded={bulkPresets.loaded} busy={busy === 'shipping_preset'} onClose={() => setPresetOpen(false)}
          onApply={(id) => runBulk('shipping_preset', { preset_id: id })} />
      )}
      {err && <div style={{ color: '#a11', fontSize: 13, marginBottom: 10 }}>{err}</div>}
      {!list.length && ((lots || []).length === 0 && onCreate
        ? <AccountEmpty title="Your shop is empty" body="List your first item in a couple of minutes: add photos, a price and a short description. Buyers see it right away." primary={{ label: 'Sell an item', onClick: onCreate }} />
        : <div style={{ padding: 28, textAlign: 'center', color: '#6b6b6b', fontSize: 14, background: '#fff', borderRadius: 12 }}>No {tab} listings.</div>)}
      {list.map(lot => (
        <div key={lot.id} data-lot-id={lot.id} className="my-lot-row" style={{ display: 'flex', gap: 12, background: '#fff', borderRadius: 12, padding: 12, marginBottom: 10, border: '1px solid #eee', minWidth: 0 }}>
          <input type="checkbox" checked={selected.has(lot.id)} onChange={() => toggle(lot.id)} aria-label={'Select ' + (lot.title || 'listing')} style={{ marginTop: 28, flexShrink: 0 }} />
          <img src={lotThumb(lot.image_keys)} alt="" onClick={() => onOpen(lot)} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, background: '#f0ebe6', cursor: 'pointer', flexShrink: 0 }} loading="lazy" decoding="async" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div onClick={() => onOpen(lot)} style={{ fontSize: 14, fontWeight: 600, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lot.title}</div>
            <div style={{ fontSize: 13, color: '#555', margin: '2px 0 6px' }}>{money(lot.current_bid)} · {lot.listing_type === 'fixed' ? 'Fixed' : 'Auction'}{lot.closed_reason === 'sold_elsewhere' ? ' · sold elsewhere' : ''}{lot.auto_relist_max > 0 && lot.status === 'active' ? ` · auto-relist ${lot.auto_relist_count || 0}/${lot.auto_relist_max}` : ''}</div>
            {lot.status === 'hidden' && lot.review_state ? <div className="review-note" style={{ fontSize: 13, color: '#5C4A3A', background: '#F6EFE3', borderRadius: 8, padding: '6px 10px', margin: '0 0 6px' }}>{lot.review_state === 'held' ? 'Paused while we take a quick look. Nothing for you to do.' : 'Removed: ' + (lot.review_reason || 'This item isn\u2019t allowed on Lot-ly.')} <a href="/help/account-safety/prohibited-items" style={{ color: '#3F6B4A' }}>What can I sell?</a></div> : null}
            {lot.status === 'scheduled' ? <div className="scheduled-label" style={{ fontSize: 12, fontWeight: 700, color: '#7A3B16', marginBottom: 2 }}>Scheduled · goes live {lot.scheduled_label || ''}</div> : null}
            <div style={{ fontSize: 12, color: '#6b6b6b' }}>{lot.views || 0} view{Number(lot.views || 0) === 1 ? '' : 's'} · {lot.favorite_count || 0} favorite{Number(lot.favorite_count || 0) === 1 ? '' : 's'}{lot.bid_count ? ` · ${lot.bid_count} bid${Number(lot.bid_count) === 1 ? '' : 's'}` : ''}</div>
            {lot.health && lot.health.hints && lot.health.hints.length > 0 && lot.status === 'active' && (
              <div style={{ fontSize: 11, color: '#8a5a10', marginTop: 4 }}>{lot.health.hints.join(' · ')}</div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {lot.can_edit && onEdit && <button type="button" onClick={() => onEdit(lot)} style={miniBtn}>Edit</button>}
              {lot.can_publish && onPublish && <button type="button" onClick={() => onPublish(lot)} style={miniBtnDark}>{lot.status === 'scheduled' ? 'Publish now' : 'Publish'}</button>}
              {(lot.can_draft || lot.can_unschedule) && onUnpublish && <button type="button" onClick={() => onUnpublish(lot)} style={miniBtn}>Move to drafts</button>}
              {onDuplicate && <button type="button" onClick={() => onDuplicate(lot)} style={miniBtn}>Sell similar</button>}
              {lot.status === 'active' && onRefresh && (
                <button type="button" className="refresh-listing-btn" disabled={lot.can_refresh === false} onClick={() => { if (lot.can_refresh !== false) onRefresh(lot) }} style={lot.can_refresh === false ? { ...miniBtn, color: '#5C4A3A', cursor: 'default' } : miniBtnDark}>{refreshLabel(lot)}</button>
              )}
              {lot.status === 'active' && !lot.seller_is_demo && <SpotlightAction lot={lot} onChange={() => onReload && onReload()} onToast={onToast} />}
              {lot.can_relist && onRelist && <button type="button" onClick={() => onRelist(lot)} style={miniBtnDark}>Relist</button>}
              {lot.can_sold_elsewhere && onSoldElsewhere && <button type="button" onClick={() => onSoldElsewhere(lot)} style={miniBtn}>Sold elsewhere</button>}
              {lot.can_delete && onDelete && <button type="button" onClick={() => onDelete(lot)} style={{ ...miniBtn, color: '#a11' }}>Delete</button>}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function PhotoManager({ photos, setPhotos }) {
  const [msg, setMsg] = useState('')
  const add = (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    const room = MAX_PHOTOS - photos.length
    if (files.length > room) setMsg(`Up to ${MAX_PHOTOS} photos. ${room > 0 ? `Added the first ${room}.` : 'Remove one to add another.'}`)
    else setMsg('')
    const add = files.slice(0, Math.max(room, 0)).map(f => ({ id: 'n' + Math.random().toString(36).slice(2), file: f, url: URL.createObjectURL(f) }))
    if (add.length) setPhotos([...photos, ...add])
    // Read each new photo's size so a small one can get a gentle note. The update merges by id, so reordering meanwhile is safe.
    add.forEach((ph) => { readImageSize(ph.url).then((sz) => { if (sz) setPhotos((cur) => cur.map((x) => (x.id === ph.id ? { ...x, width: sz.width, height: sz.height } : x))) }) })
  }
  const move = (i, d) => {
    const j = i + d
    if (j < 0 || j >= photos.length) return
    const a = [...photos]
    ;[a[i], a[j]] = [a[j], a[i]]
    setPhotos(a)
  }
  const cover = (i) => { if (i === 0) return; const a = [...photos]; const [x] = a.splice(i, 1); a.unshift(x); setPhotos(a) }
  const remove = (i) => setPhotos(photos.filter((_, k) => k !== i))
  const mini = { flex: 1, border: '1px solid #ddd', background: '#fff', borderRadius: 6, fontSize: 12, padding: '3px 0', cursor: 'pointer' }
  return (
    <div>
      <label style={{ display: 'block', padding: '14px 16px', border: '1px dashed #ccc', borderRadius: 12, textAlign: 'center', cursor: photos.length >= MAX_PHOTOS ? 'default' : 'pointer', fontSize: 14, color: '#666', opacity: photos.length >= MAX_PHOTOS ? 0.5 : 1 }}>
        {photos.length ? `${photos.length}/${MAX_PHOTOS} photos · add more` : `Add photos (up to ${MAX_PHOTOS})`}
        <input type="file" accept="image/*" multiple disabled={photos.length >= MAX_PHOTOS} onChange={add} style={{ display: 'none' }} />
      </label>
      {msg && <div style={{ fontSize: 12, color: '#c00', marginTop: 6 }}>{msg}</div>}
      {smallPhotoCount(photos) > 0 && <div role="status" data-testid="small-photo-note" style={{ fontSize: 12, color: '#5C4A3A', background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 10, padding: '8px 10px', marginTop: 8, lineHeight: 1.45 }}>{smallPhotoText(smallPhotoCount(photos))}</div>}
      {photos.length > 0 && (
        <>
          <div style={{ fontSize: 11, color: '#6b6b6b', marginTop: 8 }}>First photo is the cover. Use the arrows to reorder.</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {photos.map((p, i) => (
              <div key={p.id} style={{ width: 76, flexShrink: 0 }}>
                <div style={{ position: 'relative' }}>
                  <img src={p.url} alt={`Photo ${i + 1}`} style={{ width: 76, height: 76, objectFit: 'cover', borderRadius: 8, border: i === 0 ? '2px solid #111' : '2px solid transparent', boxSizing: 'border-box' }} />
                  {i === 0 && <div style={{ position: 'absolute', left: 4, bottom: 4, background: '#111', color: '#fff', fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 8 }}>Cover</div>}
                  <button type="button" onClick={() => remove(i)} aria-label="Remove photo" style={{ position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 13, lineHeight: 1, cursor: 'pointer' }}>×</button>
                </div>
                <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move left" style={{ ...mini, opacity: i === 0 ? 0.35 : 1 }}>‹</button>
                  <button type="button" disabled={i === 0} onClick={() => cover(i)} aria-label="Set as cover" style={{ ...mini, opacity: i === 0 ? 0.35 : 1 }}>★</button>
                  <button type="button" disabled={i === photos.length - 1} onClick={() => move(i, 1)} aria-label="Move right" style={{ ...mini, opacity: i === photos.length - 1 ? 0.35 : 1 }}>›</button>
                </div>
                <label style={{ display: 'block', marginTop: 6, fontSize: 11, color: '#5C4A3A' }}>
                  Alt text (optional)
                  <input
                    type="text"
                    value={p.alt || ''}
                    onChange={(e) => {
                      const next = [...photos]
                      next[i] = { ...next[i], alt: e.target.value }
                      setPhotos(next)
                    }}
                    placeholder="Describe this photo"
                    maxLength={200}
                    style={{ width: '100%', marginTop: 3, padding: '6px 8px', border: '1px solid #E0CDB6', borderRadius: 8, fontSize: 12, boxSizing: 'border-box' }}
                  />
                </label>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function CreateModal({ onClose, onCreate, lot, limits, onImported }) {
  useLockBody()
  const modalRef = useRef(null)
  const [showImport, setShowImport] = useState(false)
  useFocusTrap(!showImport, modalRef, { onEscape: onClose }) // the import dialog has its own trap while it is open
  const editing = !!lot
  const imported = !!(lot && lot.import_source) // a draft brought over from another site: category, condition and price are the seller's to choose
  // Imported photos were copied by the server, so they have no smaller copies yet. Make them here while the seller reviews the draft.
  useEffect(() => {
    if (!imported || !lot || !lot.image_keys) return
    ensurePhotoVariants(lotImageList(lot.image_keys), authHeaders())
  }, [imported, lot && lot.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [formErr, setFormErr] = useState('')
  const [formHelp, setFormHelp] = useState('')
  const [title, setTitle] = useState(lot ? (lot.title || '') : '')
  const [brand, setBrand] = useState(lot ? (lot.brand || '') : '')
  const [bid, setBid] = useState(lot ? (imported && !lot.current_bid ? '' : String(((lot.current_bid || 0) / 100))) : '10')
  const [hours, setHours] = useState('24')
  const [autoRelist, setAutoRelist] = useState(lot && lot.auto_relist_max ? String(lot.auto_relist_max) : '0')
  const [listingType, setListingType] = useState(lot ? (lot.listing_type || 'auction') : 'auction')
  const [reserve, setReserve] = useState('')
  const [description, setDescription] = useState(lot ? (lot.description || '') : '')
  const [category, setCategory] = useState(lot ? (lot.category || (imported ? '' : 'home')) : 'home')
  const [condition, setCondition] = useState(lot ? (normalizeCondition(lot.condition) || (imported ? '' : 'good')) : 'good')
  const [size, setSize] = useState(lot ? (lot.size || '') : '')
  const [color, setColor] = useState(lot ? (lot.color || '') : '')
  const [material, setMaterial] = useState(lot ? (lot.material || '') : '')
  const [measurements, setMeasurements] = useState(lot ? (lot.measurements || '') : '')
  const [gender, setGender] = useState(lot ? (lot.gender || '') : '')
  const [ageGroup, setAgeGroup] = useState(lot ? (lot.age_group || '') : '')
  const showWhoFor = ['fashion', 'shoes', 'vintage'].includes(String(category || '').toLowerCase())
  const [shipping, setShipping] = useState(lot ? (lot.shipping || '') : '')
  const [shippingType, setShippingType] = useState(lot ? (lot.shipping_type || 'free') : 'free')
  const [shippingCost, setShippingCost] = useState(lot && lot.shipping_cents ? String(lot.shipping_cents / 100) : '')
  const [pickupCity, setPickupCity] = useState(lot ? (lot.pickup_city || '') : '')
  const [handlingDays, setHandlingDays] = useState(lot && lot.handling_days ? String(lot.handling_days) : '')
  const [returnPolicy, setReturnPolicy] = useState(lot ? (lot.return_policy || 'none') : 'none')
  const [packagePreset, setPackagePreset] = useState(lot && lot.package_preset ? lot.package_preset : '')
  const [pkgLen, setPkgLen] = useState(lot && lot.package_length_in ? String(lot.package_length_in) : '')
  const [pkgWid, setPkgWid] = useState(lot && lot.package_width_in ? String(lot.package_width_in) : '')
  const [pkgHt, setPkgHt] = useState(lot && lot.package_height_in ? String(lot.package_height_in) : '')
  const [pkgWt, setPkgWt] = useState(lot && lot.package_weight_oz ? String(lot.package_weight_oz) : '')
  const [minOffer, setMinOffer] = useState(lot && lot.min_offer_cents ? String(lot.min_offer_cents / 100) : '')
  // Feature 44: a shipping preset fills the shipping fields; it stays "applied" only while those fields still match it.
  const sp = useShippingPresets()
  const shipFromInfo = useShipFrom()
  const [shipPresetId, setShipPresetId] = useState(lot && lot.shipping_preset_id ? lot.shipping_preset_id : '')
  const [presetSnap, setPresetSnap] = useState(() => (lot && lot.shipping_preset_id ? {
    shippingType: lot.shipping_type || 'free', shippingCost: lot.shipping_cents ? String(lot.shipping_cents / 100) : '', handlingDays: lot.handling_days ? String(lot.handling_days) : '',
    pkgLen: lot.package_length_in ? String(lot.package_length_in) : '', pkgWid: lot.package_width_in ? String(lot.package_width_in) : '', pkgHt: lot.package_height_in ? String(lot.package_height_in) : '', pkgWt: lot.package_weight_oz ? String(lot.package_weight_oz) : '',
  } : null))
  const pickPreset = (p) => {
    if (!p) { setShipPresetId(''); setPresetSnap(null); return }
    const v = {
      shippingType: p.price_mode === 'free' ? 'free' : 'flat', shippingCost: p.price_mode === 'free' ? '' : String(p.price_cents / 100), handlingDays: p.handling_days ? String(p.handling_days) : '',
      pkgLen: String(p.length_in), pkgWid: String(p.width_in), pkgHt: String(p.height_in), pkgWt: String(p.weight_oz),
    }
    setShippingType(v.shippingType); setShippingCost(v.shippingCost); setHandlingDays(v.handlingDays)
    setPackagePreset(p.size_class); setPkgLen(v.pkgLen); setPkgWid(v.pkgWid); setPkgHt(v.pkgHt); setPkgWt(v.pkgWt)
    setShipPresetId(p.id); setPresetSnap(v)
  }
  const activePresetId = shipPresetId && presetSnap && presetSnap.shippingType === shippingType && presetSnap.shippingCost === shippingCost && presetSnap.handlingDays === handlingDays
    && presetSnap.pkgLen === pkgLen && presetSnap.pkgWid === pkgWid && presetSnap.pkgHt === pkgHt && presetSnap.pkgWt === pkgWt ? shipPresetId : ''
  // Feature 39: Buy It Now (auctions) and private offer thresholds (fixed price).
  const [buyNow, setBuyNow] = useState(lot && lot.buy_now_cents ? String(lot.buy_now_cents / 100) : '')
  const [autoAccept, setAutoAccept] = useState(lot && lot.auto_accept_cents ? String(lot.auto_accept_cents / 100) : '')
  const [autoDecline, setAutoDecline] = useState(lot && lot.auto_decline_cents ? String(lot.auto_decline_cents / 100) : '')
  const [photos, setPhotos] = useState(() => {
    if (!lot) return []
    let alts = []
    try { alts = lot.image_alts ? (Array.isArray(lot.image_alts) ? lot.image_alts : JSON.parse(lot.image_alts)) : [] } catch { alts = [] }
    return lotImageList(lot.image_keys).map((k, i) => ({ id: 'k' + i + k, key: k, url: lotImageSrc(k), alt: alts[i] || '' }))
  })
  // Feature 41: quantity and variations (buy now only).
  const [stock, setStock] = useState(() => initialStock(lot, photos))
  // Feature 42: go live later (new listings, drafts, and already-scheduled listings).
  const [sched, setSched] = useState(() => initialSchedule(lot))
  const wasScheduled = !!(lot && lot.status === 'scheduled')
  const canSchedule = !editing || (lot && (lot.status === 'draft' || lot.status === 'scheduled'))
  const [uploading, setUploading] = useState(false)
  const submit = async (e, opts = {}) => {
    if (e && e.preventDefault) e.preventDefault()
    setUploading(true)
    setFormErr('')
    setFormHelp('')
    const result = await onCreate({ buyNow, autoAccept, autoDecline, title, brand, bid, hours, photos, listingType, autoRelist, description, category, condition, size, color, material, measurements, gender: showWhoFor ? gender : '', ageGroup: showWhoFor ? ageGroup : '', shipping, shippingType, shippingCost, shippingPresetId: activePresetId, pickupCity, handlingDays, returnPolicy, packagePreset, pkgLen, pkgWid, pkgHt, pkgWt, reserve, minOffer, stock: listingType === 'fixed' ? stock : null, edit: editing, lotId: lot && lot.id, draft: !!opts.draft, publish: !!(editing && lot && lot.status === 'draft' && !opts.draft && !sched.on), schedule: opts.draft ? null : sched, wasScheduled })
    setUploading(false)
    if (result && result.error) {
      setFormErr(result.error)
      setFormHelp(result.help || ((/prohibited|can't be published/i).test(result.error) ? '/help/account-safety/prohibited-items' : ''))
    }
  }
  return (
    <div ref={modalRef} role="dialog" aria-modal="true" aria-label={editing ? 'Edit listing' : 'Create listing'} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 300, display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: 0, overflow: 'hidden' }} onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 0, maxWidth: 440, width: '100%', maxHeight: '100dvh', height: '100dvh', overflow: 'auto', padding: '20px 20px calc(20px + env(safe-area-inset-bottom, 0px))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{editing ? (lot.status === 'draft' ? 'Edit draft' : lot.status === 'scheduled' ? 'Edit scheduled listing' : 'Edit listing') : 'List an item'}</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        {limits && limits.new_account && (
          <div className="listing-limit-note" style={{ background: '#faf6ea', border: '1px solid #ead9a8', color: '#7a6a3a', borderRadius: 10, padding: '10px 12px', fontSize: 13, lineHeight: 1.45, marginBottom: 12 }}>
            New accounts can list up to {limits.listings.cap} active items, start {limits.chats.cap} new conversations a day, and send {limits.offers.cap} offers a day. Caps lift when your account is 7 days old and you have a completed sale. You've used {limits.listings.used} of {limits.listings.cap} active listings.
          </div>
        )}
        {imported && (
          <div className="listing-import-note" style={{ background: '#faf6ea', border: '1px solid #ead9a8', color: '#5C4A3A', borderRadius: 10, padding: '10px 12px', fontSize: 13, lineHeight: 1.45, marginBottom: 12 }}>
            Imported from {({ poshmark: 'Poshmark', mercari: 'Mercari', depop: 'Depop', ebay: 'eBay', etsy: 'Etsy', vinted: 'Vinted' })[lot.import_source] || 'another site'}. Check the photos and details, then choose anything left blank. It stays a draft until you publish it.
          </div>
        )}
        {!editing && onImported && (
          <button type="button" onClick={() => setShowImport(true)} style={{ width: '100%', fontFamily: 'inherit', padding: '12px 14px', marginBottom: 12, background: '#fff', color: '#2A1C12', border: '1px solid #EADBC6', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
            Import from another site
            <span style={{ display: 'block', fontSize: 12, fontWeight: 400, color: '#5C4A3A', marginTop: 2 }}>Bring over your own listings from Poshmark, Mercari, Depop, eBay, Etsy or Vinted.</span>
          </button>
        )}
        {formErr && (
          <div id="listing-form-err" role="alert" style={{ background: '#fdf2f0', border: '1px solid #f0c4be', color: '#8B3410', borderRadius: 10, padding: '10px 12px', fontSize: 13, lineHeight: 1.45, marginBottom: 12 }}>
            {formErr}
            {formHelp && <> <a href={formHelp} style={{ color: '#8B3410', fontWeight: 700 }}>Read Prohibited items</a>.</>}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
          <h3 id="sell-h-photos" className="sell-section" style={{ margin: '10px 0 0', paddingTop: 12, borderTop: '1px solid #EADBC6', fontSize: 16, fontWeight: 700, color: '#2A1C12' }}>Photos</h3>
          <PhotoManager photos={photos} setPhotos={setPhotos} />
          <h3 id="sell-h-details" className="sell-section" style={{ margin: '10px 0 0', paddingTop: 12, borderTop: '1px solid #EADBC6', fontSize: 16, fontWeight: 700, color: '#2A1C12' }}>About the item</h3>
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="listing-title" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Title</label>
            <input id="listing-title" placeholder="Title" aria-label="Title" value={title} onChange={e => setTitle(e.target.value)} required aria-invalid={!!formErr} aria-describedby={formErr ? 'listing-form-err' : undefined} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15 }} />
            <div style={{ fontSize: 12, color: '#5C4A3A' }}>Say what it is, plus brand or style, so buyers can find it.</div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1, display: 'grid', gap: 6, minWidth: 0 }}>
              <label htmlFor="listing-category" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Category</label>
            <select id="listing-category" value={category} onChange={e => setCategory(e.target.value)} aria-label="Category" required={imported} style={{ minWidth: 0, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              {category === '' && <option value="">Choose a category</option>}
              {[['fashion','Fashion'],['shoes','Shoes'],['electronics','Electronics'],['home','Home'],['toys','Toys & Kids'],['collectibles','Collectibles'],['books','Books'],['sports','Sports'],['vintage','Vintage'],['art','Art'],['watches','Watches']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            </div>
            <div style={{ flex: 1, display: 'grid', gap: 6, minWidth: 0 }}>
              <label htmlFor="listing-condition" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Condition</label>
            <select id="listing-condition" value={condition} onChange={e => setCondition(e.target.value)} aria-label="Condition" required={imported} style={{ minWidth: 0, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              {condition === '' && <option value="">Choose a condition</option>}
              {CONDITIONS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="listing-brand" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Brand (optional)</label>
            <input id="listing-brand" placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} list="lotly-sell-brands" style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <datalist id="lotly-sell-brands">{CATALOG_BRANDS.map((b) => <option key={b} value={b} />)}</datalist>
            <div style={{ fontSize: 12, color: '#5C4A3A' }}>Search the list or type a brand of your own.</div>
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="listing-description" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Description</label>
            <textarea id="listing-description" placeholder="Description (flaws, what's included)" value={description} onChange={e => setDescription(e.target.value)} rows={3} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none', resize: 'vertical' }} />
            <div style={{ fontSize: 12, color: '#5C4A3A' }}>Be honest about flaws and say what is included. Good descriptions sell faster.</div>
          </div>
          <div style={{ fontSize: 13, color: '#5C4A3A', marginBottom: -4 }}>More details help buyers filter. All optional:</div>
          {sizeSetForCategory(category) ? (
            <select aria-label="Size" value={size} onChange={e => setSize(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="">Size (optional)</option>
              {SIZE_SETS[sizeSetForCategory(category)].sizes.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          ) : (
            <input aria-label="Size" placeholder="Size (optional)" value={size} onChange={e => setSize(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          )}
          <input aria-label="Measurements" placeholder="Measurements (optional)" value={measurements} onChange={e => setMeasurements(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          {showWhoFor ? (
            <div role="group" aria-label="Who it's for" style={{ display: 'grid', gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Who it's for (optional)</div>
              <div style={{ display: 'flex', gap: 10 }}>
                <select aria-label="Gender" value={gender} onChange={e => setGender(e.target.value)} style={{ flex: 1, minWidth: 0, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, outline: 'none' }}>
                  <option value="">Any / not sure</option>
                  <option value="women">Women</option>
                  <option value="men">Men</option>
                  <option value="unisex">Unisex</option>
                </select>
                <select aria-label="Age group" value={ageGroup} onChange={e => setAgeGroup(e.target.value)} style={{ flex: 1, minWidth: 0, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, outline: 'none' }}>
                  <option value="">Any age</option>
                  <option value="adult">Adult</option>
                  <option value="kids">Kids</option>
                  <option value="baby">Baby</option>
                </select>
              </div>
              <div style={{ fontSize: 12, color: '#5C4A3A' }}>Helps shoppers and search sites find the right fit.</div>
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 10 }}>
            <select aria-label="Color" value={color} onChange={e => setColor(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="">Color (optional)</option>
              {COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {usesMaterial(category) ? (
              <select aria-label="Material" value={material} onChange={e => setMaterial(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
                <option value="">Material (optional)</option>
                {MATERIALS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            ) : null}
          </div>
          <h3 id="sell-h-price" className="sell-section" style={{ margin: '10px 0 0', paddingTop: 12, borderTop: '1px solid #EADBC6', fontSize: 16, fontWeight: 700, color: '#2A1C12' }}>Price</h3>
          {(!editing || (lot && lot.status === 'draft')) && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
            <button type="button" onClick={() => setListingType('auction')} style={{ flex: 1, padding: '12px', border: listingType === 'auction' ? '2px solid #111' : '1px solid #e5e5e5', borderRadius: 10, background: listingType === 'auction' ? '#111' : '#fff', color: listingType === 'auction' ? '#fff' : '#111', fontSize: 13, fontWeight: 600 }}>Auction</button>
            <button type="button" onClick={() => setListingType('fixed')} style={{ flex: 1, padding: '12px', border: listingType === 'fixed' ? '2px solid #111' : '1px solid #e5e5e5', borderRadius: 10, background: listingType === 'fixed' ? '#111' : '#fff', color: listingType === 'fixed' ? '#fff' : '#111', fontSize: 13, fontWeight: 600 }}>Fixed price</button>
          </div>
          )}
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="listing-price" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>{listingType === 'fixed' ? 'Price (US$)' : 'Starting bid (US$) and auction length'}</label>
            <div style={{ display: 'flex', gap: 10 }}>
              <input id="listing-price" inputMode="decimal" type="number" step="0.01" aria-label={listingType === 'fixed' ? 'Price' : 'Starting bid'} placeholder={listingType === 'fixed' ? 'Price' : 'Starting bid'} value={bid} onChange={e => setBid(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
              {listingType === 'auction' && (
                <select aria-label="Auction length" value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
                  <option value="1">1h</option>
                  <option value="24">24h</option>
                  <option value="72">3d</option>
                  <option value="120">5d</option>
                  <option value="168">7d</option>
                  <option value="240">10d</option>
                </select>
              )}
            </div>
            {listingType === 'fixed' && <div style={{ fontSize: 12, color: '#5C4A3A' }}>Buyers pay the Buyer Protection fee on top, so you keep the full price.</div>}
            {limits && limits.seller_new && (
              <div className="listing-new-seller-note" style={{ fontSize: 12, color: '#6b6b6b' }}>New sellers can list items up to {priceCapText()}. Payouts are held {NEW_SELLER_HOLD_DAYS} days after delivery until your first {NEW_SELLER_SALES} completed sales.</div>
            )}
          </div>
          {!editing && <PriceSuggest title={title} brand={brand} category={category} condition={condition} listingType={listingType} onUse={(cents) => setBid((cents / 100).toFixed(2))} />}
          {listingType === 'auction' && !editing && (
            <input aria-label="Reserve price" type="number" step="0.01" placeholder="Reserve (optional)" value={reserve} onChange={e => setReserve(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          )}
          {listingType === 'auction' && (
            <label style={{ fontSize: 13, color: '#444' }}>Auto-relist if it ends unsold
              <select value={autoRelist} onChange={e => setAutoRelist(e.target.value)} style={{ display: 'block', marginTop: 6, width: '100%', padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
                <option value="0">Off</option>
                {[1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>Up to {n} time{n === 1 ? '' : 's'}</option>)}
              </select>
            </label>
          )}
          {listingType === 'fixed' && (
            <input aria-label="Minimum offer" type="number" step="0.01" min="0" placeholder="Minimum offer (optional)" value={minOffer} onChange={e => setMinOffer(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          )}
          {listingType === 'fixed' && <StockEditor value={stock} onChange={setStock} photos={photos} basePrice={Math.round(parseFloat(bid) * 100) || 0} />}
          {listingType === 'auction' && (() => {
            const startC = Math.round(parseFloat(bid) * 100) || 0
            const minC = Math.ceil(startC * 1.3 - 1e-9)
            const v = buyNow === '' ? null : Math.round(parseFloat(buyNow) * 100)
            const resC = Math.round(parseFloat(reserve) * 100) || 0
            const err = v == null ? '' : (!Number.isFinite(v) || v <= 0) ? 'Enter a valid price.' : (startC && v < minC) ? `Must be at least ${money(minC)}, which is 30% above the starting bid.` : (resC && v < resC) ? `Can't be lower than your reserve (${money(resC)}).` : ''
            return (
              <div className="bin-field" style={{ display: 'grid', gap: 6 }}>
                <label htmlFor="listing-buy-now" style={{ fontSize: 13, color: '#444' }}>Buy It Now price (optional)</label>
                <input id="listing-buy-now" type="number" step="0.01" min="0" inputMode="decimal" placeholder={startC ? `At least ${money(minC)}` : 'Price'} value={buyNow} onChange={e => setBuyNow(e.target.value)} aria-invalid={err ? 'true' : undefined} aria-describedby="listing-buy-now-help" style={{ padding: '14px 16px', border: '1px solid ' + (err ? '#c0391b' : '#e5e5e5'), borderRadius: 12, fontSize: 15, outline: 'none' }} />
                <div id="listing-buy-now-help" role={err ? 'alert' : undefined} style={{ fontSize: 12, color: err ? '#a32a10' : '#5C4A3A' }}>{err || 'Lets a buyer end the auction right away at this price. It disappears after the first bid' + (resC ? ', or once your reserve is met.' : '.')}</div>
              </div>
            )
          })()}
          {listingType === 'fixed' && (() => {
            const priceC = Math.round(parseFloat(bid) * 100) || 0
            const a = autoAccept === '' ? null : Math.round(parseFloat(autoAccept) * 100)
            const d = autoDecline === '' ? null : Math.round(parseFloat(autoDecline) * 100)
            const bad = (x) => x != null && (!Number.isFinite(x) || x <= 0)
            const aErr = bad(a) ? 'Enter a valid amount.' : (a && priceC && a > priceC) ? `Can't be higher than your price (${money(priceC)}).` : ''
            const dErr = bad(d) ? 'Enter a valid amount.' : (d && priceC && d >= priceC) ? `Must be below your price (${money(priceC)}).` : (a && d && d >= a) ? 'Must be lower than auto-accept.' : ''
            return (
              <fieldset className="offer-rules" style={{ border: '1px solid #ecdcb8', background: '#faf5e8', borderRadius: 12, padding: '12px 14px', margin: 0, display: 'grid', gap: 8 }}>
                <legend style={{ fontSize: 13, fontWeight: 700, padding: '0 6px' }}>Offer automation <span style={{ fontWeight: 500, color: '#5C4A3A' }}>(private, only you see it)</span></legend>
                <label htmlFor="listing-auto-accept" style={{ fontSize: 13, color: '#444' }}>Auto-accept offers at or above</label>
                <input id="listing-auto-accept" type="number" step="0.01" min="0" inputMode="decimal" placeholder="Off" value={autoAccept} onChange={e => setAutoAccept(e.target.value)} aria-invalid={aErr ? 'true' : undefined} aria-describedby="listing-auto-accept-help" style={{ padding: '12px 14px', border: '1px solid ' + (aErr ? '#c0391b' : '#e5e5e5'), borderRadius: 12, fontSize: 15, outline: 'none', background: '#fff' }} />
                {aErr ? <div id="listing-auto-accept-help" role="alert" style={{ fontSize: 12, color: '#a32a10' }}>{aErr}</div> : <div id="listing-auto-accept-help" style={{ fontSize: 12, color: '#5C4A3A' }}>The buyer goes straight to checkout.</div>}
                <label htmlFor="listing-auto-decline" style={{ fontSize: 13, color: '#444' }}>Auto-decline offers below</label>
                <input id="listing-auto-decline" type="number" step="0.01" min="0" inputMode="decimal" placeholder="Off" value={autoDecline} onChange={e => setAutoDecline(e.target.value)} aria-invalid={dErr ? 'true' : undefined} aria-describedby="listing-auto-decline-help" style={{ padding: '12px 14px', border: '1px solid ' + (dErr ? '#c0391b' : '#e5e5e5'), borderRadius: 12, fontSize: 15, outline: 'none', background: '#fff' }} />
                {dErr ? <div id="listing-auto-decline-help" role="alert" style={{ fontSize: 12, color: '#a32a10' }}>{dErr}</div> : <div id="listing-auto-decline-help" style={{ fontSize: 12, color: '#5C4A3A' }}>The buyer gets a polite note and never sees this number. Counter-offers and bundles follow the same limits.</div>}
              </fieldset>
            )
          })()}
          <h3 id="sell-h-ship" className="sell-section" style={{ margin: '10px 0 0', paddingTop: 12, borderTop: '1px solid #EADBC6', fontSize: 16, fontWeight: 700, color: '#2A1C12' }}>Shipping and returns</h3>
          <PresetPicker presets={sp.presets} value={activePresetId} onPick={pickPreset} />
          {shippingType !== 'pickup' ? <ShipFromNote sf={shipFromInfo} presetZip={(sp.presets.find(p => p.id === activePresetId) || {}).ship_from_zip}  /> : null}
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="listing-shipping-type" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Shipping</label>
            <div style={{ display: 'flex', gap: 10 }}>
              <select id="listing-shipping-type" value={shippingType} onChange={e => setShippingType(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
                <option value="free">Free shipping</option>
                <option value="flat">Flat-rate shipping</option>
                <option value="pickup">Local pickup</option>
              </select>
              {shippingType === 'flat' && <input aria-label="Shipping cost in dollars" placeholder="Shipping $" value={shippingCost} onChange={e => setShippingCost(e.target.value)} type="number" step="0.01" min="0" style={{ width: 120, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />}
              {shippingType === 'pickup' && <input aria-label="Pickup city" placeholder="Pickup city" value={pickupCity} onChange={e => setPickupCity(e.target.value)} required style={{ width: 160, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />}
            </div>
          </div>
          <input aria-label="Shipping notes" placeholder="Shipping notes (optional)" value={shipping} onChange={e => setShipping(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          {shippingType !== 'pickup' && (
            <select id="listing-handling" aria-label="Handling time" value={handlingDays} onChange={e => setHandlingDays(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="">Handling time (optional)</option>
              <option value="1">Ships in 1 business day</option>
              <option value="2">Ships in 2 business days</option>
              <option value="3">Ships in 3 business days</option>
              <option value="4">Ships in 4 business days</option>
              <option value="5">Ships in 5 business days</option>
            </select>
          )}
          {shippingType !== 'pickup' && (
            <div>
              <div style={{ fontSize: 12, color: '#666', margin: '4px 0 8px' }}>Package size (optional, used later for USPS rate quotes)</div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                {['', 'small', 'medium', 'large'].map(k => (
                  <button key={k || 'custom'} type="button" onClick={() => {
                    setPackagePreset(k)
                    if (k && PACKAGE_PRESETS[k]) {
                      const p = PACKAGE_PRESETS[k]
                      setPkgLen(String(p.length_in)); setPkgWid(String(p.width_in)); setPkgHt(String(p.height_in)); setPkgWt(String(p.weight_oz))
                    }
                  }} style={{ flex: 1, padding: '10px 8px', borderRadius: 10, border: '1px solid ' + (packagePreset === k ? '#111' : '#e5e5e5'), background: packagePreset === k ? '#111' : '#fff', color: packagePreset === k ? '#fff' : '#111', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{k ? PACKAGE_PRESETS[k].label : 'Custom'}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="L in" value={pkgLen} onChange={e => { setPkgLen(e.target.value); setPackagePreset('') }} type="number" min="0" step="0.1" style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14 }} />
                <input placeholder="W in" value={pkgWid} onChange={e => { setPkgWid(e.target.value); setPackagePreset('') }} type="number" min="0" step="0.1" style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14 }} />
                <input placeholder="H in" value={pkgHt} onChange={e => { setPkgHt(e.target.value); setPackagePreset('') }} type="number" min="0" step="0.1" style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14 }} />
                <input placeholder="Oz" value={pkgWt} onChange={e => { setPkgWt(e.target.value); setPackagePreset('') }} type="number" min="0" step="0.1" style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14 }} />
              </div>
            </div>
          )}
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="listing-returns" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Returns</label>
            <select id="listing-returns" value={returnPolicy} onChange={e => setReturnPolicy(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="none">No returns</option>
              <option value="14">14-day returns</option>
              <option value="30">30-day returns</option>
            </select>
          </div>
          <div style={{ borderTop: '1px solid #EADBC6', paddingTop: 4 }} />
          {canSchedule ? <ScheduleFields value={sched} onChange={setSched} disabled={uploading} /> : null}
          {(!editing || (lot && lot.status === 'draft')) && (
            <button type="button" disabled={uploading} onClick={() => submit(null, { draft: true })} style={{ padding: '16px', background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
              {uploading ? 'Saving...' : 'Save draft'}
            </button>
          )}
          <button type="submit" disabled={uploading} style={{ padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
            {uploading ? 'Uploading...' : (sched.on ? (wasScheduled ? 'Save schedule' : 'Schedule listing') : wasScheduled ? 'Move to drafts' : (editing ? ((lot && lot.status === 'draft') ? 'Publish' : 'Save changes') : 'List item'))}
          </button>
        </div>
      </form>
      {showImport && <Suspense fallback={null}><ImportFromSite onClose={() => setShowImport(false)} onImported={(lots, o) => { setShowImport(false); onImported(lots, o) }} /></Suspense>}
    </div>
  )
}

export const ORDER_STEPS = [
  { key: 'pending', label: 'Order placed', at: 'created_at' },
  { key: 'shipped', label: 'Shipped', at: 'shipped_at' },
  { key: 'delivered', label: 'Delivered', at: 'delivered_at' },
  { key: 'confirmed', label: 'Receipt confirmed', at: 'confirmed_at' },
]

export function fmtDate(ts) {
  if (!ts) return ''
  return new Date(ts * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}


export function ReturnsPage() {
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  const load = () => apiFetch('/api/returns', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.error) setErr(d.error); else setItems(d.returns || []) }).catch(() => setErr('Could not load returns'))
  useEffect(() => { load() }, [])
  if (err) return <div style={{ color: '#c00', fontSize: 14 }}>{err}</div>
  if (!items) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading returns…</div>
  if (!items.length) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>No return requests yet.</div>
  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Returns</div>
      {items.map(r => (
        <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{r.title || 'Item'}</div>
            <div style={{ fontSize: 12, color: '#666' }}>{r.role} · {r.status}</div>
          </div>
          <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{r.reason ? r.reason.replace(/_/g, ' ') : ''}{r.tracking_number ? ' · tracking ' + r.tracking_number : ''}</div>
          {r.tracking_url ? <div style={{ marginTop: 4 }}><a href={r.tracking_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: '#1557c0' }}>Track return</a></div> : null}
        </div>
      ))}
    </div>
  )
}

export function AdminConsole({ claims, reports, onOpenClaim, onReloadReports }) {
  const [view, setView] = useState('overview')
  const [stats, setStats] = useState(null)
  const [qUser, setQUser] = useState('')
  const [qLot, setQLot] = useState('')
  const [users, setUsers] = useState([])
  const [listings, setListings] = useState([])
  const [rets, setRets] = useState([])
  const [msg, setMsg] = useState('')
  const [qReview, setQReview] = useState('')
  const [reviews, setReviews] = useState([])
  const cfg = usePublicConfig()
  const cardOn = !!(cfg && cfg.stripe_enabled)
  const [flags, setFlags] = useState([])
  const [flagStatus, setFlagStatus] = useState('open')
  const [audit, setAudit] = useState([])
  const [trust, setTrust] = useState(null)
  const [modBusy, setModBusy] = useState('')
  const [pay, setPay] = useState(null)
  const [attn, setAttn] = useState(null)
  const [attnDetail, setAttnDetail] = useState(null)
  const loadAttention = (detail) => apiFetch('/api/admin/attention' + (detail ? '?detail=1' : ''), { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.error) return; setAttn(d); if (detail) setAttnDetail(d) }).catch(() => {})
  const loadPayments = () => apiFetch('/api/admin/payments', { headers: authHeaders() }).then(r => r.json()).then(d => setPay(d.error ? { error: d.error } : d)).catch(() => setPay({ error: 'Could not load payments' }))
  useEffect(() => { if (cardOn) loadPayments() }, [cardOn])
  const [needsTwoStep, setNeedsTwoStep] = useState(false)
  const loadStats = () => apiFetch('/api/admin/stats', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.code === 'admin_two_step_required') setNeedsTwoStep(true); else if (!d.error) setStats(d) })
  const loadReturns = () => apiFetch('/api/admin/returns?status=escalated', { headers: authHeaders() }).then(r => r.json()).then(d => setRets(d.returns || []))
  const loadModeration = (st) => apiFetch('/api/admin/moderation?status=' + encodeURIComponent(st || flagStatus), { headers: authHeaders() }).then(r => r.json()).then(d => setFlags(d.flags || [])).catch(() => setFlags([]))
  const loadAudit = () => apiFetch('/api/admin/moderation/audit', { headers: authHeaders() }).then(r => r.json()).then(d => setAudit(d.audit || [])).catch(() => setAudit([]))
  const loadTrust = async (id) => {
    const d = await (await apiFetch('/api/admin/users/' + encodeURIComponent(id) + '/trust', { headers: authHeaders() })).json()
    setTrust(d.trust || null)
  }
  useEffect(() => { loadStats(); loadReturns(); loadModeration(); loadAudit(); loadAttention() }, [])
  useEffect(() => { if (view === 'stuck' || view === 'users') loadAttention(true) }, [view])
  const searchUsers = async (e) => { e && e.preventDefault(); const d = await (await apiFetch('/api/admin/users?q=' + encodeURIComponent(qUser), { headers: authHeaders() })).json(); setUsers(d.users || []) }
  const searchLots = async (e) => { e && e.preventDefault(); const d = await (await apiFetch('/api/admin/listings?q=' + encodeURIComponent(qLot), { headers: authHeaders() })).json(); setListings(d.listings || []) }
  const searchReviews = async (e) => { e && e.preventDefault(); const d = await (await apiFetch('/api/admin/reviews?all=1&q=' + encodeURIComponent(qReview), { headers: authHeaders() })).json(); setReviews(d.reviews || []) }
  const act = async (path, body) => {
    const d = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })).json()
    if (d.error) { setMsg(d.error); return }
    setMsg('Saved')
    loadStats(); loadReturns(); loadModeration(); loadAudit(); loadAttention(view === 'stuck' || view === 'users'); onReloadReports && onReloadReports()
    if (users.length) searchUsers()
    if (listings.length) searchLots()
    if (reviews.length) searchReviews()
  }
  const tab = (id, label, n) => (
    <div key={id} role="tab" tabIndex={0} aria-selected={view === id} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setView(id) } }} onClick={() => setView(id)} style={{ padding: '8px 14px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', background: view === id ? '#111' : '#fff', color: view === id ? '#fff' : '#333', border: '1px solid #eee' }}>{label}{n ? ` (${n})` : ''}</div>
  )
  const moneyish = (c) => '$' + ((c || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const legacyStats = stats ? (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Totals, all time</div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
          {[['Users', stats.users], ['Suspended', stats.users_suspended], ['Active listings', stats.listings_active], ['Orders', stats.orders], ['GMV', moneyish(stats.gmv)], ['Completed GMV', moneyish(stats.gmv_completed)], ['Open claims', stats.claims_open], ['Escalated claims', stats.claims_escalated], ['Escalated returns', stats.returns_escalated], ['Open reports', stats.reports_open], ['Open flags', stats.flags_open]].map(([k, v]) => (
            <div key={k} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12 }}>
              <div style={{ fontSize: 11, color: '#6b6b6b' }}>{k}</div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{v}</div>
            </div>
          ))}
          <div style={{ gridColumn: '1 / -1', background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Orders by status</div>
            {Object.entries(stats.orders_by_status || {}).map(([st, row]) => (
              <div key={st} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '3px 0' }}><span>{st}</span><span>{row.count} · {moneyish(row.amount)}</span></div>
            ))}
          </div>
        </div>
    </div>
  ) : null
  if (needsTwoStep) return (<div><div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Admin</div><AdminTwoStepNotice /></div>)
  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Admin</div>
      <div className="admin-subtabs" role="tablist" aria-label="Admin sections" style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {tab('overview', 'Overview', attn ? (attn.claims + attn.returns + attn.reports + attn.moderation + attn.tickets + attn.flagged_users + attn.stuck_orders + (attn.payments_flagged || 0) + (attn.reply_reports || 0)) : 0)}
        {tab('claims', 'Claims & returns', (claims ? claims.length : 0) + rets.length)}
        {tab('reports', 'Reports & flags', (reports ? reports.length : 0) + (flags ? flags.filter(f => f.status === 'open').length : 0))}
        {tab('replies', 'Seller replies', attn && attn.reply_reports)}
        {tab('stuck', 'Stuck orders', attn && attn.stuck_orders)}
        {tab('users', 'Users', attn && attn.flagged_users)}
        {tab('listings', 'Listings')}
        {tab('reviews', 'Reviews')}
        {cardOn && tab('payments', 'Payments', pay && pay.flagged ? pay.flagged.length : (stats && stats.payments_flagged) || 0)}
        {tab('analytics', 'Analytics')}
        {tab('review', 'Listing review')}
        {tab('salestax', 'Sales tax')}
        {tab('health', 'Health')}
        {tab('inform', 'High-volume sellers')}
        {tab('dmca', 'Copyright')}
        {tab('tickets', 'Support')}
      </div>
      {view === 'analytics' && <Suspense fallback={<div style={{ color: '#8A7460', fontSize: 14, minHeight: 400 }}>Loading…</div>}><AnalyticsAdmin /></Suspense>}
      {view === 'review' && <ReviewQueue onChanged={() => loadAttention()} />}
      {view === 'salestax' && <SalesTaxAdmin />}
      {view === 'health' && <HealthAdmin />}
      {view === 'inform' && <InformAdmin />}
      {view === 'dmca' && <DmcaAdmin />}
      {view === 'payments' && cardOn && (
        <div>
          {!pay && <div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading…</div>}
          {pay && pay.error && <div style={{ color: '#b42318', fontSize: 14 }}>{pay.error}</div>}
          {pay && !pay.error && (
            <>
              <div style={{ fontSize: 13, color: '#555', marginBottom: 10 }}>{pay.unpaid_orders} unpaid card order(s) · {pay.awaiting_payout.count} payout(s) waiting on seller setup ({moneyish(pay.awaiting_payout.cents)})</div>
              {pay.flagged.length === 0 && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No flagged orders. Disputes and refunds made in Stripe show up here.</div>}
              {pay.flagged.map(f => (
                <div key={f.id} style={{ background: '#fff', border: '1px solid #f0c4be', borderRadius: 12, padding: 12, marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#b42318' }}>{({ dispute: 'Chargeback / dispute', refunded_in_stripe: 'Refunded in Stripe', partial_refund_in_stripe: 'Partial refund in Stripe', amount_mismatch: 'Amount mismatch' })[f.admin_flag] || f.admin_flag}</div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{moneyish(f.total)}</div>
                  </div>
                  <div style={{ fontSize: 12, color: '#555', margin: '4px 0' }}>{f.admin_flag_note}</div>
                  <div style={{ fontSize: 12, color: '#6b6b6b' }}>Order {f.id.slice(0, 8)} · {f.status} · payout {f.payout_status} · {f.buyer_name || 'Buyer'} → {f.seller_name || 'Seller'}</div>
                  <button type="button" onClick={async () => { await act('/api/admin/orders/' + f.id + '/clear-flag'); loadPayments() }} style={{ marginTop: 8, padding: '6px 12px', background: '#fff', border: '1px solid #ccc', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Clear flag (releases the payout hold)</button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {msg && <div style={{ fontSize: 13, color: '#1b6b45', marginBottom: 8 }}>{msg}</div>}
      {view === 'overview' && (
        <AdminOverview attention={attn} onGo={setView} extra={legacyStats} />
      )}
      {view === 'replies' && <ReplyQueue onChanged={() => loadAttention()} />}
      {view === 'claims' && <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Escalated claims</div>}
      {view === 'claims' && (claims && claims.length ? <ClaimList claims={claims} loaded onOpen={onOpenClaim} /> : <div style={{ color: '#6b6b6b', fontSize: 14, marginBottom: 12 }}>No escalated claims</div>)}
      {view === 'reports' && (
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Open reports</div>
          {(!reports || !reports.length) && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No open reports</div>}
          {(reports || []).map(r => (
            <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{r.subject_label || r.subject_type} · {r.reason || r.status}</div>
              <div style={{ fontSize: 12, color: '#666', margin: '4px 0 8px' }}>{r.details || r.body || ''}{r.reporter_name ? ' — ' + r.reporter_name : ''}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => act('/api/admin/reports/' + r.id, { status: 'reviewed' })} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 12 }}>Mark reviewed</button>
                <button type="button" onClick={() => act('/api/admin/reports/' + r.id, { status: 'dismissed' })} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Dismiss</button>
                {r.subject_type === 'listing' && r.subject_id ? <button type="button" onClick={() => act('/api/admin/listings/' + r.subject_id + '/hide', {})} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Hide listing</button> : null}
              </div>
            </div>
          ))}
        </div>
      )}
      {view === 'claims' && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Escalated returns</div>
          {!rets.length && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No escalated returns</div>}
          {rets.map(r => (
            <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{r.title || 'Return'} · {r.status}</div>
              <div style={{ fontSize: 12, color: '#666', margin: '4px 0 8px' }}>{r.buyer_name} → {r.seller_name} · {r.reason && r.reason.replace(/_/g, ' ')}{r.decline_reason ? ' · declined: ' + r.decline_reason : ''}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => { if (window.confirm('Refund this order to the buyer?')) act('/api/admin/returns/' + r.id + '/refund', { action: 'refund' }) }} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 12 }}>Resolve: refund</button>
                <button type="button" onClick={() => act('/api/admin/returns/' + r.id + '/dismiss', { action: 'dismiss' })} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Dismiss</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {view === 'stuck' && (
        <div className="admin-stuck">
          <div style={{ fontSize: 13, color: '#555', marginBottom: 10 }}>Paid orders unshipped for {(attn && attn.thresholds && attn.thresholds.unshipped_days) || 10}+ days (sellers who are away are left out), shipped orders not delivered after {(attn && attn.thresholds && attn.thresholds.undelivered_days) || 30}+ days, and orders with a payment flag.</div>
          {!attnDetail && <div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading…</div>}
          {attnDetail && (!attnDetail.stuck_list || !attnDetail.stuck_list.length) && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No stuck orders</div>}
          {attnDetail && (attnDetail.stuck_list || []).map(o => (
            <div key={o.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div style={{ fontWeight: 600, fontSize: 14 }}>{o.title}</div><div style={{ fontSize: 13, fontWeight: 600 }}>{moneyish(o.total)}</div></div>
              <div style={{ fontSize: 12, color: '#b42318', margin: '4px 0' }}>{o.why}</div>
              <div style={{ fontSize: 12, color: '#6b6b6b' }}>Order {o.id.slice(0, 8)} · {o.status} · {o.buyer_name || 'Buyer'} → {o.seller_name || 'Seller'}</div>
            </div>
          ))}
        </div>
      )}
      {view === 'users' && (
        <div>
          <form onSubmit={searchUsers} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qUser} onChange={e => setQUser(e.target.value)} placeholder="Search name, email or username" style={{ flex: 1, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10 }} />
            <button type="submit" style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontWeight: 600 }}>Search</button>
          </form>
          {!users.length && attnDetail && attnDetail.flagged_list && attnDetail.flagged_list.length > 0 && (
            <div className="admin-flagged-users" style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Flagged users ({attnDetail.flagged_list.length})</div>
              {attnDetail.flagged_list.map(u => (
                <div key={u.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div style={{ fontWeight: 600 }}>{u.name || u.username || u.email}</div>
                    <div style={{ fontSize: 12, color: '#666' }}>{u.email} · {u.open_flags} open flag{u.open_flags === 1 ? '' : 's'} · {u.open_reports} open report{u.open_reports === 1 ? '' : 's'}</div>
                  </div>
                  <button type="button" onClick={() => { setQUser(u.email || u.name || ''); apiFetch('/api/admin/users?id=' + encodeURIComponent(u.id), { headers: authHeaders() }).then(r => r.json()).then(d => setUsers(d.users || [])) }} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Review</button>
                </div>
              ))}
            </div>
          )}
          {users.map(u => (
            <div key={u.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{u.name || u.username || u.email} {u.is_demo ? '· demo' : ''}{u.is_admin ? ' · admin' : ''}</div>
              <div style={{ fontSize: 12, color: '#666' }}>{u.email} · id {u.id.slice(0, 8)}{u.suspended_at ? ' · SUSPENDED: ' + (u.suspend_reason || '') : ''}</div>
              <div className="admin-seller-limits" style={{ fontSize: 12, color: '#444', marginTop: 4 }}>
                {u.is_admin || u.is_demo ? 'Seller limits: not applied (admin or demo account)' : u.seller_limits_lifted ? 'Seller limits: lifted by an admin' : u.seller_is_new ? 'New seller (' + (u.completed_sales || 0) + ' of ' + NEW_SELLER_SALES + ' sales): ' + priceCapText() + ' price limit, ' + NEW_SELLER_HOLD_DAYS + '-day payout hold' : 'Seller limits: none (' + NEW_SELLER_SALES + ' or more completed sales)'}
              </div>
              <button type="button" onClick={() => loadTrust(u.id)} style={{ marginTop: 8, marginRight: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Trust signals</button>
              {!u.is_admin && !u.is_demo && <button type="button" className="admin-lift-limits" onClick={() => act('/api/admin/users/' + u.id + '/seller-limits', { lifted: !u.seller_limits_lifted })} style={{ marginTop: 8, marginRight: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>{u.seller_limits_lifted ? 'Put new-seller limits back' : 'Lift new-seller limits'}</button>}
              {!u.is_admin && !u.suspended_at && <button type="button" onClick={() => { const reason = window.prompt('Reason for suspension?'); if (!reason) return; act('/api/admin/users/' + u.id + '/suspend', { reason }) }} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Suspend</button>}
              {u.suspended_at && !u.is_admin && <button type="button" onClick={() => act('/api/admin/users/' + u.id + '/unsuspend', { action: 'unsuspend' })} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Unsuspend</button>}
            </div>
          ))}
        </div>
      )}
      {view === 'listings' && (
        <div>
          <form onSubmit={searchLots} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qLot} onChange={e => setQLot(e.target.value)} placeholder="Search title, brand or id" style={{ flex: 1, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10 }} />
            <button type="submit" style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontWeight: 600 }}>Search</button>
          </form>
          {listings.map(l => (
            <div key={l.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{l.title} · {l.status}</div>
              <div style={{ fontSize: 12, color: '#666' }}>{l.brand || '—'} · {l.seller_name || l.seller_email} · {l.id.slice(0, 8)}</div>
              {l.status !== 'hidden' && l.status !== 'deleted' && <button type="button" onClick={() => { if (window.confirm('Hide this listing from the shop?')) act('/api/admin/listings/' + l.id + '/hide', {}) }} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Hide listing</button>}
            </div>
          ))}
        </div>
      )}
      {view === 'reviews' && (
        <div>
          <form onSubmit={searchReviews} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qReview} onChange={e => setQReview(e.target.value)} placeholder="Search review text, names or id (blank shows recent)" style={{ flex: 1, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10 }} />
            <button type="submit" style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontWeight: 600 }}>Search</button>
          </form>
          {reviews.map(r => (
            <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{r.reviewer_name || 'Buyer'} → {r.seller_name || r.seller_username || 'Seller'} · {r.rating}★{r.hidden_at ? ' · hidden' : ''}</div>
              <div style={{ fontSize: 12, color: '#666', margin: '4px 0' }}>{r.lot_title || 'Item'}{r.body ? ' — ' + r.body : ''}</div>
              {r.hidden_at
                ? <button type="button" onClick={() => act('/api/reviews/' + r.id + '/unhide', {})} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Unhide</button>
                : <button type="button" onClick={() => { if (window.confirm('Hide this review from the public shop?')) act('/api/reviews/' + r.id + '/hide', {}) }} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Hide review</button>}
            </div>
          ))}
        </div>
      )}
      {view === 'reports' && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Moderation queue</div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            {[['open', 'Open'], ['all', 'All']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => { setFlagStatus(id); loadModeration(id) }} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #eee', background: flagStatus === id ? '#111' : '#fff', color: flagStatus === id ? '#fff' : '#333', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{label}</button>
            ))}
            <button type="button" onClick={() => { loadModeration(); loadAudit() }} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Refresh</button>
          </div>
          {flags.length === 0 && <div style={{ color: '#6b6b6b', fontSize: 14, marginBottom: 16 }}>No {flagStatus === 'open' ? 'open ' : ''}items in the queue.</div>}
          {flags.map(f => {
            const label = ({ payment_app: 'Off-platform payment', phone: 'Phone number', email: 'Email address', chat_app: 'Off-platform chat app', link: 'External link', prohibited_hard: 'Prohibited item', prohibited_soft: 'Possible prohibited item', repeat_offender: 'Repeated message flags', new_account: 'New-account anomaly', report: 'Member report' })[f.signal] || f.signal || f.kind
            const when = f.created_at ? new Date(f.created_at * 1000).toLocaleString() : ''
            const actFlag = async (action) => {
              let body = {}
              if (action === 'warn') {
                const note = window.prompt('Warning to send (in-app only, no email):', 'Please follow Lot-ly\'s community rules and keep payments and contact on the platform.')
                if (note == null) return
                body = { note }
              }
              if (action === 'suspend') {
                const reason = window.prompt('Reason for suspension?')
                if (!reason) return
                body = { reason }
              }
              setModBusy(f.id + action)
              await act('/api/admin/moderation/' + f.id + '/' + action, body)
              setModBusy('')
              loadModeration()
              loadAudit()
            }
            return (
              <div key={f.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{label} · {f.kind}</div>
                  <div style={{ fontSize: 12, color: '#6b6b6b' }}>{f.status} · {when}</div>
                </div>
                <div style={{ fontSize: 13, color: '#555', margin: '4px 0' }}>{f.user_name || f.user_email || (f.user_id ? f.user_id.slice(0, 8) : 'Unknown user')}{f.note ? ' · ' + f.note : ''}</div>
                {f.message && <div style={{ fontSize: 13, background: '#faf6ea', border: '1px solid #ead9a8', borderRadius: 8, padding: '8px 10px', margin: '8px 0', whiteSpace: 'pre-wrap' }}>{f.message.body}</div>}
                {f.listing && <div style={{ fontSize: 13, margin: '6px 0' }}>Listing: {f.listing.title} · {f.listing.status} · {f.listing.id.slice(0, 8)}</div>}
                {f.report && <div style={{ fontSize: 13, margin: '6px 0' }}>Report: {f.report.reason}{f.report.note ? ' — ' + f.report.note : ''}</div>}
                {f.trust && f.trust.user && <div style={{ fontSize: 12, color: '#666' }}>Trust: {f.trust.user.age_days}d old · {f.trust.user.email_verified ? 'email verified' : 'email unverified'} · {f.trust.completed_sales} sales · {f.trust.flags.open} open flags</div>}
                {f.status === 'open' && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <button type="button" disabled={!!modBusy} onClick={() => actFlag('approve')} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Approve</button>
                    <button type="button" disabled={!!modBusy} onClick={() => actFlag('hide')} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Hide listing</button>
                    <button type="button" disabled={!!modBusy} onClick={() => actFlag('warn')} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Warn user</button>
                    <button type="button" disabled={!!modBusy} onClick={() => actFlag('suspend')} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Suspend</button>
                    <button type="button" disabled={!!modBusy} onClick={() => actFlag('dismiss')} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Dismiss</button>
                    {f.user_id && <button type="button" disabled={!!modBusy} onClick={() => loadTrust(f.user_id)} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>Trust signals</button>}
                  </div>
                )}
              </div>
            )
          })}
          <div style={{ fontSize: 14, fontWeight: 700, margin: '18px 0 8px' }}>Audit log</div>
          {audit.length === 0 && <div style={{ color: '#6b6b6b', fontSize: 13 }}>No moderation actions yet.</div>}
          {audit.slice(0, 40).map(a => (
            <div key={a.id} style={{ fontSize: 12, color: '#555', padding: '6px 0', borderBottom: '1px solid #f2f2f2' }}>
              <strong>{a.action}</strong> by {a.admin_name || (a.admin_id && a.admin_id.slice(0, 8))} · {a.created_at ? new Date(a.created_at * 1000).toLocaleString() : ''}{a.note ? ' — ' + a.note : ''}
            </div>
          ))}
        </div>
      )}
      {trust && trust.user && (
        <div style={{ background: '#fff', border: '1px solid #ead9a8', borderRadius: 12, padding: 14, marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>Trust signals · {trust.user.name || trust.user.username || trust.user.email}</div>
            <button type="button" onClick={() => setTrust(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b6b6b', fontSize: 18 }}>×</button>
          </div>
          <div style={{ fontSize: 13, color: '#555', marginTop: 8, display: 'grid', gap: 4 }}>
            <div>Account age: {trust.user.age_days} day{trust.user.age_days === 1 ? '' : 's'} (joined {trust.user.created_at ? new Date(trust.user.created_at * 1000).toLocaleDateString() : '—'})</div>
            <div>Email: {trust.user.email} · {trust.user.email_verified ? 'verified' : 'not verified'}</div>
            <div>Completed sales: {trust.completed_sales} · Active listings: {trust.active_listings}</div>
            <div>Reviews: {trust.reviews.count ? ((trust.reviews.average != null ? Number(trust.reviews.average).toFixed(1) : '—') + ' average, ' + trust.reviews.count) : 'none yet'}</div>
            <div>Reports against user: {trust.reports.against_user} · against listings: {trust.reports.against_listings} · filed: {trust.reports.filed}</div>
            <div>Flags: {trust.flags.open} open / {trust.flags.total} total ({trust.flags.messages} messages, {trust.flags.listings} listings)</div>
            {trust.limited ? <div>New-account caps are currently on.</div> : <div>New-account caps are off.</div>}
            {trust.user.suspended_at ? <div style={{ color: '#b42318' }}>Suspended: {trust.user.suspend_reason || '—'}</div> : null}
          </div>
        </div>
      )}
      {view === 'tickets' && <AdminTickets />}
    </div>
  )
}

export const RETURN_REASON_OPTS = [
  ['changed_mind', 'Changed my mind'],
  ['doesnt_fit', "Doesn't fit"],
  ['not_as_described', 'Not as described'],
  ['damaged', 'Damaged'],
  ['other', 'Other'],
]

export function ReturnPanel({ order, isSeller, onReload }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('changed_mind')
  const [note, setNote] = useState('')
  const [tracking, setTracking] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  if (!order) return null
  const retId = order.return_id
  const st = order.return_status
  const call = async (path, body) => {
    setBusy(true); setMsg('')
    const res = await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setMsg(d.error); return }
    setOpen(false)
    onReload && onReload()
  }
  const box = { marginTop: 10, padding: 10, background: '#f7f5f1', borderRadius: 10, fontSize: 12, color: '#333' }
  const btn = { padding: '8px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
  if (!retId && !order.can_return) {
    if (!isSeller && order.return_policy && order.return_policy !== 'none' && (order.status === 'delivered' || order.status === 'picked_up' || order.status === 'confirmed') && order.return_deadline && order.return_deadline < Date.now()/1000)
      return <div style={{ ...box, color: '#6b6b6b' }}>The {order.return_window_days}-day return window has closed.</div>
    return null
  }
  if (!retId && order.can_return && !isSeller) {
    return (
      <div style={box}>
        {!open ? <button type="button" onClick={() => setOpen(true)} style={btn}>Request a return</button> : (
          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Request a return ({returnPolicyLabel(order.return_policy)})</div>
            <select value={reason} onChange={e => setReason(e.target.value)} style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid #ddd', marginBottom: 6 }}>
              {RETURN_REASON_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {msg && <div style={{ color: '#c00', marginBottom: 6 }}>{msg}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" disabled={busy} onClick={() => call('/api/returns', { order_id: order.id, reason })} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>{busy ? 'Sending…' : 'Submit request'}</button>
              <button type="button" onClick={() => setOpen(false)} style={btn}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    )
  }
  if (!retId) return null
  const label = { requested: 'Return requested', accepted: 'Return accepted — ship it back', declined: 'Return declined', shipped: 'Return in transit', received: 'Return received', refunded: 'Refunded', escalated: 'Escalated to a claim' }[st] || st
  return (
    <div style={box}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{label}</div>
      {order.return_reason ? <div style={{ color: '#666', marginBottom: 6 }}>Reason: {(RETURN_REASON_OPTS.find(x => x[0] === order.return_reason) || [0, order.return_reason])[1]}</div> : null}
      {order.return_decline_reason ? <div style={{ color: '#666', marginBottom: 6 }}>Seller: {order.return_decline_reason}</div> : null}
      {order.return_tracking_number ? <div style={{ marginBottom: 6 }}>Return tracking: {order.return_carrier || ''} {order.return_tracking_number}{order.return_tracking_url ? <> · <a href={order.return_tracking_url} target="_blank" rel="noopener noreferrer" style={{ color: '#1557c0' }}>Track</a></> : null}</div> : null}
      {msg && <div style={{ color: '#c00', marginBottom: 6 }}>{msg}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {isSeller && st === 'requested' && (
          <>
            <button type="button" disabled={busy} onClick={() => call('/api/returns/' + order.return_id + '/action', { action: 'accept' })} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>Accept return</button>
            <button type="button" disabled={busy} onClick={() => { const why = window.prompt('Optional note for the buyer:'); if (why === null) return; call('/api/returns/' + order.return_id + '/action', { action: 'decline', reason: why }) }} style={btn}>Decline</button>
          </>
        )}
        {!isSeller && st === 'accepted' && (
          <>
            <input placeholder="Return tracking number" value={tracking} onChange={e => setTracking(e.target.value)} style={{ flex: 1, minWidth: 140, padding: 8, borderRadius: 8, border: '1px solid #ddd' }} />
            <button type="button" disabled={busy} onClick={() => call('/api/returns/' + order.return_id + '/action', { action: 'ship', tracking_number: tracking, carrier: detectCarrier(tracking) })} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>Add tracking</button>
          </>
        )}
        {isSeller && (st === 'shipped' || st === 'accepted') && (
          <button type="button" disabled={busy} onClick={() => { if (!window.confirm('Confirm you received the returned item? This refunds the buyer.')) return; call('/api/returns/' + order.return_id + '/action', { action: 'receive' }) }} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>Confirm return received</button>
        )}
        {!isSeller && st === 'declined' && (
          <button type="button" disabled={busy} onClick={() => call('/api/returns/' + order.return_id + '/action', { action: 'escalate' })} style={btn}>Escalate to a claim</button>
        )}
      </div>
    </div>
  )
}

// Feature 37: cancel an unshipped order (buyer: instantly in the grace period or when the seller is late, otherwise a request; seller: any time).
function CancelPanel({ order, onAction }) {
  const cs = order.cancel
  const isSeller = order.role === 'seller'
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (order.status !== 'pending' || !cs) return null
  const btn = { padding: '7px 12px', background: '#fff', border: '1px solid #ddd', borderRadius: 8, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }
  const field = { width: '100%', padding: 8, borderRadius: 8, border: '1px solid #d9d2c3', fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 6 }
  const run = async (action, body) => {
    setBusy(true); setErr('')
    await onAction(order.id, action, body)
    setBusy(false); setOpen(false)
  }
  const mode = isSeller ? 'cancel' : cs.can_cancel ? 'cancel' : 'cancel-request'
  const submit = () => {
    if (!reason) { setErr('Pick a reason first.'); return }
    run(mode, { reason, note: note.trim() })
  }
  const buyerRequested = isSeller && order.cancel_requested_at && !order.cancel_request_declined_at
  return (
    <div style={{ marginTop: 8 }}>
      {buyerRequested && (
        <div role="status" style={{ padding: '10px 12px', background: '#fff8e6', border: '1px solid #f0d58a', borderRadius: 10, fontSize: 13, marginBottom: 8 }}>
          <div style={{ fontWeight: 700 }}>The buyer asked to cancel this order</div>
          <div style={{ color: '#5C4A3A', marginTop: 2 }}>Reason: {cancelReasonLabel(order.cancel_request_reason)}{order.cancel_request_note ? ` — “${order.cancel_request_note}”` : ''}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={busy} onClick={() => run('cancel', { reason: 'buyer_requested' })} style={{ ...btn, background: '#1b6b45', color: '#fff', border: '1px solid #1b6b45', fontWeight: 600 }}>Approve and refund {money(order.total)}</button>
            <button type="button" disabled={busy} onClick={() => run('cancel-decline', {})} style={btn}>Decline</button>
          </div>
        </div>
      )}
      {!isSeller && cs.requested && <div role="status" style={{ fontSize: 12, color: '#7a3b16', background: '#f8efe4', border: '1px solid #e6d4be', borderRadius: 8, padding: '8px 10px' }}>You asked the seller to cancel ({cancelReasonLabel(order.cancel_request_reason)}). We'll let you know what they decide. If it never ships, the order cancels itself.</div>}
      {!isSeller && cs.declined && <div role="status" style={{ fontSize: 12, color: '#7a3b16', background: '#f8efe4', border: '1px solid #e6d4be', borderRadius: 8, padding: '8px 10px' }}>The seller declined your cancellation request and plans to ship. You can message them from the item page.</div>}
      {(cs.can_cancel || cs.can_request) && !open && (
        <div>
          <button type="button" onClick={() => { setOpen(true); setReason('') }} style={btn}>{mode === 'cancel' ? 'Cancel order' : 'Request cancellation'}</button>
          {!isSeller && cs.can_cancel && cs.grace_ends_at && <span style={{ fontSize: 11, color: '#6b6b6b', marginLeft: 8 }}>Free to cancel until {fmtDate(cs.grace_ends_at)}</span>}
          {!isSeller && cs.can_cancel && !cs.grace_ends_at && cs.late && <span style={{ fontSize: 11, color: '#6b6b6b', marginLeft: 8 }}>The seller is late, so you can cancel now</span>}
        </div>
      )}
      {open && (
        <div style={{ padding: 12, background: '#faf8f3', border: '1px solid #efe6d0', borderRadius: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{mode === 'cancel' ? (isSeller ? `Cancel this order and refund ${buyerLabel(order)}?` : 'Cancel this order?') : 'Ask the seller to cancel?'}</div>
          <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 2 }}>
            {mode === 'cancel'
              ? (isSeller ? `${money(order.total)} goes back to the buyer and the item can be relisted. Cancelling because you can't ship counts against your seller record.` : `${money(order.total)} goes back to your ${order.payment_method === 'stripe' ? 'card' : 'balance'}.`)
              : 'The seller has already started preparing it, so they need to agree. You are only refunded if they approve or never ship.'}
          </div>
          <label style={{ display: 'block', fontSize: 12, marginTop: 8 }}>Reason
            <select value={reason} onChange={e => setReason(e.target.value)} style={field}>
              <option value="">Select a reason</option>
              {cs.reasons.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
          <label style={{ display: 'block', fontSize: 12, marginTop: 8 }}>Note (optional)
            <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={300} rows={2} style={field} />
          </label>
          {err && <div role="alert" style={{ color: '#b42318', fontSize: 12, marginTop: 6 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button type="button" disabled={busy} onClick={submit} style={{ ...btn, background: '#b42318', color: '#fff', border: '1px solid #b42318', fontWeight: 600 }}>{mode === 'cancel' ? 'Confirm cancellation' : 'Send request'}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} style={btn}>Keep order</button>
          </div>
        </div>
      )}
    </div>
  )
}
const buyerLabel = (o) => (o.buyer_name || 'the buyer')

export function OrderCard({ order, onAction, onClaim, onViewClaim, onReview, onCheckout, onReload, detail, onDetails }) {
  const [carrier, setCarrier] = useState('USPS')
  const [tracking, setTracking] = useState('')
  const [busy, setBusy] = useState(false)
  const [stars, setStars] = useState(0)
  const [subs, setSubs] = useState({})
  const [reviewText, setReviewText] = useState('')
  const [reviewPhoto, setReviewPhoto] = useState(null)
  const [reviewPhotoBusy, setReviewPhotoBusy] = useState(false)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [localReview, setLocalReview] = useState(null)
  const [payBusy, setPayBusy] = useState(false)
  const [payError, setPayError] = useState('')
  const payNow = async () => {
    setPayBusy(true); setPayError('')
    try {
      const d = await apiJson('/api/orders/' + order.id + '/pay', { method: 'POST', json: true, body: '{}' })
      if (d.url) { window.location.assign(d.url); return }
      setPayError(d.error || 'Could not start the payment.')
    } catch { setPayError('Could not start the payment.') }
    setPayBusy(false)
  }
  const isSeller = order.role === 'seller'
  const refunded = order.status === 'refunded'
  const pickup = order.shipping_type === 'pickup'
  const baseSteps = pickup
    ? [{ key: 'pending', label: 'Order placed', at: 'created_at' }, { key: 'picked_up', label: 'Picked up', at: 'picked_up_at' }, { key: 'confirmed', label: 'Pickup confirmed', at: 'confirmed_at' }]
    : ORDER_STEPS
  const cancelled = refunded && !!order.cancelled_at
  const current = cancelled ? 1 : refunded ? (pickup ? 1 : 2) : baseSteps.findIndex(s => s.key === order.status)
  const steps = cancelled ? [baseSteps[0], { key: 'refunded', label: 'Cancelled', at: 'refunded_at' }] : refunded ? [...baseSteps.slice(0, pickup ? 2 : 3), { key: 'refunded', label: 'Refunded', at: 'refunded_at' }] : baseSteps
  const guessedCarrier = detectCarrier(tracking) || carrier
  const trackHref = order.tracking_url || trackingUrl(order.carrier, order.tracking_number)
  const other = isSeller ? order.buyer_name || 'Buyer' : order.seller_name || 'Seller'
  const act = async (action, body) => {
    setBusy(true)
    await onAction(order.id, action, body)
    setBusy(false)
  }
  const btn = { padding: '10px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer' }
  const input = { flex: 1, minWidth: 0, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 13 }
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, border: '1px solid #eee' }}>
      {!detail && <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{order.title}{order.line_label ? <div className="order-line" style={{ fontSize: 12, fontWeight: 500, color: '#5C4A3A', marginTop: 2 }}>{order.line_label}</div> : null}</div>
        <div style={{ fontSize: 14, fontWeight: 600, color: isSeller ? '#2a7' : '#111' }}>${((isSeller ? order.amount : order.total) / 100).toFixed(2)}</div>
      </div>
      <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 12 }}>
        {isSeller ? 'Sold to' : 'Bought from'} {other} · Order #{order.id.slice(0, 8)}{order.source === 'offer' ? ' · accepted offer' : order.source === 'auction' ? ' · auction won' : order.source === 'auction_bin' ? ' · Buy It Now' : ''}{order.item_count > 1 ? ` · bundle of ${order.item_count}` : ''}
      </div>
      {!isSeller && onDetails ? <div style={{ marginBottom: 10 }}><button type="button" className="od-open" onClick={() => onDetails(order)}>Order details ›</button></div> : null}
      {(order.items || []).length > 1 && (
        <div style={{ marginBottom: 12, padding: '8px 10px', background: '#f8f8f8', borderRadius: 8, fontSize: 12, color: '#333' }}>
          {order.items.map(it => (
            <div key={it.lot_id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0' }}>
              <img src={lotThumb(it.image_keys)} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}{it.variant_label ? ' · ' + it.variant_label : ''}{it.quantity > 1 ? ' × ' + it.quantity : ''}</span>
              <span>{money(it.price)}</span>
            </div>
          ))}
          {order.discount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1b6b45', borderTop: '1px solid #eee', marginTop: 4, paddingTop: 4 }}><span>Bundle discount ({order.discount_percent}%)</span><span>−{money(order.discount)}</span></div>
          )}
          {!isSeller && (
            <div style={{ borderTop: '1px solid #eee', marginTop: 4, paddingTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Items after discount</span><span>{money(order.amount)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee</span><span>{money(order.fee)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Combined shipping</span><span>{order.shipping ? money(order.shipping) : 'Free'}</span></div>
              {(Number(order.tax) > 0 || order.tax_mode === 'collected') ? <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Sales tax</span><span>{money(order.tax)}</span></div> : null}
            </div>
          )}
        </div>
      )}
      <div style={{ marginBottom: 12 }}>
        {steps.map((step, i) => {
          const done = i <= current || (refunded && i === 3) || (step.key === 'delivered' && !!order.delivered_at)
          return (
            <div key={step.key} style={{ display: 'flex', gap: 10, alignItems: 'stretch' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 16 }}>
                <div style={{ width: 12, height: 12, borderRadius: '50%', marginTop: 3, background: done ? '#2a7' : '#fff', border: '2px solid ' + (done ? '#2a7' : '#ccc'), boxSizing: 'border-box' }} />
                {i < steps.length - 1 && <div style={{ flex: 1, width: 2, background: i < current ? '#2a7' : '#e5e5e5', minHeight: 14 }} />}
              </div>
              <div style={{ paddingBottom: 8, fontSize: 13, color: done ? '#111' : '#aaa', fontWeight: i === current || (refunded && i === 3) ? 600 : 400 }}>
                {step.label}
                {done && order[step.at] ? <span style={{ color: '#6b6b6b', fontWeight: 400 }}> · {fmtDate(order[step.at])}</span> : null}
                {step.key === 'shipped' && done && (order.carrier || order.tracking_number) && (
                  <div style={{ fontSize: 12, color: '#666', fontWeight: 400 }}>
                    {[order.carrier, order.tracking_number && ('Tracking ' + order.tracking_number)].filter(Boolean).join(' · ')}
                    {trackHref && order.tracking_number ? <div><a href={trackHref} target="_blank" rel="noopener noreferrer" style={{ color: '#1557c0' }}>Track package</a></div> : null}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
      </>}
      {order.usps_flagged_at ? (
        <div style={{ marginBottom: 10, padding: 10, background: '#fdecea', border: '1px solid #f3c0b8', borderRadius: 10, fontSize: 13, color: '#7a1f16' }}>
          {order.usps_flag_reason === 'return_to_sender' ? 'USPS is returning this package to the sender.' : 'USPS reported an exception on this shipment.'} Open the tracking timeline below for details.
        </div>
      ) : null}
      {order.shipment_events && order.shipment_events.length > 0 && (
        <div style={{ marginBottom: 12, padding: '10px 0 0' }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: '#333' }}>Tracking history</div>
          {order.shipment_events.map((ev, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'stretch' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 12 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', marginTop: 4, background: i === order.shipment_events.length - 1 ? '#2a7' : '#ccc' }} />
                {i < order.shipment_events.length - 1 && <div style={{ flex: 1, width: 2, background: '#eee', minHeight: 12 }} />}
              </div>
              <div style={{ paddingBottom: 8, fontSize: 12, color: '#333' }}>
                <div style={{ fontWeight: 600 }}>{ev.event_type || ev.status || 'Update'}</div>
                <div style={{ color: '#6b6b6b' }}>{[ev.event_at ? fmtDate(ev.event_at) : null, [ev.city, ev.state, ev.zip].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {order.status === 'awaiting_checkout' && !isSeller && !detail && (
        <div style={{ marginBottom: 10, padding: 12, background: '#faf8f3', border: '1px solid #efe6d0', borderRadius: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Complete checkout</div>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>Add a shipping address so the seller can ship. You'll see the item, Buyer Protection fee, and shipping total first.</div>
          {order.pay_by ? <div className="pay-by" style={{ fontSize: 12, color: '#7a3b16', marginBottom: 8 }}>Please check out by <b>{fmtWhen(order.pay_by)}</b>. Orders that aren't paid in time are cancelled and count as an unpaid-item strike.</div> : null}
          <button type="button" onClick={() => onCheckout && onCheckout({ orderId: order.id })} style={btn}>Check out</button>
        </div>
      )}
      {order.status === 'awaiting_payment' && !isSeller && !detail && (
        <div style={{ marginBottom: 10, padding: 12, background: '#faf8f3', border: '1px solid #efe6d0', borderRadius: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Payment needed · {money(order.total)}</div>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>Pay by card on Stripe's secure page. The item is held for you for a short time; if it isn't paid it goes back on sale.</div>
          {(payError || order.payment_error) ? <div style={{ fontSize: 12, color: '#b42318', marginBottom: 8 }}>{payError || order.payment_error}</div> : null}
          <button type="button" disabled={payBusy} onClick={payNow} style={btn}>{payBusy ? 'Opening…' : 'Pay now'}</button>
        </div>
      )}
      {order.status === 'awaiting_payment' && isSeller && (
        <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 8 }}>Waiting for the buyer to pay by card. You can ship once the payment goes through.</div>
      )}
      {isSeller && order.payment_method === 'stripe' && order.status === 'confirmed' && order.payout_status === 'transfer_due' && (
        <div style={{ fontSize: 12, color: '#7a3b16', background: '#f8efe4', border: '1px solid #e6d4be', borderRadius: 8, padding: '8px 10px', marginBottom: 8 }}>Your payout of {money((order.amount || 0) + (order.shipping || 0))} is waiting for you to finish payout setup. <a href="/account/wallet" style={{ color: '#111', fontWeight: 600 }}>Open Wallet</a></div>
      )}
      {order.status === 'awaiting_checkout' && isSeller && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12, color: '#6b6b6b' }}>Waiting for the buyer to complete checkout and add a shipping address.{order.pay_by ? <> They have until <b>{fmtWhen(order.pay_by)}</b>, then the order cancels itself.</> : null}</div>
          {order.can_cancel_unpaid ? (
            <button type="button" className="cancel-unpaid" disabled={busy} onClick={async () => { if (!window.confirm('Cancel this unpaid order? The buyer gets an unpaid-item strike and the item can be relisted.')) return; setBusy(true); await onAction(order.id, 'cancel-unpaid'); setBusy(false) }} style={{ ...btn, marginTop: 6, background: '#fff', color: '#2A1C12', border: '1px solid #D7C0A6' }}>Cancel unpaid order</button>
          ) : order.can_cancel_unpaid_at ? <div style={{ fontSize: 11, color: '#6b5d50', marginTop: 4 }}>If it stays unpaid you can cancel it from {fmtWhen(order.can_cancel_unpaid_at)}.</div> : null}
        </div>
      )}
      {isSeller && order.ship_line1 && (
        <div style={{ marginBottom: 10, padding: 10, background: '#f8f8f8', borderRadius: 8, fontSize: 12, color: '#333', whiteSpace: 'pre-line' }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Ship to</div>
          {formatShipAddr(order)}
        </div>
      )}
      {isSeller && order.status === 'pending' && !pickup && (
        <div>
          {order.handling_paused ? <div className="handling-paused" style={{ fontSize: 12, color: '#5C4A3A', background: '#F6EFE4', borderRadius: 8, padding: '6px 10px', marginBottom: 6 }}>Handling time is paused while you're away, so this order won't count as late. Ship it whenever you're ready; the clock restarts when you're back.</div> : null}
          {order.ship_by && !order.handling_paused ? <div style={{ fontSize: 12, color: (order.ship_by < Date.now()/1000 && !order.shipped_at) ? '#a11' : '#666', marginBottom: 6 }}>Ship by {fmtDate(order.ship_by)}{order.handling_days ? ` · ${order.handling_days}-day handling` : ''}</div> : null}
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <select aria-label="Carrier" value={carrier} onChange={e => setCarrier(e.target.value)} style={input}>
              <option value="USPS">USPS (recommended)</option>
              <option value="UPS">UPS</option>
              <option value="FedEx">FedEx</option>
              <option value="DHL">DHL</option>
              <option value="">Other</option>
            </select>
            <input placeholder="Tracking number" value={tracking} onChange={e => setTracking(e.target.value)} style={input} />
          </div>
          {detectCarrier(tracking) && detectCarrier(tracking) !== carrier ? <div style={{ fontSize: 12, color: '#1b6b45', marginBottom: 8 }}>Detected {detectCarrier(tracking)}</div> : null}
          {order.ship_labels_enabled ? <ShipLabelPanel order={order} onReload={onReload} /> : <LabelPreviewButton order={order} />}
          {order.usps_labels_enabled && !order.ship_labels_enabled ? <button type="button" disabled={busy} onClick={() => act('label')} style={{ ...btn, background: '#fff', color: '#111', border: '1px solid #111', marginBottom: 8 }}>Print label</button> : null}
          <button disabled={busy} onClick={() => act('ship', { carrier: carrier || detectCarrier(tracking) || undefined, tracking_number: tracking })} style={btn}>Mark as shipped</button>
        </div>
      )}
      {isSeller && order.status === 'pending' && pickup && (
        <button disabled={busy} onClick={() => act('pickup')} style={btn}>Mark as picked up</button>
      )}
      {order.status === 'shipped' && !(detail && !isSeller) && (
        <button disabled={busy} onClick={() => act('deliver')} style={btn}>Mark as delivered</button>
      )}
      {!isSeller && !detail && (order.status === 'delivered' || order.status === 'picked_up') && !order.claim_active && (
        <AcceptItem compact order={order} busy={busy} onAccept={() => act('confirm')} onProblem={() => (order.can_claim && onClaim ? onClaim(order) : onDetails && onDetails(order))} />
      )}
      {!isSeller && !detail && order.status === 'pending' && <div style={{ fontSize: 12, color: '#6b6b6b' }}>{pickup ? 'Waiting for pickup. The seller will mark it when you collect the item.' : (order.handling_paused ? 'Waiting for the seller to ship. They are away right now, so the shipping clock is paused until they are back.' : 'Waiting for the seller to ship.')}</div>}
      {isSeller && (order.status === 'delivered' || order.status === 'picked_up') && <div className="seller-payout-line" style={{ fontSize: 12, color: '#6b6b6b' }}>{sellerPayoutLine(order) || ('Waiting for the buyer to confirm ' + (pickup ? 'pickup' : 'receipt') + '.')}</div>}
      {order.status === 'confirmed' && !detail && <div style={{ fontSize: 12, color: '#2a7', fontWeight: 600 }}>Order complete</div>}
      {order.status === 'confirmed' && (() => {
        const mine = localReview || order.my_review
        const who = isSeller ? (order.buyer_name || 'the buyer') : (order.seller_name || 'the seller')
        if (mine) return <div style={{ marginTop: 10, fontSize: 13, color: '#444' }}>You rated {who} <StarRating value={mine.rating} size={14} /><SubRatingLine review={mine} />{mine.body ? <div style={{ color: '#666', marginTop: 4 }}>“{mine.body}”</div> : null}<ReplyLine review={mine} /></div>
        if (order.can_review) return (
          <div style={{ marginTop: 12, padding: 12, background: '#faf8f3', border: '1px solid #efe6d0', borderRadius: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Leave a review of {who}</div>
            <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 8 }}>You have until {fmtDate(order.review_deadline)}. Reviews can't be edited later.</div>
            <StarRating value={stars} onChange={setStars} size={22} />
            {!isSeller ? <SubRatingInputs value={subs} onChange={setSubs} disabled={reviewBusy} /> : null}
            <textarea value={reviewText} onChange={e => setReviewText(e.target.value)} maxLength={2000} rows={2} placeholder="How did it go? (optional)" style={{ width: '100%', marginTop: 8, padding: 10, border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }} />
            <div style={{ marginTop: 8, fontSize: 12 }}>
              <label style={{ display: 'inline-block', padding: '6px 10px', border: '1px solid #ddd', borderRadius: 8, cursor: 'pointer', background: '#fff' }}>
                {reviewPhotoBusy ? 'Uploading…' : reviewPhoto ? 'Change photo' : 'Add a photo (optional)'}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden disabled={reviewPhotoBusy || reviewBusy} onChange={async (e) => {
                  const file = e.target.files && e.target.files[0]
                  e.target.value = ''
                  if (!file) return
                  setReviewPhotoBusy(true); setReviewError('')
                  try {
                    const form = new FormData(); form.append('file', file)
                    const up = await (await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: form })).json()
                    if (up.error || !up.key) setReviewError(up.error || 'Could not upload that photo')
                    else setReviewPhoto(up.key)
                  } catch { setReviewError('Could not upload that photo') }
                  setReviewPhotoBusy(false)
                }} />
              </label>
              {reviewPhoto ? <span style={{ marginLeft: 8, color: '#1b6b45' }}>Photo attached <button type="button" onClick={() => setReviewPhoto(null)} style={{ background: 'none', border: 'none', color: '#6b6b6b', cursor: 'pointer' }}>Remove</button></span> : null}
            </div>
            {reviewError && <div style={{ color: '#c00', fontSize: 12, marginTop: 4 }}>{reviewError}</div>}
            <button disabled={reviewBusy || reviewPhotoBusy} onClick={async () => {
              if (!stars) { setReviewError('Choose a star rating'); return }
              setReviewBusy(true); setReviewError('')
              const d = await onReview(order.id, stars, reviewText, reviewPhoto, isSeller ? undefined : subs)
              setReviewBusy(false)
              if (d && d.error) setReviewError(d.error)
              else if (d && d.review) setLocalReview(d.review)
            }} style={{ ...btn, marginTop: 8 }}>Submit review</button>
          </div>
        )
        return null
      })()}
      {order.their_review && <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>{isSeller ? (order.buyer_name || 'Buyer') : (order.seller_name || 'Seller')} rated you <StarRating value={order.their_review.rating} size={13} />{order.their_review.body ? ` — “${order.their_review.body}”` : ''}<ReplyLine review={order.their_review} /></div>}
      {order.claim_id && (
        <div onClick={() => onViewClaim && onViewClaim(order.claim_id)} style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', background: order.claim_active ? '#fff8e6' : '#f5f5f5', border: '1px solid ' + (order.claim_active ? '#f0d58a' : '#e5e5e5') }}>
          🛡 Claim: <b>{CLAIM_STATUS_LABEL[order.claim_status] || order.claim_status}</b>{order.claim_active ? ' · payout on hold' : ''} · View →
        </div>
      )}
      <CancelPanel order={order} onAction={onAction} />
      {cancelled && <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 6 }}>{cancelledSummary(order, order.role)}{order.cancel_note ? ` “${order.cancel_note}”` : ''}{isSeller && order.cancel_by !== 'seller' && order.cancel_reason !== 'nonpayment' ? ' You can relist the item from My listings.' : ''}</div>}
      {refunded && <div style={{ fontSize: 12, color: '#c00', fontWeight: 600, marginTop: 6 }}>{isSeller ? 'Order refunded to the buyer' : `Refunded ${money(order.total)} ${order.payment_method === 'stripe' ? 'to your card' : 'to your balance'}`}</div>}
      <ReturnPanel order={order} isSeller={isSeller} onReload={onReload} />
      {!isSeller && order.can_claim && onClaim && (
        <div style={{ marginTop: 8 }}>
          <button type="button" onClick={() => onClaim(order)} style={{ padding: '10px 16px', minHeight: 44, background: '#fff', border: '1px solid #D7C0A6', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Open a claim{order.claim_deadline ? ` (until ${fmtDate(order.claim_deadline)})` : ''}</button>
          <div style={{ fontSize: 12, color: '#666', marginTop: 6 }}>Questions about the window or photos? <a href={CLAIM_HELP} style={{ color: '#1b6b45' }}>Opening a claim</a></div>
        </div>
      )}
    </div>
  )
}


export function emptyAddr() {
  return { name: '', line1: '', line2: '', city: '', state: '', zip: '', country: 'US', label: '' }
}

// Feature 44: the same rules the API enforces (shared/address.js), so people see what is wrong before they submit.
export function addressIssues(v) {
  const e = {}
  const us = isUsCountry(v.country)
  if (!String(v.name || '').trim()) e.name = 'Enter the full name'
  if (!String(v.line1 || '').trim()) e.line1 = 'Enter the street address'
  if (!String(v.city || '').trim()) e.city = 'Enter the city'
  if (!String(v.state || '').trim()) e.state = 'Choose a state'
  else if (us && !normalizeUsState(v.state)) e.state = 'Use a US state, like OR or Oregon'
  if (!String(v.zip || '').trim()) e.zip = 'Enter the ZIP code'
  else if (us && !normalizeZip(v.zip)) e.zip = 'Use 5 digits, or ZIP+4 like 97201-1234'
  // Feature 46: a ZIP that belongs to another state is nearly always a typo; the person can confirm it's right.
  if (us && !e.state && !e.zip && v.state && v.zip && !v.confirm_zip_state) {
    const fit = checkZipState(v.zip, normalizeUsState(v.state))
    if (!fit.ok) e.zip_state = fit.message
  }
  return e
}

export function AddressFields({ value, onChange, showErrors, showLabel, idPrefix = 'addr' }) {
  const [seen, setSeen] = useState({})
  const set = (k, v) => onChange({ ...value, [k]: v, ...((k === 'state' || k === 'zip') ? { confirm_zip_state: false } : {}) })
  const issues = addressIssues(value)
  const err = (k) => (showErrors || seen[k]) && issues[k] ? issues[k] : ''
  const blur = (k) => setSeen(x => ({ ...x, [k]: true }))
  const input = (k) => ({ padding: '12px', border: '1px solid ' + (err(k) ? '#A33B24' : '#e5e5e5'), borderRadius: 10, fontSize: 16, outline: 'none', width: '100%', boxSizing: 'border-box', minHeight: 44 })
  const aria = (k) => ({ 'aria-invalid': err(k) ? 'true' : undefined, 'aria-describedby': err(k) ? idPrefix + '-' + k + '-err' : undefined })
  const msg = (k) => err(k) ? <div id={idPrefix + '-' + k + '-err'} role="alert" className="addr-error" style={{ color: '#A33B24', fontSize: 12, marginTop: 3 }}>{err(k)}</div> : null
  const us = isUsCountry(value.country)
  const lab = (k, text) => <label htmlFor={idPrefix + '-' + k} className="addr-label" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#5a4a3c', margin: '0 0 3px 2px' }}>{text}</label>
  return (
    <div className="address-fields" style={{ display: 'grid', gap: 8 }}>
      {showLabel && <div>{lab('label', 'Name this address (optional)')}<input id={idPrefix + '-label'} placeholder="Label, like Home or Work (optional)" aria-label="Address label" autoComplete="off" maxLength={30} value={value.label || ''} onChange={e => set('label', e.target.value)} style={{ ...input('label'), minHeight: 40 }} /></div>}
      <div>{lab('name', 'Full name')}<input id={idPrefix + '-name'} placeholder="Full name" aria-label="Full name" autoComplete="name" value={value.name} onChange={e => set('name', e.target.value)} onBlur={() => blur('name')} style={input('name')} {...aria('name')} />{msg('name')}</div>
      <div>{lab('line1', 'Street address')}<input id={idPrefix + '-line1'} placeholder="Address line 1" aria-label="Street address" autoComplete="address-line1" value={value.line1} onChange={e => set('line1', e.target.value)} onBlur={() => blur('line1')} style={input('line1')} {...aria('line1')} />{msg('line1')}</div>
      <div>{lab('line2', 'Apartment, suite or unit (optional)')}<input id={idPrefix + '-line2'} placeholder="Address line 2 (optional)" aria-label="Apartment, suite or unit" autoComplete="address-line2" value={value.line2} onChange={e => set('line2', e.target.value)} style={input('line2')} /></div>
      <div>{lab('city', 'City')}<input id={idPrefix + '-city'} placeholder="City" aria-label="City" autoComplete="address-level2" value={value.city} onChange={e => set('city', e.target.value)} onBlur={() => blur('city')} style={input('city')} {...aria('city')} />{msg('city')}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {lab('state', 'State')}<input id={idPrefix + '-state'} placeholder="State" aria-label="State" autoComplete="address-level1" list={us ? idPrefix + '-states' : undefined} value={value.state}
            onChange={e => set('state', e.target.value)}
            onBlur={() => { blur('state'); const c = us && normalizeUsState(value.state); if (c && c !== value.state) set('state', c) }}
            style={input('state')} {...aria('state')} />
          {us && (
            <datalist id={idPrefix + '-states'}>
              {Object.entries(US_STATES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
              {Object.entries(US_EXTRA_STATES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </datalist>
          )}
          {msg('state')}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          {lab('zip', 'ZIP code')}<input id={idPrefix + '-zip'} placeholder="ZIP" aria-label="ZIP code" autoComplete="postal-code" inputMode={us ? 'numeric' : 'text'} value={value.zip} onChange={e => set('zip', e.target.value)}
            onBlur={() => { blur('zip'); const z = us && normalizeZip(value.zip); if (z && z !== value.zip) set('zip', z) }}
            style={input('zip')} {...aria('zip')} />
          {msg('zip')}
        </div>
      </div>
      {issues.zip_state && (showErrors || (seen.zip && seen.state)) && (
        <div className="addr-zip-state" role="alert" style={{ background: '#FFF4E5', border: '1px solid #E8C48F', borderRadius: 10, padding: '8px 10px', fontSize: 13, color: '#5C3A0A' }}>
          <div>{issues.zip_state}</div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, fontSize: 13 }}>
            <input type="checkbox" name="confirm_zip_state" checked={!!value.confirm_zip_state} onChange={e => onChange({ ...value, confirm_zip_state: e.target.checked })} />
            This address is correct, use it anyway
          </label>
        </div>
      )}
      <div>{lab('country', 'Country')}<input id={idPrefix + '-country'} placeholder="Country" aria-label="Country" autoComplete="country" value={value.country} onChange={e => set('country', e.target.value)} style={input('country')} /></div>
    </div>
  )
}

export function CheckoutModal({ lotId, orderId, bundle, variantId, quantity, cart, onClose, onDone }) {
  useLockBody()
  const modalRef = useRef(null)
  useFocusTrap(true, modalRef, { onEscape: onClose })
  const [quote, setQuote] = useState(null)
  const [taxAdd, setTaxAdd] = useState(null) // sales tax from the checkout preview (null = not known / not live)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addr, setAddr] = useState(emptyAddr())
  const [addressId, setAddressId] = useState('')
  const [saveAddress, setSaveAddress] = useState(true)
  const [makeDefault, setMakeDefault] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  // Live USPS rate for a listing with "calculated" shipping (only when the API has labels switched on; otherwise unchanged).
  const cfg = usePublicConfig()
  const liveWanted = wantsLiveShipRate({ cfg, cart, bundle, orderId, quote })
  const live = useLiveShipRate({ enabled: liveWanted, lotId, addressId, addr, issues: addressIssues(addr) })
  const shipNow = liveWanted && live.state === 'ok' ? live.cents : (quote ? quote.shipping : 0)
  const load = async () => {
    let res
    if (cart) {
      res = await apiFetch('/api/cart/quote', { headers: authHeaders() })
    } else if (bundle) {
      res = await apiFetch('/api/bundles/quote', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_ids: bundle.lotIds, seller_id: bundle.sellerId, variants: bundle.variants || undefined }) })
    } else {
      let qs = orderId ? ('order_id=' + encodeURIComponent(orderId)) : ('lot_id=' + encodeURIComponent(lotId))
      if (!orderId && variantId) qs += '&variant_id=' + encodeURIComponent(variantId)
      if (!orderId && quantity > 1) qs += '&quantity=' + encodeURIComponent(quantity)
      res = await apiFetch('/api/checkout?' + qs, { headers: authHeaders() })
    }
    const d = await res.json()
    if (d.error) { setError(d.error); return }
    setQuote(d)
    const def = (d.addresses || []).find(a => a.is_default) || (d.addresses || [])[0]
    if (def) {
      setAddressId(def.id)
      setAddr({ name: def.name, line1: def.line1, line2: def.line2 || '', city: def.city, state: def.state, zip: def.zip, country: def.country || 'US' })
    }
  }
  useEffect(() => { load().catch(() => setError('Could not load checkout')) }, [lotId, orderId, variantId, quantity, cart, bundle && bundle.lotIds.join(',')])
  const cartMode = !!cart
  const cartGroups = cartMode && quote ? (quote.groups || []).filter((g) => !g.error) : []
  const cartReady = cartMode && cartGroups.length > 0
  const cartPickup = cartReady && cartGroups.every((g) => g.shipping_type === 'pickup')
  const submit = async () => {
    const pickup = cartMode ? cartPickup : (quote && quote.shipping_type === 'pickup')
    if (cartMode && !cartReady) return
    if (!pickup && !addressId && Object.keys(addressIssues(addr)).length) { setShowErrors(true); setError('Check the highlighted address fields.'); return }
    setBusy(true); setError('')
    const body = { save_address: pickup ? false : (!addressId && saveAddress) }
    if (!pickup && !addressId && saveAddress && makeDefault) body.default_address = true
    if (cartMode) body.expected_total_cents = quote.totals.total
    else if (orderId) body.order_id = orderId
    else if (bundle) { body.lot_ids = bundle.lotIds; body.seller_id = bundle.sellerId; if (bundle.variants) body.variants = bundle.variants }
    else { body.lot_id = lotId; if (variantId) body.variant_id = variantId; if (quantity > 1) body.quantity = quantity }
    if (!pickup) {
      if (addressId) body.address_id = addressId
      else body.address = addr
    } else body.pickup = true
    const res = await apiFetch(cartMode ? '/api/cart/checkout' : (bundle ? '/api/bundles/checkout' : '/api/checkout'), { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json()
    if (d.status === 'payment_required' && d.checkout_url) { window.location.assign(d.checkout_url); return }
    setBusy(false)
    if (cartMode && d.changed) {
      // The cart changed under us: show the fresh prices and the plain notes, and let them decide again.
      setQuote((q) => ({ ...q, ...d, addresses: q.addresses }))
      setError(d.error)
      return
    }
    if (d.error) { setError(d.error); return }
    onDone(d)
  }
  const pick = (id) => {
    if (!id) { setAddressId(''); return }
    const a = (quote.addresses || []).find(x => x.id === id)
    setAddressId(id)
    if (a) setAddr({ name: a.name, line1: a.line1, line2: a.line2 || '', city: a.city, state: a.state, zip: a.zip, country: a.country || 'US' })
  }
  return (
    <div ref={modalRef} role="dialog" aria-modal="true" aria-label="Checkout" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 500, display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: 0, overflow: 'hidden' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 0, maxWidth: 440, width: '100%', maxHeight: '100dvh', height: '100dvh', overflow: 'hidden', display: 'flex', flexDirection: 'column', padding: 0 }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, padding: '20px 20px 0' }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>Checkout</div>
          <button type="button" onClick={onClose} aria-label="Close checkout" style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#5C4A3A', minWidth: 44, minHeight: 44 }}>×</button>
        </div>
        <div style={{ flex: '1 1 auto', overflow: 'auto', padding: '0 20px 16px' }}>
        {error && <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 10 }}>{error}</div>}
        {quote && (
          <>
            {cartMode ? (
              <>
                <RemovedNotes removed={quote.removed} />
                {cartReady ? <CartCheckoutSummary quote={quote} /> : <div style={{ fontSize: 14, margin: '8px 0 12px' }}>Nothing in your cart can be checked out right now.</div>}
              </>
            ) : quote.items && quote.items.length ? (
              <>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 2 }}>Bundle of {quote.item_count} items</div>
                <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 8 }}>{quote.seller_name ? ('Sold by ' + quote.seller_name) : ''}</div>
                <div style={{ marginBottom: 10 }}>
                  {quote.items.map(it => (
                    <div key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 0', borderTop: '1px solid #f3f3f3' }}>
                      <img src={lotThumb(it.image_keys)} alt={lotPhotoAlt(it, 0)} style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
                      <div style={{ flex: 1, minWidth: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}{it.variant_label ? <span style={{ color: '#5C4A3A' }}> · {it.variant_label}</span> : null}</div>
                      <div style={{ fontSize: 13 }}>{money(it.price)}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{quote.lot && quote.lot.title}</div>
                {(quote.variant_label || quote.quantity > 1) ? (
                  <div className="checkout-line" style={{ fontSize: 13, color: '#2A1C12', marginBottom: 4 }}>
                    {quote.variant_label || ''}{quote.variant_label && quote.quantity > 1 ? ' · ' : ''}{quote.quantity > 1 ? `Quantity ${quote.quantity} × ${money(quote.unit_price)}` : ''}
                  </div>
                ) : null}
                <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 12 }}>{quote.lot && quote.lot.seller_name ? ('Sold by ' + quote.lot.seller_name) : ''}</div>
              </>
            )}
            {cartMode ? null : <DeliveryChoice pickup={quote.shipping_type === 'pickup'} city={quote.lot && quote.lot.pickup_city} shippingLabel={quote.shipping_label} shippingCents={shipNow} bundle={!!(quote.items && quote.items.length)} />}
            {cartMode ? (cartReady ? (
              <div className="checkout-summary" style={{ padding: '10px 12px', background: '#f3faf6', border: '1px solid #cfe9db', borderRadius: 10, fontSize: 13, marginBottom: 14 }}>
                <CartTotals totals={quote.totals} />
                <div className="fee-line" style={{ fontSize: 12, color: '#5C4A3A', margin: '4px 0' }}>{FEE_LINE}</div>
                <SalesTaxLine onTax={setTaxAdd} addr={addr} amount={quote.totals.item_price} fee={quote.totals.fee} shipping={quote.totals.shipping} pickup={cartPickup} sellerId={cartGroups.length === 1 ? cartGroups[0].seller_id : null} />
                {taxAdd ? <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #cfe9db', marginTop: 6, paddingTop: 6 }}><span>You pay</span><span>{money(quote.totals.total + taxAdd)}</span></div> : null}
                <HowThisWorks pickup={cartPickup} />
              </div>
            ) : null) : (
            <div className="checkout-summary" style={{ padding: '10px 12px', background: '#f3faf6', border: '1px solid #cfe9db', borderRadius: 10, fontSize: 13, marginBottom: 14 }}>
              {quote.items && quote.items.length ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Items ({quote.item_count})</span><span>{money(quote.subtotal)}</span></div>
                  {quote.discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1b6b45' }}><span>Bundle discount ({quote.discount_percent}%)</span><span>−{money(quote.discount)}</span></div>}
                </>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Item</span><span>{money(quote.item_price)}</span></div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee</span><span>{money(quote.fee)}</span></div>
              <div className="fee-line" style={{ fontSize: 12, color: '#5C4A3A', margin: '0 0 4px' }}>{FEE_LINE}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{quote.items ? 'Combined shipping' : 'Shipping'}{quote.shipping_type === 'pickup' ? ' (pickup)' : ''}</span><span>{shipNow ? money(shipNow) : 'Free'}</span></div>
              {liveWanted ? <ShipRateNote live={live} /> : (quote.shipping_label && !/^free shipping$/i.test(quote.shipping_label) ? <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 2 }}>{quote.shipping_label}</div> : null)}
              <SalesTaxLine onTax={setTaxAdd} addr={addr} amount={quote.item_price} fee={quote.fee} shipping={shipNow} pickup={quote.shipping_type === 'pickup'} sellerId={quote.lot && quote.lot.seller_id} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #cfe9db', marginTop: 6, paddingTop: 6 }}><span>You pay</span><span>{money(quote.total - (quote.shipping || 0) + shipNow + (taxAdd || 0))}</span></div>
              {quote.payment_method === 'card'
                ? <div style={{ fontSize: 11, color: '#666', marginTop: 8 }}>You'll pay by card on Stripe's secure page. Lot-ly never sees your card number. The item is held for you for about 30 minutes while you pay.</div>
                : <div style={{ fontSize: 11, color: '#6b6b6b', marginTop: 8 }}>Card payments are coming soon. For now this places your order without charging real money.</div>}
              <HowThisWorks pickup={quote.shipping_type === 'pickup'} />
            </div>
            )}
            <SalesTaxCheckoutNote state={addr.state} />
            {(cartMode ? (!cartReady || cartPickup) : quote.shipping_type === 'pickup') ? null : (
              <>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Shipping address</div>
            {(quote.addresses || []).length > 0 && (
              <div role="radiogroup" aria-label="Saved addresses" className="saved-addrs" style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
                {quote.addresses.map(a => (
                  <label key={a.id} className={'saved-addr' + (addressId === a.id ? ' is-picked' : '')} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', border: '1px solid ' + (addressId === a.id ? '#2A1C12' : '#e5e5e5'), borderRadius: 10, cursor: 'pointer', background: addressId === a.id ? '#FBF6EE' : '#fff' }}>
                    <input type="radio" name="ship-addr" checked={addressId === a.id} onChange={() => pick(a.id)} style={{ marginTop: 3 }} />
                    <span style={{ fontSize: 13, lineHeight: 1.45, minWidth: 0 }}>
                      <b>{a.label || a.name}</b>{a.is_default ? <span style={{ color: '#1b6b45', fontWeight: 600 }}> · Default</span> : null}<br />
                      {a.label ? <>{a.name}<br /></> : null}
                      {a.line1}{a.line2 ? ', ' + a.line2 : ''}<br />
                      {a.city}, {a.state} {a.zip}
                    </span>
                  </label>
                ))}
                <label className={'saved-addr' + (!addressId ? ' is-picked' : '')} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', border: '1px solid ' + (!addressId ? '#2A1C12' : '#e5e5e5'), borderRadius: 10, cursor: 'pointer', fontSize: 13, background: !addressId ? '#FBF6EE' : '#fff' }}>
                  <input type="radio" name="ship-addr" checked={!addressId} onChange={() => { setAddressId(''); setAddr(emptyAddr()); setShowErrors(false) }} />
                  <b>Use a new address</b>
                </label>
              </div>
            )}
            {!addressId && (
              <>
                <AddressFields value={addr} onChange={setAddr} showErrors={showErrors} idPrefix="co" />
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 13, color: '#444' }}>
                  <input type="checkbox" checked={saveAddress} onChange={e => setSaveAddress(e.target.checked)} />
                  Save this address to my account
                </label>
                {saveAddress && (quote.addresses || []).length > 0 && (
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, fontSize: 13, color: '#444' }}>
                    <input type="checkbox" checked={makeDefault} onChange={e => setMakeDefault(e.target.checked)} />
                    Make it my default address
                  </label>
                )}
              </>
            )}
              </>
            )}
          </>
        )}
        </div>
        {quote && (
          <div style={{ flex: 'none', padding: '12px 20px calc(16px + env(safe-area-inset-bottom, 0px))', borderTop: '1px solid #F0E6D8', background: '#fff' }}>
            <button type="button" disabled={busy} onClick={cartMode && !cartReady ? onClose : submit} style={{ width: '100%', padding: '14px 16px', minHeight: 48, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>{busy ? 'Working…' : (cartMode ? (cartReady ? 'Place ' + (cartGroups.length > 1 ? cartGroups.length + ' orders' : 'order') + ' · ' + money(quote.totals.total) : 'Back to your cart') : ((quote.payment_method === 'card' ? 'Continue to payment · ' : 'Confirm · ') + money(quote.total)))}</button>
          </div>
        )}
      </div>
    </div>
  )
}

export function AddressBook() {
  const [addresses, setAddresses] = useState([])
  const [max, setMax] = useState(MAX_SAVED_ADDRESSES)
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState(null)   // null, 'new', or an address id
  const [form, setForm] = useState(emptyAddr())
  const [makeDefault, setMakeDefault] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => apiFetch('/api/addresses', { headers: authHeaders() }).then(r => r.json()).then(d => { setAddresses(d.addresses || []); if (d.max) setMax(d.max); setLoaded(true) }).catch(() => setLoaded(true))
  useEffect(() => { load() }, [])
  const openNew = () => { setEditing('new'); setForm(emptyAddr()); setMakeDefault(addresses.length === 0); setShowErrors(false); setError('') }
  const openEdit = (a) => { setEditing(a.id); setForm({ name: a.name || '', line1: a.line1 || '', line2: a.line2 || '', city: a.city || '', state: a.state || '', zip: a.zip || '', country: a.country || 'US', label: a.label || '' }); setMakeDefault(false); setShowErrors(false); setError('') }
  const close = () => { setEditing(null); setError(''); setShowErrors(false) }
  const save = async (e) => {
    if (e && e.preventDefault) e.preventDefault()
    if (busy) return
    if (Object.keys(addressIssues(form)).length) { setShowErrors(true); setError('Check the highlighted fields.'); return }
    setBusy(true); setError('')
    const isNew = editing === 'new'
    const body = { ...form, is_default: isNew ? (makeDefault || addresses.length === 0) : makeDefault }
    const res = await apiFetch(isNew ? '/api/addresses' : '/api/addresses/' + encodeURIComponent(editing), { method: isNew ? 'POST' : 'PUT', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json().catch(() => ({ error: 'Could not save the address' }))
    setBusy(false)
    if (d.error) { setError(d.error); return }
    close(); load()
  }
  const remove = async (a) => {
    if (!window.confirm('Delete this address?' + (a.is_default && addresses.length > 1 ? ' Your newest other address becomes the default.' : ''))) return
    await apiFetch('/api/addresses/' + encodeURIComponent(a.id), { method: 'DELETE', headers: authHeaders() })
    if (editing === a.id) close()
    load()
  }
  const makeDefaultNow = async (id) => { await apiFetch('/api/addresses/' + encodeURIComponent(id) + '/default', { method: 'POST', headers: authHeaders(true), body: '{}' }); load() }
  const small = { background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, padding: '6px 4px', minHeight: 32 }
  const editor = editing ? (
    <form onSubmit={save} className="address-editor" style={{ marginTop: 12, background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{editing === 'new' ? 'Add an address' : 'Edit address'}</div>
      <AddressFields value={form} onChange={setForm} showErrors={showErrors} showLabel idPrefix="book" />
      {!(editing !== 'new' && addresses.find(x => x.id === editing && x.is_default)) && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 13, color: '#444' }}>
          <input type="checkbox" checked={makeDefault} onChange={e => setMakeDefault(e.target.checked)} />
          Make this my default address
        </label>
      )}
      {error && <div role="alert" className="address-form-error" style={{ color: '#A33B24', fontSize: 13, marginTop: 8 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="submit" disabled={busy} style={{ padding: '10px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 40 }}>{busy ? 'Saving…' : 'Save address'}</button>
        <button type="button" onClick={close} style={{ padding: '10px 16px', background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 40 }}>Cancel</button>
      </div>
    </form>
  ) : null
  return (
    <div className="address-book" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Saved addresses</div>
        {editing !== 'new' && <button type="button" className="address-add" disabled={addresses.length >= max} onClick={openNew} style={{ padding: '8px 14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 36, opacity: addresses.length >= max ? 0.5 : 1 }}>Add address</button>}
      </div>
      <div style={{ color: '#6b6b6b', fontSize: 12, marginBottom: 10, lineHeight: 1.45 }}>Only you can see these. A seller sees the address on an order only after it is paid. Your default is filled in at checkout.{addresses.length >= max ? ' You’ve reached the limit of ' + max + ' saved addresses.' : ''}</div>
      {loaded && addresses.length === 0 && editing !== 'new' && <div style={{ color: '#6b6b6b', fontSize: 14, marginBottom: 12 }}>No saved addresses yet. Add one for faster checkout.</div>}
      {addresses.map(a => (
        <div key={a.id} className="address-card" data-default={a.is_default ? '1' : '0'} style={{ background: '#fff', border: '1px solid ' + (a.is_default ? '#D7C0A6' : '#eee'), borderRadius: 10, padding: 12, marginBottom: 8, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ whiteSpace: 'pre-line', minWidth: 0 }}>
              {a.label ? <b>{a.label}{'\n'}</b> : null}
              {formatShipAddr(a)}{a.is_default ? <span className="address-default" style={{ color: '#1b6b45', fontWeight: 600 }}>{'\n'}Default address</span> : null}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0 }}>
              <button type="button" onClick={() => openEdit(a)} style={{ ...small, color: '#2A1C12', fontWeight: 600 }} aria-label={'Edit address ' + (a.label || a.name)}>Edit</button>
              {!a.is_default && <button type="button" onClick={() => makeDefaultNow(a.id)} style={{ ...small, color: '#555' }}>Make default</button>}
              <button type="button" onClick={() => remove(a)} style={{ ...small, color: '#A33B24' }} aria-label={'Delete address ' + (a.label || a.name)}>Delete</button>
            </div>
          </div>
          {editing === a.id && editor}
        </div>
      ))}
      {editing === 'new' && editor}
    </div>
  )
}

export function NotificationsPage({ items, loaded, hasMore, loadingMore, onOpen, onLoadMore, onMarkAll, unread }) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h1 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Notifications</h1>
        {unread > 0 && <button type="button" onClick={onMarkAll} style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Mark all read</button>}
      </div>
      <NotificationList items={items} loaded={loaded} onOpen={onOpen} />
      {hasMore && <button type="button" onClick={onLoadMore} disabled={loadingMore} style={{ display: 'block', margin: '8px auto 16px', padding: '10px 18px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
      <NotificationPrefs />
    </div>
  )
}

export function ConversationList({ convs, loaded, onOpen, showingArchived, onToggleView, onArchive, onBrowse }) {
  return (
    <div>
      <div className="conv-tabs">
        <button type="button" className={!showingArchived ? 'is-active' : ''} onClick={() => onToggleView && onToggleView(false)}>Inbox</button>
        <button type="button" className={showingArchived ? 'is-active' : ''} onClick={() => onToggleView && onToggleView(true)}>Archived</button>
      </div>
      {loaded && convs.length === 0 ? (
        showingArchived
          ? <div style={{ color: '#5C4A3A', fontSize: 14, padding: '8px 2px' }}>No archived conversations.</div>
          : <AccountEmpty title="No messages yet" body="Have a question about an item? Open it and tap Message seller. Offers you send or receive are in the Offers tab." primary={onBrowse ? { label: 'Browse listings', onClick: onBrowse } : null} />
      ) : convs.map(c => (
        <div key={c.id} className="conv-row" onClick={() => onOpen(c.id)}>
          <img src={lotThumb(c.lot_image_keys)} alt="" style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover', flexShrink: 0, background: '#E8D5C2' }} loading="lazy" decoding="async" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: c.unread ? 700 : 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.other_name}</div>
              <div style={{ fontSize: 11, color: '#8A7460', flexShrink: 0 }}>{timeAgo(c.last_at)}</div>
            </div>
            <div style={{ fontSize: 12, color: '#5C4A3A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.lot_title || 'General'}</div>
            <div style={{ fontSize: 13, color: c.unread ? '#22180F' : '#5C4A3A', fontWeight: c.unread ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_kind === 'system' ? '' : (c.last_from_me ? 'You: ' : '')}{c.last_body}</div>
          </div>
          {c.unread > 0 && <div className="conv-unread">{c.unread}</div>}
          {onArchive ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); onArchive(c.id, !showingArchived) }} style={{ background: 'none', border: 'none', color: '#5C4A3A', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 6 }}>
              {showingArchived ? 'Unarchive' : 'Archive'}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function OfferBubble({ offer, body, mine, user, onRespond, onBuy }) {
  const [counter, setCounter] = useState('')
  const [showCounter, setShowCounter] = useState(false)
  const [busy, setBusy] = useState(false)
  const act = async (action, amount) => {
    if (busy || !onRespond || !offer) return
    setBusy(true)
    try { await onRespond(offer.id, action, amount) } finally { setBusy(false); setShowCounter(false); setCounter('') }
  }
  const buy = async () => {
    if (busy || !onBuy || !offer) return
    setBusy(true)
    try { await onBuy(offer.id) } finally { setBusy(false) }
  }
  const pending = !!(offer && offer.status === 'pending')
  const showActions = pending && user && onRespond && (offer.can_accept || offer.can_decline || offer.can_counter)
  const showWithdraw = !!(offer && (pending || offer.awaiting_buy) && user && onRespond && offer.can_withdraw && !showActions)
  return (
    <div className="msg-offer">
      <div className="msg-offer-label">{offer && offer.is_bundle ? 'Bundle offer' : 'Offer'}</div>
      {offer && offer.buyer_record && user && offer.seller_id === user.id ? <div style={{ margin: '2px 0 4px' }}><BuyerChip record={offer.buyer_record} /></div> : null}
      <div className="msg-offer-amt">{offer ? money(offer.amount) : ''}</div>
      {offer && !offer.is_bundle && offer.variant_label ? <div className="msg-offer-variant" style={{ fontSize: 12, color: '#5C4A3A' }}>{offer.variant_label}</div> : null}
      {offer && offer.items && offer.items.length > 1 ? (
        <div className="msg-offer-items" style={{ margin: '6px 0 8px', fontSize: 12, lineHeight: 1.4 }}>
          {offer.items.map((it) => (
            <div key={it.lot_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}{it.variant_label ? ' · ' + it.variant_label : ''}</span>
              <span style={{ flexShrink: 0 }}>{money(it.price)}</span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="msg-offer-status">
        {offer ? (offer.status === 'pending' && offer.expires_at ? 'Pending · ' + offerTimeLeft(offer.expires_at) : offer.awaiting_buy ? 'Accepted · ' + offerTimeLeft(offer.buy_by) + ' to buy' : (offer.status || '').replace(/^./, (c) => c.toUpperCase())) : 'Offer'}
        {body ? <div style={{ marginTop: 4 }}>{body}</div> : null}
      </div>
      {offer && offer.can_buy && onBuy ? (
        <div className="msg-offer-actions">
          <button type="button" className="is-accept offer-buy" disabled={busy} onClick={buy}>Buy for {money(offer.amount)}</button>
        </div>
      ) : null}
      {showWithdraw ? (
        <div className="msg-offer-actions">
          <button type="button" className="offer-withdraw" disabled={busy} onClick={() => act('withdrawn')} style={{ background: 'none', border: 'none', textDecoration: 'underline', color: '#5C4A3A', fontSize: 12, cursor: 'pointer' }}>Withdraw offer</button>
        </div>
      ) : null}
      {showActions ? (
        <div className="msg-offer-actions">
          <button type="button" className="is-accept" disabled={busy} onClick={() => act('accepted')}>Accept</button>
          <button type="button" disabled={busy} onClick={() => act('declined')}>Decline</button>
          {offer.can_counter ? <button type="button" disabled={busy} onClick={() => setShowCounter(v => !v)}>Counter</button> : null}
          {showCounter ? (
            <>
              <input type="number" step="0.01" min="0" placeholder="Counter amount" value={counter} onChange={e => setCounter(e.target.value)} />
              <button type="button" className="is-accept" disabled={busy || !counter} onClick={() => act('counter', counter)}>Send counter</button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function MessageThread({ convId, onBack, onChanged, user, onRespondOffer, onBuyOffer, onBuy, onMakeOffer, onViewOrder, onReport, onBlock, onOpenLot, onCheckoutOrder }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [threadOffers, setThreadOffers] = useState([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [offerAmt, setOfferAmt] = useState('')
  const [offerOpen, setOfferOpen] = useState(false)
  const [reserveOpen, setReserveOpen] = useState(false)
  const endRef = useRef(null)
  const lastCount = useRef(0)
  const lastOfferKey = useRef('')
  const fileRef = useRef(null)
  const [safetyNotice, setSafetyNotice] = useState(false)
  const safetyTimer = useRef(null)
  const base = '/api/conversations/' + encodeURIComponent(convId)
  const convDot = String(convId || '').indexOf('.')
  const threadLotId = convDot > 0 && convId.slice(0, convDot) !== 'none' ? convId.slice(0, convDot) : null
  const threadOtherId = convDot > 0 ? convId.slice(convDot + 1) : ''

  const loadThreadOffers = async () => {
    if (!threadLotId) { setThreadOffers([]); return }
    try {
      const res = await apiFetch('/api/offers?lot_id=' + encodeURIComponent(threadLotId), { headers: authHeaders() })
      const d = await res.json()
      setThreadOffers(d.offers || [])
    } catch { /* keep previous */ }
  }

  const load = async () => {
    const res = await apiFetch(base + '/messages', { headers: authHeaders() })
    const d = await res.json()
    if (d.error) { setError(d.error); throw new Error(d.error) }
    setError('')
    setData(d)
    if ((d.messages || []).some(m => !m.mine && !m.read_at)) {
      apiFetch(base + '/read', { method: 'POST', headers: authHeaders() }).then(() => onChanged && onChanged()).catch(() => {})
    }
  }

  useEffect(() => {
    setSafetyNotice(false)
    if (safetyTimer.current) clearTimeout(safetyTimer.current)
    const body = text.trim()
    if (!body) return
    safetyTimer.current = setTimeout(async () => {
      try {
        const d = await (await apiFetch('/api/messages/safety-check', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ body }) })).json()
        setSafetyNotice(!!(d && d.notice))
      } catch { /* keep the composer usable if the check fails */ }
    }, 400)
    return () => { if (safetyTimer.current) clearTimeout(safetyTimer.current) }
  }, [text, convId])
  useEffect(() => {
    setData(null)
    setThreadOffers([])
    lastCount.current = 0
    setMenuOpen(false)
    setReserveOpen(false)
    setSafetyNotice(false)
    let cancelled = false
    let timer = 0
    let delay = 8000
    let inFlight = false
    const tick = async (immediate) => {
      if (cancelled || inFlight) return
      if (document.hidden && !immediate) {
        timer = setTimeout(() => tick(false), delay)
        return
      }
      inFlight = true
      try {
        await load()
        await loadThreadOffers()
        delay = 15000
      } catch {
        delay = Math.min(Math.max(delay, 15000) * 2, 30000)
        setError((err) => err || 'Could not load messages')
      } finally {
        inFlight = false
        if (!cancelled) timer = setTimeout(() => tick(false), delay)
      }
    }
    tick(true)
    const onVis = () => { if (!document.hidden) { delay = 15000; clearTimeout(timer); tick(true) } }
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelled = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [convId])

  useEffect(() => {
    const count = data ? data.messages.length : 0
    const offerKey = threadOffers.map((o) => o.id + ':' + o.status).join(',')
    if (count !== lastCount.current || offerKey !== lastOfferKey.current) {
      lastCount.current = count
      lastOfferKey.current = offerKey
      endRef.current && endRef.current.scrollIntoView({ block: 'end' })
    }
  }, [data, threadOffers])

  const send = async (preset, imageKey) => {
    const body = (preset != null ? preset : text).trim()
    if ((!body && !imageKey) || sending) return
    setSending(true)
    try {
      const res = await apiFetch(base + '/messages', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ body, image_key: imageKey || undefined }) })
      const d = await res.json()
      if (d.error) setError(d.error)
      else {
        if (preset == null) setText('')
        // A poll can return the new message before this append runs; skip if it's already in the list.
        setData(prev => {
          if (!prev || !d.message) return prev
          if (d.message.id && prev.messages.some((m) => m.id === d.message.id)) return prev
          return { ...prev, messages: [...prev.messages, d.message] }
        })
        onChanged && onChanged()
        markEngaged()
      }
    } catch { setError('Could not send message') }
    setSending(false)
  }

  const attachPhoto = async (file) => {
    if (!file || uploading) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file)
      const up = await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: form })
      const d = await up.json()
      if (d.error || !d.key) { setError(d.error || 'Could not upload photo'); return }
      await send(text, d.key)
    } catch { setError('Could not upload photo') }
    finally { setUploading(false) }
  }

  const archive = async (archived) => {
    setMenuOpen(false)
    const action = archived ? 'archive' : 'unarchive'
    const res = await apiFetch(base + '/' + action, { method: 'POST', headers: authHeaders(true), body: '{}' })
    const d = await res.json().catch(() => ({}))
    if (d.error) { setError(d.error); return }
    setData(prev => prev ? { ...prev, conversation: { ...prev.conversation, archived } } : prev)
    onChanged && onChanged()
  }

  const conv = data && data.conversation
  // Block / Unblock from the thread. Blocking asks first, then reloads so their messages disappear at once.
  const toggleBlockHere = async () => {
    setMenuOpen(false)
    if (!conv) return
    if (!conv.blocked && !window.confirm('Block ' + (conv.other_name || 'this member') + '? You won\u2019t see their messages, and they won\u2019t be able to message you, make offers, or buy from you.')) return
    try { await onBlock({ id: conv.other_id, name: conv.other_name, blocked: !!conv.blocked }) } catch { /* the toast shows the error */ }
    try { await load() } catch { /* keep what we have */ }
    onChanged && onChanged()
  }
  const msgs = data ? data.messages : []
  const lastMineIdx = msgs.map(m => m.mine).lastIndexOf(true)
  const lot = conv && conv.lot
  const order = conv && conv.order
  const isSeller = conv && conv.role === 'seller'
  const activeLot = lot && lot.status === 'active'
  const offerById = (id) => threadOffers.find(o => o.id === id)
  let lastDay = ''
  const wrapRef = useRef(null)
  const [paneH, setPaneH] = useState(320)
  useEffect(() => {
    const upd = () => {
      const vv = window.visualViewport
      const vh = vv ? vv.height : window.innerHeight
      const top = wrapRef.current ? wrapRef.current.getBoundingClientRect().top : 180
      const nav = 64
      setPaneH(Math.max(260, Math.floor(vh - top - nav)))
    }
    upd()
    window.addEventListener('resize', upd)
    window.visualViewport && window.visualViewport.addEventListener('resize', upd)
    window.visualViewport && window.visualViewport.addEventListener('scroll', upd)
    return () => {
      window.removeEventListener('resize', upd)
      window.visualViewport && window.visualViewport.removeEventListener('resize', upd)
      window.visualViewport && window.visualViewport.removeEventListener('scroll', upd)
    }
  }, [convId, msgs.length])

  const statusLabel = lot ? (lot.status === 'active' ? 'Active' : lot.status === 'sold' ? 'Sold' : (lot.status || '').replace(/^./, c => c.toUpperCase())) : ''
  const canBuy = !!(lot && !isSeller && lot.listing_type === 'fixed' && lot.status === 'active' && !order)
  const canOffer = canBuy
  const canViewOrder = !!order
  const canReserve = !!(lot && isSeller && lot.listing_type === 'fixed' && lot.status === 'active' && !order && conv && conv.other_id)
  const bundleItems = (order && order.items && order.items.length > 1)
    ? order.items
    : ((threadOffers.find((o) => o.is_bundle && o.items && o.items.length > 1) || {}).items || [])
  const bundleTitle = bundleItems.length > 1 ? ((bundleItems[0].title || (lot && lot.title) || 'Bundle') + ' + ' + (bundleItems.length - 1) + ' more') : (lot && lot.title)

  return (
    <div ref={wrapRef} className="msg-shell" style={{ height: paneH }}>
      <div className="msg-head">
        <button type="button" className="msg-icon" onClick={onBack} aria-label="Back to messages">‹</button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="msg-head-name">{conv ? conv.other_name : 'Loading…'}</div>
        </div>
        <div className="msg-menu">
          <button type="button" className="msg-icon" aria-label="Conversation menu" onClick={() => setMenuOpen(v => !v)}>⋯</button>
          {menuOpen ? (
            <div className="msg-menu-list">
              <button type="button" onClick={() => archive(!conv?.archived)}>{conv && conv.archived ? 'Unarchive' : 'Archive'}</button>
              {onBlock && conv ? <button type="button" onClick={toggleBlockHere}>{conv.blocked ? 'Unblock' : 'Block'}</button> : null}
              {onReport && conv ? <button type="button" onClick={() => { setMenuOpen(false); onReport({ type: 'user', user: { id: conv.other_id, name: conv.other_name } }) }}>Report user</button> : null}
              {onReport && lot ? <button type="button" onClick={() => { setMenuOpen(false); onReport({ type: 'listing', lot }) }}>Report listing</button> : null}
            </div>
          ) : null}
        </div>
      </div>
      {lot ? (
        <div className="msg-item-card">
          <img src={lotThumb((bundleItems[0] && bundleItems[0].image_keys) || lot.image_keys)} alt="" onClick={() => onOpenLot && onOpenLot(lot.id)} style={{ cursor: onOpenLot ? 'pointer' : 'default' }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="msg-item-title">{bundleTitle}</div>
            <div className="msg-item-meta"><b>{money((order && (order.amount || order.total)) || lot.current_bid)}</b> · {bundleItems.length > 1 ? 'Bundle · ' : ''}{statusLabel}</div>
            {order && order.line_label && bundleItems.length <= 1 ? <div className="msg-item-line" style={{ fontSize: 12, color: '#5C4A3A', marginTop: 2 }}>{order.line_label}</div> : null}
            {bundleItems.length > 1 ? (
              <div style={{ fontSize: 11, color: '#8A7460', marginTop: 4 }}>
                {bundleItems.map((it) => (
                  <div key={it.lot_id || it.id} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</div>
                ))}
              </div>
            ) : null}
            <div className="msg-item-actions">
              {canBuy && onBuy ? <button type="button" className="is-primary" onClick={() => onBuy(lot)}>Buy</button> : null}
              {canOffer && onMakeOffer ? <button type="button" onClick={() => setOfferOpen(v => !v)}>Make offer</button> : null}
              {canViewOrder && onViewOrder ? <button type="button" onClick={() => onViewOrder(order)}>View order</button> : null}
              {canReserve ? <button type="button" onClick={() => setReserveOpen(v => !v)} aria-expanded={reserveOpen}>Reserve</button> : null}
              {reserveOpen && canReserve ? <ReservePanel lotId={lot.id} buyerId={conv.other_id} buyerName={conv.other_name} onChanged={() => load().catch(() => {})} onClose={() => setReserveOpen(false)} /> : null}
              {offerOpen && canOffer ? (
                <span style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%' }}>
                  <input type="number" step="0.01" min="0" placeholder="Your offer" value={offerAmt} onChange={e => setOfferAmt(e.target.value)} style={{ flex: 1, minWidth: 0, padding: '6px 8px', borderRadius: 8, border: '1px solid #D7C0A6', fontSize: 13 }} />
                  <button type="button" className="is-primary" onClick={() => { if (!offerAmt) return; onMakeOffer(lot, offerAmt); setOfferOpen(false); setOfferAmt('') }}>Send</button>
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {lot && lot.listing_type !== 'fixed' && user ? <SecondChanceThread lotId={lot.id} userId={user.id} onCheckout={onCheckoutOrder} onChanged={() => load().catch(() => {})} /> : null}
      <div className="msg-stream" aria-live="polite" aria-relevant="additions">
        {data && msgs.length === 0 && !(conv && conv.blocked) && <div style={{ textAlign: 'center', color: '#8A7460', fontSize: 13, marginTop: 40 }}>No messages yet. Say hello!</div>}
        {msgs.map((m, i) => {
          const day = new Date(m.created_at * 1000).toDateString()
          const showDay = day !== lastDay
          lastDay = day
          const photo = m.image_key ? lotImageSrc(m.image_key, 0, { w: 800 }) : null
          return (
            <div key={m.id}>
              {showDay && <div className="msg-day">{new Date(m.created_at * 1000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>}
              {m.kind === 'system' ? (
                <div className="msg-system">{m.body}</div>
              ) : m.kind === 'offer' ? (
                <div className={'msg-row ' + (m.mine ? 'is-mine' : 'is-theirs')}>
                  <div>
                    <OfferBubble offer={offerById(m.offer_id)} body={m.body} mine={m.mine} user={user} onRespond={onRespondOffer ? async (id, action, amount) => { await onRespondOffer(id, action, amount); loadThreadOffers(); load().catch(() => {}) } : null} onBuy={onBuyOffer ? async (id) => { await onBuyOffer(id); loadThreadOffers(); load().catch(() => {}) } : null} />
                    <div className="msg-time">{new Date(m.created_at * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}{m.mine && i === lastMineIdx && m.read_at ? ' · Seen' : ''}</div>
                  </div>
                </div>
              ) : (
              <div className={'msg-row ' + (m.mine ? 'is-mine' : 'is-theirs')}>
                <div style={{ maxWidth: '78%' }}>
                  <div className="msg-bubble">
                    {photo ? <img src={photo} alt="" /> : null}
                    {m.body}
                  </div>
                  <div className="msg-time">
                    {new Date(m.created_at * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                    {m.kind === 'auto' ? ' · Automatic reply' : ''}{m.mine && i === lastMineIdx && m.read_at ? ' · Seen' : ''}
                  </div>
                  {!m.mine && m.safety_notice && (
                    <div className="msg-safety" role="status">Stay protected: pay only through Lot-ly</div>
                  )}
                </div>
              </div>
              )}
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
      {error && <div style={{ color: '#8B3410', fontSize: 12, padding: '6px 12px' }}>{error}</div>}
      {safetyNotice && <div className="msg-safety-warn" role="status">Please keep payment and contact on Lot-ly. The other person will see a reminder to stay protected and pay only through Lot-ly.</div>}
      {conv && conv.blocked ? (
        <div className="msg-blocked" role="status" style={{ padding: '14px 16px', borderTop: '1px solid #E0CDB6', background: '#FBF6EE', fontSize: 14, lineHeight: 1.5 }}>
          You blocked {conv.other_name || 'this member'}. You won't see their messages, and they can't message you or make offers on your items.
          <div style={{ marginTop: 8 }}><button type="button" onClick={toggleBlockHere} style={{ minHeight: 44, padding: '10px 16px', borderRadius: 10, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Unblock</button></div>
        </div>
      ) : null}
      {!(conv && conv.blocked) && activeLot ? (
        <div className="msg-quick">
          {!isSeller ? <button type="button" onClick={() => send('Still available?')}>Still available?</button> : null}
          {isSeller ? <button type="button" onClick={() => send('Yes, still available')}>Yes, still available</button> : null}
        </div>
      ) : null}
      {!(conv && conv.blocked) ? <div className="msg-composer">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) attachPhoto(f) }} />
        <button type="button" className="msg-attach" aria-label="Attach a photo" disabled={uploading || sending} onClick={() => fileRef.current && fileRef.current.click()}>📷</button>
        <textarea value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} rows={1} maxLength={2000} placeholder="Write a message..." />
        <button type="button" className="msg-send" onClick={() => send()} disabled={sending || uploading || !text.trim()}>Send</button>
      </div> : null}
    </div>
  )
}


export const WALLET_TYPE_LABEL = { sale_credit: 'Sale credit', refund: 'Refund', reversal: 'Payout reversal', payout: 'Payout', fee: 'Fee', stripe_payout: 'Paid out via Stripe', stripe_reversal: 'Payout reversed', card_refund: 'Refunded to your card' }
const PAYOUT_COPY = {
  not_started: { title: 'Payouts not set up', body: "Buyers pay by card, and your earnings are sent to your bank through Stripe. Set up payouts once to get paid.", cta: 'Set up payouts' },
  incomplete: { title: 'Payout setup unfinished', body: 'Stripe still needs a few details before it can send you money. Your earnings are held safely until then.', cta: 'Finish payout setup' },
  restricted: { title: 'Payouts need attention', body: 'Stripe has paused payouts on your account until some information is fixed.', cta: 'Fix payout account' },
  ready: { title: 'Payouts active', body: 'Confirmed sales are sent to your bank through Stripe, on its normal payout schedule.', cta: null },
}

export function PayoutsCard({ payouts, awaiting }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!payouts) return null
  if (!payouts.enabled) {
    return (
      <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: '12px 14px', marginBottom: 16, fontSize: 13, color: '#666' }}>
        <div style={{ fontWeight: 600, color: '#333', marginBottom: 2 }}>Bank payouts</div>
        Coming soon. For now your earnings are recorded in your Lot-ly wallet.
      </div>
    )
  }
  const copy = PAYOUT_COPY[payouts.status] || PAYOUT_COPY.not_started
  const start = async () => {
    setBusy(true); setErr('')
    try {
      const d = await apiJson('/api/stripe/connect/onboard', { method: 'POST', json: true, body: '{}' })
      if (d.url) { window.location.assign(d.url); return }
      setErr(d.error || 'Could not open payout setup.')
    } catch { setErr('Could not open payout setup.') }
    setBusy(false)
  }
  const ok = payouts.status === 'ready'
  return (
    <div style={{ background: ok ? '#f3faf6' : '#faf8f3', border: '1px solid ' + (ok ? '#cfe9db' : '#efe6d0'), borderRadius: 12, padding: '12px 14px', marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{ok ? '✓ ' : ''}{copy.title}</div>
          <div style={{ fontSize: 12, color: '#666', marginTop: 2 }}>{copy.body}</div>
          {awaiting > 0 && <div style={{ fontSize: 12, color: '#7a3b16', marginTop: 4, fontWeight: 600 }}>{money(awaiting)} is waiting for you to finish setup.</div>}
          {err && <div style={{ fontSize: 12, color: '#b42318', marginTop: 4 }}>{err}</div>}
        </div>
        {copy.cta && <button type="button" disabled={busy} onClick={start} style={{ padding: '10px 14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{busy ? 'Opening…' : copy.cta}</button>}
      </div>
    </div>
  )
}

export function WalletPage({ wallet, onReload, onOpenOrder }) {
  const downloadCsv = async () => {
    const res = await apiFetch('/api/wallet.csv', { headers: authHeaders() })
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'lot-ly-wallet.csv'
    a.click()
    URL.revokeObjectURL(url)
  }
  const txs = (wallet && wallet.transactions) || []
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Wallet</div>
        <button type="button" onClick={downloadCsv} style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Export CSV</button>
      </div>
      {wallet && <PayoutsCard payouts={wallet.payouts} awaiting={wallet.awaiting_payout || 0} />}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16 }}>
        <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#6b6b6b' }}>Available</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{money(wallet ? wallet.available : 0)}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#6b6b6b' }}>Pending</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{money(wallet ? wallet.pending : 0)}</div>
          <div style={{ fontSize: 11, color: '#6b6b6b', marginTop: 4 }}>Held until buyers confirm</div>
        </div>
      </div>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Transaction history</div>
      {txs.length === 0 ? (
        <div style={{ color: '#6b6b6b', fontSize: 14 }}>{Number(wallet && wallet.pending) > 0 ? 'Nothing here yet. Your pending sales show up here once buyers confirm they got their item.' : 'No transactions yet. Sales, refunds, reversals, payouts and fees will show up here.'}</div>
      ) : txs.map(t => (
        <div key={t.id} onClick={() => t.order_id && onOpenOrder && onOpenOrder(t.order_id)} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 10, padding: 12, marginBottom: 8, cursor: t.order_id ? 'pointer' : 'default', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{WALLET_TYPE_LABEL[t.type] || t.type}</div>
            <div style={{ fontSize: 12, color: '#6b6b6b' }}>{t.lot_title || t.description || ''}{t.order_id ? ' · View order' : ''}</div>
            <div style={{ fontSize: 11, color: '#aaa' }}>{t.created_at ? new Date(Number(t.created_at) * 1000).toLocaleString() : ''}</div>
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: t.amount < 0 ? '#b42318' : '#1b6b45', whiteSpace: 'nowrap' }}>{t.amount < 0 ? '−' + money(Math.abs(t.amount)) : '+' + money(t.amount)}</div>
        </div>
      ))}
    </div>
  )
}

export function offerTimeLeft(expiresAt) {
  if (!expiresAt) return ''
  const sec = expiresAt - Math.floor(Date.now() / 1000)
  if (sec <= 0) return 'Expired'
  if (sec < 3600) return Math.max(1, Math.floor(sec / 60)) + 'm left'
  if (sec < 86400) return Math.floor(sec / 3600) + 'h left'
  return Math.floor(sec / 86400) + 'd left'
}
export function groupOfferChains(offers) {
  const map = new Map()
  for (const o of offers || []) {
    const k = o.chain_id || o.id
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(o)
  }
  const chains = [...map.values()].map(rows => rows.slice().sort((a, b) => (a.round || 1) - (b.round || 1) || (a.created_at || 0) - (b.created_at || 0)))
  chains.sort((a, b) => (b[b.length - 1].created_at || 0) - (a[a.length - 1].created_at || 0))
  return chains
}
export function OfferChainCard({ chain, user, onRespond, onBuy }) {
  const [counter, setCounter] = useState('')
  const [busy, setBusy] = useState(false)
  const [reserveOpen, setReserveOpen] = useState(false)
  const latest = chain[chain.length - 1]
  const act = async (action, amount) => {
    if (busy) return
    setBusy(true)
    try { await onRespond(latest.id, action, amount) } finally { setBusy(false); setCounter('') }
  }
  const buy = async () => {
    if (busy || !onBuy) return
    setBusy(true)
    try { await onBuy(latest.id) } finally { setBusy(false) }
  }
  const statusColor = { pending: '#a67c52', accepted: '#2a7', declined: '#c00', expired: '#6b6b6b', countered: '#6b6b6b', withdrawn: '#6b6b6b' }
  return (
    <div style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{latest.is_bundle && latest.item_count > 1 ? ((latest.title || 'Bundle') + ' + ' + (latest.item_count - 1) + ' more') : latest.title}{!latest.is_bundle && latest.variant_label ? <div className="offer-variant" style={{ fontSize: 12, fontWeight: 500, color: '#5C4A3A' }}>{latest.variant_label}</div> : null}</div>
        <div style={{ fontSize: 12, color: statusColor[latest.status] || '#6b6b6b', fontWeight: 600, flexShrink: 0 }}>{String(latest.status || '').replace(/^./, (c) => c.toUpperCase())}{latest.auto_action ? ' automatically' : ''}{latest.status === 'pending' && latest.expires_at ? ' · ' + offerTimeLeft(latest.expires_at) : ''}</div>
      </div>
      {latest.buyer_record && user && latest.seller_id === user.id ? <div style={{ marginBottom: 8 }}><BuyerChip record={latest.buyer_record} /></div> : null}
      {latest.list_price ? <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 8 }}>{latest.is_bundle ? 'Bundled price' : 'List price'} {money(latest.list_price)}{latest.min_offer_cents ? ' · Min offer ' + money(latest.min_offer_cents) : ''}</div> : null}
      {latest.items && latest.items.length > 1 ? (
        <div style={{ fontSize: 12, color: '#555', marginBottom: 8 }}>
          {latest.items.map((it) => (
            <div key={it.lot_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
              <span>{money(it.price)}</span>
            </div>
          ))}
        </div>
      ) : null}
      {chain.map((o, i) => (
        <div key={o.id} style={{ fontSize: 13, color: '#333', marginBottom: 4, paddingLeft: i ? 8 : 0, borderLeft: i ? '2px solid #eee' : 'none' }}>
          <span style={{ fontWeight: 600 }}>{(o.from_role || 'buyer') === 'seller' ? 'Seller' : (o.buyer_id === (user && user.id) ? 'You' : (o.buyer_name || 'Buyer'))}</span>
          {' offered '}
          <span style={{ fontWeight: 700 }}>{money(o.amount)}</span>
          {o.status !== 'pending' && o.id !== latest.id ? <span style={{ color: '#6b6b6b' }}> · {o.status}</span> : null}
        </div>
      ))}
      {latest.can_buy && onBuy ? (
        <div style={{ marginTop: 8 }}>
          <button type="button" className="offer-buy" disabled={busy} onClick={buy} style={{ width: '100%', padding: '12px 14px', minHeight: 44, background: '#2a7', color: '#fff', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Buy for {money(latest.amount)}</button>
          <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 4 }}>Reserved for you · {offerTimeLeft(latest.buy_by)} to buy</div>
        </div>
      ) : latest.awaiting_buy && user && latest.seller_id === user.id ? (
        <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 6 }}>Reserved for the buyer · {offerTimeLeft(latest.buy_by)} to buy</div>
      ) : null}
      {latest.can_withdraw && !(latest.can_accept || latest.can_decline || latest.can_counter) ? (
        <div style={{ marginTop: 8 }}>
          <button type="button" className="offer-withdraw" disabled={busy} onClick={() => act('withdrawn')} style={{ padding: '6px 0', background: 'none', border: 'none', color: '#5C4A3A', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>Withdraw offer</button>
        </div>
      ) : null}
      {latest.can_accept || latest.can_decline || latest.can_counter ? (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {latest.can_accept && <button disabled={busy} onClick={() => act('accepted')} style={{ padding: '6px 12px', background: '#2a7', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Accept</button>}
            {latest.can_decline && <button disabled={busy} onClick={() => act('declined')} style={{ padding: '6px 12px', background: '#c00', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Decline</button>}
            {latest.can_accept && (latest.from_role || 'buyer') === 'buyer' && !(latest.is_bundle && latest.item_count > 1) && latest.lot_id && <button type="button" disabled={busy} onClick={() => setReserveOpen(v => !v)} aria-expanded={reserveOpen} style={{ padding: '6px 12px', background: '#fff', color: '#111', border: '1px solid #D7C0A6', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Reserve for this buyer</button>}
          </div>
          {reserveOpen && latest.lot_id ? <ReservePanel lotId={latest.lot_id} buyerId={latest.buyer_id} buyerName={latest.buyer_name} offerId={latest.id} onClose={() => setReserveOpen(false)} /> : null}
          {latest.can_counter && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input type="number" step="0.01" min="0" placeholder="Counter amount" value={counter} onChange={e => setCounter(e.target.value)} style={{ flex: 1, padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 13 }} />
              <button disabled={busy || !counter} onClick={() => act('countered', counter)} style={{ padding: '6px 12px', background: '#111', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Counter</button>
            </div>
          )}
          <div style={{ fontSize: 11, color: '#999', marginTop: 6 }}>Round {latest.round || 1} of 3</div>
        </div>
      ) : null}
    </div>
  )
}
export function SavedSearchesPage({ searches, onOpen, onDelete, onRename, onUpdate, onGo }) {
  const [renaming, setRenaming] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState('')
  const [optim, setOptim] = useState({})
  if (!searches) return <div className="saved-searches-page"><div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Saved searches</div><div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading…</div></div>
  // Show the new state at once; the server answer replaces it (or, on an error, the old state comes back).
  const change = async (id, patch) => {
    setBusy(id); setOptim(o => ({ ...o, [id]: { ...(o[id] || {}), ...patch, ...(patch.alerts === false ? { email_digest: false } : {}) } }))
    try { await onUpdate(id, patch) } finally { setBusy(''); setOptim(o => { const { [id]: _drop, ...rest } = o; return rest }) }
  }
  const toggle = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#3a2e24', minHeight: 32, cursor: 'pointer' }
  return (
    <div className="saved-searches-page">
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Saved searches</div>
      <div style={{ color: '#6b6b6b', fontSize: 13, marginBottom: 12 }}>We tell you in the app when a new listing matches. Turn on the daily email if you also want a short digest. It follows your <button type="button" onClick={() => onGo && onGo('/account/notifications')} style={{ background: 'none', border: 'none', padding: 0, color: '#9E3B12', textDecoration: 'underline', cursor: 'pointer', fontSize: 13 }}>notification settings</button>.</div>
      {searches.length === 0 ? <AccountEmpty title="No saved searches yet" body="Search for what you're after, then tap Save search. We'll tell you when something new matches." primary={onGo ? { label: 'Start a search', onClick: () => onGo('/') } : null} /> : null}
      {searches.map(s0 => { const s = { ...s0, ...(optim[s0.id] || {}) }; return (
        <div key={s.id} className="saved-search-card" style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
          {renaming === s.id ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={name} onChange={e => setName(e.target.value)} aria-label="Search name" style={{ flex: 1, padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14 }} />
              <button onClick={() => { onRename(s.id, name); setRenaming(null) }} style={{ padding: '6px 12px', background: '#111', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12 }}>Save</button>
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
              <div onClick={() => onOpen(s)} style={{ cursor: 'pointer', flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{s.name}
                  {s.alerts && s.new_matches > 0 ? <span className="ss-new" aria-label={(s.new_matches >= 99 ? '99 or more' : s.new_matches) + ' new ' + (s.new_matches === 1 ? 'match' : 'matches')} style={{ background: '#9E3B12', color: '#fff', borderRadius: 999, padding: '2px 9px', fontSize: 12, fontWeight: 700 }}>{s.new_matches >= 99 ? '99+' : s.new_matches} new</span> : null}
                </div>
                <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 2 }}>{defaultSearchName(s.filters)}</div>
              </div>
              <button onClick={() => { setRenaming(s.id); setName(s.name) }} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '4px 8px', fontSize: 12, cursor: 'pointer' }}>Rename</button>
              <button onClick={() => onDelete(s.id)} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '4px 8px', fontSize: 12, cursor: 'pointer', color: '#c00' }}>Delete</button>
            </div>
          )}
          <div style={{ display: 'grid', gap: 2, marginTop: 8, borderTop: '1px solid #f0ebe6', paddingTop: 6 }}>
            <label className="ss-alerts" style={toggle}>
              <input type="checkbox" checked={!!s.alerts} disabled={busy === s.id} onChange={e => change(s.id, { alerts: e.target.checked })} />
              <span>Tell me in the app about new matches</span>
            </label>
            <label className="ss-digest" style={{ ...toggle, opacity: s.alerts ? 1 : 0.5 }}>
              <input type="checkbox" checked={!!s.email_digest} disabled={!s.alerts || busy === s.id} onChange={e => change(s.id, { email_digest: e.target.checked })} />
              <span>Also email me a daily digest</span>
            </label>
            {s.last_match_at ? <div style={{ fontSize: 12, color: '#6b6b6b' }}>Last match {(() => { const a = timeAgo(s.last_match_at); return a === 'now' ? 'just now' : /^\d+[mhd]$/.test(a) ? a + ' ago' : 'on ' + a })()}</div> : <div style={{ fontSize: 12, color: '#6b6b6b' }}>No matches yet</div>}
          </div>
        </div>
      ) })}
    </div>
  )
}


export function SalesChart({ daily }) {
  const max = Math.max(1, ...daily.map(d => d.revenue))
  const total = daily.reduce((n, d) => n + d.revenue, 0)
  const count = daily.reduce((n, d) => n + d.sales, 0)
  const W = 300, H = 90, bw = W / daily.length
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Sales, last 30 days</div>
        <div style={{ fontSize: 12, color: '#666' }}>{count} {count === 1 ? 'sale' : 'sales'} · {money(total)}</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 14}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <line x1="0" y1={H} x2={W} y2={H} stroke="#e5e5e5" />
        {daily.map((d, i) => {
          const h = d.revenue ? Math.max(3, (d.revenue / max) * (H - 6)) : 0
          return (
            <g key={d.date}>
              <rect x={i * bw + 1} y={H - h} width={bw - 2} height={h} rx="1.5" fill="#2a7"><title>{`${d.date}: ${d.sales} sales, ${money(d.revenue)}`}</title></rect>
              {d.revenue === 0 && <rect x={i * bw + 1} y={H - 1.5} width={bw - 2} height="1.5" fill="#ddd" />}
            </g>
          )
        })}
        <text x="0" y={H + 11} fontSize="8" fill="#6b6b6b">{daily[0].date.slice(5)}</text>
        <text x={W} y={H + 11} fontSize="8" fill="#6b6b6b" textAnchor="end">{daily[daily.length - 1].date.slice(5)} (UTC)</text>
      </svg>
      {total === 0 && <div style={{ fontSize: 12, color: '#6b6b6b', textAlign: 'center', marginTop: 4 }}>No sales in the last 30 days yet</div>}
    </div>
  )
}

export function SellerSettings({ onToast, user }) {
  const [loaded, setLoaded] = useState(false)
  const [err, setErr] = useState('')
  const [tiers, setTiers] = useState([])
  const [customShip, setCustomShip] = useState(false)
  const [shipVal, setShipVal] = useState('')
  const [vac, setVac] = useState(false)
  const [vacActive, setVacActive] = useState(false)
  const [until, setUntil] = useState('')
  const [reply, setReply] = useState('')
  const [vacHide, setVacHide] = useState(false)
  const [autoText, setAutoText] = useState('')
  const [autoOn, setAutoOn] = useState(true)
  const [combined, setCombined] = useState(null)
  const [flatShipCents, setFlatShipCents] = useState(null)
  const sf = useShipFrom()
  const [liveAuctions, setLiveAuctions] = useState({ count: 0, auctions: [] })
  const [maxItems, setMaxItems] = useState(20)
  const [busy, setBusy] = useState('')
  const [avatarKey, setAvatarKey] = useState('')
  const [city, setCity] = useState('')
  const [bio, setBio] = useState('')
  const [policies, setPolicies] = useState('')
  const [shipping, setShipping] = useState('')
  const [returnsNote, setReturnsNote] = useState('')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const apply = (st) => {
    setTiers((st.bundle_tiers || []).map(t => ({ min: String(t.min), pct: String(t.pct) })))
    setCustomShip(st.bundle_shipping_cents != null)
    setShipVal(st.bundle_shipping_cents != null ? String(st.bundle_shipping_cents / 100) : '')
    setVac(!!st.vacation_mode)
    setVacActive(!!st.vacation_active)
    setUntil(st.vacation_until && st.vacation_until * 1000 > Date.now() ? new Date(st.vacation_until * 1000).toLocaleDateString('en-CA') : '')
    setReply(st.vacation_message || '')
    setVacHide(!!st.vacation_hide)
    setAutoText(st.vacation_reply || '')
    setAutoOn(st.vacation_reply_on !== false)
    setCombined(st.combined_ship || null)
    setFlatShipCents(st.bundle_shipping_cents != null ? st.bundle_shipping_cents : null)
    if (st.max_bundle_items) setMaxItems(st.max_bundle_items)
    setAvatarKey(st.avatar_key || '')
    setCity(st.shop_city || '')
    setBio(st.shop_bio || '')
    setPolicies(st.shop_policies || '')
    setShipping(st.shop_shipping || '')
    setReturnsNote(st.shop_returns || '')
  }
  useEffect(() => {
    apiFetch('/api/seller-settings', { headers: authHeaders() }).then(r => r.json()).then(d => {
      if (d.error) setErr(d.error); else { apply(d.settings); if (d.live_auctions) setLiveAuctions(d.live_auctions); setLoaded(true) }
    }).catch(() => setErr('Could not load settings'))
  }, [])
  const save = async (which, body) => {
    setBusy(which); setErr('')
    try {
      const res = await apiFetch('/api/seller-settings', { method: 'PUT', headers: authHeaders(true), body: JSON.stringify(body) })
      const d = await res.json()
      if (d.error) setErr(d.error)
      else { apply(d.settings); if (d.live_auctions) setLiveAuctions(d.live_auctions); onToast && onToast(which === 'bundles' ? 'Bundle discounts saved' : which === 'combined' ? 'Combined shipping saved' : which === 'shop' ? 'Shop profile saved' : (d.settings.vacation_mode ? 'Vacation mode is on' : 'Vacation mode is off')) }
    } catch { setErr('Could not save') }
    setBusy('')
  }
  const saveBundles = () => {
    const out = tiers.filter(t => t.min !== '' || t.pct !== '').map(t => ({ min: parseInt(t.min, 10), pct: parseInt(t.pct, 10) }))
    save('bundles', { bundle_tiers: out, bundle_shipping_cents: customShip && shipVal !== '' ? Math.round(parseFloat(shipVal) * 100) : null })
  }
  const saveVacation = () => {
    let untilSecs = null
    if (vac && until) {
      const t = new Date(until + 'T23:59:59').getTime()
      if (!Number.isFinite(t)) { setErr('Enter a valid return date'); return }
      untilSecs = Math.floor(t / 1000)
    }
    const body = { vacation_mode: vac, vacation_until: untilSecs, vacation_message: reply, vacation_hide: vacHide, vacation_reply: autoText, vacation_reply_on: autoOn }
    if (vac && !vacActive && liveAuctions.count > 0) {
      const n = liveAuctions.count
      const ok = window.confirm(`You have ${n} live auction${n === 1 ? '' : 's'}. They will keep running, but buyers can't bid, buy, or offer while you're away. Turn vacation mode on anyway?`)
      if (!ok) return
      body.confirm_live_auctions = true
    }
    save('vacation', body)
  }
  const card = { background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #eee', marginBottom: 12 }
  const field = { padding: '9px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }
  const small = { padding: '9px 14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }
  if (!loaded && !err) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading settings…</div>
  return (
    <div style={{ marginBottom: 16 }}>
      {err && <div style={{ color: '#c00', fontSize: 13, marginBottom: 10 }}>{err}</div>}
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Shop profile</div>
        <div style={{ fontSize: 13, color: '#666', marginBottom: 12 }}>This is what buyers see on your shop page. Location is a city name only.</div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 12 }}>
          <div style={{ width: 72, height: 72, borderRadius: '50%', overflow: 'hidden', background: '#efe6d0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#6b4f2a', flexShrink: 0 }}>
            {avatarKey ? <img src={lotImageSrc(avatarKey, 0, { w: 200 })} alt="" width={72} height={72} style={{ width: 72, height: 72, objectFit: 'cover', display: 'block' }} /> : '🙂'}
          </div>
          <div>
            <label style={{ display: 'inline-block', padding: '8px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              {avatarBusy ? 'Uploading…' : 'Change photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden disabled={avatarBusy} onChange={async (e) => {
                const file = e.target.files && e.target.files[0]
                e.target.value = ''
                if (!file) return
                setAvatarBusy(true); setErr('')
                try {
                  const form = new FormData(); form.append('file', file)
                  const up = await (await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: form })).json()
                  if (up.error || !up.key) setErr(up.error || 'Could not upload that photo')
                  else setAvatarKey(up.key)
                } catch { setErr('Could not upload that photo') }
                setAvatarBusy(false)
              }} />
            </label>
            {avatarKey ? <button type="button" onClick={() => setAvatarKey('')} style={{ marginLeft: 8, background: 'none', border: 'none', color: '#6b6b6b', fontSize: 12, cursor: 'pointer' }}>Remove</button> : null}
          </div>
        </div>
        <div style={{ fontSize: 13, marginBottom: 6 }}>City</div>
        <input value={city} onChange={e => setCity(e.target.value)} maxLength={80} placeholder="Austin" style={{ ...field, width: '100%', marginBottom: 10 }} />
        <div style={{ fontSize: 13, marginBottom: 6 }}>Bio</div>
        <textarea value={bio} onChange={e => setBio(e.target.value)} maxLength={2000} rows={4} placeholder="Tell buyers about your shop" style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 10 }} />
        <div style={{ fontSize: 13, marginBottom: 6 }}>Shop policies</div>
        <textarea value={policies} onChange={e => setPolicies(e.target.value)} maxLength={2000} rows={3} placeholder="How you pack, what you accept, anything buyers should know" style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 10 }} />
        <div style={{ fontSize: 13, marginBottom: 6 }}>Shipping</div>
        <textarea value={shipping} onChange={e => setShipping(e.target.value)} maxLength={1000} rows={2} placeholder="Ships within 2 business days from Texas" style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 10 }} />
        <div style={{ fontSize: 13, marginBottom: 6 }}>Returns</div>
        <textarea value={returnsNote} onChange={e => setReturnsNote(e.target.value)} maxLength={1000} rows={2} placeholder="Returns accepted within 14 days of delivery" style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 12 }} />
        <button type="button" disabled={busy === 'shop'} onClick={() => save('shop', { avatar_key: avatarKey || null, shop_city: city, shop_bio: bio, shop_policies: policies, shop_shipping: shipping, shop_returns: returnsNote })} style={{ ...small, opacity: busy === 'shop' ? 0.6 : 1 }}>Save shop profile</button>
      </div>
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>🧺 Bundle discounts</div>
        <div style={{ fontSize: 12, color: '#777', marginBottom: 12, lineHeight: 1.5 }}>Buyers can pick several of your fixed-price listings and get a discount. They pay one shipping charge and one Buyer Protection fee. Leave empty to turn bundle discounts off (buyers can still bundle at no discount).</div>
        {tiers.map((t, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <input type="number" min="2" max={maxItems} value={t.min} onChange={e => setTiers(tiers.map((x, k) => k === i ? { ...x, min: e.target.value } : x))} style={{ ...field, width: 64 }} aria-label="Minimum items" />
            <span style={{ fontSize: 13, color: '#555' }}>or more items →</span>
            <input type="number" min="1" max="50" value={t.pct} onChange={e => setTiers(tiers.map((x, k) => k === i ? { ...x, pct: e.target.value } : x))} style={{ ...field, width: 64 }} aria-label="Discount percent" />
            <span style={{ fontSize: 13, color: '#555' }}>% off</span>
            <button type="button" onClick={() => setTiers(tiers.filter((_, k) => k !== i))} aria-label="Remove tier" style={{ marginLeft: 'auto', background: 'none', border: 'none', fontSize: 20, color: '#999', cursor: 'pointer' }}>×</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {tiers.length < 6 && <button type="button" onClick={() => setTiers([...tiers, { min: String((tiers.length ? parseInt(tiers[tiers.length - 1].min, 10) || 1 : 1) + 1), pct: '' }])} style={{ padding: '7px 12px', background: '#fff', border: '1px solid #ddd', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>+ Add tier</button>}
          <button type="button" onClick={() => setTiers([{ min: '2', pct: '10' }, { min: '3', pct: '15' }, { min: '5', pct: '20' }])} style={{ padding: '7px 12px', background: '#fff', border: '1px solid #ddd', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>Use suggested (2+ 10%, 3+ 15%, 5+ 20%)</button>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Bundle shipping</div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 6 }}><input type="radio" checked={!customShip} onChange={() => setCustomShip(false)} /> Highest shipping cost among the items</label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 12 }}><input type="radio" checked={customShip} onChange={() => setCustomShip(true)} /> Flat bundle shipping $<input type="number" min="0" step="0.01" value={shipVal} onChange={e => { setShipVal(e.target.value); setCustomShip(true) }} style={{ ...field, width: 80 }} aria-label="Flat bundle shipping" /></label>
        <button type="button" disabled={busy === 'bundles'} onClick={saveBundles} style={{ ...small, opacity: busy === 'bundles' ? 0.6 : 1 }}>Save bundle settings</button>
      </div>
      <CombinedShippingCard rules={combined} flatCents={flatShipCents} busy={busy === 'combined'} onSave={(body) => save('combined', body)} />
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>🏝 Vacation mode</div>
        <div style={{ fontSize: 12, color: '#777', marginBottom: 12, lineHeight: 1.5 }}>While you're away your listings stay visible with an "Away until" banner, but nobody can buy, bid, make offers, and you can't reserve items. Running auctions are not cancelled — they keep counting down. Messages still arrive and get your automatic reply. Vacation mode turns itself off on your return date and the shops' followers are told you're back.</div>
        {liveAuctions.count > 0 && (
          <div style={{ fontSize: 12, color: '#8a5a10', background: '#fff8e6', border: '1px solid #f0d58a', borderRadius: 8, padding: '8px 10px', marginBottom: 10, lineHeight: 1.45 }}>
            You have {liveAuctions.count} live auction{liveAuctions.count === 1 ? '' : 's'}. They will keep running while you're away, but buyers won't be able to bid until you're back.
          </div>
        )}
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, fontWeight: 600, marginBottom: 10 }}><input type="checkbox" checked={vac} onChange={e => setVac(e.target.checked)} /> I'm on vacation</label>
        {vac && (
          <>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Back on (optional)</div>
            <input type="date" value={until} min={new Date().toLocaleDateString('en-CA')} onChange={e => setUntil(e.target.value)} style={{ ...field, marginBottom: 4 }} />
            <div style={{ fontSize: 11, color: '#6b6b6b', marginBottom: 10 }}>Vacation mode ends automatically after this day. Leave blank to stay away until you turn it off.</div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Automatic reply to messages (optional)</div>
            <textarea value={reply} onChange={e => setReply(e.target.value)} maxLength={500} rows={3} placeholder="Hi! I'm away right now and will reply when I'm back." style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 10 }} />
            <AutoReplyEditor template={autoText} on={autoOn} onTemplate={setAutoText} onOn={setAutoOn} shopName={(user && user.name) || ''} until={until ? Math.floor(new Date(until + 'T23:59:59').getTime() / 1000) : null} note={reply} />
            <label className="vacation-hide" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, marginBottom: 10, lineHeight: 1.4 }}><input type="checkbox" name="vacation_hide" checked={vacHide} onChange={e => setVacHide(e.target.checked)} style={{ marginTop: 3 }} /> <span>Also hide my listings from browse and search while I'm away<span style={{ display: 'block', fontSize: 11, color: '#6b6b6b' }}>Leave this off and they stay visible with an "Away until" banner.</span></span></label>
          </>
        )}
        <button type="button" disabled={busy === 'vacation'} onClick={saveVacation} style={{ ...small, opacity: busy === 'vacation' ? 0.6 : 1 }}>Save vacation settings</button>
      </div>
      <ShipFromCard sf={sf} onToast={onToast} />
      <ShippingPresets onToast={onToast} shipFrom={sf.shipFrom} />
      <BuyerProtections onToast={onToast} />
    </div>
  )
}

// Feature 40: my active listings priced well above similar items, each with a one-click "Lower to $X".
export function PriceNudges({ onOpenLot, onLowerPrice, reloadKey }) {
  const [data, setData] = useState(null)
  const [gone, setGone] = useState([])
  useEffect(() => {
    let cancelled = false
    apiFetch('/api/me/price-nudges', { headers: authHeaders() }).then(r => r.json()).then(d => { if (!cancelled && d && !d.error) setData(d) }).catch(() => {})
    return () => { cancelled = true }
  }, [reloadKey])
  const list = ((data && data.nudges) || []).filter(n => !gone.includes(n.id))
  if (!list.length) return null
  return (
    <section aria-labelledby="price-nudges-h" style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
      <div id="price-nudges-h" style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>Priced above market</div>
      <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 8 }}>{list.length === 1 ? 'This listing is' : 'These listings are'} priced well above what similar items go for. Lowering the price tells anyone watching.</div>
      <div style={{ display: 'grid', gap: 8 }}>
        {list.map(n => (
          <PriceNudgeCard key={n.id} nudge={n} title={n.title} thumb={lotThumb(n.image_keys)} onOpen={() => onOpenLot(n.id)}
            onLower={async (cents) => { const ok = await onLowerPrice({ id: n.id, title: n.title }, cents); if (ok) setGone(g => [...g, n.id]) }} />
        ))}
      </div>
    </section>
  )
}

// Feature 40: my sales by source (counts and totals) over a range I pick.
export function SalesBreakdown({ reloadKey }) {
  const [days, setDays] = useState(DEFAULT_RANGE_DAYS)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let cancelled = false
    setErr('')
    apiFetch('/api/me/sales-breakdown?days=' + days, { headers: authHeaders() }).then(r => r.json()).then(d => {
      if (cancelled) return
      if (d && !d.error) setData(d); else setErr((d && d.error) || 'Could not load sales')
    }).catch(() => { if (!cancelled) setErr('Could not load sales') })
    return () => { cancelled = true }
  }, [days, reloadKey])
  const rangeLabel = (SALES_RANGES.find(r => r.days === days) || {}).label
  const chip = (on) => ({ padding: '6px 10px', minHeight: 32, borderRadius: 999, border: '1px solid ' + (on ? '#9E3B12' : '#D7C0A6'), background: on ? '#9E3B12' : '#FBF6EE', color: on ? '#FFF8F2' : '#2A1C12', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })
  const rows = data && data.days === days ? data.rows : null
  const maxTotal = rows ? Math.max(1, ...rows.map(r => r.total)) : 1
  return (
    <section className="sales-breakdown" aria-labelledby="sales-breakdown-h" style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <div id="sales-breakdown-h" style={{ fontSize: 13, fontWeight: 600 }}>Sales by source</div>
        <div role="group" aria-label="Date range" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {SALES_RANGES.map(r => <button key={r.days} type="button" aria-pressed={days === r.days} onClick={() => setDays(r.days)} style={chip(days === r.days)}>{r.label}</button>)}
        </div>
      </div>
      {err ? <div role="alert" style={{ fontSize: 12, color: '#a33' }}>{err}</div> : null}
      {!rows && !err ? <div style={{ fontSize: 12, color: '#6b6b6b' }}>Loading…</div> : null}
      {rows ? (
        <div aria-live="polite">
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <caption className="sr-only">Sales by source over the last {rangeLabel}</caption>
            <thead>
              <tr style={{ color: '#6b6b6b', fontSize: 11 }}>
                <th scope="col" style={{ textAlign: 'left', fontWeight: 600, padding: '4px 0' }}>Source</th>
                <th scope="col" style={{ textAlign: 'right', fontWeight: 600, padding: '4px 6px' }}>Sales</th>
                <th scope="col" style={{ textAlign: 'right', fontWeight: 600, padding: '4px 0' }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key} data-source={r.key} style={{ borderTop: '1px solid #f3f3f3', color: r.count ? '#2A1C12' : '#6b5d50' }}>
                  <th scope="row" style={{ textAlign: 'left', fontWeight: 500, padding: '7px 0' }}>
                    {r.label}
                    <div aria-hidden="true" style={{ height: 4, borderRadius: 2, background: '#f3ece3', marginTop: 4, maxWidth: 180 }}><div style={{ height: 4, borderRadius: 2, background: '#1C4A32', width: (r.total ? Math.max(4, Math.round((r.total / maxTotal) * 100)) : 0) + '%' }} /></div>
                  </th>
                  <td style={{ textAlign: 'right', padding: '7px 6px' }}>{r.count}</td>
                  <td style={{ textAlign: 'right', padding: '7px 0', fontWeight: 600 }}>{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #eee', fontWeight: 700 }}>
                <th scope="row" style={{ textAlign: 'left', padding: '7px 0' }}>All sales</th>
                <td style={{ textAlign: 'right', padding: '7px 6px' }}>{data.count}</td>
                <td style={{ textAlign: 'right', padding: '7px 0' }}>{money(data.total)}</td>
              </tr>
            </tfoot>
          </table>
          {data.count === 0 ? <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 6 }}>No sales in the last {rangeLabel} yet.</div> : <div style={{ fontSize: 11, color: '#6b5d50', marginTop: 6 }}>Item prices, before fees. Refunded orders are left out.</div>}
        </div>
      ) : null}
    </section>
  )
}

export function SellerDashboard({ stats, myLots, onNav, onSell, onOpenLot, onRelist, onLowerPrice, reloadKey, onReloadLots, onToast }) {
  const { narrow } = useMedia()
  if (!stats || stats.error) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>{stats && stats.error ? stats.error : 'Loading dashboard...'}</div>
  const link = { padding: '10px 14px', background: '#fff', border: '1px solid #ddd', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }
  return (
    <div style={{ marginBottom: 16 }}>
      <h1 className="sr-only">Seller dashboard</h1>
      {(stats.to_ship > 0 || stats.pendingOffers > 0 || stats.claims_to_respond > 0 || stats.unanswered_questions > 0) && (
        <div style={{ background: '#fff8e6', border: '1px solid #f0d58a', borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Needs your attention</div>
          {stats.to_ship > 0 && <div onClick={() => onNav('sales')} style={{ fontSize: 13, cursor: 'pointer', marginBottom: 4 }}>📦 {stats.to_ship} {stats.to_ship === 1 ? 'order' : 'orders'} to ship →</div>}
          {stats.claims_to_respond > 0 && <div onClick={() => onNav('claims')} style={{ fontSize: 13, cursor: 'pointer', marginBottom: 4 }}>🛡 {stats.claims_to_respond} buyer {stats.claims_to_respond === 1 ? 'claim needs' : 'claims need'} your response →</div>}
          {stats.unanswered_questions > 0 && <div style={{ fontSize: 13, marginBottom: 4 }}>❓ {stats.unanswered_questions} unanswered {stats.unanswered_questions === 1 ? 'question' : 'questions'} — open the listing to answer</div>}
          {stats.pendingOffers > 0 && <div onClick={() => onNav('offers')} style={{ fontSize: 13, cursor: 'pointer' }}>💬 {stats.pendingOffers} pending {stats.pendingOffers === 1 ? 'offer' : 'offers'} →</div>}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr 1fr' : '1fr 1fr 1fr', gap: 8, marginBottom: 8 }}>
        <StatTile label="Available" value={money(stats.balance)} sub="in your balance" accent="#2a7" />
        <StatTile label="Pending payout" value={money(stats.payout_pending)} sub="held until buyer confirms" />
        <StatTile label="Paid out" value={money(stats.payout_completed)} sub="confirmed orders" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
        <StatTile label="Total sales" value={stats.sales || 0} sub={`${stats.completed || 0} completed`} onClick={() => onNav('sales')} />
        <StatTile label="Revenue (net of fees)" value={money(stats.revenue)} sub="item price; buyer pays the fee" />
        <StatTile label="To ship" value={stats.to_ship || 0} sub={`${stats.in_transit || 0} in transit · ${stats.awaiting_confirmation || 0} awaiting confirmation`} onClick={() => onNav('sales')} />
        <StatTile label="Pending offers" value={stats.pendingOffers || 0} onClick={() => onNav('offers')} />
        <StatTile label="Unanswered questions" value={stats.unanswered_questions || 0} />
        <StatTile label="Active listings" value={stats.active || 0} />
        <StatTile label="Sold listings" value={stats.sold_listings || 0} sub={stats.ended ? `${stats.ended} ended unsold` : undefined} />
        <StatTile label="Listing views" value={(stats.views_total || 0).toLocaleString()} />
        {stats.cancelled > 0 && <StatTile label="Cancelled orders" value={stats.cancelled} sub={stats.seller_cancelled_90d ? `${stats.seller_cancelled_90d} on your side in the last 90 days` : 'none caused by you'} onClick={() => onNav('sales')} />}
        {stats.bundle_orders > 0 && <StatTile label="Bundle orders" value={stats.bundle_orders} sub={`${stats.items_sold || 0} items sold · ${money(stats.bundle_discounts)} in discounts`} />}
      </div>
      <SalesChart daily={stats.daily || []} />
      <SalesBreakdown reloadKey={reloadKey} />
      <SalesExport onToast={onToast} />
      <SecondChanceSection lots={myLots} onOpenLot={onOpenLot} onToast={onToast} onChanged={onReloadLots} />
      {onLowerPrice ? <PriceNudges onOpenLot={onOpenLot} onLowerPrice={onLowerPrice} reloadKey={reloadKey} /> : null}
      {myLots && myLots.some(l => l.status === 'active' && l.health && l.health.hints && l.health.hints.length) && (
        <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Listing health</div>
          {myLots.filter(l => l.status === 'active' && l.health && l.health.hints && l.health.hints.length).slice(0, 8).map(l => (
            <div key={l.id} onClick={() => onOpenLot(l.id)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f3f3f3', cursor: 'pointer' }}>
              <img src={lotThumb(l.image_keys)} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</div>
                <div style={{ fontSize: 11, color: '#8a5a10' }}>{l.health.hints.join(' · ')}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Top listings</div>
        {(stats.top_listings || []).length === 0 && <div style={{ fontSize: 13, color: '#6b6b6b' }}>List something to see how it performs.</div>}
        {(stats.top_listings || []).map(t => (
          <div key={t.id} onClick={() => onOpenLot(t.id)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f3f3f3', cursor: 'pointer' }}>
            <img src={lotThumb(t.image_keys)} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</div>
              <div style={{ fontSize: 11, color: '#6b6b6b' }}>{t.views} views · {t.offers} offers · {t.bids} bids</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{money(t.sold_amount != null ? t.sold_amount : t.price)}</div>
              <div style={{ fontSize: 11, color: t.status === 'sold' ? '#1C7A50' : '#6b6b6b', textTransform: 'capitalize' }}>{t.status}</div>
            </div>
          </div>
        ))}
      </div>
      {stats.stock && ((stats.stock.listings || []).length > 0 || (stats.stock.recent || []).length > 0) && (
        <section className="stock-panel" aria-labelledby="stock-panel-h" style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
          <h2 id="stock-panel-h" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 8px' }}>Stock</h2>
          {(stats.stock.listings || []).map(l => (
            <div key={l.id} className="stock-row" onClick={() => onOpenLot(l.id)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f3f3f3', cursor: 'pointer' }}>
              <img src={lotThumb(l.image_keys)} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</div>
                <div style={{ fontSize: 11, color: '#6b5d50' }}>{l.variant_dims && l.variant_dims.length ? 'Options: ' + l.variant_dims.join(' & ') : 'Multiple quantity'}</div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: l.sold_out || l.quantity <= 2 ? '#7A3B16' : '#1C4A32', whiteSpace: 'nowrap' }}>{l.sold_out ? 'Sold out' : l.quantity + ' left'}</div>
            </div>
          ))}
          {(stats.stock.recent || []).length > 0 && (
            <>
              <h3 style={{ fontSize: 12, fontWeight: 600, color: '#5C4A3A', margin: '10px 0 4px' }}>Latest sales from stock</h3>
              {stats.stock.recent.map(r => (
                <div key={r.order_id + r.lot_id} className="stock-sale" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, padding: '4px 0', borderTop: '1px solid #f3f3f3' }}>
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}{r.line_label ? <span style={{ color: '#5C4A3A' }}> · {r.line_label}</span> : null}</span>
                  <span style={{ fontWeight: 600, flexShrink: 0 }}>{money(r.price)}</span>
                </div>
              ))}
            </>
          )}
        </section>
      )}
      {myLots && myLots.some(l => l.can_relist) && (
        <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Relist ended or refunded items</div>
          {myLots.filter(l => l.can_relist).map(l => (
            <div key={l.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f3f3f3' }}>
              <img src={lotThumb(l.image_keys)} alt="" onClick={() => onOpenLot(l.id)} loading="lazy" decoding="async" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6', cursor: 'pointer' }} />
              <div onClick={() => onOpenLot(l.id)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</div>
                <div style={{ fontSize: 11, color: '#6b6b6b' }}>{l.status === 'sold' ? 'Refunded — ready to relist' : l.closed_reason === 'reserve_not_met' ? 'Reserve not met' : 'Ended unsold'}</div>
              </div>
              <button onClick={() => onRelist(l)} style={{ padding: '8px 12px', background: '#111', color: '#fff', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Relist</button>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => onNav('sales')} style={link}>Orders</button>
        <button onClick={() => onNav('offers')} style={link}>Offers</button>
        <button onClick={() => onNav('messages')} style={link}>Messages</button>
        <button onClick={onSell} style={{ ...link, background: '#111', color: '#fff', border: 'none' }}>+ New listing</button>
      </div>
    </div>
  )
}

function updatedAgo(ts) {
  const t = timeAgo(ts)
  if (!t) return ''
  if (t === 'now') return 'Updated just now'
  return /^\d+[mhd]$/.test(t) ? `Updated ${t} ago` : `Updated ${t}`
}

export const CLAIM_REASONS = [
  ['not_received', "Item didn't arrive"],
  ['not_as_described', 'Not as described'],
  ['damaged', 'Arrived damaged'],
  ['counterfeit', 'Counterfeit / not authentic'],
  ['other', 'Something else'],
]
export const CLAIM_STATUS_LABEL = {
  open: 'Awaiting seller', return_offered: 'Return offered', return_accepted: 'Return in progress', disputed: 'Disputed by seller',
  escalated: 'In Lot-ly review', resolved_refund: 'Refunded', resolved_release: 'Closed, seller paid', withdrawn: 'Withdrawn',
}
export const CLAIM_ACTION_LABEL = {
  refund: 'Accept & refund buyer', offer_return: 'Offer a return', dispute: 'Dispute claim', withdraw: 'Withdraw claim',
  accept_return: 'Accept return offer', escalate: 'Escalate to Lot-ly review',
}

export function ClaimModal({ order, onClose, onDone }) {
  useLockBody()
  const [reason, setReason] = useState('not_received')
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    setError('')
    if (description.trim().length < 5) { setError('Please describe the problem'); return }
    setBusy(true)
    try {
      const urls = []
      for (const file of files.slice(0, 5)) {
        const form = new FormData()
        form.append('file', file)
        const up = await (await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: form })).json()
        if (up.key) urls.push(`${IMG_ORIGIN}/${up.key}`)
      }
      const res = await apiFetch('/api/claims', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ order_id: order.id, reason, description, photo_urls: urls }) })
      const d = await res.json()
      if (d.error) setError(d.error)
      else onDone(d.claim)
    } catch { setError('Could not open the claim') }
    setBusy(false)
  }
  const field = { width: '100%', padding: '12px 14px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14, boxSizing: 'border-box', fontFamily: 'inherit' }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 250, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>🛡 Open a Buyer Protection claim</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        <div style={{ fontSize: 13, color: '#666', marginBottom: 14 }}>{order.title} · {money(order.total)}. The seller's payout is held while the claim is open. If it's resolved in your favor you get a full refund ({money(order.total)}) {order.payment_method === 'stripe' ? 'to your card' : 'to your balance'}.</div>
        <div style={{ display: 'grid', gap: 10 }}>
          <select value={reason} onChange={e => setReason(e.target.value)} style={field}>
            {CLAIM_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <textarea value={description} onChange={e => setDescription(e.target.value)} rows={4} maxLength={2000} placeholder="What went wrong?" style={{ ...field, resize: 'vertical' }} />
          <label style={{ display: 'block', padding: '12px 14px', border: '1px dashed #ccc', borderRadius: 10, textAlign: 'center', cursor: 'pointer', fontSize: 13, color: '#666' }}>
            {files.length ? `${files.length} photo${files.length > 1 ? 's' : ''} selected` : 'Add photos (optional, up to 5)'}
            <input type="file" accept="image/*" multiple onChange={e => setFiles([...e.target.files].slice(0, 5))} style={{ display: 'none' }} />
          </label>
          {error && <div style={{ color: '#c00', fontSize: 13 }}>{error}</div>}
          <button onClick={submit} disabled={busy} style={{ padding: 14, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>{busy ? 'Submitting...' : 'Submit claim'}</button>
        </div>
      </div>
    </div>
  )
}

export function ClaimBadge({ status }) {
  const active = ['open', 'return_offered', 'return_accepted', 'disputed', 'escalated'].includes(status)
  const bad = status === 'resolved_refund'
  return <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 10, background: active ? '#fff3cd' : bad ? '#fde8e8' : '#eee', color: active ? '#8a6100' : bad ? '#a00' : '#555' }}>{CLAIM_STATUS_LABEL[status] || status}</span>
}

export function ClaimList({ claims, loaded, onOpen }) {
  if (loaded && claims.length === 0) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>No claims. If an order goes wrong, open a claim from its order card within 2 days of delivery.</div>
  return (
    <div>
      {claims.map(c => (
        <div key={c.id} onClick={() => onOpen(c.id)} style={{ background: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, border: '1px solid ' + (c.needs_action ? '#f0d58a' : '#eee'), cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.lot_title}</div>
            <ClaimBadge status={c.status} />
          </div>
          <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 2 }}>{c.role === 'seller' ? `Claim by ${c.buyer_name || 'buyer'}` : `Your claim vs ${c.seller_name || 'seller'}`} · {(CLAIM_REASONS.find((r) => r[0] === c.reason) || [])[1] || String(c.reason).replace(/_/g, ' ')} · {updatedAgo(c.updated_at)}</div>
          {c.needs_action && <div style={{ fontSize: 12, color: '#8a6100', fontWeight: 600, marginTop: 4 }}>Needs your response →</div>}
        </div>
      ))}
    </div>
  )
}

export function ClaimDetail({ claimId, onBack, onChanged, admin }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [tracking, setTracking] = useState('')
  const [busy, setBusy] = useState(false)
  const base = '/api/claims/' + claimId
  const load = async () => {
    try {
      const d = await (await apiFetch(base, { headers: authHeaders() })).json()
      if (d.error) setError(d.error); else { setError(''); setData(d) }
    } catch { setError('Could not load claim') }
  }
  useEffect(() => { setData(null); load(); const id = setInterval(() => { if (!document.hidden) load() }, 30000); return () => clearInterval(id) }, [claimId])
  const post = async (path, body) => {
    setBusy(true); setError('')
    try {
      const d = await (await apiFetch(base + path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })).json()
      if (d.error) setError(d.error)
    } catch { setError('Request failed') }
    setBusy(false)
    await load()
    onChanged && onChanged()
  }
  const postReturn = async (action, body = {}) => {
    const retId = data && data.claim && data.claim.return && data.claim.return.id
    if (!retId) return
    setBusy(true); setError('')
    try {
      const d = await (await apiFetch('/api/returns/' + retId + '/action', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ action, ...body }) })).json()
      if (d.error) setError(d.error)
    } catch { setError('Request failed') }
    setBusy(false)
    setTracking('')
    await load()
    onChanged && onChanged()
  }
  const c = data && data.claim
  const msgs = data ? data.messages : []
  const btn = (bg, fg) => ({ padding: '10px 14px', background: bg, color: fg, border: bg === '#fff' ? '1px solid #ddd' : 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' })
  const closed = c && !['open', 'return_offered', 'return_accepted', 'disputed', 'escalated'].includes(c.status)
  return (
    <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 12, borderBottom: '1px solid #eee' }}>
        <button onClick={onBack} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', padding: '0 6px' }}>‹</button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c ? c.lot_title : 'Loading...'}</div>
          {c && <div style={{ fontSize: 12, color: '#6b6b6b' }}>{String(c.reason).replace(/_/g, ' ')} · {money(c.order_total)} · {c.buyer_name || 'Buyer'} vs {c.seller_name || 'Seller'}</div>}
        </div>
        {c && <ClaimBadge status={c.status} />}
      </div>
      {c && (
        <div style={{ padding: 12, fontSize: 13, background: '#faf9f7', borderBottom: '1px solid #eee' }}>
          {(c.status === 'resolved_refund' || c.status === 'resolved_release' || c.status === 'withdrawn') ? (
            <div>{c.status === 'resolved_refund' ? `Resolved: buyer refunded ${money(c.order_total)}.` : c.status === 'resolved_release' ? 'Resolved: funds released to the seller.' : 'The buyer withdrew this claim.'}</div>
          ) : <div>Payout is on hold until this claim is resolved. {c.status === 'escalated' ? 'Lot-ly will review and make a final decision.' : ''}</div>}
          {c.photo_urls.length > 0 && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {c.photo_urls.map(u => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} /></a>)}
            </div>
          )}
        </div>
      )}
      {c && c.return && (c.status === 'return_accepted' || c.return.status === 'shipped' || c.return.status === 'refunded' || c.return.tracking_number) && (
        <div style={{ padding: 12, borderBottom: '1px solid #eee', background: '#fff' }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Return shipping</div>
          {c.return.status === 'accepted' && c.role === 'buyer' ? (
            <>
              <div style={{ fontSize: 13, color: '#555', marginBottom: 8, lineHeight: 1.45 }}>Ship the item back to the seller, then add the tracking number here. The seller refunds you once it arrives.</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input value={tracking} onChange={e => setTracking(e.target.value)} placeholder="Return tracking number" aria-label="Return tracking number" style={{ flex: 1, minWidth: 180, boxSizing: 'border-box', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14 }} />
                <button type="button" disabled={busy || !tracking.trim()} onClick={() => postReturn('ship', { tracking_number: tracking.trim() })} style={{ padding: '10px 14px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', opacity: busy || !tracking.trim() ? 0.6 : 1 }}>Add tracking</button>
              </div>
            </>
          ) : null}
          {c.return.status === 'accepted' && c.role !== 'buyer' ? (
            <div style={{ fontSize: 13, color: '#555', lineHeight: 1.45 }}>Waiting for the buyer to ship the item back and add tracking. You can still refund them now if you don't need the item returned.</div>
          ) : null}
          {(c.return.status === 'shipped' || c.return.tracking_number) && c.return.status !== 'accepted' ? (
            <div style={{ fontSize: 13, color: '#555', lineHeight: 1.45, marginBottom: c.return.status === 'shipped' && c.role === 'seller' ? 8 : 0 }}>
              Tracking {c.return.tracking_url ? <a href={c.return.tracking_url} target="_blank" rel="noreferrer" style={{ color: '#1b6b45' }}>{c.return.tracking_number}</a> : <b>{c.return.tracking_number}</b>}
              {c.return.carrier ? ` (${c.return.carrier})` : ''}.
              {c.return.status === 'shipped' && c.role === 'seller' ? ' Confirm you received it to refund the buyer.' : ''}
              {c.return.status === 'refunded' ? ' The buyer has been refunded.' : ''}
            </div>
          ) : null}
          {c.return.status === 'shipped' && c.role === 'seller' ? (
            <button type="button" disabled={busy} onClick={() => { if (!confirm('Confirm you received the returned item? This refunds the buyer and closes the claim.')) return; postReturn('receive') }} style={{ padding: '10px 14px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Confirm return received</button>
          ) : null}
        </div>
      )}
      <div style={{ maxHeight: 320, overflowY: 'auto', padding: 12 }}>
        {msgs.map(m => m.kind === 'event' ? (
          <div key={m.id} style={{ textAlign: 'center', fontSize: 11, color: '#999', margin: '8px 0' }}>{m.body} · {fmtDate(m.created_at)}</div>
        ) : (
          <div key={m.id} style={{ display: 'flex', justifyContent: m.mine ? 'flex-end' : 'flex-start', marginBottom: 6 }}>
            <div style={{ maxWidth: '80%' }}>
              <div style={{ fontSize: 10, color: '#aaa', textAlign: m.mine ? 'right' : 'left', textTransform: 'capitalize' }}>{m.role}</div>
              <div style={{ background: m.mine ? '#111' : '#f3f3f3', color: m.mine ? '#fff' : '#111', borderRadius: 14, padding: '8px 12px', fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.body}</div>
              <div style={{ fontSize: 10, color: '#aaa', textAlign: m.mine ? 'right' : 'left' }}>{fmtDate(m.created_at)}</div>
            </div>
          </div>
        ))}
      </div>
      {error && <div style={{ color: '#c00', fontSize: 12, padding: '0 12px 8px' }}>{error}</div>}
      {c && c.actions.length > 0 && (
        <div style={{ padding: 12, borderTop: '1px solid #eee' }}>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Optional note with your action" style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 13, marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {c.actions.filter(a => a !== 'resolve').map(a => (
              <button key={a} disabled={busy} onClick={() => { if (a === 'refund' && !confirm(`Refund the buyer ${money(c.order_total)}? This can't be undone.`)) return; post('/action', { action: a, note }); setNote('') }} style={a === 'refund' ? btn('#c00', '#fff') : a === 'withdraw' || a === 'escalate' || a === 'dispute' ? btn('#fff', '#111') : btn('#111', '#fff')}>{CLAIM_ACTION_LABEL[a]}</button>
            ))}
            {c.actions.includes('resolve') && (
              <>
                <button disabled={busy} onClick={() => { if (confirm(`Refund buyer ${money(c.order_total)}? Seller gets nothing.`)) { post('/resolve', { outcome: 'refund', note }); setNote('') } }} style={btn('#c00', '#fff')}>Refund buyer</button>
                <button disabled={busy} onClick={() => { if (confirm(`Release ${money(c.order_amount)} to the seller?`)) { post('/resolve', { outcome: 'release', note }); setNote('') } }} style={btn('#2a7', '#fff')}>Release to seller</button>
              </>
            )}
          </div>
        </div>
      )}
      {c && !closed && (
        <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid #eee' }}>
          <textarea value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) { post('/messages', { body: text }); setText('') } } }} rows={1} maxLength={2000} placeholder="Write a message..." style={{ flex: 1, resize: 'none', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 14, fontFamily: 'inherit' }} />
          <button onClick={() => { if (text.trim()) { post('/messages', { body: text }); setText('') } }} disabled={busy || !text.trim()} style={{ padding: '0 18px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 600, opacity: busy || !text.trim() ? 0.5 : 1 }}>Send</button>
        </div>
      )}
    </div>
  )
}

