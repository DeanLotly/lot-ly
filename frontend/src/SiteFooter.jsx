import { usePublicConfig } from './lib.jsx'

export function SiteFooter({ onGo }) {
  const go = (path) => (e) => { e.preventDefault(); onGo(path) }
  const cfg = usePublicConfig({ defer: true })
  const cardMode = !!(cfg && cfg.stripe_enabled)
  const link = (href, label) => (
    <a href={href} onClick={go(href)}>{label}</a>
  )
  return (
    <div className="footer-band">
      <footer className="site-footer page-shell">
        <div className="footer-grid">
          <div className="footer-brand">
            <div className="footer-brand-name">Lot-ly</div>
            <div className="footer-tagline">Bid. Win. Own.</div>
            <p className="footer-blurb">Buyer Protection is on every eligible order — a 5% + $0.70 fee covers a two-day window to raise a claim if an item doesn’t match the listing.</p>
          </div>
          <div className="footer-col">
            <h3>Shop</h3>
            {link('/', 'Browse the market')}
            {link('/search?type=auction', 'Live auctions')}
            {link('/search?type=fixed', 'Buy now')}
            {link('/following', 'Following')}
          </div>
          <div className="footer-col">
            <h3>Sell</h3>
            {link('/account', 'Your stall')}
            {link('/help', 'How selling works')}
            {link('/account/wallet', 'Wallet & payouts')}
          </div>
          <div className="footer-col">
            <h3>Help</h3>
            {link('/help', 'Help center')}
            {link('/buyer-protection', 'Buyer Protection')}
            {link('/account/orders', 'Orders')}
          </div>
          <div className="footer-col">
            <h3>Company</h3>
            {link('/terms', 'Terms')}
            {link('/privacy', 'Privacy')}
          </div>
        </div>
        <div className="footer-note">Lot-ly is a secondhand marketplace. {cardMode ? 'Card payments are processed securely by Stripe.' : 'Checkout today records orders on a ledger; card payments are not charged yet.'}</div>
      </footer>
    </div>
  )
}
