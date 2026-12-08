import { useEffect, useMemo, useState } from 'react'
import { INFO_ROUTES, isInfoRoute, PAGE_META } from './page-meta.js'
import { apiFetch, authHeaders, usePublicConfig } from './lib.jsx'
import { ContactSupportForm } from './SupportInbox.jsx'
import { CopyrightPage } from './Copyright69.jsx'
import { SellerInfoPage } from './Inform69.jsx'
import { NEW_SELLER_SALES, STANDARD_HOLD_DAYS, NEW_SELLER_HOLD_DAYS, word, priceCapText } from '../../shared/new-seller-limits.js'
import {
  HELP_ARTICLES, HELP_CATEGORIES, articlesInCategory, helpArticle, helpArticlePath,
  helpBody, helpCategory, helpCategoryPath, parseHelpPath, searchHelp,
  BUYER_PROTECTION_HELP, CLAIM_HELP, FEE_HELP,
} from '../../shared/help.js'

export { INFO_ROUTES, isInfoRoute, PAGE_META }

// "two days, or five days for a seller's first three sales"
const HOLD = `${word(STANDARD_HOLD_DAYS)} days, or ${word(NEW_SELLER_HOLD_DAYS)} days for a seller’s first ${word(NEW_SELLER_SALES)} sales`

const wrap = { maxWidth: 720, margin: '0 auto 24px', background: '#fff', border: '1px solid #eee', borderRadius: 16, padding: '22px 20px 28px', lineHeight: 1.55, color: '#222', fontSize: 15 }
const h1 = { fontSize: 26, fontWeight: 800, letterSpacing: '-0.4px', margin: '0 0 8px' }
const h2 = { fontSize: 18, fontWeight: 700, margin: '22px 0 8px' }
const p = { margin: '0 0 12px' }
const ul = { margin: '0 0 12px', paddingLeft: 20 }
const muted = { color: '#666', fontSize: 13, margin: '16px 0 0' }
const linkStyle = { color: '#111', fontWeight: 600 }
const crumb = { fontSize: 13, color: '#666', margin: '0 0 14px' }
const searchBox = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12, border: '1px solid #e5e5e5', fontSize: 16, margin: '8px 0 16px' }
const card = { display: 'block', background: '#faf8f5', border: '1px solid #eee', borderRadius: 12, padding: '12px 14px', marginBottom: 8, color: '#111', textDecoration: 'none' }
const noteStyle = { background: '#f8efe4', border: '1px solid #e6d4be', color: '#7a3b16', borderRadius: 10, padding: '10px 12px', fontSize: 14, margin: '0 0 12px' }

