// A QR code drawn in the browser. The text (for two-step setup, the secret key) never leaves the device:
// the encoder is vendored (src/vendor/qrcode-generator.mjs, MIT) and loaded only when a QR is shown.
import { useEffect, useState } from 'react'
import { qrMatrix, qrPath } from './qr74.js'

export default function QrCode({ value, size = 184, label = 'QR code' }) {
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setRows(null); setFailed(false)
    qrMatrix(value).then(r => { if (live) setRows(r) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [value])
  // Space is reserved up front so the setup steps below never jump when the code appears.
  const box = { width: size, height: size, background: '#fff', border: '1px solid #eee', borderRadius: 12, boxSizing: 'content-box', padding: 8, margin: '0 auto 12px', display: 'block' }
  if (failed) return null
  if (!rows) return <div aria-hidden="true" style={box} />
  const q = 4
  const n = rows.length
  return (
    <svg data-testid="qr-code" role="img" aria-label={label} viewBox={`${-q} ${-q} ${n + q * 2} ${n + q * 2}`} shapeRendering="crispEdges" style={box}>
      <rect x={-q} y={-q} width={n + q * 2} height={n + q * 2} fill="#fff" />
      <path d={qrPath(rows)} fill="#000" />
    </svg>
  )
}
