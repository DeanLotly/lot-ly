import { useEffect, useState } from 'react'

const API = 'https://lot-ly-api.dean-holdings-fcc.workers.dev'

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
    <div style={{ fontFamily: 'system-ui', maxWidth: 800, margin: '0 auto', padding: 24 }}>
      <header style={{ marginBottom: 32 }}>
        <h1 style={{ margin: 0 }}>Lot-ly</h1>
        <p style={{ color: '#666' }}>Timed auctions for collectibles. Prepaid shipping. Real bids.</p>
      </header>

      <form onSubmit={createLot} style={{ background: '#f5f5f5', padding: 16, borderRadius: 8, marginBottom: 32 }}>
        <h3 style={{ marginTop: 0 }}>Create a lot</h3>
        <div style={{ display: 'grid', gap: 8 }}>
          <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: 8 }} />
          <input placeholder="Brand (optional)" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: 8 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="number" step="0.01" placeholder="Starting bid ($)" value={bid} onChange={e => setBid(e.target.value)} style={{ padding: 8, flex: 1 }} />
            <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: 8 }}>
              <option value="1">1 hour</option>
              <option value="24">24 hours</option>
              <option value="72">3 days</option>
              <option value="168">7 days</option>
            </select>
          </div>
          <button type="submit" style={{ padding: 10, background: '#111', color: '#fff', border: 'none', borderRadius: 4 }}>Create lot</button>
        </div>
      </form>

      <section>
        <h2>Live lots</h2>
        {lots.length === 0 ? (
          <p>No active lots yet. Create the first one.</p>
        ) : (
          lots.map(lot => (
            <div key={lot.id} style={{ border: '1px solid #eee', borderRadius: 8, padding: 16, marginBottom: 12 }}>
              <strong>{lot.title}</strong>
              <div style={{ fontSize: 14, color: '#555', margin: '4px 0' }}>
                Current bid: ${(lot.current_bid / 100).toFixed(2)} · Ends {new Date(lot.ends_at * 1000).toLocaleString()}
              </div>
              {lot.brand && <div style={{ fontSize: 13, marginBottom: 8 }}>Brand: {lot.brand}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Your bid ($)"
                  value={bidAmounts[lot.id] || ''}
                  onChange={e => setBidAmounts({ ...bidAmounts, [lot.id]: e.target.value })}
                  style={{ padding: 8, flex: 1 }}
                />
                <button
                  onClick={() => placeBid(lot.id)}
                  style={{ padding: '8px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 4 }}
                >
                  Bid
                </button>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  )
}
