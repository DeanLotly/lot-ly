import { useEffect, useState } from 'react'
import { CATS, useLockBody, apiFetch, authHeaders } from './lib.jsx'
import { CATALOG_BRANDS, SIZE_SETS } from './catalog.js'

const INTERESTS = CATS.filter((c) => c.id !== 'All' && c.slugs && c.slugs[0])

const PRICE_BANDS = [
  { id: 'any', label: 'Any price', min: null, max: null },
  { id: 'under25', label: 'Under $25', min: null, max: 2500 },
  { id: '25-75', label: '$25–$75', min: 2500, max: 7500 },
  { id: '75-200', label: '$75–$200', min: 7500, max: 20000 },
  { id: '200plus', label: '$200 and up', min: 20000, max: null },
]

const emptyDraft = {
  categories: [],
  sizes: [],
  brands: [],
  min_price: null,
  max_price: null,
}

const fromPrefs = (prefs) => ({
  categories: [...((prefs && prefs.categories) || [])],
  sizes: [...((prefs && prefs.sizes) || [])],
  brands: [...((prefs && prefs.brands) || [])],
  min_price: prefs && prefs.min_price != null ? prefs.min_price : null,
  max_price: prefs && prefs.max_price != null ? prefs.max_price : null,
})

const toggle = (list, value) => {
  const v = String(value)
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

const bandOf = (min, max) => {
  const hit = PRICE_BANDS.find((b) => b.min === min && b.max === max)
  return hit ? hit.id : 'any'
}

function Chip({ on, onClick, children }) {
  return (
    <button type="button" className={'feed-chip' + (on ? ' is-on' : '')} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  )
}

function StepInterests({ draft, setDraft }) {
  return (
    <div>
      <p className="feed-onboard-lead">What do you like to browse? Pick as many as you want.</p>
      <div className="feed-chip-row">
        {INTERESTS.map((c) => (
          <Chip key={c.slugs[0]} on={draft.categories.includes(c.slugs[0])} onClick={() => setDraft((d) => ({ ...d, categories: toggle(d.categories, c.slugs[0]) }))}>
            {c.id}
          </Chip>
        ))}
      </div>
    </div>
  )
}

function StepSizes({ draft, setDraft }) {
  return (
    <div>
      <p className="feed-onboard-lead">Add the sizes you wear, if you shop clothes, shoes, or kids’ things. You can skip this.</p>
      {Object.values(SIZE_SETS).map((set) => (
        <div key={set.id} className="feed-size-set">
          <div className="feed-size-label">{set.label}</div>
          <div className="feed-chip-row">
            {set.sizes.map((s) => (
              <Chip key={set.id + s} on={draft.sizes.includes(s)} onClick={() => setDraft((d) => ({ ...d, sizes: toggle(d.sizes, s) }))}>{s}</Chip>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function StepBrands({ draft, setDraft }) {
  const band = bandOf(draft.min_price, draft.max_price)
  return (
    <div>
      <p className="feed-onboard-lead">Favorite brands from our list, and a price range if you have one.</p>
      <div className="feed-chip-row">
        {CATALOG_BRANDS.filter((b) => b !== 'Unmarked').map((b) => (
          <Chip key={b} on={draft.brands.includes(b)} onClick={() => setDraft((d) => ({ ...d, brands: toggle(d.brands, b) }))}>{b}</Chip>
        ))}
      </div>
      <div className="feed-size-label" style={{ marginTop: 16 }}>Price range</div>
      <div className="feed-chip-row">
        {PRICE_BANDS.map((b) => (
          <Chip key={b.id} on={band === b.id} onClick={() => setDraft((d) => ({ ...d, min_price: b.min, max_price: b.max }))}>{b.label}</Chip>
        ))}
      </div>
    </div>
  )
}

async function savePrefs(draft, { done, skipped } = {}) {
  const res = await apiFetch('/api/me/feed-prefs', {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({
      categories: draft.categories,
      sizes: draft.sizes,
      brands: draft.brands,
      min_price: draft.min_price,
      max_price: draft.max_price,
      done: !!done,
      skipped: !!skipped,
    }),
  })
  return res.json()
}

export function FeedOnboardingSheet({ open, initial, onClose, onSaved }) {
  useLockBody(open)
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState(() => fromPrefs(initial))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (open) {
      setStep(0)
      setDraft(fromPrefs(initial))
      setErr('')
    }
    // Only reset when the sheet opens. A later user refresh should not wipe a step in progress.
  }, [open])
  if (!open) return null

  const closeWith = async (opts) => {
    setBusy(true)
    setErr('')
    try {
      const d = await savePrefs(draft, opts)
      if (d.error) { setErr(d.error); setBusy(false); return }
      onSaved && onSaved(d.prefs)
      onClose && onClose()
    } catch {
      setErr('Could not save your preferences.')
    }
    setBusy(false)
  }

  const titles = ['What are you into?', 'Your sizes', 'Brands and budget']
  return (
    <div className="feed-onboard-scrim" onClick={() => !busy && closeWith({ skipped: true })}>
      <div className="feed-onboard-sheet" role="dialog" aria-labelledby="feed-onboard-title" onClick={(e) => e.stopPropagation()}>
        <div className="feed-onboard-progress" aria-hidden="true">
          {[0, 1, 2].map((i) => <span key={i} className={i <= step ? 'is-on' : ''} />)}
        </div>
        <div className="feed-onboard-kicker">Tune your feed · {step + 1} of 3</div>
        <h2 id="feed-onboard-title" className="feed-onboard-title">{titles[step]}</h2>
        {step === 0 && <StepInterests draft={draft} setDraft={setDraft} />}
        {step === 1 && <StepSizes draft={draft} setDraft={setDraft} />}
        {step === 2 && <StepBrands draft={draft} setDraft={setDraft} />}
        {err ? <div className="feed-onboard-err">{err}</div> : null}
        <div className="feed-onboard-actions">
          <button type="button" className="feed-onboard-skip" disabled={busy} onClick={() => closeWith({ skipped: true })}>Skip for now</button>
          <div className="feed-onboard-nav">
            {step > 0 && <button type="button" className="feed-onboard-back" disabled={busy} onClick={() => setStep((s) => s - 1)}>Back</button>}
            {step < 2
              ? <button type="button" className="feed-onboard-next" disabled={busy} onClick={() => setStep((s) => s + 1)}>Continue</button>
              : <button type="button" className="feed-onboard-next" disabled={busy} onClick={() => closeWith({ done: true })}>{busy ? 'Saving…' : 'See my feed'}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

export function FeedPrefsPage({ prefs, onSaved, onToast }) {
  const [draft, setDraft] = useState(() => fromPrefs(prefs))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setDraft(fromPrefs(prefs)) }, [prefs])
  const save = async () => {
    setBusy(true); setErr('')
    try {
      const d = await savePrefs(draft, { done: true })
      if (d.error) { setErr(d.error); setBusy(false); return }
      onSaved && onSaved(d.prefs)
      onToast && onToast('Preferences saved')
    } catch { setErr('Could not save your preferences.') }
    setBusy(false)
  }
  return (
    <div className="feed-prefs">
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Preferences</div>
      <p className="feed-onboard-lead">These shape your For you feed on the home page. You can change them whenever you like.</p>
      <div className="feed-prefs-block">
        <div className="feed-size-label">Interests</div>
        <StepInterests draft={draft} setDraft={setDraft} />
      </div>
      <div className="feed-prefs-block">
        <div className="feed-size-label">Sizes</div>
        <StepSizes draft={draft} setDraft={setDraft} />
      </div>
      <div className="feed-prefs-block">
        <div className="feed-size-label">Brands and budget</div>
        <StepBrands draft={draft} setDraft={setDraft} />
      </div>
      {err ? <div className="feed-onboard-err">{err}</div> : null}
      <button type="button" className="feed-onboard-next" disabled={busy} onClick={save} style={{ marginTop: 8 }}>{busy ? 'Saving…' : 'Save preferences'}</button>
    </div>
  )
}

export { emptyDraft, fromPrefs, PRICE_BANDS }
