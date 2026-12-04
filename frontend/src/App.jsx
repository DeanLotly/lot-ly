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

function ImageGallery({ keys }) {
  const [idx, setIdx] = useState(0)
  if (!keys) return <div style={{ height: 220, background: '#f7f7f7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ccc', fontSize: 13 }}>No image</div>
  const list = keys.split(',').filter(Boolean)
  if (list.length === 0) return <div style={{ height: 220, background: '#f7f7f7' }} />
  return (
    <div style={{ position: 'relative', height: 220, background: '#f7f7f7' }}>
      <img src={`${API}/api/image/${list[idx]}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      {list.length > 1 && (
        <div style={{ position: 'absolute', bottom: 8, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 4 }}>
          {list.map((_, i) => (
            <div key={i} onClick={() => setIdx(i)} style={{ width: 6, height: 6, borderRadius: '50%', background: i === idx ? '#111' : '#fff', border: '1px solid #ccc', cursor: 'pointer' }} />
          ))}
        </div>
      )}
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
  const [bidAmounts, setBidAmounts] = useState({})
  const [showCreate, setShowCreate] = useState(false)
  const [uploading, setUploading] = useState(false)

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

  const placeBid = async (lotId) => {
    const amount = bidAmounts[lotId]
    if (!amount) return
    const res = await fetch(API + '/api/bids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lot_id: lotId, amount })
    })
    const data = await res.json()
    if (data.error) alert(data.error)
    else loadLots()
    setBidAmounts({ ...bidAmounts, [lotId]: '' })
  }

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', background: '#fff', minHeight: '100vh', color: '#111' }}>
      <header style={{ borderBottom: '1px solid #eee', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, background: '#fff', zIndex: 10 }}>
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.5px' }}>Lot-ly</div>
        <button onClick={() => setShowCreate(!showCreate)} style={{ padding: '8px 18px', background: '#111', color: '#fff', border: 'none', borderRadius: 20, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
          {showCreate ? 'Cancel' : 'Sell'}
        </button>
      </header>

      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '24px 20px' }}>
        {showCreate && (
          <form onSubmit={createLot} style={{ background: '#fafafa', padding: 24, borderRadius: 16, marginBottom: 32 }}>
            <div style={{ display: 'grid', gap: 12 }}>
              <input placeholder="What are you selling?" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15 }} />
              <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15 }} />
              <div>
                <input type="file" accept="image/*" multiple onChange={e => setImages([...e.target.files])} style={{ fontSize: 14 }} />
                {images.length > 0 && <div style={{ fontSize: 13, color: '#666', marginTop: 6 }}>{images.length} photo{images.length > 1 ? 's' : ''} selected</div>}
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <input type="number" step="0.01" placeholder="Starting bid" value={bid} onChange={e => setBid(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, flex: 1 }} />
                <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15 }}>
                  <option value="1">1h</option>
                  <option value="24">24h</option>
                  <option value="72">3d</option>
                  <option value="168">7d</option>
                </select>
              </div>
              <button type="submit" disabled={uploading} style={{ padding: '14px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600 }}>
                {uploading ? 'Uploading...' : 'List lot'}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 24 }}>
          {lots.map(lot => (
            <div key={lot.id} style={{ border: '1px solid #eee', borderRadius: 16, overflow: 'hidden', background: '#fff' }}>
              <ImageGallery keys={lot.image_keys} />
              <div style={{ padding: 16 }}>
                <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 2 }}>{lot.title}</div>
                {lot.brand && <div style={{ fontSize: 13, color: '#888', marginBottom: 10 }}>{lot.brand}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
                  <div style={{ fontSize: 22, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(2)}</div>
                  <div style={{ fontSize: 13, color: '#c2410c', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Bid"
                    value={bidAmounts[lot.id] || ''}
                    onChange={e => setBidAmounts({ ...bidAmounts, [lot.id]: e.target.value })}
                    style={{ padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14, flex: 1 }}
                  />
                  <button onClick={() => placeBid(lot.id)} style={{ padding: '10px 18px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 600 }}>
                    Bid
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {lots.length === 0 && !showCreate && (
          <div style={{ textAlign: 'center', padding: '100px 20px', color: '#aaa' }}>
            No lots yet
          </div>
        )}
      </div>
    </div>
  )
}
