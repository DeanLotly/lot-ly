import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const assets = JSON.parse(readFileSync(join(here, 'brand-assets.json'), 'utf8'))
const dest = join(here, '..', 'public')
mkdirSync(dest, { recursive: true })
for (const [name, b64] of Object.entries(assets)) {
  writeFileSync(join(dest, name), Buffer.from(b64, 'base64'))
}
