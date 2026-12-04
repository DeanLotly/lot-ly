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

export default function App() {
  const [lots, setLots] = useState([])
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [bid, setBid] = useState('10')
  const [hours, setHours] = useState('24')
  const [image, setImage] = useState(null)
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
      let image_key = null
      if (image) {
        const form = new FormData()
        form.append('file', image)
        const up = await fetch(API + '/api/upload', { method: 'POST', body: form })
        const upData = await up.json()
        if (upData.error) {
          alert('Upload failed: ' + upData.error)
          setUploading(false)
          return
        }
        image_key = upData.key
      }
      const res = await fetch(API + '/api/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          brand,
          starting_bid: Math.round(parseFloat(bid) * 100),
          ends_at,
          image_key
        })
      })
      const data = await res.json()
      if (data.error) alert('Create failed: ' + data.error)
      setTitle('')
      setBrand('')
      setImage(null)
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
      <header style={{ borderBottom: '1px solid #eee', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.5px' }}>Lot-ly</div>
        <button onClick={() => setShowCreate(!showCreate)} style={{ padding: '8px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 20, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
          {showCreate ? 'Cancel' : 'Sell'}
        </button>
      </header>

      <div style={{ maxWidth: 960, margin: '0 auto', padding: '24px' }}>
        {showCreate && (
          <form onSubmit={createLot} style={{ background: '#fafafa', padding: 24, borderRadius: 16, marginBottom: 32 }}>
            <div style={{ display: 'grid', gap: 12 }}>
              <input placeholder="What are you selling?" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15 }} />
              <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15 }} />
              <input type="file" accept="image/*" onChange={e => setImage(e.target.files[0])} style={{ padding: '10px', fontSize: 14 }} />
              {image && <div style={{ fontSize: 13, color: '#666' }}>Selected: {image.name}</div>}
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 20 }}>
          {lots.map(lot => (
            <div key={lot.id} style={{ border: '1px solid #eee', borderRadius: 16, overflow: 'hidden' }}>
              <div style={{ height: 200, background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ccc', fontSize: 13 }}>
                {lot.image_keys ? (
                  <img src={`${API}/api/image/${lot.image_keys}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : 'No image'}
              </div>
              <div style={{ padding: 16 }}>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{lot.title}</div>
                {lot.brand && <div style={{ fontSize: 13, color: '#888', marginBottom: 12 }}>{lot.brand}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(2)}</div>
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
                  <button onClick={() => placeBid(lot.id)} style={{ padding: '10px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 600 }}>
                    Bid
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {lots.length === 0 && !showCreate && (
          <div style={{ textAlign: 'center', padding: '80px 20px', color: '#888' }}>
            No lots yet
          </div>
        )}
      </div>
    </div>
  )
}