export function HelpPages({ page, path, onGo, user, onNeedAuth }) {
  const go = (to) => (e) => { if (e) e.preventDefault(); onGo(to) }
  if (page === 'terms') return <Terms go={go} />
  if (page === 'privacy') return <Privacy go={go} />
  if (page === 'copyright') return <CopyrightPage user={user} go={onGo} />
  if (page === 'seller-info') return <SellerInfoPage user={user} onGo={onGo} onNeedAuth={onNeedAuth} />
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
      <p style={muted}><a href="/terms" onClick={go('/terms')} style={{ color: '#555' }}>Terms</a> · <a href="/privacy" onClick={go('/privacy')} style={{ color: '#555' }}>Privacy</a> · <a href="/account/support" onClick={go('/account/support')} style={{ color: '#555' }}>Your support messages</a></p>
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
  const A = ({ href, children }) => <a href={href} onClick={go(href)} style={linkStyle}>{children}</a>
  return (
    <article style={wrap}>
      <h1 style={h1}>Terms of use</h1>
      <p style={{ ...p, color: '#555' }}>Last updated December 7, 2026</p>
      <p style={p}>These terms explain how Lot-ly works and what you agree to when you use the site at lot-ly.com. Lot-ly is a peer-to-peer marketplace operated from Oklahoma, USA. We provide the venue that connects buyers and sellers. We are not the seller of items listed by members, and we do not take ownership of those items.</p>

      <h2 style={h2}>1. Using Lot-ly</h2>
      <p style={p}>You must be 18 or older to create an account or use Lot-ly. By using the site you confirm that you meet that age requirement.</p>
      <p style={p}>You need an account to buy, sell, message, or leave a review. Keep your email and password safe, and tell us if you think someone else has used your account. You can review and sign out of devices in Account → Security.</p>
      <p style={p}>Use the site honestly. Do not harass anyone, try to trick other members, interfere with the site, or use it for anything illegal. We may hide content, limit features, or suspend or close an account that breaks these terms.</p>

      <h2 style={h2}>2. Buying and selling</h2>
      <p style={p}>Members list items for sale at a set price, run auctions, make and accept offers, and can buy several items from one seller as a bundle, sometimes with a discount. Your cart can hold items from more than one seller; checkout then creates a separate order for each seller.</p>
      <p style={p}>Sellers are responsible for their listings, including photos, descriptions, condition, price, shipping or pickup, and getting the item to the buyer. Buyers are responsible for paying through Lot-ly and providing a valid shipping address when an order is shipped.</p>
      <p style={p}>A bid, an accepted offer, and a completed checkout are commitments to complete that purchase, subject to these terms and the order and claim rules on the site. If you win an auction or a seller accepts your offer, you have three days to check out. If you do not, the order is cancelled.</p>
      <p style={p}>Some listings are marked as samples. Those demo listings are not for sale.</p>
      <p style={p}>New sellers have limits to protect buyers. Until a seller has {NEW_SELLER_SALES} completed sales, they can list items up to {priceCapText()} and their payout is held {NEW_SELLER_HOLD_DAYS} days after delivery instead of {STANDARD_HOLD_DAYS}. If the buyer confirms the order sooner, the seller is paid right away. A completed sale is a confirmed order with no claim decided against the seller. We can lift these limits for a seller at our discretion.</p>

      <h2 style={h2}>3. Fees and payments</h2>
      <p style={p}>At checkout you pay the item price (or the accepted offer, or a bundle subtotal after any discount), shipping when it applies, and a Buyer Protection fee. The fee is 5% of the item subtotal plus $0.70, rounded to the nearest cent. On a bundle it is charged once on the discounted subtotal, not once per item. Shipping is not part of that subtotal. The seller does not receive this fee. See <A href={FEE_HELP}>Fees at checkout</A> for a worked example.</p>
      {cardMode
        ? <p style={p}>You pay the total by card on Stripe’s secure payment page. Lot-ly never sees or stores your card number. Stripe processes the payment. The item price and shipping are held and sent to the seller after the order is confirmed. Lot-ly keeps the Buyer Protection fee.</p>
        : <p style={p}>Today, checkout records your order on Lot-ly’s ledger and no real money is charged. Card payments are planned. When they are on, you will pay the total by card on Stripe’s secure payment page. Lot-ly will never see or store your card number. Stripe will process the payment. The item price and shipping will go to the seller after the order is confirmed, and Lot-ly will keep the Buyer Protection fee.</p>}
      <p style={p}>Pay only through Lot-ly. Payments arranged off the site — for example through a payment app, cash in another chat, or gift cards — are not covered by Buyer Protection.</p>

      <h2 style={h2}>4. Shipping</h2>
      <p style={p}>Sellers choose shipping, local pickup, or both. For a shipped order, the seller should send the item within their handling time (3 days if they do not set one). After an order is paid, the seller can mark it shipped and may add a carrier and tracking number.</p>
      <p style={p}>Automatic USPS tracking updates and prepaid USPS labels bought through Lot-ly are not available yet. Until they are, sellers enter carrier and tracking details themselves.</p>
      <p style={p}>You can cancel an order that has been paid but not yet shipped. If a paid order is still unshipped 4 days after the handling time, it is cancelled automatically and the buyer is refunded in full.</p>

      <h2 style={h2}>5. Buyer Protection, claims, and returns</h2>
      <p style={p}>Buyer Protection is included on checkout. After an order is marked delivered or picked up, you can confirm it is OK (Everything’s OK) or open a claim. If you do neither, and there is no open claim or active return, the order is confirmed automatically after {HOLD}. Once an order is confirmed you can no longer open a claim. The seller is paid only after confirmation.</p>
      <p style={p}>You can also open a claim while the order is marked shipped. You cannot open a claim on an order that is still waiting to be shipped, already confirmed, already refunded, or after that window closes ({HOLD} after delivery or pickup). An order can have at most three claims, and only one claim open at a time.</p>
      <p style={p}>You can claim that the item was not received, is not as described, arrived damaged, appears counterfeit, or some other problem. Opening a claim holds the seller’s payout until it is resolved. The seller can refund you, offer a return, or dispute the claim. Either of you can ask Lot-ly to step in. If a claim is resolved in your favor, or the seller refunds the order, you get a full refund of the item amount, the Buyer Protection fee, and shipping. See <A href={BUYER_PROTECTION_HELP}>How Buyer Protection works</A> and <A href={CLAIM_HELP}>Opening a claim</A>.</p>
      <p style={p}>Separate from a claim, each listing has a return policy chosen by the seller: no returns, 14-day returns, or 30-day returns, counted from delivery or pickup. If the seller allows returns, you can request one during that window even if the order has already been confirmed. The seller can accept or decline. A return in progress also holds the seller’s payout.</p>

      <h2 style={h2}>6. What you cannot list or do</h2>
      <p style={p}>You may not list weapons or explosives (including firearms and ammunition), illegal drugs, counterfeit or replica goods, live animals, recalled products, government IDs or personal documents, or stolen property. Tobacco and vape products, cannabis or CBD items, and weapon-like objects such as swords or airsoft guns may be removed after review. Listings that appear to copy a brand can also be held. See <A href="/help/account-safety/prohibited-items">Prohibited items</A>.</p>
      <p style={p}>Do not spam, scrape the site, manipulate bids or reviews, or ask someone to pay or continue a conversation off Lot-ly. We may remove content and suspend accounts that break these rules.</p>

      <h2 style={h2}>7. Messages, Q&amp;A, reviews, and reports</h2>
      <p style={p}>Messages between members, public questions and answers on a listing, and reviews are part of the site. After an order is confirmed, the buyer and seller can leave a review for 14 days. Lot-ly may hide or remove a message, question, answer, or review that breaks these terms.</p>
      <p style={p}>You can block a member and report a listing, message, or user. Reports go to Lot-ly staff. A blocked member cannot buy from you, bid, make offers, or message you.</p>
      <p style={p}>To report a listing for copyright, see <A href="/copyright">Copyright</A>. It explains how to send a takedown notice or a counter-notice. Lot-ly removes listings that use someone else’s copyrighted work after a valid notice, and closes the accounts of repeat infringers (three strikes in two years).</p>
      <p style={p}>You can also use <strong>Report this seller</strong> on a listing or a shop page to tell us about suspicious activity. Sellers who sell a very large volume (200 or more sales and $5,000 or more in a year) must give Lot-ly their contact, bank and tax details, which are held by Lot-ly’s payment provider, and Lot-ly may pause new sales if they don’t. Sellers with $20,000 or more in a year must show their name, address and contact details on their listings, as federal law (the INFORM Consumers Act) requires, with the exceptions the law allows.</p>

      <h2 style={h2}>8. Ending or suspending an account</h2>
      <p style={p}>You can stop using Lot-ly at any time. To delete your account, go to Account → Settings → Security and choose “Delete my account.” You will need your password. You can’t delete while you have an open order, claim, return, or payout, or an auction with bids. Finish those first and then try again.</p>
      <p style={p}>We may suspend or close an account, or remove listings, if we believe these terms have been broken, if we have to by law, or to protect members or the site. A suspended account cannot list, buy, bid, offer, or message.</p>

      <h2 style={h2}>9. Disclaimers and limits</h2>
      <p style={p}>Lot-ly is a venue. Other members, not Lot-ly, sell the items. We do not guarantee that a listing is accurate, that an item is genuine, or that a buyer or seller will complete an order. The site is provided as it is, and features may change.</p>
      <p style={p}>To the extent the law allows, Lot-ly is not responsible for items, listings, or disagreements between members, or for delays or outages. If we are liable to you, that liability is limited to the Buyer Protection fees you paid us in the 12 months before the claim, or $100, whichever is more. This does not limit responsibility that the law does not allow us to limit, such as for fraud or for injury we cause.</p>

      <h2 style={h2}>10. Disputes with Lot-ly</h2>
      <p style={p}>If you have a problem with Lot-ly itself, message us first through <A href="/help">support in the Help Center</A> or <A href="/account/support">Account → Support</A>, and we will try to resolve it with you informally. If we cannot, you may bring a claim in small claims court or in the state or federal courts in Oklahoma. Oklahoma law governs these terms. These terms do not require arbitration, and they do not ask you to give up a class action.</p>
      <p style={p}>Claims and returns between a buyer and a seller follow the Buyer Protection and return process above, not this section.</p>

      <h2 style={h2}>11. Changes</h2>
      <p style={p}>We may update these terms. When we do, we will change the date at the top of this page. If a change is significant, we may also email the address on your account. If you keep using Lot-ly after the updated terms are posted, you agree to them. If you do not agree, stop using the site and contact us to close your account.</p>

      <h2 style={h2}>12. How to reach us</h2>
      <p style={p}>For questions about these terms, privacy, or a dispute with Lot-ly, message us through <A href="/help">support in the Help Center</A> or <A href="/account/support">Account → Support</A>. You need to be signed in. Replies appear under Account → Support.</p>
      <p style={muted}><A href="/privacy">Privacy</A> · <A href="/help">Help Center</A></p>
    </article>
  )
}

