import { chromium } from 'playwright-core'

const SITE = (process.env.LOTLY_BASE || 'https://lot-ly.com').replace(/\/$/, '')
const API = (process.env.LOTLY_API || 'https://lot-ly.com').replace(/\/$/, '')
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const UA = 'Mozilla/5.0 Lot-ly-e2e'

const fails = []
const ok = (name, cond, detail = '') => {
  if (cond) console.log('PASS  ' + name)
  else { console.log('FAIL  ' + name + (detail ? '  — ' + detail : '')); fails.push(name) }
}

const get = async (url, type = 'text') => {
  const r = await fetch(url, { headers: { 'User-Agent': UA } })
  const body = type === 'json' ? await r.json() : await r.text()
  return { status: r.status, headers: r.headers, body }
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ userAgent: UA })

try {
  const robots = await get(SITE + '/robots.txt')
  ok('robots.txt 200', robots.status === 200, String(robots.status))
  ok('robots.txt allows /', /Allow:\s*\/\s*$/m.test(robots.body))
  ok('robots.txt disallows /account', /Disallow:\s*\/account/.test(robots.body))
  ok('robots.txt disallows /admin', /Disallow:\s*\/admin/.test(robots.body))
  ok('robots.txt disallows /api', /Disallow:\s*\/api/.test(robots.body))
  ok('robots.txt disallows /cart', /Disallow:\s*\/cart/.test(robots.body))
  ok('robots.txt disallows /checkout', /Disallow:\s*\/checkout/.test(robots.body))
  ok('robots.txt points at sitemap', robots.body.includes('Sitemap:') && robots.body.includes('/sitemap.xml'))

  const sm = await get(SITE + '/sitemap.xml')
  ok('sitemap.xml 200', sm.status === 200 && /urlset/.test(sm.body), String(sm.status))
  for (const path of ['/', '/help', '/buyer-protection', '/terms', '/privacy']) {
    ok('sitemap includes ' + path, sm.body.includes(`<loc>${SITE}${path === '/' ? '/' : path}</loc>`) || sm.body.includes(`<loc>${SITE}${path}</loc>`))
  }

  let apiMap = { lots: [], sellers: [], show_demo: true }
  try {
    const r = await get(API + '/api/sitemap', 'json')
    if (r.status === 200) apiMap = r.body
  } catch (e) { ok('API /api/sitemap reachable', false, e.message) }
  ok('API sitemap returns lots array', Array.isArray(apiMap.lots))
  if (apiMap.lots && apiMap.lots[0]) {
    const lotLoc = (apiMap.lots[0].path || ('/item/' + apiMap.lots[0].id))
    ok('sitemap includes an active listing', sm.body.includes(lotLoc) || sm.body.includes('/item/' + apiMap.lots[0].id))
  }
  if ((apiMap.shops || apiMap.sellers || [])[0]) {
    const shop = (apiMap.shops || apiMap.sellers)[0]
    const shopLoc = shop.path || (shop.username ? '/shop/' + shop.username : '/seller/' + shop.id)
    ok('sitemap includes a shop', sm.body.includes(shopLoc) || sm.body.includes('/shop/') || sm.body.includes('/seller/' + shop.id))
  }
  ok('sitemap includes a category', /\/c\/fashion/.test(sm.body))

  const metaOf = async (path) => {
    const res = await page.goto(SITE + path, { waitUntil: 'networkidle' })
    const info = await page.evaluate(() => {
      const q = (s) => { const el = document.querySelector(s); return el && (el.content || el.href || el.textContent) || '' }
      return {
        title: document.title,
        description: q('meta[name="description"]'),
        canonical: q('link[rel="canonical"]'),
        ogTitle: q('meta[property="og:title"]'),
        ogDesc: q('meta[property="og:description"]'),
        ogUrl: q('meta[property="og:url"]'),
        ogImage: q('meta[property="og:image"]'),
      }
    })
    return { status: res && res.status(), ...info }
  }

  const home = await metaOf('/')
  ok('home 200', home.status === 200)
  ok('home has title', /Lot-ly/.test(home.title))
  ok('home has description', /secondhand|marketplace|Lot-ly/i.test(home.description))
  ok('home canonical is origin', home.canonical.replace(/\/$/, '') === SITE)
  ok('home has og:title and og:image', /Lot-ly/.test(home.ogTitle) && /^https?:\/\//.test(home.ogImage))

  const search = await metaOf('/search?q=chair')
  ok('search title mentions query or Search', /chair|Search/i.test(search.title))
  ok('search has description', search.description.length > 20)
  ok('search canonical includes /search', /\/search/.test(search.canonical))

  const help = await metaOf('/help')
  await page.getByRole('heading', { name: 'Help Center' }).waitFor({ timeout: 10000 })
  ok('help page renders Help Center', await page.getByRole('heading', { name: 'Help Center' }).count() > 0)
  ok('help canonical', help.canonical.endsWith('/help'))
  ok('help description present', /buying|selling|bundles/i.test(help.description))

  const bp = await metaOf('/buyer-protection')
  ok('buyer protection mentions 5% and $0.70', /5%/.test(await page.innerText('body')) && /\$0\.70/.test(await page.innerText('body')))
  ok('buyer protection mentions 2-day window', /two days|2-day|2 days/i.test(await page.innerText('body')))

  const terms = await metaOf('/terms')
  const termsBody = await page.innerText('body')
  ok('terms title is Terms of use', /Terms of use — Lot-ly/.test(terms.title))
  ok('terms is not a draft', !/draft/i.test(terms.title) && !/DRAFT/.test(termsBody) && !/drafts for review/i.test(termsBody))
  ok('terms lists the Buyer Protection fee', /5%/.test(termsBody) && /\$0\.70/.test(termsBody))
  ok('terms requires age 18', /18 or older/.test(termsBody))
  ok('terms uses Oklahoma law', /Oklahoma/.test(termsBody))
  const privacy = await metaOf('/privacy')
  const privacyBody = await page.innerText('body')
  ok('privacy title is Privacy', /Privacy — Lot-ly/.test(privacy.title))
  ok('privacy is not a draft', !/draft/i.test(privacy.title) && !/DRAFT/.test(privacyBody) && !/drafts for review/i.test(privacyBody))
  ok('privacy says we do not sell personal data', /do not sell your personal data/i.test(privacyBody))
  ok('privacy has no contact email', !/disputes@lot-ly\.com/.test(privacyBody) && !/mailto:/i.test(privacyBody))
  ok('privacy points to in-app support', /Account → Support/.test(privacyBody) && /Help Center/.test(privacyBody))
  ok('terms has no contact email', !/disputes@lot-ly\.com/.test(termsBody) && !/mailto:/i.test(termsBody))
  ok('terms points to in-app support', /Account → Support/.test(termsBody) && /Help Center/.test(termsBody))

  ok('sitemap cache allows a one-hour edge TTL', /s-maxage=3600/.test(sm.headers.get('cache-control') || ''))
  ok('sitemap is a modest size', sm.body.length > 500 && sm.body.length < 5_000_000, String(sm.body.length))

  const cart = await get(SITE + '/cart')
  ok('cart page is noindex', /noindex/.test(cart.body) && cart.status === 200)

  if (apiMap.lots && apiMap.lots[0]) {
    const item = await metaOf('/item/' + apiMap.lots[0].id)
    ok('item has canonical', item.canonical.includes('/item/' + apiMap.lots[0].id))
    ok('item has og:image', /^https?:\/\//.test(item.ogImage))
    ok('item title includes Lot-ly', /Lot-ly/.test(item.title))
    const jsonLd = await page.evaluate(() => Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(s => { try { return JSON.parse(s.textContent) } catch { return null } }))
    const product = jsonLd.find(x => x && x['@type'] === 'Product')
    const crumbs = jsonLd.find(x => x && x['@type'] === 'BreadcrumbList')
    ok('item JSON-LD Product', !!(product && product.offers && product.offers['@type'] === 'Offer' && product.offers.priceCurrency === 'USD'))
    ok('item JSON-LD BreadcrumbList', !!(crumbs && Array.isArray(crumbs.itemListElement) && crumbs.itemListElement.length >= 2))

    const itemPath = apiMap.lots[0].path || ('/item/' + apiMap.lots[0].id)
    const bot = await fetch(SITE + itemPath, { headers: { 'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' } })
    const botHtml = await bot.text()
    const botCc = bot.headers.get('cache-control') || ''
    ok('bot item HTML has s-maxage of a few minutes', /s-maxage=300/.test(botCc), botCc)
    ok('bot item HTML is a modest size', botHtml.length > 1000 && botHtml.length < 500_000, String(botHtml.length))
    ok('bot item has og:title and og:image', /property="og:title"/.test(botHtml) && /property="og:image"/.test(botHtml))
    ok('bot item has product condition or price', /product:condition|product:price:amount|twitter:data1/.test(botHtml))
    const ldBlocks = [...botHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => {
      try { return JSON.parse(m[1]) } catch { return { parseError: true } }
    })
    const botProduct = ldBlocks.find((x) => x && x['@type'] === 'Product')
    ok('bot JSON-LD parses as Product/Offer', !!(botProduct && botProduct.offers && botProduct.offers.priceCurrency === 'USD' && botProduct.offers.availability && botProduct.itemCondition))
    ok('bot JSON-LD is not a parse error', ldBlocks.every((x) => !x.parseError))
  }
  if ((apiMap.shops || apiMap.sellers || [])[0]) {
    const shop = (apiMap.shops || apiMap.sellers)[0]
    const seller = await metaOf('/seller/' + shop.id)
    ok('shop has canonical', /\/shop\//.test(seller.canonical) || seller.canonical.includes('/seller/' + shop.id))
    ok('seller has og:title', seller.ogTitle.length > 0)
    ok('seller has og:image', /^https?:\/\//.test(seller.ogImage))
  }
  const cat = await metaOf('/c/fashion')
  ok('category title includes Fashion', /Fashion/i.test(cat.title))
  ok('category canonical is /c/fashion', /\/c\/fashion/.test(cat.canonical))


  // footer links on home
  await page.goto(SITE + '/', { waitUntil: 'networkidle' })
  ok('home footer links to help and legal pages',
    await page.locator('footer a[href="/help"]').count() > 0 &&
    await page.locator('footer a[href="/buyer-protection"]').count() > 0 &&
    await page.locator('footer a[href="/terms"]').count() > 0 &&
    await page.locator('footer a[href="/privacy"]').count() > 0)
} catch (e) {
  ok('seo script error: ' + e.message, false, e.stack)
}

await browser.close()
console.log(`\n==== SEO ${fails.length ? 'FAILED ' + fails.length : 'passed'} ====`)
process.exit(fails.length ? 1 : 0)
