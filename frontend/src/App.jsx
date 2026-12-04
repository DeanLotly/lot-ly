import { useState } from 'react'

const DEMO_LOTS = [
  { id: 1, title: 'Mid-Century Lounge Chair', brand: 'Eames', bid: 1240, ends: '00h 24m', image: 'https://images.unsplash.com/photo-1567538096630-e0c55bd6374c?w=400', live: true },
  { id: 2, title: 'Rolex Submariner Date', brand: '2020 Model', bid: 8750, ends: '02h 15m', image: 'https://images.unsplash.com/photo-1523170335258-f5ed11844a49?w=400' },
  { id: 3, title: 'Abstract Composition', brand: '1950s · Framed', bid: 2800, ends: '1d 06h', image: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b6a5?w=400' },
  { id: 4, title: 'Vintage Camera', brand: 'Leica', bid: 890, ends: '04h 12m', image: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=400' },
  { id: 5, title: 'Ceramic Vase', brand: 'Studio', bid: 340, ends: '08h 40m', image: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?w=400' },
]

const CATS = ['All', 'Home & Design', 'Watches', 'Art', 'Fashion']

function LotDetail({ lot, onClose }) {
  if (!lot) return null
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 200, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '20px 20px 0 0', maxWidth: 480, width: '100%', maxHeight: '92vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
        <img src={lot.image} alt="" style={{ width: '100%', height: 280, objectFit: 'cover' }} />
        <div style={{ padding: 24 }}>
          <div style={{ fontSize: 22, fontWeight: 600, marginBottom: 4 }}>{lot.title}</div>
          <div style={{ fontSize: 14, color: '#888', marginBottom: 20 }}>{lot.brand}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 24 }}>
            <div>
              <div style={{ fontSize: 12, color: '#888' }}>Current bid</div>
              <div style={{ fontSize: 28, fontWeight: 700 }}>${lot.bid.toLocaleString()}</div>
            </div>
            <div style={{ fontSize: 14, color: '#b45309', fontWeight: 600 }}>Ends in {lot.ends}</div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input placeholder="Your bid" style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
            <button style={{ padding: '14px 28px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600 }}>Bid</button>
          </div>
          <button onClick={onClose} style={{ marginTop: 16, width: '100%', padding: 10, background: 'transparent', border: 'none', color: '#aaa', fontSize: 14 }}>Close</button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [selected, setSelected] = useState(null)
  const [cat, setCat] = useState('All')

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', background: '#fafafa', minHeight: '100vh', color: '#111' }}>
      {/* Header */}
      <header style={{ background: '#111', color: '#fff', padding: '20px 20px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-0.5px' }}>Lot-ly</div>
            <div style={{ fontSize: 12, color: '#aaa', marginTop: 2 }}>Bid. Win. Own.</div>
          </div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 6 }}>
            <div style={{ fontSize: 20 }}>🔔</div>
            <div style={{ fontSize: 20 }}>☰</div>
          </div>
        </div>
        <div style={{ marginTop: 16, background: '#2a2a2a', borderRadius: 12, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: '#888' }}>🔍</span>
          <input placeholder="Search auctions, categories, or items..." style={{ flex: 1, background: 'transparent', border: 'none', color: '#fff', fontSize: 14, outline: 'none' }} />
        </div>
      </header>

      {/* Categories */}
      <div style={{ background: '#111', padding: '0 20px 16px', display: 'flex', gap: 20, overflowX: 'auto' }}>
        {CATS.map(c => (
          <div key={c} onClick={() => setCat(c)} style={{ color: c === cat ? '#fff' : '#999', fontSize: 14, fontWeight: c === cat ? 600 : 400, whiteSpace: 'nowrap', cursor: 'pointer', paddingBottom: 4, borderBottom: c === cat ? '2px solid #fff' : 'none' }}>
            {c}
          </div>
        ))}
      </div>

      {/* Featured */}
      <div style={{ background: '#111', padding: '0 20px 24px' }}>
        <div style={{ background: '#1a1a1a', borderRadius: 16, padding: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ background: '#c9a96e', color: '#111', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 20, display: 'inline-block', marginBottom: 12 }}>LIVE AUCTION</div>
            <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.2, marginBottom: 8, color: '#fff' }}>Timeless Pieces.<br/>Today's Bids.</div>
            <div style={{ fontSize: 13, color: '#bbb', marginBottom: 16 }}>Exceptional items. Expertly curated.<br/>Auctions ending soon.</div>
            <button style={{ background: '#c9a96e', color: '#111', border: 'none', borderRadius: 20, padding: '10px 18px', fontSize: 13, fontWeight: 600 }}>Explore Live Auctions →</button>
          </div>
          <img src="https://images.unsplash.com/photo-1523170335258-f5ed11844a49?w=200" alt="" style={{ width: 120, height: 120, objectFit: 'cover', borderRadius: 12 }} />
        </div>
      </div>

      {/* List */}
      <div style={{ background: '#fff', borderRadius: '24px 24px 0 0', marginTop: -12, padding: '24px 20px 100px', minHeight: '60vh' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 16 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Auctions Ending Soon</div>
          <div style={{ fontSize: 13, color: '#888' }}>View all ›</div>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          {DEMO_LOTS.map(lot => (
            <div key={lot.id} onClick={() => setSelected(lot)} style={{ display: 'flex', gap: 14, padding: 12, border: '1px solid #eee', borderRadius: 14, cursor: 'pointer' }}>
              <img src={lot.image} alt="" style={{ width: 80, height: 80, objectFit: 'cover', borderRadius: 10, flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                  {lot.live && <span style={{ width: 6, height: 6, background: '#22c55e', borderRadius: '50%' }} />}
                  <span style={{ fontSize: 11, color: lot.live ? '#22c55e' : '#888', fontWeight: 600 }}>{lot.live ? 'LIVE' : 'Ending Soon'}</span>
                </div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{lot.title}</div>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{lot.brand}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>${lot.bid.toLocaleString()}</div>
                  <div style={{ fontSize: 12, color: '#b45309' }}>Ends in {lot.ends}</div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Sell CTA */}
        <div style={{ marginTop: 24, background: '#faf8f5', borderRadius: 16, padding: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Sell with Lot-ly</div>
            <div style={{ fontSize: 13, color: '#888' }}>List your items and reach buyers.</div>
          </div>
          <button style={{ background: '#111', color: '#fff', border: 'none', borderRadius: 20, padding: '10px 18px', fontSize: 13, fontWeight: 600 }}>Start Selling →</button>
        </div>
      </div>

      {/* Bottom nav */}
      <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid #eee', display: 'flex', justifyContent: 'space-around', padding: '12px 0 28px' }}>
        {['Home', 'Auctions', 'Sell', 'Watchlist', 'Account'].map((item, i) => (
          <div key={item} style={{ textAlign: 'center', color: i === 0 ? '#111' : '#aaa', fontSize: 11 }}>
            <div style={{ fontSize: 20, marginBottom: 2 }}>{['🏠', '🔨', '+', '♡', '👤'][i]}</div>
            {item}
          </div>
        ))}
      </div>

      <LotDetail lot={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
