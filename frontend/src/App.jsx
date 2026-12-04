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

function LotDetail({ lot, onClose, onBid, watched, onWatch }) {
  const [amount, setAmount] = useState('')
  const [idx, setIdx] = useState(0)
  if (!lot) return null
  const list = (lot.image_keys || '').split(',').filter(Boolean)
  const prev = () => setIdx(i => (i - 1 + Math.max(list.length, 1)) % Math.max(list.length, 1))
  const next = () => setIdx(i => (i + 1) % Math.max(list.length, 1))
  const imgSrc = list.length > 0 ? `${API}/api/image/${list[idx]}` : PLACEHOLDERS[0]
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ height: 340, background: '#f5f5f5', position: 'relative' }}>
          <img src={imgSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <button onClick={onClose} style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>×</button>
          <button onClick={() => onWatch && onWatch(lot.id)} style={{ position: 'absolute', top: 12, left: 12, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 16, cursor: 'pointer' }}>{watched ? '♥' : '♡'}</button>
          {list.length > 1 && (
            <>
              <button onClick={prev} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>‹</button>
              <button onClick={next} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>›</button>
            </>
          )}
        </div>
        <div style={{ padding: 24 }}>
          <div style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>{lot.title}</div>
          {lot.brand && <div style={{ fontSize: 14, color: '#888', marginBottom: 20 }}>{lot.brand}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 12, color: '#999' }}>{lot.status === 'ended' ? 'Sold for' : 'Current bid'}</div>
              <div style={{ fontSize: 32, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(2)}</div>
            </div>
            {lot.status !== 'ended' && <div style={{ fontSize: 14, color: '#a67c52', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>}
          </div>
          {lot.status !== 'ended' && (
            <div style={{ display: 'flex', gap: 10 }}>
              <input type="number" step="0.01" placeholder="Your bid" value={amount} onChange={e => setAmount(e.target.value)} style={{ flex: 1, padding: '16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16 }} />
              <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '16px 32px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Bid</button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function LotCard({ lot, onClick, watched, onWatch }) {
  const h = 110 + (lot.id.charCodeAt(lot.id.length - 1) % 100)
  const imgSrc = lot.image_keys ? `${API}/api/image/${lot.image_keys.split(',')[0]}` : PLACEHOLDERS[0]
  return (
    <div onClick={onClick} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, overflow: 'hidden', cursor: 'pointer' }}>
      <div style={{ height: h, background: '#f0ebe6', position: 'relative' }}>
        <img src={imgSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        {lot.status === 'ended' && <div style={{ position: 'absolute', top: 8, left: 8, background: '#111', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>Sold</div>}
        <button onClick={e => { e.stopPropagation(); onWatch(lot.id) }} style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 28, height: 28, fontSize: 14, cursor: 'pointer' }}>
          {watched ? '♥' : '♡'}
        </button>
      </div>
      <div style={{ padding: '10px 10px 12px' }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{lot.title}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(0)}</div>
          {lot.status !== 'ended' && <div style={{ fontSize: 11, color: '#a67c52' }}><Countdown endsAt={lot.ends_at} /></div>}
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [lots, setLots] = useState([])
  const [ended, setEnded] = useState([])
  const [selected, setSelected] = useState(null)
  const [cat, setCat] = useState('All')
  const [search, setSearch] = useState('')
  const [watch, setWatch] = useState(() => {
    try { return JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { return [] }
  })
  const [toast, setToast] = useState('')
  const [tab, setTab] = useState('home')
  const [showCreate, setShowCreate] = useState(false)

  useEffect(() => {
    fetch(API + '/api/lots').then(r => r.json()).then(d => setLots(d.lots || [])).catch(() => {})
    fetch(API + '/api/lots?status=ended').then(r => r.json()).then(d => setEnded(d.lots || [])).catch(() => {})
  }, [])

  const toggleWatch = (id) => {
    setWatch(w => {
      const next = w.includes(id) ? w.filter(x => x !== id) : [...w, id]
      localStorage.setItem('lotly-watch', JSON.stringify(next))
      return next
    })
  }

  const placeBid = async (lotId, amount) => {
    if (!amount) return
    const res = await fetch(API + '/api/bids', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lot_id: lotId, amount }) })
    const data = await res.json()
    setToast(data.error || 'Bid placed')
    setTimeout(() => setToast(''), 2000)
    setSelected(null)
  }

  let filtered = lots.filter(l => {
    const text = (l.title + ' ' + (l.brand || '')).toLowerCase()
    const matchSearch = !search || text.includes(search.toLowerCase())
    if (cat === 'All') return matchSearch
    const keywords = CAT_KEYWORDS[cat] || []
    return matchSearch && keywords.some(k => text.includes(k))
  })

  if (tab === 'watchlist') filtered = filtered.filter(l => watch.includes(l.id))
  if (tab === 'auctions') filtered = ended

  const colCount = 4
  const cols = Array.from({ length: colCount }, () => [])
  filtered.forEach((lot, i) => cols[i % colCount].push(lot))

  return (
    <div style={{ fontFamily: 'system-ui', background: '#faf9f7', minHeight: '100vh', color: '#1a1a1a' }}>
      <header style={{ background: '#0f0f0f', color: '#fff', padding: '20px 20px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.8px' }}>Lot-ly</div>
            <div style={{ fontSize: 13, color: '#bbb', marginTop: 4, letterSpacing: '1px' }}>BID. WIN. OWN.</div>
          </div>
        </div>
        <div style={{ marginTop: 16, background: '#1c1c1c', borderRadius: 12, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: '#666' }}>🔍</span>
          <input placeholder="Search auctions..." value={search} onChange={e => setSearch(e.target.value)} style={{ flex: 1, background: 'transparent', border: 'none', color: '#fff', fontSize: 14, outline: 'none' }} />
        </div>
      </header>

      <div style={{ background: '#0f0f0f', padding: '0 20px 16px', display: 'flex', gap: 20, overflowX: 'auto' }}>
        {CATS.map(c => (
          <div key={c} onClick={() => setCat(c)} style={{ color: c === cat ? '#fff' : '#777', fontSize: 14, fontWeight: c === cat ? 600 : 400, whiteSpace: 'nowrap', cursor: 'pointer', paddingBottom: 4, borderBottom: c === cat ? '2px solid #fff' : 'none' }}>
            {c}
          </div>
        ))}
      </div>

      <div style={{ background: '#faf9f7', borderRadius: '24px 24px 0 0', marginTop: -4, padding: '16px 12px 100px' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {col.map(lot => (
                <LotCard key={lot.id} lot={lot} onClick={() => setSelected(lot)} watched={watch.includes(lot.id)} onWatch={toggleWatch} />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid #eee', display: 'flex', justifyContent: 'space-around', padding: '12px 0 28px' }}>
        {['Home', 'Auctions', 'Sell', 'Watchlist', 'Account'].map((item, i) => (
          <div key={item} onClick={() => i === 2 ? setShowCreate(true) : setTab(item.toLowerCase())} style={{ textAlign: 'center', color: (i !== 2 && tab === item.toLowerCase()) ? '#111' : '#aaa', fontSize: 11, cursor: 'pointer' }}>
            <div style={{ fontSize: 20, marginBottom: 2 }}>{['🏠', '🔨', '+', '♡', '👤'][i]}</div>
            {item}
          </div>
        ))}
      </div>

      <LotDetail lot={selected} onClose={() => setSelected(null)} onBid={placeBid} watched={selected && watch.includes(selected.id)} onWatch={toggleWatch} />
      {toast && <div style={{ position: 'fixed', bottom: 100, left: '50%', transform: 'translateX(-50%)', background: '#111', color: '#fff', padding: '12px 20px', borderRadius: 12 }}>{toast}</div>}
      {showCreate && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={() => setShowCreate(false)}>
          <div style={{ background: '#fff', borderRadius: 20, maxWidth: 400, width: '100%', padding: 24 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 16 }}>List a lot</div>
            <input id="sell-title" placeholder="Title" style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15 }} />
            <input id="sell-brand" placeholder="Brand" style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15 }} />
            <input id="sell-bid" type="number" placeholder="Starting bid" defaultValue="10" style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 16, fontSize: 15 }} />
            <button onClick={async () => {
              const title = document.getElementById('sell-title').value
              const brand = document.getElementById('sell-brand').value
              const bid = document.getElementById('sell-bid').value
              if (!title) return
              await fetch(API + '/api/lots', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, brand, starting_bid: Math.round(parseFloat(bid) * 100) }) })
              setShowCreate(false)
              setToast('Lot listed')
              setTimeout(() => location.reload(), 1000)
            }} style={{ width: '100%', padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600 }}>List lot</button>
          </div>
        </div>
      )}
    </div>
  )
}
