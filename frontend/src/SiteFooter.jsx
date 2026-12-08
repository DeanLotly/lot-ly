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
            <div className="footer-tagline">Your neighborhood market, online.</div>
            <p className="footer-blurb">Buyer Protection is on every eligible order — a 5% + $0.70 fee covers a window after delivery to raise a claim if an item doesn’t match the listing.</p>
          </div>
          <div className="footer-col">
            <p className="footer-col-title">Shop</p>
            {link('/', 'Browse the market')}
            {link('/search?type=auction', 'Live auctions')}
            {link('/search?type=fixed', 'Buy now')}
            {link('/following', 'Following')}
          </div>
          <div className="footer-col">
            <p className="footer-col-title">Sell</p>
            {link('/account', 'Your account')}
            {link('/help', 'How selling works')}
            {link('/account/wallet', 'Wallet & payouts')}
          </div>
          <div className="footer-col">
            <p className="footer-col-title">Help</p>
            {link('/help', 'Help center')}
            {link('/buyer-protection', 'Buyer Protection')}
            {link('/account/orders', 'Orders')}
          </div>
          <div className="footer-col">
            <p className="footer-col-title">Company</p>
            {link('/terms', 'Terms')}
            {link('/privacy', 'Privacy')}
            {link('/copyright', 'Copyright')}
          </div>
        </div>
        <div className="footer-note">Lot-ly is a secondhand marketplace. {cardMode ? 'Card payments are processed securely by Stripe.' : "Card payments aren't available yet. Checkout records your order, but you won't be charged."}</div>
      </footer>
    </div>
  )
}
