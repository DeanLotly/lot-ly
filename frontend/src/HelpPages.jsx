const wrap = { maxWidth: 640, margin: '0 auto 24px', background: '#fff', border: '1px solid #eee', borderRadius: 16, padding: '22px 20px 28px', lineHeight: 1.55, color: '#222', fontSize: 15 }
const h1 = { fontSize: 26, fontWeight: 800, letterSpacing: '-0.4px', margin: '0 0 8px' }
const h2 = { fontSize: 18, fontWeight: 700, margin: '22px 0 8px' }
const p = { margin: '0 0 12px' }
const ul = { margin: '0 0 12px', paddingLeft: 20 }
const draft = { background: '#fff6db', border: '1px solid #ead889', color: '#5c4b10', borderRadius: 10, padding: '10px 12px', fontSize: 13, margin: '0 0 16px', lineHeight: 1.45 }
const muted = { color: '#666', fontSize: 13, margin: '16px 0 0' }

export const INFO_ROUTES = ['help', 'buyer-protection', 'terms', 'privacy']

export function isInfoRoute(name) {
  return INFO_ROUTES.includes(name)
}

export const PAGE_META = {
  help: { title: 'Help — How Lot-ly works', description: 'How buying, selling, offers, bundles, shipping and payouts work on Lot-ly.' },
  'buyer-protection': { title: 'Buyer Protection — Lot-ly', description: 'How Lot-ly Buyer Protection works: the 5% + $0.70 fee, the 2-day claim window, refunds and when sellers are paid.' },
  terms: { title: 'Terms of use (draft) — Lot-ly', description: 'Draft terms of use for Lot-ly. This is a placeholder for review and is not legal advice.' },
  privacy: { title: 'Privacy (draft) — Lot-ly', description: 'Draft privacy policy for Lot-ly. This is a placeholder for review and is not legal advice.' },
  home: { title: 'Lot-ly — Buy and sell secondhand', description: 'Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly.' },
  search: { title: 'Search | Lot-ly', description: 'Search secondhand listings on Lot-ly.' },
}

