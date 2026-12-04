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
  return <span style={{ fontWeight: 600, color: '#c2410c' }}>{time}</span>
}

export default function App() {
  const [lots, setLots] = useState([])
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [bid, setBid] = useState('10')
  const [hours, setHours] = useState('24')
  const [bidAmounts, setBidAmounts] = useState({})

  const loadLots = () => {
    fetch(API + '/api/lots')
      .then(r => r.json())
      .then(data => setLots(data.lots || []))
      .catch(() => setLots([]))
  }

  useEffect(() => { loadLots() }, [])

  const createLot = async (e) => {
    e.preventDefault()
    const ends_at = Math.floor(Date.now() / 1000) + (parseInt(hours) * 3600)
    await fetch(API + '/api/lots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        brand,
        starting_bid: Math.round(parseFloat(bid) * 100),
        ends_at
      })
    })
    setTitle('')
    setBrand('')
    loadLots()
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
    <div style={{ fontFamily: 'system-ui, -apple-system, sans-serif', background: '#fafafa', minHeight: '100vh' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '32px 20px' }}>
        <header style={{ marginBottom: 40 }}>
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 700, letterSpacing: '-0.5px' }}>Lot-ly</h1>
          <p style={{ color: '#666', margin: '6px 0 0', fontSize: 15 }}>Timed auctions for collectibles</p>
        </header>

        <form onSubmit={createLot} style={{ background: '#fff', padding: 20, borderRadius: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: 32 }}>
          <h3 style={{ margin: '0 0 16px', fontSize: 16 }}>Create a lot</h3>
          <div style={{ display: 'grid', gap: 10 }}>
            <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14 }} />
            <input placeholder="Brand (optional)" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14 }} />
            <div style={{ display: 'flex', gap: 10 }}>
              <input type="number" step="0.01" placeholder="Starting bid ($)" value={bid} onChange={e => setBid(e.target.value)} style={{ padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14, flex: 1 }} />
              <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14 }}>
                <option value="1">1 hour</option>
                <option value="24">24 hours</option>
                <option value="72">3 days</option>
                <option value="168">7 days</option>
              </select>
            </div>
            <button type="submit" style={{ padding: '12px', background: '#111', color: '#fff', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Create lot</button>
          </div>
        </form>

        <section>
          <h2 style={{ fontSize: 18, margin: '0 0 16px' }}>Live lots</h2>
          {lots.length === 0 ? (
            <p style={{ color: '#888' }}>No active lots yet. Create the first one.</p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {lots.map(lot => (
                <div key={lot.id} style={{ background: '#fff', borderRadius: 12, padding: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 16 }}>{lot.title}</div>
                      {lot.brand && <div style={{ fontSize: 13, color: '#666', marginTop: 2 }}>{lot.brand}</div>}
                    </div>
                    <Countdown endsAt={lot.ends_at} />
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700, margin: '8px 0 12px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Bid amount"
                      value={bidAmounts[lot.id] || ''}
                      onChange={e => setBidAmounts({ ...bidAmounts, [lot.id]: e.target.value })}
                      style={{ padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14, flex: 1 }}
                    />
                    <button
                      onClick={() => placeBid(lot.id)}
                      style={{ padding: '10px 20px', background: '#111', color: '#fff', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
                    >
                      Bid
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
