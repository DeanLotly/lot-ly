import { useEffect, useMemo, useState } from 'react'
import { INFO_ROUTES, isInfoRoute, PAGE_META } from './page-meta.js'
import { apiFetch, authHeaders, usePublicConfig } from './lib.jsx'
import { ContactSupportForm } from './SupportInbox.jsx'
import {
  HELP_ARTICLES, HELP_CATEGORIES, articlesInCategory, helpArticle, helpArticlePath,
  helpBody, helpCategory, helpCategoryPath, parseHelpPath, searchHelp,
} from '../../shared/help.js'

export { INFO_ROUTES, isInfoRoute, PAGE_META }

const wrap = { maxWidth: 720, margin: '0 auto 24px', background: '#fff', border: '1px solid #eee', borderRadius: 16, padding: '22px 20px 28px', lineHeight: 1.55, color: '#222', fontSize: 15 }
const h1 = { fontSize: 26, fontWeight: 800, letterSpacing: '-0.4px', margin: '0 0 8px' }
const h2 = { fontSize: 18, fontWeight: 700, margin: '22px 0 8px' }
const p = { margin: '0 0 12px' }
const ul = { margin: '0 0 12px', paddingLeft: 20 }
const draft = { background: '#fff6db', border: '1px solid #ead889', color: '#5c4b10', borderRadius: 10, padding: '10px 12px', fontSize: 13, margin: '0 0 16px', lineHeight: 1.45 }
const muted = { color: '#666', fontSize: 13, margin: '16px 0 0' }
const linkStyle = { color: '#111', fontWeight: 600 }
const crumb = { fontSize: 13, color: '#666', margin: '0 0 14px' }
const searchBox = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12, border: '1px solid #e5e5e5', fontSize: 16, margin: '8px 0 16px' }
const card = { display: 'block', background: '#faf8f5', border: '1px solid #eee', borderRadius: 12, padding: '12px 14px', marginBottom: 8, color: '#111', textDecoration: 'none' }
const noteStyle = { background: '#f8efe4', border: '1px solid #e6d4be', color: '#7a3b16', borderRadius: 10, padding: '10px 12px', fontSize: 14, margin: '0 0 12px' }

export function HelpPages({ page, path, onGo, user }) {
  const go = (to) => (e) => { if (e) e.preventDefault(); onGo(to) }
  if (page === 'terms') return <Terms go={go} />
  if (page === 'privacy') return <Privacy go={go} />
  const parsed = parseHelpPath(path || (page === 'buyer-protection' ? '/buyer-protection' : '/help')) || { kind: 'hub' }
  if (parsed.kind === 'article' || parsed.alias === 'buyer-protection') {
    const article = helpArticle(parsed.category, parsed.slug)
    if (article) return <HelpArticle article={article} alias={parsed.alias} go={go} user={user} onGo={onGo} />
  }
  if (parsed.kind === 'category') {
    const cat = helpCategory(parsed.category)
    if (cat) return <HelpCategory cat={cat} go={go} onGo={onGo} user={user} />
  }
  if (parsed.kind === 'missing') {
    return (
      <article style={wrap}>
        <h1 style={h1}>Article not found</h1>
        <p style={p}>That help page isn't here. Try search or go back to the Help Center.</p>
        <p style={p}><a href="/help" onClick={go('/help')} style={linkStyle}>Help Center</a></p>
      </article>
    )
  }
  return <HelpHome go={go} onGo={onGo} user={user} />
}

function HelpSearch({ go, autoFocus }) {
  const [q, setQ] = useState('')
  const cfg = usePublicConfig()
  const cardMode = !!(cfg && cfg.stripe_enabled)
  const results = useMemo(() => searchHelp(q, { cardPayments: cardMode }), [q, cardMode])
  return (
    <div>
      <label style={{ fontSize: 13, fontWeight: 600 }}>Search help
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Fees, claims, bidding…" autoFocus={autoFocus} style={searchBox} />
      </label>
      {q.trim().length >= 2 && results.length === 0 && <div style={{ fontSize: 14, color: '#666', marginBottom: 12 }}>No articles match “{q.trim()}”.</div>}
      {results.map((a) => (
        <a key={a.slug} href={helpArticlePath(a)} onClick={go(helpArticlePath(a))} style={card}>
          <div style={{ fontWeight: 700 }}>{a.title}</div>
          <div style={{ fontSize: 13, color: '#666', marginTop: 4 }}>{helpCategory(a.category)?.title} · {a.description}</div>
        </a>
      ))}
    </div>
  )
}

