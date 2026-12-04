import { useEffect, useState } from 'react'

const API = 'https://lot-ly-api.dean-holdings-fcc.workers.dev'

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

function ImageGallery({ keys, height = 180 }) {
  const [idx, setIdx] = useState(0)
  if (!keys) return <div style={{ width: height, height, background: '#f5f5f5', flexShrink: 0 }} />
  const list = keys.split(',').filter(Boolean)
  if (list.length === 0) return <div style={{ width: height, height, background: '#f5f5f5', flexShrink: 0 }} />
  return (
    <div style={{ width: height, height, background: '#f5f5f5', flexShrink: 0, position: 'relative' }}>
      <img src={`${API}/api/image/${list[idx]}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
    </div>
  )
}

function LotDetail({ lot, onClose, onBid }) {
  const [amount, setAmount] = useState('')
  const [idx, setIdx] = useState(0)
  if (!lot) return null
  const list = (lot.image_keys || '').split(',').filter(Boolean)
  const prev = () => setIdx(i => (i - 1 + list.length) % list.length)
  const next = () => setIdx(i => (i + 1) % list.length)
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 16, maxWidth: 480, width: '100%', maxHeight: '92vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ position: 'relative', height: 320, background: '#f5f5f5' }}>
          {list.length > 0 && <img src={`${API}/api/image/${list[idx]}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          {list.length > 1 && (
            <>
              <button onClick={prev} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.95)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>‹</button>
              <button onClick={next} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.95)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer' }}>›</button>
            </>
          )}
        </div>
        <div style={{ padding: 24 }}>
          <div style={{ fontSize: 22, fontWeight: 600, marginBottom: 4 }}>{lot.title}</div>
          {lot.brand && <div style={{ fontSize: 14, color: '#888', marginBottom: 20 }}>{lot.brand}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 24 }}>
            <div>
              <div style={{ fontSize: 12, color: '#888', marginBottom: 2 }}>Current bid</div>
              <div style={{ fontSize: 28, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(2)}</div>
            </div>
            <div style={{ fontSize: 14, color: '#b45309', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              type="number"
              step="0.01"
              placeholder="Your bid"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              style={{ padding: '13px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, flex: 1, outline: 'none' }}
            />
            <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '13px 24px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 600 }}>
              Bid
            </button>
          </div>
          <button onClick={onClose} style={{ marginTop: 16, padding: '8px', background: 'transparent', border: 'none', color: '#aaa', fontSize: 13, width: '100%' }}>Close</button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [lots, setLots] = useState([])
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [bid, setBid] = useState('10')
  const [hours, setHours] = useState('24')
  const [images, setImages] = useState([])
  const [showCreate, setShowCreate] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [selected, setSelected] = useState(null)
  const [search, setSearch] = useState('')

  const loadLots = () => {
    fetch(API + '/api/lots')
      .then(r => r.json())
      .then(data => setLots(data.lots || []))
      .catch(() => setLots([]))
  }

  useEffect(() => { loadLots() }, [])

  const createLot = async (e) => {
    e.preventDefault()
    setUploading(true)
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
      setTitle('')
      setBrand('')
      setImages([])
      setShowCreate(false)
      loadLots()
    } catch (err) {
      alert('Error: ' + err.message)
    }
    setUploading(false)
  }

  const placeBid = async (lotId, amount) => {
    if (!amount) return
    const res = await fetch(API + '/api/bids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lot_id: lotId, amount })
    })
    const data = await res.json()
    if (data.error) alert(data.error)
    else {
      loadLots()
      setSelected(null)
    }
  }

  const filtered = lots.filter(l => !search || l.title.toLowerCase().includes(search.toLowerCase()) || (l.brand || '').toLowerCase().includes(search.toLowerCase()))

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', background: '#fafafa', minHeight: '100vh', color: '#111' }}>
      <header style={{ background: '#111', color: '#fff', padding: '16px 24px' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.5px' }}>Lot-ly</div>
            <div style={{ fontSize: 12, color: '#999', marginTop: 2 }}>Bid. Win. Own.</div>
          </div>
          <button onClick={() => setShowCreate(!showCreate)} style={{ padding: '9px 18px', background: '#fff', color: '#111', border: 'none', borderRadius: 20, fontSize: 13, fontWeight: 600 }}>
            {showCreate ? 'Cancel' : 'Sell'}
          </button>
        </div>
        <div style={{ maxWidth: 1000, margin: '16px auto 0' }}>
          <input
            placeholder="Search lots..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '12px 16px', background: '#222', border: 'none', borderRadius: 10, color: '#fff', fontSize: 14, outline: 'none' }}
          />
        </div>
      </header>

      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '24px 20px' }}>
        {showCreate && (
          <form onSubmit={createLot} style={{ background: '#fff', padding: 24, borderRadius: 16, marginBottom: 24, border: '1px solid #eee' }}>
            <div style={{ display: 'grid', gap: 12 }}>
              <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, outline: 'none' }} />
              <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, outline: 'none' }} />
              <input type="file" accept="image/*" multiple onChange={e => setImages([...e.target.files])} style={{ fontSize: 14 }} />
              {images.length > 0 && <div style={{ fontSize: 13, color: '#888' }}>{images.length} photo{images.length > 1 ? 's' : ''}</div>}
              <div style={{ display: 'flex', gap: 12 }}>
                <input type="number" step="0.01" placeholder="Starting bid" value={bid} onChange={e => setBid(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, flex: 1, outline: 'none' }} />
                <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, outline: 'none' }}>
                  <option value="1">1h</option>
                  <option value="24">24h</option>
                  <option value="72">3d</option>
                  <option value="168">7d</option>
                </select>
              </div>
              <button type="submit" disabled={uploading} style={{ padding: '14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 600 }}>
                {uploading ? 'Uploading...' : 'List'}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gap: 12 }}>
          {filtered.map(lot => (
            <div key={lot.id} onClick={() => setSelected(lot)} style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', cursor: 'pointer', border: '1px solid #eee', display: 'flex', gap: 16, padding: 12 }}>
              <ImageGallery keys={lot.image_keys} height={100} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 2 }}>{lot.title}</div>
                {lot.brand && <div style={{ fontSize: 13, color: '#888', marginBottom: 8 }}>{lot.brand}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(2)}</div>
                  <div style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {filtered.length === 0 && !showCreate && (
          <div style={{ textAlign: 'center', padding: '100px 20px', color: '#ccc', fontSize: 15 }}>
            No lots
          </div>
        )}
      </div>

      <LotDetail lot={selected} onClose={() => setSelected(null)} onBid={placeBid} />
    </div>
  )
}