export function SiteFooter({ onGo }) {
  const go = (path) => (e) => { e.preventDefault(); onGo(path) }
  const a = { color: '#555', textDecoration: 'none', fontSize: 13 }
  return (
    <footer style={{ marginTop: 28, padding: '18px 4px 8px', borderTop: '1px solid #eee', color: '#888', fontSize: 12, lineHeight: 1.6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px', marginBottom: 8 }}>
        <a href="/help" onClick={go('/help')} style={a}>Help</a>
        <a href="/buyer-protection" onClick={go('/buyer-protection')} style={a}>Buyer Protection</a>
        <a href="/terms" onClick={go('/terms')} style={a}>Terms</a>
        <a href="/privacy" onClick={go('/privacy')} style={a}>Privacy</a>
      </div>
      <div>Lot-ly is a secondhand marketplace. Checkout today records orders on a ledger; card payments are not charged yet.</div>
    </footer>
  )
}

export function HelpPages({ page, onGo }) {
  const go = (path) => (e) => { e.preventDefault(); onGo(path) }
  if (page === 'buyer-protection') return <BuyerProtection onGo={onGo} go={go} />
  if (page === 'terms') return <Terms go={go} />
  if (page === 'privacy') return <Privacy go={go} />
  return <HelpHome go={go} />
}

function HelpHome({ go }) {
  return (
    <article style={wrap}>
      <h1 style={h1}>How Lot-ly works</h1>
      <p style={{ ...p, color: '#555' }}>A short guide to buying, selling, offers, bundles, shipping and payouts. This describes how the site works today — it is not legal advice.</p>

      <h2 style={h2}>Buying</h2>
      <p style={p}>Browse or search listings, open one you like, and buy it at the listed price or make an offer on a buy-now item. Auctions take bids until they end. Demo listings are samples and are not for sale.</p>
      <p style={p}>At checkout you add a shipping address (or choose local pickup if the seller offers it). You'll see the item price, a Buyer Protection fee, and shipping before you confirm. Lot-ly records the order on your ledger — you are not charged on a card today.</p>
      <p style={p}>The seller then ships (or meets you for pickup). When the item arrives, confirm you received it. If you don't, the order is confirmed automatically two days after it's marked delivered, unless you have an open claim.</p>

      <h2 style={h2}>Offers and auctions</h2>
      <ul style={ul}>
        <li>On a buy-now listing you can send an offer. The seller can accept, decline, or counter. You can also counter back. Some sellers set a minimum offer.</li>
        <li>On an auction, bid before it ends. If your bid is the highest and meets any reserve, you win and then complete checkout so the seller can ship.</li>
      </ul>

      <h2 style={h2}>Bundles</h2>
      <p style={p}>If a seller offers bundle discounts, you can pick several of their buy-now items (from their page or via “Shop bundle” on a listing). The discount is based on how many items you pick (for example 2+ at 10%, 3+ at 15%, 5+ at 20%, if the seller uses those tiers).</p>
      <p style={p}>A bundle is one order: one combined shipping charge (the seller's flat bundle rate, or the highest shipping among the items), and one Buyer Protection fee on the discounted subtotal. If any item sells or changes price before you confirm, the bundle doesn't go through.</p>

      <h2 style={h2}>Selling</h2>
      <p style={p}>List an item with up to 10 photos (the first is the cover), a price or auction, condition, and shipping. You can edit an active listing, and relist one that ended unsold or was refunded.</p>
      <p style={p}>In Account → Seller settings you can set bundle discounts and an optional bundle shipping rate, and turn on vacation mode. While you're away, your listings are hidden from browse and search. People with a direct link will see that you're away and can't buy, bid, or offer. You can add an automatic reply to messages and an optional return date.</p>
      <p style={p}>When something sells, ship it (add a carrier and tracking if you have them) and wait for the buyer to confirm. Your payout is held until then.</p>

      <h2 style={h2}>Shipping</h2>
      <p style={p}>Each listing is free shipping, a flat rate you set, or local pickup. For a bundle, buyers pay one shipping charge — either your bundle rate or the highest rate among the items. Pickup-only bundles have no shipping charge. The address the buyer enters is shown on the order so you can ship.</p>

      <h2 style={h2}>Payouts</h2>
      <p style={p}>When the buyer confirms receipt (or the order auto-confirms), you're credited the item amount plus shipping. On a discounted bundle that's the amount after the discount, plus shipping. Lot-ly keeps the Buyer Protection fee. Refunds return the buyer's full total; you are not credited. Withdrawals and real bank payouts are not available yet — balances live on your Lot-ly account for now.</p>

      <p style={p}>See <a href="/buyer-protection" onClick={go('/buyer-protection')} style={{ color: '#111' }}>Buyer Protection</a> for the fee, the claim window, and how refunds work. <a href="/terms" onClick={go('/terms')} style={{ color: '#111' }}>Terms</a> and <a href="/privacy" onClick={go('/privacy')} style={{ color: '#111' }}>privacy</a> pages are drafts for review.</p>
    </article>
  )
}

function BuyerProtection({ go }) {
  return (
    <article style={wrap}>
      <h1 style={h1}>Buyer Protection</h1>
      <p style={{ ...p, color: '#555' }}>This is a plain-language description of how Buyer Protection works on Lot-ly today. It is not a legal contract and is not legal advice.</p>

      <h2 style={h2}>The fee</h2>
      <p style={p}>Every order includes a Buyer Protection fee of <b>5% of the item amount, plus $0.70</b>. You see this at checkout before you confirm. On a bundle the fee is calculated once, on the discounted subtotal (after any bundle discount), not on each item separately. The seller does not receive the fee; Lot-ly keeps it.</p>

      <h2 style={h2}>When the seller is paid</h2>
      <p style={p}>The seller is not paid when you buy. Funds are held until you confirm that you received the item, or until the order auto-confirms. When that happens, the seller is credited the item amount plus shipping (for a bundle, the discounted amount plus shipping). If the item was listed as free shipping or pickup, shipping is $0.</p>

      <h2 style={h2}>The 2-day claim window</h2>
      <p style={p}>You can open a claim while the order is marked shipped, or within <b>two days</b> after it's marked delivered. After those two days, if you haven't opened a claim, the order is confirmed automatically and the seller is paid. You can't open a claim on an order that is still waiting to be shipped, already confirmed, or already refunded. There is a limit of three claims per order, and only one can be open at a time.</p>

      <h2 style={h2}>What you can claim for</h2>
      <p style={p}>You can claim that the item wasn't received, isn't as described, arrived damaged, appears counterfeit, or some other problem. You'll be asked for a short description; you can attach up to five photos. Opening a claim holds the seller's payout until it's resolved.</p>

      <h2 style={h2}>How a claim can end</h2>
      <ul style={ul}>
        <li>The seller can refund you, offer a return, or dispute the claim.</li>
        <li>You can accept a return, or withdraw your claim (which lets confirmation go ahead again).</li>
        <li>Either of you can escalate to Lot-ly. An admin can refund you or release the payout to the seller.</li>
      </ul>

      <h2 style={h2}>Refunds</h2>
      <p style={p}>If a claim is resolved in your favor, or the seller refunds the order, you get a <b>full refund of the order total</b> — the item amount (after any bundle discount), the Buyer Protection fee, and shipping — credited to your Lot-ly balance. The seller is not paid for a refunded order. Sold items on a refunded order can be relisted by the seller.</p>

      <p style={p}><a href="/help" onClick={go('/help')} style={{ color: '#111' }}>Back to Help</a></p>
    </article>
  )
}

function Terms({ go }) {
  return (
    <article style={wrap}>
      <h1 style={h1}>Terms of use</h1>
      <div style={draft}><b>DRAFT — for Levi to review.</b> This page is a placeholder so the site can link to terms. It is not a finished legal agreement and is not legal advice. Do not treat it as binding until it has been reviewed and replaced.</div>
      <p style={p}>Lot-ly is a secondhand marketplace where people list, buy, and sell goods. By using the site you agree to use it honestly, not to list prohibited or counterfeit items, and not to harass other people.</p>
      <p style={p}>Listings, offers, orders, messages, claims and reviews are provided as the product currently works, including Buyer Protection as described on this site. Checkout records an order on a ledger; card payments and withdrawals are not offered yet.</p>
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