function HelpHome({ go, onGo, user }) {
  return (
    <article style={wrap}>
      <h1 style={h1}>Help Center</h1>
      <p style={{ ...p, color: '#555' }}>Guides to how Lot-ly works today — buying, selling, shipping, payments, Buyer Protection, auctions, and bundles. This is not legal advice.</p>
      <HelpSearch go={go} autoFocus={false} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10, marginTop: 8 }}>
        {HELP_CATEGORIES.map((c) => (
          <a key={c.slug} href={helpCategoryPath(c.slug)} onClick={go(helpCategoryPath(c.slug))} style={{ ...card, marginBottom: 0 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{c.title}</div>
            <div style={{ fontSize: 13, color: '#666' }}>{c.blurb}</div>
          </a>
        ))}
      </div>
      <div style={{ marginTop: 22 }}>
        <ContactSupportForm user={user} onGo={onGo} />
      </div>
      <p style={muted}><a href="/terms" onClick={go('/terms')} style={{ color: '#555' }}>Terms</a> and <a href="/privacy" onClick={go('/privacy')} style={{ color: '#555' }}>privacy</a> pages are drafts for review. <a href="/account/support" onClick={go('/account/support')} style={{ color: '#555' }}>Your support messages</a></p>
    </article>
  )
}

function HelpCategory({ cat, go, onGo, user }) {
  const articles = articlesInCategory(cat.slug)
  return (
    <article style={wrap}>
      <div style={crumb}><a href="/help" onClick={go('/help')} style={linkStyle}>Help</a> / {cat.title}</div>
      <h1 style={h1}>{cat.title}</h1>
      <p style={{ ...p, color: '#555' }}>{cat.blurb}</p>
      <HelpSearch go={go} />
      {articles.map((a) => (
        <a key={a.slug} href={helpArticlePath(a)} onClick={go(helpArticlePath(a))} style={card}>
          <div style={{ fontWeight: 700 }}>{a.title}</div>
          <div style={{ fontSize: 13, color: '#666', marginTop: 4 }}>{a.description}</div>
        </a>
      ))}
      <p style={muted}><a href="/help" onClick={go('/help')} style={{ color: '#555' }}>All categories</a> · <a href="/help#contact" onClick={go('/help')} style={{ color: '#555' }}>Contact support</a></p>
    </article>
  )
}

function Blocks({ blocks, go }) {
  return blocks.map((b, i) => {
    if (b.t === 'h2') return <h2 key={i} style={h2}>{b.text}</h2>
    if (b.t === 'ul') return <ul key={i} style={ul}>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>
    if (b.t === 'note') return <p key={i} style={noteStyle}>{b.text}</p>
    return <p key={i} style={p}>{b.text}</p>
  })
}

function Helpful({ slug }) {
  const key = 'lotly-help-vote:' + slug
  const [choice, setChoice] = useState(() => {
    try { return sessionStorage.getItem(key) || '' } catch { return '' }
  })
  const [msg, setMsg] = useState('')
  const vote = async (helpful) => {
    try {
      const res = await apiFetch('/api/help/feedback', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ article: slug, helpful }) })
      const d = await res.json()
      if (d.error) { setMsg(d.error); return }
      const v = helpful ? 'yes' : 'no'
      setChoice(v)
      try { sessionStorage.setItem(key, v) } catch {}
      setMsg('Thanks for the feedback.')
    } catch {
      setMsg('Could not save that right now.')
    }
  }
  return (
    <div style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid #eee' }}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Was this helpful?</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={() => vote(true)} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid #ddd', background: choice === 'yes' ? '#111' : '#fff', color: choice === 'yes' ? '#fff' : '#111', cursor: 'pointer', fontWeight: 600 }}>Yes</button>
        <button type="button" onClick={() => vote(false)} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid #ddd', background: choice === 'no' ? '#111' : '#fff', color: choice === 'no' ? '#fff' : '#111', cursor: 'pointer', fontWeight: 600 }}>No</button>
      </div>
      {msg && <div style={{ fontSize: 13, color: '#1b6b45', marginTop: 8 }}>{msg}</div>}
    </div>
  )
}

