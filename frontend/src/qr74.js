// QR helpers (no React): grid and SVG path. The encoder is vendored in src/vendor/qrcode-generator.mjs (MIT, Kazuhiko Arase).
/** Build the dark-square grid for `text` (byte mode, error correction M, smallest version that fits). */
export async function qrMatrix(text) {
  const mod = await import('./vendor/qrcode-generator.mjs')
  const qr = mod.default(0, 'M')
  qr.addData(String(text), 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const rows = []
  for (let r = 0; r < n; r++) { const row = []; for (let c = 0; c < n; c++) row.push(qr.isDark(r, c)); rows.push(row) }
  return rows
}

/** SVG path for a grid: one rectangle per horizontal run of dark squares. */
export function qrPath(rows) {
  let d = ''
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) { x++; continue }
      let w = 1
      while (x + w < row.length && row[x + w]) w++
      d += `M${x} ${y}h${w}v1h-${w}z`
      x += w
    }
  })
  return d
}
