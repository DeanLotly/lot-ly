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

function ImageGallery({ keys, height = 240 }) {
  const [idx, setIdx] = useState(0)
  if (!keys) return <div style={{ height, background: '#f4f4f4', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ccc', fontSize: 13 }}>No image</div>
  const list = keys.split(',').filter(Boolean)
  if (list.length === 0) return <div style={{ height, background: '#f4f4f4' }} />
  const prev = (e) => { e.stopPropagation(); setIdx(i => (i - 1 + list.length) % list.length) }
  const next = (e) => { e.stopPropagation(); setIdx(i => (i + 1) % list.length) }
  return (
    <div style={{ position: 'relative', height, background: '#f4f4f4' }}>
      <img src={`${API}/api/image/${list[idx]}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      {list.length > 1 && (
        <>
          <button onClick={prev} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.95)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,0.15)' }}>‹</button>
          <button onClick={next} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.95)', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 18, cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,0.15)' }}>›</button>
          <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 5 }}>
            {list.map((_, i) => (
              <div key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: i === idx ? '#111' : 'rgba(255,255,255,0.8)', boxShadow: '0 1px 2px rgba(0,0,0,0.25)' }} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function LotDetail({ lot, onClose, onBid }) {
  const [amount, setAmount] = useState('')
  if (!lot) return null
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 16, maxWidth: 500, width: '100%', maxHeight: '92vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
        <ImageGallery keys={lot.image_keys} height={360} />
        <div style={{ padding: 24 }}>
          <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>{lot.title}</div>
          {lot.brand && <div style={{ fontSize: 14, color: '#888', marginBottom: 20, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{lot.brand}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 24 }}>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.5px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
            <div style={{ fontSize: 14, color: '#b45309', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              type="number"
              step="0.01"
              placeholder="Bid amount"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              style={{ padding: '13px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, flex: 1, outline: 'none' }}
            />
            <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '13px 24px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
              Bid
            </button>
          </div>
          <button onClick={onClose} style={{ marginTop: 16, padding: '8px', background: 'transparent', border: 'none', color: '#aaa', fontSize: 13, cursor: 'pointer', width: '100%' }}>Close</button>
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

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', background: '#fafafa', minHeight: '100vh', color: '#111' }}>
      <header style={{ background: '#111', color: '#fff', padding: '14px 28px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, zIndex: 10 }}>
        <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.5px' }}>Lot-ly</div>
        <button onClick={() => setShowCreate(!showCreate)} style={{ padding: '8px 18px', background: '#fff', color: '#111', border: 'none', borderRadius: 20, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
          {showCreate ? 'Cancel' : 'Sell'}
        </button>
      </header>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '36px 24px' }}>
        {showCreate && (
          <form onSubmit={createLot} style={{ background: '#fff', padding: 28, borderRadius: 16, marginBottom: 40, border: '1px solid #eee' }}>
            <div style={{ display: 'grid', gap: 12 }}>
              <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, outline: 'none' }} />
              <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, outline: 'none' }} />
              <div>
                <input type="file" accept="image/*" multiple onChange={e => setImages([...e.target.files])} style={{ fontSize: 14 }} />
                {images.length > 0 && <div style={{ fontSize: 13, color: '#888', marginTop: 6 }}>{images.length} photo{images.length > 1 ? 's' : ''}</div>}
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <input type="number" step="0.01" placeholder="Starting bid" value={bid} onChange={e => setBid(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, flex: 1, outline: 'none' }} />
                <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, outline: 'none' }}>
                  <option value="1">1h</option>
                  <option value="24">24h</option>
                  <option value="72">3d</option>
                  <option value="168">7d</option>
                </select>
              </div>
              <button type="submit" disabled={uploading} style={{ padding: '14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
                {uploading ? 'Uploading...' : 'List'}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 24 }}>
          {lots.map(lot => (
            <div key={lot.id} onClick={() => setSelected(lot)} style={{ background: '#fff', borderRadius: 16, overflow: 'hidden', cursor: 'pointer', border: '1px solid #eee' }}>
              <ImageGallery keys={lot.image_keys} />
              <div style={{ padding: 16 }}>
                <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 2 }}>{lot.title}</div>
                {lot.brand && <div style={{ fontSize: 12, color: '#999', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '0.4px' }}>{lot.brand}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.3px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
                  <div style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {lots.length === 0 && !showCreate && (
          <div style={{ textAlign: 'center', padding: '140px 20px', color: '#ccc', fontSize: 15 }}>
            No lots
          </div>
        )}
      </div>

      <LotDetail lot={selected} onClose={() => setSelected(null)} onBid={placeBid} />
    </div>
  )
}