function HelpArticle({ article, alias, go, onGo, user }) {
  const cat = helpCategory(article.category)
  const related = HELP_ARTICLES.filter((a) => a.category === article.category && a.slug !== article.slug)
  const cfg = usePublicConfig()
  const cardMode = !!(cfg && cfg.stripe_enabled)
  useEffect(() => { window.scrollTo(0, 0) }, [article.slug])
  return (
    <article style={wrap}>
      <div style={crumb}>
        <a href="/help" onClick={go('/help')} style={linkStyle}>Help</a>
        {' / '}
        <a href={helpCategoryPath(cat.slug)} onClick={go(helpCategoryPath(cat.slug))} style={linkStyle}>{cat.title}</a>
        {' / '}
        {article.title}
      </div>
      <h1 style={h1}>{article.title}</h1>
      <p style={{ ...p, color: '#555' }}>{article.description}</p>
      <Blocks blocks={helpBody(article, cardMode)} go={go} />
      {related.length ? (
        <>
          <h2 style={h2}>Related</h2>
          {related.map((a) => (
            <a key={a.slug} href={helpArticlePath(a)} onClick={go(helpArticlePath(a))} style={card}>{a.title}</a>
          ))}
        </>
      ) : null}
      <Helpful slug={article.slug} />
      <div style={{ marginTop: 22 }}><ContactSupportForm user={user} onGo={onGo} compact={false} /></div>
      <p style={muted}>
        <a href="/help" onClick={go('/help')} style={{ color: '#555' }}>Help Center</a>
        {alias ? ' · This page is also available from Buyer Protection in the footer.' : null}
      </p>
    </article>
  )
}

function Terms({ go }) {
  const cfg = usePublicConfig()
  const cardMode = !!(cfg && cfg.stripe_enabled)
  return (
    <article style={wrap}>
      <h1 style={h1}>Terms of use</h1>
      <div style={draft}><b>DRAFT — for Levi to review.</b> This page is a placeholder so the site can link to terms. It is not a finished legal agreement and is not legal advice. Do not treat it as binding until it has been reviewed and replaced.</div>
      <p style={p}>Lot-ly is a secondhand marketplace where people list, buy, and sell goods. By using the site you agree to use it honestly, not to list prohibited or counterfeit items, and not to harass other people.</p>
      <p style={p}>Listings, offers, orders, messages, claims and reviews are provided as the product currently works, including Buyer Protection as described on this site. {cardMode ? 'Card payments are processed by Stripe, and seller payouts are sent through Stripe Connect.' : 'Checkout records an order on a ledger; card payments and withdrawals are not offered yet.'}</p>
      <p style={p}>Demo listings are samples and are not for sale. Lot-ly may hide, relabel, or remove content, and may change features as the product develops.</p>
      <p style={muted}>Last updated as a draft on 4 December 2026. Please replace this text with reviewed terms before presenting it as official. <a href="/help" onClick={go('/help')} style={{ color: '#555' }}>Help</a></p>
    </article>
  )
}

function Privacy({ go }) {
  return (
    <article style={wrap}>
      <h1 style={h1}>Privacy</h1>
      <div style={draft}><b>DRAFT — for Levi to review.</b> This page is a placeholder so the site can link to a privacy policy. It is not a finished policy and is not legal advice. Do not treat it as official until it has been reviewed and replaced.</div>
      <p style={p}>Lot-ly collects the account information you provide (such as your name, email, and saved addresses), the listings, messages, offers and orders you create, and basic technical data needed to run the site (for example, whether you are signed in).</p>
      <p style={p}>That information is used to operate the marketplace: showing listings, completing checkout, shipping, claims, reviews, and notifying you about activity on your account. Public profile details and listings can appear in search and on seller pages, including to search engines when a page is public.</p>
      <p style={p}>You can update your listings and account details while signed in. A fuller policy will describe retention, sharing with service providers, and how to ask for a copy or deletion of your data.</p>
      <p style={muted}>Last updated as a draft on 4 December 2026. Please replace this text with a reviewed privacy policy before presenting it as official. <a href="/help" onClick={go('/help')} style={{ color: '#555' }}>Help</a></p>
    </article>
  )
}
