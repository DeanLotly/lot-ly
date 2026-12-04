import { useEffect, useState } from 'react'

const API = 'https://lot-ly-api.dean-holdings-fcc.workers.dev'
const CATS = ['All', 'Home & Design', 'Watches', 'Art', 'Fashion']
const CAT_KEYWORDS = {
  'Home & Design': ['chair', 'table', 'lamp', 'vase', 'desk', 'tray', 'bowl'],
  'Watches': ['watch', 'rolex', 'submariner'],
  'Art': ['art', 'abstract', 'print', 'composition', 'canvas'],
  'Fashion': ['jacket', 'coat', 'scarf', 'shirt', 'ring', 'necklace'],
}
const PLACEHOLDERS = [
  'https://images.unsplash.com/photo-1618220179428-22790b461013?w=600',
  'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?w=600',
  'https://images.unsplash.com/photo-1503602642458-232111445657?w=600',
  'https://images.unsplash.com/photo-1493663284031-b7e3aefcae8e?w=600',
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

function statusFor(lot) {
  const left = lot.ends_at * 1000 - Date.now()
  if (left < 3600000) return { label: 'Ending soon', color: '#b45309' }
  if (left > 86400000 * 2) return { label: 'New', color: '#166534' }
  return null
}

function Toast({ msg, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2200)
    return () => clearTimeout(t)
  }, [onDone])
  if (!msg) return null
  return (
    <div style={{ position: 'fixed', bottom: 100, left: '50%', transform: 'translateX(-50%)', background: '#111', color: '#fff', padding: '12px 20px', borderRadius: 12, fontSize: 14, fontWeight: 500, zIndex: 300, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}>
      {msg}
    </div>
  )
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
              <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 4 }}>
                {list.map((_, i) => <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: i === idx ? '#111' : 'rgba(255,255,255,0.7)' }} />)}
              </div>
            </>
          )}
        </div>
        <div style={{ padding: 24 }}>
          <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.3px', marginBottom: 4 }}>{lot.title}</div>
          {lot.brand && <div style={{ fontSize: 14, color: '#888', marginBottom: 20 }}>{lot.brand}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 12, color: '#999', marginBottom: 2 }}>Current bid</div>
              <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.5px' }}>${(lot.current_bid / 100).toFixed(2)}</div>
            </div>
            <div style={{ fontSize: 14, color: '#a67c52', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
            <input type="number" step="0.01" placeholder="Your bid" value={amount} onChange={e => setAmount(e.target.value)} style={{ flex: 1, padding: '16px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, outline: 'none' }} />
            <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ padding: '16px 32px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>Bid</button>
          </div>
          {bids.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: '#666' }}>Recent bids</div>
              {bids.slice(0, 5).map(b => (
                <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 0', borderBottom: '1px solid #f5f5f5' }}>
                  <span style={{ color: '#888' }}>{b.bidder_id}</span>
                  <span style={{ fontWeight: 600 }}>${(b.amount / 100).toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CreateModal({ onClose, onCreate }) {
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [bid, setBid] = useState('10')
  const [hours, setHours] = useState('24')
  const [images, setImages] = useState([])
  const [previews, setPreviews] = useState([])
  const [uploading, setUploading] = useState(false)
  const onFiles = (e) => {
    const files = [...e.target.files]
    setImages(files)
    setPreviews(files.map(f => URL.createObjectURL(f)))
  }
  const submit = async (e) => {
    e.preventDefault()
    setUploading(true)
    await onCreate({ title, brand, bid, hours, images })
    setUploading(false)
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>List a lot</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <div>
            <label style={{ display: 'block', padding: '14px 16px', border: '1px dashed #ccc', borderRadius: 12, textAlign: 'center', cursor: 'pointer', fontSize: 14, color: '#666' }}>
              {images.length ? `${images.length} photo${images.length > 1 ? 's' : ''} selected` : 'Add photos'}
              <input type="file" accept="image/*" multiple onChange={onFiles} style={{ display: 'none' }} />
            </label>
            {previews.length > 0 && (
              <div style={{ display: 'flex', gap: 8, marginTop: 10, overflowX: 'auto' }}>
                {previews.map((p, i) => <img key={i} src={p} alt="" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8 }} />)}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input type="number" step="0.01" placeholder="Starting bid" value={bid} onChange={e => setBid(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
            <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="1">1h</option>
              <option value="24">24h</option>
              <option value="72">3d</option>
              <option value="168">7d</option>
            </select>
          </div>
          <button type="submit" disabled={uploading} style={{ padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
            {uploading ? 'Uploading...' : 'List lot'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default function App() {
  return <div style={{ padding: 40, textAlign: 'center' }}>App loaded. Heart is in the detail popup.</div>
}
