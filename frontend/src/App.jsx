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
  if (!keys) return <div style={{ height, background: '#f8f8f8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ddd', fontSize: 13 }}>No image</div>
  const list = keys.split(',').filter(Boolean)
  if (list.length === 0) return <div style={{ height, background: '#f8f8f8' }} />
  const prev = (e) => { e.stopPropagation(); setIdx(i => (i - 1 + list.length) % list.length) }
  const next = (e) => { e.stopPropagation(); setIdx(i => (i + 1) % list.length) }
  return (
    <div style={{ position: 'relative', height, background: '#f8f8f8' }}>
      <img src={`${API}/api/image/${list[idx]}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      {list.length > 1 && (
        <>
          <button onClick={prev} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.95)', border: 'none', borderRadius: '50%', width: 34, height: 34, fontSize: 18, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>‹</button>
          <button onClick={next} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.95)', border: 'none', borderRadius: '50%', width: 34, height: 34, fontSize: 18, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>›</button>
          <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 5 }}>
            {list.map((_, i) => (
              <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: i === idx ? '#111' : 'rgba(255,255,255,0.85)', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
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
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 20, maxWidth: 520, width: '100%', maxHeight: '92vh', overflow: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <ImageGallery keys={lot.image_keys} height={380} />
        <div style={{ padding: 28 }}>
          <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.3px', marginBottom: 4 }}>{lot.title}</div>
          {lot.brand && <div style={{ fontSize: 15, color: '#777', marginBottom: 20 }}>{lot.brand}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 24 }}>
            <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.5px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
            <div style={{ fontSize: 15, color: '#c2410c', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              type="number"
              step="0.01"
              placeholder="Your bid"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              style={{ padding: '14px 16px', border: '1px solid #e8e8e8', borderRadius: 12, fontSize: 15, flex: 1, outline: 'none' }}
            />
            <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '14px 28px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
              Bid
            </button>
          </div>
          <button onClick={onClose} style={{ marginTop: 20, padding: '10px', background: 'transparent', border: 'none', color: '#aaa', fontSize: 14, cursor: 'pointer', width: '100%' }}>Close</button>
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
      <header style={{ borderBottom: '1px solid #eee', padding: '14px 28px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, background: '#fff', zIndex: 10 }}>
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.6px' }}>Lot-ly</div>
        <button onClick={() => setShowCreate(!showCreate)} style={{ padding: '9px 20px', background: '#111', color: '#fff', border: 'none', borderRadius: 24, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
          {showCreate ? 'Cancel' : 'Sell'}
        </button>
      </header>

      <div style={{ maxWidth: 1080, margin: '0 auto', padding: '32px 24px' }}>
        {showCreate && (
          <form onSubmit={createLot} style={{ background: '#fff', padding: 28, borderRadius: 20, marginBottom: 36, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
            <div style={{ display: 'grid', gap: 14 }}>
              <input placeholder="What are you selling?" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '15px 16px', border: '1px solid #e8e8e8', borderRadius: 12, fontSize: 15, outline: 'none' }} />
              <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '15px 16px', border: '1px solid #e8e8e8', borderRadius: 12, fontSize: 15, outline: 'none' }} />
              <div>
                <input type="file" accept="image/*" multiple onChange={e => setImages([...e.target.files])} style={{ fontSize: 14 }} />
                {images.length > 0 && <div style={{ fontSize: 13, color: '#888', marginTop: 8 }}>{images.length} photo{images.length > 1 ? 's' : ''} selected</div>}
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <input type="number" step="0.01" placeholder="Starting bid" value={bid} onChange={e => setBid(e.target.value)} style={{ padding: '15px 16px', border: '1px solid #e8e8e8', borderRadius: 12, fontSize: 15, flex: 1, outline: 'none' }} />
                <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '15px 16px', border: '1px solid #e8e8e8', borderRadius: 12, fontSize: 15, outline: 'none' }}>
                  <option value="1">1h</option>
                  <option value="24">24h</option>
                  <option value="72">3d</option>
                  <option value="168">7d</option>
                </select>
              </div>
              <button type="submit" disabled={uploading} style={{ padding: '15px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
                {uploading ? 'Uploading...' : 'List lot'}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 28 }}>
          {lots.map(lot => (
            <div key={lot.id} onClick={() => setSelected(lot)} style={{ background: '#fff', borderRadius: 20, overflow: 'hidden', cursor: 'pointer', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', transition: 'transform 0.15s ease' }} onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-2px)'} onMouseLeave={e => e.currentTarget.style.transform = ''}>
              <ImageGallery keys={lot.image_keys} />
              <div style={{ padding: 18 }}>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 2, letterSpacing: '-0.2px' }}>{lot.title}</div>
                {lot.brand && <div style={{ fontSize: 13, color: '#999', marginBottom: 12 }}>{lot.brand}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.3px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
                  <div style={{ fontSize: 13, color: '#c2410c', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {lots.length === 0 && !showCreate && (
          <div style={{ textAlign: 'center', padding: '120px 20px', color: '#ccc', fontSize: 15 }}>
            No lots yet
          </div>
        )}
      </div>

      <LotDetail lot={selected} onClose={() => setSelected(null)} onBid={placeBid} />
    </div>
  )
}