function Privacy({ go }) {
  const A = ({ href, children }) => <a href={href} onClick={go(href)} style={linkStyle}>{children}</a>
  return (
    <article style={wrap}>
      <h1 style={h1}>Privacy policy</h1>
      <p style={{ ...p, color: '#555' }}>Last updated December 7, 2026</p>
      <p style={p}>This policy explains what information Lot-ly collects, how we use it, and the choices you have. Lot-ly is a peer-to-peer marketplace operated from Oklahoma, USA. It is for people 18 and older.</p>

      <h2 style={h2}>Information we collect</h2>
      <p style={p}>We collect the information you give us when you create and use an account: your name, email address, password (stored as a hash, not in plain text), username and shop profile, and the shipping addresses you save.</p>
      <p style={p}>We also store what you do on the site: listings and photos, messages, offers, bids, carts and orders, claims and returns, reviews, public questions and answers, support messages, favorites, shops you follow, saved searches, feed preferences, and notification preferences.</p>
      <p style={p}>If you are signed in, we keep a recently viewed list (the last 40 items) and recent searches (the last 12) so we can show them to you and personalize Home. You can clear those lists from your account.</p>
      <p style={p}>To keep the site signed in and secure, we store session records: a sign-in token (as a hash), your device’s browser details, an IP address, and when the session was last used. Sessions expire after 30 days of inactivity. We also keep short-lived rate-limit records, usually for about 2 days, to reduce spam and abuse.</p>
      <p style={p}>We record a few first-party analytics events: a listing view, a checkout start, and a search that returned no results. Those events include an event name, the time, and sometimes a listing id or the search words. They do not include your name, email, user id, or IP address.</p>
      <p style={p}>We also count page views, without cookies. Each view records the page, the website you came from, any campaign tags in the link, your device type (phone, tablet or computer), and your country. To count visitors we make a code from your IP address and browser details mixed with a random value that changes every day, so the code can’t be traced back to you or matched from one day to the next. We never store the IP address itself. Individual views are deleted after 8 days and only daily totals are kept. We skip these counts if your browser sends a Do Not Track or Global Privacy Control signal.</p>

      <h2 style={h2}>Cookies and storage on your device</h2>
      <p style={p}>Lot-ly does not use advertising cookies or third-party analytics cookies. Your sign-in is kept in local storage on your device (a token named lotly-token), not in a cookie. Your browser may also store a guest cart, guest favorites, recently viewed items, recent searches, and whether you have dismissed a hint, such as the install prompt or the photo-zoom tip.</p>
      <p style={p}>Session storage keeps short-lived choices for the current tab, such as your Home feed tab, a temporary bundle tray, and whether you dismissed the verify-email banner.</p>
      <p style={p}>Cloudflare, which hosts and protects the site, may set its own cookies or use Turnstile, a bot check we show when you create an account or request a password reset. Cloudflare may also collect limited traffic data to keep the site running and protected.</p>

      <h2 style={h2}>How we use this information</h2>
      <p style={p}>We use it to run the marketplace: create your account, show listings, complete checkout, ship or arrange pickup, handle claims and returns, show reviews and public Q&amp;A, personalize your feed, prevent spam and fraud, and send the emails you request or turn on (such as a verification or password-reset link, and notification emails you have enabled). We also use it to understand how the site is used and to comply with the law.</p>
      <p style={p}>Public profile details, listings, reviews, and public Q&amp;A can appear on the site and in search engines when a page is public.</p>

      <h2 style={h2}>Who we share it with</h2>
      <p style={p}>We do not sell your personal data.</p>
      <p style={p}>Other members see what the site already shows them, such as your public shop, listings, reviews, and public questions and answers. We also use service providers to operate Lot-ly:</p>
      <ul style={ul}>
        <li>Cloudflare, for hosting and security (Workers, D1 databases, R2 photo storage, and Turnstile).</li>
        <li>Resend, to send email.</li>
        <li>Stripe, when card payments are on, to process payments. Card numbers are handled by Stripe, not stored by Lot-ly.</li>
        <li>USPS, when prepaid labels are on, to create shipping labels and tracking. That will include the shipping address needed for the label.</li>
      </ul>
      <p style={p}>We may also share information if the law requires it, or if we need to protect members or the site.</p>

      <h2 style={h2}>How long we keep it</h2>
      <p style={p}>Account and marketplace records are kept while your account is open, and for as long as we need them for orders, claims, security, or the law.</p>
      <ul style={ul}>
        <li>Sign-in sessions: until they expire after 30 days of inactivity, or sooner if you sign out or change your password (which signs out other devices).</li>
        <li>Email logs: 90 days. These logs store the email type, status, and recipient domain, not the email body.</li>
        <li>Expired sign-in or reset tokens: removed about 7 days after they expire.</li>
        <li>Rate-limit records: about 2 days.</li>
        <li>Recently viewed items: the last 40. Recent searches: the last 12.</li>
        <li>Analytics events: kept so we can understand how the site is used. They do not identify you.</li>
      </ul>

      <h2 style={h2}>Your choices</h2>
      <p style={p}>While you are signed in, you can update your profile, addresses, password, email, and notification settings, delete a saved address, clear recently viewed items and recent searches, and edit or remove your listings.</p>
      <p style={p}>To ask for a copy of your data or a correction, message us through <A href="/help">support in the Help Center</A> or <A href="/account/support">Account → Support</A>.</p>
      <p style={p}><strong>Delete your account yourself:</strong> go to Account → Settings → Security and choose “Delete my account.” Type your password and the word DELETE. This removes your name, email, username, photo, bio, and saved addresses, ends your active listings, deletes your drafts, favorites, follows, saved searches, notifications, and preferences, and signs you out everywhere. We keep the records of past orders, claims, returns, payments, reviews, and messages with other members, because they involve other people and we may need them for security, disputes, or the law. Those show you as “Deleted member.” You can’t delete while you have an open order, claim, return, payout, or an auction with bids; the screen tells you what to finish first.</p>
      <p style={p}>You can unsubscribe from notification emails with the link in those emails, or in Account → Email. Password-reset and account emails still send when you request them.</p>

      <h2 style={h2}>People under 18</h2>
      <p style={p}>Lot-ly is for adults only. We do not knowingly collect personal information from anyone under 18. If you think a minor has an account, message us through <A href="/help">support in the Help Center</A> or <A href="/account/support">Account → Support</A> and we will delete it.</p>

      <h2 style={h2}>Changes</h2>
      <p style={p}>We may update this policy. When we do, we will change the date at the top of this page. If a change is significant, we may also email the address on your account.</p>

      <h2 style={h2}>How to reach us</h2>
      <p style={p}>For privacy questions, message us through <A href="/help">support in the Help Center</A> or <A href="/account/support">Account → Support</A>. You need to be signed in. Replies appear under Account → Support.</p>
      <p style={muted}><A href="/terms">Terms of use</A> · <A href="/help">Help Center</A></p>
    </article>
  )
}
