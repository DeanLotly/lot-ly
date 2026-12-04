import { useEffect, useState } from 'react'

const API = 'https://lot-ly-api.dean-holdings-fcc.workers.dev'
const CATS = ['All', 'Home & Design', 'Watches', 'Art', 'Fashion']
const CAT_KEYWORDS = {
  'Home & Design': ['chair', 'table', 'lamp', 'vase', 'desk', 'tray', 'bowl'],
  'Watches': ['watch', 'rolex', 'submariner'],
  'Art': ['art', 'abstract', 'print', 'composition', 'canvas'],
  'Fashion': ['jacket', 'coat', 'scarf', 'shirt', 'ring', 'necklace'],
}
const PLACEHOLDERS = [
  'https://images.unsplash.com/photo-1618220179428-22790b461013?w=600',
  'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?w=600',
  'https://images.unsplash.com/photo-1503602642458-232111445657?w=600',
  'https://images.unsplash.com/photo-1493663284031-b7e3aefcae8e?w=600',
]

function Countdown({ endsAt }) {
  const [time, setTime] = useState('')
  useEffect(() => {
    const update = () => {
      const diff = endsAt * 1000 - Date.now()
      if (diff <= 0) return setTime('Ended')
      const h = Math.floor(diff / 3600000)
      const m = Math.floor((diff % 3600000) / 60000)
      const s = Math.floor((diff % 60000) / 1000)
      setTime(`${h}h ${m}m ${s}s`)
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [endsAt])
  return <span>{time}</span>
}

function statusFor(lot) {
  const left = lot.ends_at * 1000 - Date.now()
  if (left < 3600000) return { label: 'Ending soon', color: '#b45309' }
  if (left > 86400000 * 2) return { label: 'New', color: '#166534' }
  return null
}

function Toast({ msg, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2200)
    return () => clearTimeout(t)
  }, [onDone])
  if (!msg) return null
  return (
    <div style={{ position: 'fixed', bottom: 100, left: '50%', transform: 'translateX(-50%)', background: '#111', color: '#fff', padding: '12px 20px', borderRadius: 12, fontSize: 14, fontWeight: 500, zIndex: 300, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}>
      {msg}
    </div>
  )
}

function LotDetail({ lot, onClose, onBid }) {
  const [amount, setAmount] = useState('')
  const [idx, setIdx] = useState(0)
  const [bids, setBids] = useState([])
  useEffect(() => {
    if (!lot) return
    setIdx(0)
    fetch(API + '/api/lots/' + lot.id + '/bids')
      .then(r => r.json())
      .then(d => setBids(d.bids || []))
      .catch(() => setBids([]))
  }, [lot])
  if (!lot) return null
  const list = (lot.image_keys || '').split(',').filter(Boolean)
  const prev = () => setIdx(i => (i - 1 + Math.max(list.length, 1)) % Math.max(list.length, 1))
  const next = () => setIdx(i => (i + 1) % Math.max(list.length, 1))
  const imgSrc = list.length > 0 ? `${API}/api/image/${list[idx]}` : PLACEHOLDERS[0]
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto', boxShadow: '0 24px 80px rgba(0,0,0,0.3)' }} onClick={e => e.stopPropagation()}>
        <div style={{ height: 340, background: '#f5f5f5', position: 'relative' }}>
          <img src={imgSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <button onClick={onClose} style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>×</button>
          {list.length > 1 && (
            <>
              <button onClick={prev} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>‹</button>
              <button onClick={next} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>›</button>
              <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 4 }}>
                {list.map((_, i) => <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: i === idx ? '#111' : 'rgba(255,255,255,0.7)' }} />)}
              </div>
            </>
          )}
        </div>
        <div style={{ padding: 24 }}>
          <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.3px', marginBottom: 4 }}>{lot.title}</div>
          {lot.brand && <div style={{ fontSize: 14, color: '#888', marginBottom: 20 }}>{lot.brand}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 12, color: '#999', marginBottom: 2 }}>Current bid</div>
              <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.5px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
            </div>
            <div style={{ fontSize: 14, color: '#a67c52', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
            <input
              type="number"
              step="0.01"
              placeholder="Your bid"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              style={{ flex: 1, padding: '16px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, outline: 'none' }}
            />
            <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '16px 32px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>Bid</button>
          </div>
          {bids.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: '#666' }}>Recent bids</div>
              {bids.slice(0, 5).map(b => (
                <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 0', borderBottom: '1px solid #f5f5f5' }}>
                  <span style={{ color: '#888' }}>{b.bidder_id}</span>
                  <span style={{ fontWeight: 600 }}>${(b.amount / 100).toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CreateModal({ onClose, onCreate }) {
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [bid, setBid] = useState('10')
  const [hours, setHours] = useState('24')
  const [images, setImages] = useState([])
  const [previews, setPreviews] = useState([])
  const [uploading, setUploading] = useState(false)

  const onFiles = (e) => {
    const files = [...e.target.files]
    setImages(files)
    setPreviews(files.map(f => URL.createObjectURL(f)))
  }

  const submit = async (e) => {
    e.preventDefault()
    setUploading(true)
    await onCreate({ title, brand, bid, hours, images })
    setUploading(false)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>List a lot</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <div>
            <label style={{ display: 'block', padding: '14px 16px', border: '1px dashed #ccc', borderRadius: 12, textAlign: 'center', cursor: 'pointer', fontSize: 14, color: '#666' }}>
              {images.length ? `${images.length} photo${images.length > 1 ? 's' : ''} selected` : 'Add photos'}
              <input type="file" accept="image/*" multiple onChange={onFiles} style={{ display: 'none' }} />
            </label>
            {previews.length > 0 && (
              <div style={{ display: 'flex', gap: 8, marginTop: 10, overflowX: 'auto' }}>
                {previews.map((p, i) => <img key={i} src={p} alt="" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8 }} />)}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input type="number" step="0.01" placeholder="Starting bid" value={bid} onChange={e => setBid(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
            <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="1">1h</option>
              <option value="24">24h</option>
              <option value="72">3d</option>
              <option value="168">7d</option>
            </select>
          </div>
          <button type="submit" disabled={uploading} style={{ padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
            {uploading ? 'Uploading...' : 'List lot'}
          </button>
        </div>
      </form>
    </div>
  )
}

function LotCard({ lot, onClick, watched, onWatch }) {
  const [hover, setHover] = useState(false)
  const h = 110 + (lot.id.charCodeAt(lot.id.length - 1) % 100)
  const ph = PLACEHOLDERS[lot.id.charCodeAt(0) % PLACEHOLDERS.length]
  const imgSrc = lot.image_keys ? `${API}/api/image/${lot.image_keys.split(',')[0]}` : ph
  const status = statusFor(lot)
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: '#fff',
        border: '1px solid #eee',
        borderRadius: 12,
        overflow: 'hidden',
        cursor: 'pointer',
        transform: hover ? 'translateY(-3px)' : 'none',
        boxShadow: hover ? '0 12px 32px rgba(0,0,0,0.1)' : '0 1px 3px rgba(0,0,0,0.04)',
        transition: 'transform 0.15s, box-shadow 0.15s',
        position: 'relative'
      }}
    >
      <div style={{ height: h, background: '#f0ebe6', position: 'relative' }}>
        <img src={imgSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        {status && <div style={{ position: 'absolute', top: 8, left: 8, background: status.color, color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>{status.label}</div>}
        <button onClick={e => { e.stopPropagation(); onWatch(lot.id) }} style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 28, height: 28, fontSize: 14, cursor: 'pointer' }}>
          {watched ? '♥' : '♡'}
        </button>
      </div>
      <div style={{ padding: '10px 10px 12px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2, letterSpacing: '-0.1px' }}>{lot.title}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }}>
          <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.3px' }}>${(lot.current_bid / 100).toFixed(0)}</div>
          <div style={{ fontSize: 11, color: '#a67c52', fontWeight: 500 }}><Countdown endsAt={lot.ends_at} /></div>
        </div>
        {lot.bid_count > 0 && <div style={{ fontSize: 11, color: '#999', marginTop: 4 }}>{lot.bid_count} bid{lot.bid_count > 1 ? 's' : ''}</div>}
      </div>
    </div>
  )
}

export default function App() {
  const [lots, setLots] = useState([])
  const [selected, setSelected] = useState(null)
  const [cat, setCat] = useState('All')
  const [search, setSearch] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [toast, setToast] = useState('')
  const [sort, setSort] = useState('ending')
  const [watch, setWatch] = useState(() => {
    try { return JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { return [] }
  })

  const loadLots = () => {
    fetch(API + '/api/lots')
      .then(r => r.json())
      .then(data => setLots(data.lots || []))
      .catch(() => setLots([]))
  }

  useEffect(() => { loadLots() }, [])

  const toggleWatch = (id) => {
    setWatch(w => {
      const next = w.includes(id) ? w.filter(x => x !== id) : [...w, id]
      localStorage.setItem('lotly-watch', JSON.stringify(next))
      return next
    })
  }

  const createLot = async ({ title, brand, bid, hours, images }) => {
    try {
      const ends_at = Math.floor(Date.now() / 1000) + (parseInt(hours) * 3600)
      const keys = []
      for (const file of images) {
        const form = new FormData()
        form.append('file', file)
        const up = await fetch(API + '/api/upload', { method: 'POST', body: form })
        const upData = await up.json()
        if (upData.key) keys.push(upData.key)
      }
      await fetch(API + '/api/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          brand,
          starting_bid: Math.round(parseFloat(bid) * 100),
          ends_at,
          image_key: keys.join(',')
        })
      })
      setShowCreate(false)
      setToast('Lot listed')
      loadLots()
    } catch (err) {
      setToast('Error listing')
    }
  }

  const placeBid = async (lotId, amount) => {
    if (!amount) return
    const res = await fetch(API + '/api/bids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lot_id: lotId, amount })
    })
    const data = await res.json()
    if (data.error) setToast(data.error)
    else {
      setToast('Bid placed')
      loadLots()
      setSelected(null)
    }
  }

  let filtered = lots.filter(l => {
    const text = (l.title + ' ' + (l.brand || '')).toLowerCase()
    const matchSearch = !search || text.includes(search.toLowerCase())
    if (cat === 'All') return matchSearch
    const keywords = CAT_KEYWORDS[cat] || []
    const matchCat = keywords.some(k => text.includes(k))
    return matchSearch && matchCat
  })

  if (sort === 'ending') filtered = [...filtered].sort((a, b) => a.ends_at - b.ends_at)
  if (sort === 'new') filtered = [...filtered].sort((a, b) => b.created_at - a.created_at)
  if (sort === 'price') filtered = [...filtered].sort((a, b) => b.current_bid - a.current_bid)

  const featured = filtered[0]
  const rest = filtered.slice(1)
  const colCount = 4
  const cols = Array.from({ length: colCount }, () => [])
  rest.forEach((lot, i) => cols[i % colCount].push(lot))

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', background: '#faf9f7', minHeight: '100vh', color: '#1a1a1a' }}>
      <header style={{ background: '#0f0f0f', color: '#fff', padding: '20px 20px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.8px' }}>Lot-ly</div>
            <div style={{ fontSize: 13, color: '#bbb', marginTop: 4, letterSpacing: '1px', fontWeight: 500 }}>BID. WIN. OWN.</div>
          </div>
          <button onClick={() => setShowCreate(true)} style={{ padding: '9px 16px', background: '#fff', color: '#111', border: 'none', borderRadius: 20, fontSize: 13, fontWeight: 600 }}>
            Sell
          </button>
        </div>
        <div style={{ marginTop: 16, background: '#1c1c1c', borderRadius: 12, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: '#666' }}>🔍</span>
          <input
            placeholder="Search auctions..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ flex: 1, background: 'transparent', border: 'none', color: '#fff', fontSize: 14, outline: 'none' }}
          />
        </div>
      </header>

      <div style={{ background: '#0f0f0f', padding: '0 20px 16px', display: 'flex', gap: 20, overflowX: 'auto' }}>
        {CATS.map(c => (
          <div key={c} onClick={() => setCat(c)} style={{ color: c === cat ? '#fff' : '#777', fontSize: 14, fontWeight: c === cat ? 600 : 400, whiteSpace: 'nowrap', cursor: 'pointer', paddingBottom: 4, borderBottom: c === cat ? '2px solid #fff' : 'none' }}>
            {c}
          </div>
        ))}
      </div>

      <div style={{ background: '#faf9f7', borderRadius: '24px 24px 0 0', marginTop: -4, padding: '16px 12px 100px', minHeight: '60vh' }}>
        <div style={{ display: 'flex', gap: 12, marginBottom: 14, fontSize: 13 }}>
          {[['ending', 'Ending soon'], ['new', 'Newest'], ['price', 'Highest bid']].map(([k, label]) => (
            <div key={k} onClick={() => setSort(k)} style={{ color: sort === k ? '#111' : '#999', fontWeight: sort === k ? 600 : 400, cursor: 'pointer', paddingBottom: 2, borderBottom: sort === k ? '2px solid #111' : 'none' }}>
              {label}
            </div>
          ))}
        </div>

        {featured && (
          <div onClick={() => setSelected(featured)} style={{ display: 'flex', gap: 16, background: '#fff', borderRadius: 16, overflow: 'hidden', marginBottom: 16, cursor: 'pointer', border: '1px solid #eee' }}>
            <div style={{ width: 280, height: 180, background: '#f0ebe6', flexShrink: 0, position: 'relative' }}>
              <img src={featured.image_keys ? `${API}/api/image/${featured.image_keys.split(',')[0]}` : PLACEHOLDERS[0]} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              <button onClick={e => { e.stopPropagation(); toggleWatch(featured.id) }} style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 16, cursor: 'pointer' }}>
                {watch.includes(featured.id) ? '♥' : '♡'}
              </button>
            </div>
            <div style={{ padding: '20px 20px 20px 0', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <div style={{ fontSize: 11, color: '#a67c52', fontWeight: 600, marginBottom: 6, letterSpacing: '0.5px' }}>FEATURED</div>
              <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.3px', marginBottom: 4 }}>{featured.title}</div>
              {featured.brand && <div style={{ fontSize: 14, color: '#888', marginBottom: 12 }}>{featured.brand}</div>}
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <div style={{ fontSize: 24, fontWeight: 700 }}>${(featured.current_bid / 100).toFixed(0)}</div>
                <div style={{ fontSize: 14, color: '#a67c52', fontWeight: 500 }}><Countdown endsAt={featured.ends_at} /></div>
              </div>
              {featured.bid_count > 0 && <div style={{ fontSize: 13, color: '#999', marginTop: 6 }}>{featured.bid_count} bid{featured.bid_count > 1 ? 's' : ''}</div>}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {col.map(lot => (
                <LotCard key={lot.id} lot={lot} onClick={() => setSelected(lot)} watched={watch.includes(lot.id)} onWatch={toggleWatch} />
              ))}
            </div>
          ))}
        </div>

        {filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: '80px 20px' }}>
            <img src={PLACEHOLDERS[0]} alt="" style={{ width: 140, height: 140, objectFit: 'cover', borderRadius: 16, marginBottom: 16, opacity: 0.7 }} />
            <div style={{ color: '#666', fontSize: 16, fontWeight: 500, marginBottom: 8 }}>No lots right now</div>
            <div style={{ color: '#aaa', fontSize: 14, marginBottom: 16 }}>Be the first to list something</div>
            <button onClick={() => setShowCreate(true)} style={{ padding: '10px 20px', background: '#111', color: '#fff', border: 'none', borderRadius: 20, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Sell a lot</button>
          </div>
        )}
      </div>

      <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid #eee', display: 'flex', justifyContent: 'space-around', padding: '12px 0 28px' }}>
        {['Home', 'Auctions', 'Sell', 'Watchlist', 'Account'].map((item, i) => (
          <div key={item} onClick={() => i === 2 && setShowCreate(true)} style={{ textAlign: 'center', color: i === 0 ? '#111' : '#aaa', fontSize: 11, cursor: i === 2 ? 'pointer' : 'default' }}>
            <div style={{ fontSize: 20, marginBottom: 2 }}>{['🏠', '🔨', '+', '♡', '👤'][i]}</div>
            {item}
          </div>
        ))}
      </div>

      <LotDetail lot={selected} onClose={() => setSelected(null)} onBid={placeBid} />
      {showCreate && <CreateModal onClose={() => setShowCreate(false)} onCreate={createLot} />}
      <Toast msg={toast} onDone={() => setToast('')} />
    </div>
  )
}
