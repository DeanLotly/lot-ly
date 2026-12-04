import { useEffect, useState } from 'react'

export default function App() {
  const [lots, setLots] = useState([])

  useEffect(() => {
    fetch('/api/lots')
      .then(r => r.json())
      .then(data => setLots(data.lots || []))
      .catch(() => setLots([]))
  }, [])

  return (
    <div style={{ fontFamily: 'system-ui', maxWidth: 800, margin: '0 auto', padding: 24 }}>
      <header style={{ marginBottom: 32 }}>
        <h1 style={{ margin: 0 }}>Lot-ly</h1>
        <p style={{ color: '#666' }}>Timed auctions for collectibles. Prepaid shipping. Real bids.</p>
      </header>

      <section>
        <h2>Live lots</h2>
        {lots.length === 0 ? (
          <p>No active lots yet. Create the first one.</p>
        ) : (
          lots.map(lot => (
            <div key={lot.id} style={{ border: '1px solid #eee', borderRadius: 8, padding: 16, marginBottom: 12 }}>
              <strong>{lot.title}</strong>
              <div style={{ fontSize: 14, color: '#555' }}>
                Current bid: ${(lot.current_bid / 100).toFixed(2)} · Ends {new Date(lot.ends_at * 1000).toLocaleString()}
              </div>
              {lot.brand && <div style={{ fontSize: 13 }}>Brand: {lot.brand}</div>}
            </div>
          ))
        )}
      </section>
    </div>
  )
}
