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

