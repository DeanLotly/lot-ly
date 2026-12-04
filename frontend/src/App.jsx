import { useEffect, useState } from 'react'

const API = 'https://lot-ly-api.dean-holdings-fcc.workers.dev'
const PLACEHOLDERS = [
  'https://images.unsplash.com/photo-1618220179428-22790b461013?w=600',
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
  const [bids, setBids] = useState([])
  useEffect(() => {
    if (!lot) return
    setIdx(0)
    fetch(API + '/api/lots/' + lot.id + '/bids')
      .then(r => r.json())
      .then(d => setBids(d.bids || []))
      .catch(() => setBids([]))
  }, [lot])
  if (!lot) return null
  const list = (lot.image_keys || '').split(',').filter(Boolean)
  const prev = () => setIdx(i => (i - 1 + Math.max(list.length, 1)) % Math.max(list.length, 1))
  const next = () => setIdx(i => (i + 1) % Math.max(list.length, 1))
  const imgSrc = list.length > 0 ? `${API}/api/image/${list[idx]}` : PLACEHOLDERS[0]
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto', boxShadow: '0 24px 80px rgba(0,0,0,0.3)' }} onClick={e => e.stopPropagation()}>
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
              <div style={{ fontSize: 12, color: '#999', marginBottom: 2 }}>Current bid</div>
              <div style={{ fontSize: 32, fontWeight: 700 }}>${(lot.current_bid / 100).toFixed(2)}</div>
            </div>
            <div style={{ fontSize: 14, color: '#a67c52', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input type="number" step="0.01" placeholder="Your bid" value={amount} onChange={e => setAmount(e.target.value)} style={{ flex: 1, padding: '16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16 }} />
            <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '16px 32px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Bid</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [lots, setLots] = useState([])
  const [selected, setSelected] = useState(null)
  const [watch, setWatch] = useState(() => {
    try { return JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { return [] }
  })
  const [toast, setToast] = useState('')

  useEffect(() => {
    fetch(API + '/api/lots').then(r => r.json()).then(d => setLots(d.lots || [])).catch(() => {})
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

  return (
    <div style={{ fontFamily: 'system-ui', background: '#faf9f7', minHeight: '100vh', padding: 20 }}>
      <h1>Lot-ly</h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
        {lots.map(lot => (
          <div key={lot.id} onClick={() => setSelected(lot)} style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', cursor: 'pointer', border: '1px solid #eee' }}>
            <div style={{ height: 140, background: '#f0ebe6' }}>
              {lot.image_keys && <img src={`${API}/api/image/${lot.image_keys.split(',')[0]}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
            </div>
            <div style={{ padding: 10 }}>
              <div style={{ fontWeight: 600 }}>{lot.title}</div>
              <div style={{ fontWeight: 700, marginTop: 4 }}>${(lot.current_bid / 100).toFixed(0)}</div>
            </div>
          </div>
        ))}
      </div>
      <LotDetail lot={selected} onClose={() => setSelected(null)} onBid={placeBid} watched={selected && watch.includes(selected.id)} onWatch={toggleWatch} />
      {toast && <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#111', color: '#fff', padding: '12px 20px', borderRadius: 12 }}>{toast}</div>}
    </div>
  )
}
