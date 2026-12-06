import { useEffect, useState } from 'react'

const headers = (json) => {
  const h = { Authorization: 'Bearer ' + (typeof localStorage !== 'undefined' ? (localStorage.getItem('lotly-token') || '') : '') }
  if (json) h['Content-Type'] = 'application/json'
  return h
}
const apiFetch = (path, opts) => fetch(path, opts)
const timeAgo = (ts) => {
  if (!ts) return ''
  const diff = Math.floor(Date.now() / 1000) - ts
  if (diff < 60) return 'now'
  if (diff < 3600) return Math.floor(diff / 60) + 'm'
  if (diff < 86400) return Math.floor(diff / 3600) + 'h'
  if (diff < 7 * 86400) return Math.floor(diff / 86400) + 'd'
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const MAX = 280

export default function ListingQuestions({ lot, user, onNeedAuth, onReport }) {
  const [items, setItems] = useState([])
  const [closed, setClosed] = useState(false)
  const [canAsk, setCanAsk] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [answers, setAnswers] = useState({})
  const lotId = lot && lot.id

  const load = async () => {
    if (!lotId) return
    try {
      const res = await apiFetch('/api/lots/' + encodeURIComponent(lotId) + '/questions', { headers: headers() })
      const d = await res.json()
      if (Array.isArray(d.questions)) setItems(d.questions)
      setClosed(!!d.closed)
      setCanAsk(!!d.can_ask)
    } catch (_e) { /* keep last */ }
    setLoaded(true)
  }

  useEffect(() => {
    setItems([]); setLoaded(false); setText(''); setError(''); setAnswers({})
    load()
  }, [lotId, user && user.id])

  const ask = async (e) => {
    e.preventDefault()
    if (!user) { onNeedAuth && onNeedAuth(); return }
    if (user && user.email_verified === false) {
      setError('Verify your email to ask a question.')
      return
    }
    setBusy(true); setError('')
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lotId) + '/questions', {
      method: 'POST', headers: headers(true), body: JSON.stringify({ question: text }),
    })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setError(d.error); return }
    setText('')
    if (d.question) setItems((cur) => cur.some((q) => q.id === d.question.id) ? cur : [...cur, d.question])
    else load()
  }

  const answer = async (id) => {
    const body = (answers[id] || '').trim()
    setBusy(id); setError('')
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lotId) + '/questions/' + encodeURIComponent(id) + '/answer', {
      method: 'POST', headers: headers(true), body: JSON.stringify({ answer: body }),
    })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setError(d.error); return }
    setAnswers((cur) => ({ ...cur, [id]: '' }))
    if (d.question) setItems((cur) => cur.map((q) => q.id === id ? d.question : q))
    else load()
  }

  const remove = async (id) => {
    if (typeof window !== 'undefined' && !window.confirm('Delete this question? It will be removed for everyone.')) return
    setBusy(id); setError('')
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lotId) + '/questions/' + encodeURIComponent(id), {
      method: 'DELETE', headers: headers(true),
    })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setError(d.error); return }
    setItems((cur) => cur.filter((q) => q.id !== id))
  }

  const headingCount = items.length
  const isSeller = !!(user && lot && user.id === lot.seller_id)
  const needsVerify = !!(user && user.email_verified === false && canAsk)
  const showAsk = !closed && !isSeller

  return (
    <section id="questions" className="listing-questions" style={{ margin: '0 0 16px' }} aria-labelledby="lot-questions-heading">
      <h2 id="lot-questions-heading" style={{ fontSize: 15, fontWeight: 700, margin: '0 0 8px', fontFamily: 'inherit' }}>
        Questions about this item{loaded && headingCount ? ' · ' + headingCount : ''}
      </h2>
      {!loaded ? <div style={{ fontSize: 13, color: '#6b6b6b' }}>Loading questions…</div> : null}
      {loaded && items.length === 0 && !showAsk && !isSeller ? (
        <div style={{ fontSize: 13, color: '#6b6b6b' }}>{closed ? 'Questions are closed on this sold listing.' : 'No questions yet.'}</div>
      ) : null}
      {loaded && items.length === 0 && isSeller ? (
        <div style={{ fontSize: 13, color: '#6b6b6b', marginBottom: 8 }}>No questions yet.</div>
      ) : null}
      {items.map((q) => (
        <div key={q.id} data-question-id={q.id} style={{ border: '1px solid #eee', borderRadius: 12, padding: '12px 14px', marginBottom: 8, background: '#fff' }}>
          <div style={{ fontSize: 14, color: '#2A1C12', lineHeight: 1.5 }}><span style={{ fontWeight: 600 }}>Q: </span>{q.question}</div>
          <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 4 }}>{q.asker_label} · {timeAgo(q.created_at)}</div>
          {q.answer ? (
            <div style={{ fontSize: 14, color: '#1C4A32', lineHeight: 1.5, marginTop: 8 }}><span style={{ fontWeight: 600 }}>A: </span>{q.answer}</div>
          ) : (
            <div style={{ fontSize: 12, color: '#8a5a10', marginTop: 6 }}>Waiting for the seller</div>
          )}
          {q.can_answer ? (
            <div style={{ marginTop: 10 }}>
              <label htmlFor={'answer-' + q.id} className="sr-only">Your answer</label>
              <textarea
                id={'answer-' + q.id}
                value={answers[q.id] || ''}
                onChange={(e) => setAnswers((cur) => ({ ...cur, [q.id]: e.target.value.slice(0, MAX) }))}
                maxLength={MAX}
                rows={3}
                placeholder="Write an answer"
                style={{ width: '100%', padding: 10, border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                <button type="button" className="shop-btn is-primary" disabled={busy === q.id || !(answers[q.id] || '').trim()} onClick={() => answer(q.id)} style={{ minHeight: 40, padding: '8px 14px' }}>{busy === q.id ? 'Posting…' : 'Post answer'}</button>
                <span style={{ fontSize: 12, color: '#6b6b6b' }}>{(answers[q.id] || '').length}/{MAX}</span>
              </div>
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            {q.can_delete ? <button type="button" onClick={() => remove(q.id)} style={{ background: 'none', border: 'none', padding: 0, color: '#6b6b6b', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>Delete</button> : null}
            {q.can_report && onReport ? <button type="button" onClick={() => onReport({ type: 'listing_question', subject_id: q.id, question: q, lot })} style={{ background: 'none', border: 'none', padding: 0, color: '#6b6b6b', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>Report</button> : null}
          </div>
        </div>
      ))}
      {closed ? <div style={{ fontSize: 13, color: '#6b6b6b', marginTop: items.length ? 4 : 0 }}>Questions are closed on this sold listing.</div> : null}
      {showAsk ? (
        <form onSubmit={ask} style={{ marginTop: 8 }}>
          {!user ? (
            <button type="button" onClick={() => onNeedAuth && onNeedAuth()} className="shop-btn" style={{ minHeight: 44, padding: '10px 14px' }}>Sign in to ask a question</button>
          ) : needsVerify ? (
            <div style={{ fontSize: 13, color: '#6b6b6b' }}>Verify your email to ask a question.</div>
          ) : canAsk || user ? (
            <>
              <label htmlFor="ask-question" style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Ask a question</label>
              <textarea
                id="ask-question"
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, MAX))}
                maxLength={MAX}
                rows={3}
                placeholder="Ask the seller about this item"
                style={{ width: '100%', padding: 10, border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                <button type="submit" className="shop-btn is-primary" disabled={busy === true || !text.trim()} style={{ minHeight: 40, padding: '8px 14px' }}>{busy === true ? 'Sending…' : 'Post question'}</button>
                <span style={{ fontSize: 12, color: '#6b6b6b' }}>{text.length}/{MAX}</span>
              </div>
            </>
          ) : null}
        </form>
      ) : null}
      {error ? <div role="alert" style={{ color: '#a33', fontSize: 13, marginTop: 8 }}>{error}</div> : null}
    </section>
  )
}
