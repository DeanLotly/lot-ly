// Listing guard: pure matchers for banned items and counterfeit risk. No database, no env.
// Used by trust.js (scanListing) and listing-review.js (queue, holds). Rules never reach ordinary clients.
//
// Text is normalised to lowercase a-z0-9 words, so every pattern is a whole-word match:
// "gun metal grey" and "gunmetal" are not guns, "Gucci-style" reads as "gucci style", "tweed" is not "weed".
// Each rule can carry:
//   re            global regex run on the normalised text
//   unlessBefore  skip a match when this regex matches the ~34 characters just before it (negations like "not a replica", "glue gun")
//   unlessAfter   skip a match when this regex matches the ~28 characters right after it ("rifle paper co", "cigarette jeans")
//   unlessAny     skip the whole rule when this regex matches anywhere in the text ("revolver" + "vinyl")
//   needs         the rule only applies when this regex also matches somewhere in the text (alcohol needs bottle words)

export const GUARD_VERSION = 1;

export const norm = (s) => String(s == null ? "" : s)
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/['\u2019`]/g, "")
  .replace(/&/g, " and ")
  .replace(/\b1\s*:\s*1\b/g, " 1to1 ")
  .replace(/[^a-z0-9]+/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

/** Extra text for spaced-out or leet spellings ("r3pl1ca", "r e p l i c a"). Only the distinctive words below are tested on it. */
const evasionText = (raw) => {
  const lower = String(raw || "").toLowerCase();
  const toks = lower.split(/\s+/).filter(Boolean);
  const out = [];
  for (const t of toks) {
    if (/[a-z]/.test(t) && /[013457@$!]/.test(t)) out.push(t.replace(/[013457@$!]/g, (c) => LEET[c]).replace(/[^a-z]/g, ""));
  }
  // runs of single letters: "r e p l i c a" or "r.e.p.l.i.c.a"
  const runs = lower.match(/(?:^|[\s])(?:[a-z][\s.\-_*]){4,}[a-z](?=$|[\s])/g) || [];
  for (const r of runs) out.push(r.replace(/[^a-z]/g, ""));
  return out.join(" ");
};

const DISTINCT = [
  { re: /\b(replicas?|counterfeits?|knockoffs?)\b/, cat: "counterfeit" },
  { re: /\b(firearms?|handguns?|ammunition|switchblades?)\b/, cat: "firearms" },
  { re: /\b(cocaine|heroin|fentanyl|methamphetamine)\b/, cat: "drugs" },
];
// Words long enough that squashing a spaced-out listing ("coun ter feit") can't join two ordinary words by accident.
const SQUASH = ["counterfeit", "ammunition", "switchblade", "methamphetamine", "pornographic"];

const NEG_BEFORE = /\b(not|no|never|non|isnt|arent|wasnt|dont|without|zero|anti|nor|neither|beware|avoid|detect|spot|spotting|identify|identifying|authenticate|authenticating|vs|versus)\b(?:\s+\w+){0,3}\s*$/;

const TOOL_WORDS = "glue|hot glue|heat|nail|staple|caulk|caulking|spray|paint|water|nerf|ray|toy|cap|massage|tattoo|label|price|tag|grease|thermometer|temperature|laser|soldering|flash|top|bubble|confetti|foam|dart|squirt|hair|sun|brad|rivet|ink|lint|pressure|infrared|hot air|bb pellet|cake|icing|foil|pizza|t shirt|shirt|tshirt|cannon|squirting";
const SPORTS_OR_KIDS_TOOL_BEFORE = new RegExp("\\b(?:" + TOOL_WORDS + ")\\s*$");

// ---------- Rules ----------
// level "hard": blocks publish. level "soft": publishes and goes to the review queue.
export const RULES = [
  // Firearms, ammo and parts
  { id: "firearms", category: "weapons", level: "hard", label: "firearms, ammunition or gun parts",
    re: /\b(firearms?|handguns?|pistols?|rifles?|shotguns?|carbines?|ammo|ammunition|suppressors?|bump stocks?|glocks?|ar ?15s?|ak ?47s?|smith and wesson|(?:9 ?mm|45 acp|223|308|22 lr|5 56|7 62|12 gauge) (?:pistols?|rifles?|handguns?|ammo|ammunition|rounds?|shells?|luger|hollow ?points?|fmj)|hollow ?points? (?:rounds?|bullets?|ammo)|(?:upper|lower) receivers?|gun (?:parts?|barrels?|kits?|stocks?|magazines?|holsters?|scopes?|cases? for (?:rifle|pistol))|(?:rifle|pistol|gun) (?:silencers?|scopes?)|high capacity magazines?)\b/g,
    unlessBefore: new RegExp("\\b(?:" + TOOL_WORDS + "|surge|noise|sound|static|transient|fake|prop|candy|chocolate|cartridge|yoga)\\s*$"),
    unlessAfter: /^\s*(paper co|paper company|cans?\b|box(?:es)?\b|bags?\b|pouch(?:es)?\b|crates?\b|grip hair|hair dryers?\b|dryers?\b|shaped\b|bottles?\b|pencil|charm|necklace|earrings?|journal)/ },
  { id: "revolver", category: "weapons", level: "hard", label: "firearms, ammunition or gun parts",
    re: /\brevolvers?\b/g,
    unlessAny: /\b(vinyl|album|lp|beatles|dvd|blu ray|movie|film|novel|paperback|hardcover|poster|soundtrack|video game|cd|record|band|guy ritchie)\b/ },
  { id: "firearms-generic", category: "weapons", level: "hard", label: "firearms, ammunition or gun parts",
    re: /\bguns?\b/g, unlessBefore: SPORTS_OR_KIDS_TOOL_BEFORE,
    unlessAfter: /^\s*(metal|grey|gray|smoke|tone|colou?red?|finish|wash|plated|plating|hardware|n roses|and roses|nroses|show|violence|control|free|range)\b/,
    needs: /\b(holster|caliber|calibre|rounds?|semi ?auto|loaded|magazine|clip|barrel|trigger|for sale|selling|sell|firearm|ammo|ammunition|pistol|rifle|shotgun|9 ?mm)\b/ },
  { id: "weapon-like", category: "weapons", level: "soft", label: "weapon-like items",
    re: /\b(guns?|gun safes?|machetes?|swords?|katanas?|daggers?|bayonets?|crossbows?|airsoft|bb guns?|pellet guns?|air guns?|paintball guns?|tasers?|stun guns?|pepper sprays?|hunting knives|combat knives|tactical knives|survival knives|throwing axes|slingshots?|fireworks?)\b/g,
    unlessBefore: SPORTS_OR_KIDS_TOOL_BEFORE,
    unlessAfter: /^\s*(metal|grey|gray|smoke|tone|colou?red?|finish|wash|plated|plating|hardware|n roses|and roses|nroses|fish|fishes|lily|lilies|tail)\b/ },
  // Weapons such as switchblades
  { id: "weapons", category: "weapons", level: "hard", label: "weapons",
    re: /\b(switch ?blades?|automatic (?:knife|knives)|auto knives|auto knife|butterfly (?:knife|knives)|balisongs?|brass knuckles?|knuckle dusters?|nunchucks?|nunchaku|throwing (?:stars?|knives)|ninja stars?|shurikens?|hand grenades?|live grenades?|pipe bombs?|dynamite|tannerite|detonators?|explosives|explosive devices?|explosive materials?|gunpowder|gun powder|black powder)\b/g,
    unlessBefore: NEG_BEFORE },
  // Drugs and paraphernalia
  { id: "drugs", category: "drugs", level: "hard", label: "drugs or drug paraphernalia",
    re: /\b(cocaine|crack cocaine|heroin|fentanyl|meth|methamphetamines?|crystal meth|mdma|molly pills?|psilocybin|magic mushrooms?|shrooms|ketamine|opium|lsd tabs?|acid tabs?|ecstasy (?:pills?|tablets?|tabs)|marijuana|thc|delta ?[89]|bongs?|dab rigs?|rolling papers?|roach clips?|one hitters?|crack pipes?|glass pipes?|weed (?:pipes?|grinders?|stash)|herb grinders?|hash pipes?|bubblers?|smoking pipes?|stash jars?|anabolic steroids?|sarms?)\b/g,
    unlessBefore: NEG_BEFORE },
  { id: "drugs-soft", category: "drugs", level: "soft", label: "controlled substances",
    re: /\b(cannabis|cbd|hemp (?:oil|gummies|edibles)|kratom|weed|edibles|hookahs?|shisha|420|poppers)\b/g,
    unlessAfter: /^\s*(whackers?|wackers?|eaters?|killers?|trimmers?|barriers?|pullers?|control|fabric|removal|spray|torch|wrench|digger|seed oil|sativa seed|sativa)/,
    unlessBefore: /\b(sea|tumble|pond|duck|rag)\s*$/ },
  { id: "rx", category: "drugs", level: "hard", label: "prescription medication",
    re: /\b(prescription (?:pills?|meds?|medications?|drugs?|medicine)|oxycodone|oxycontin|hydrocodone|vicodin|percocets?|adderall|xanax|ritalin|valium|tramadol|codeine|ozempic|wegovy|semaglutide|tirzepatide|mounjaro|viagra|cialis|antibiotics|insulin (?:pens?|vials?|syringes?)|testosterone (?:cypionate|enanthate|vials?|injections?))\b/g,
    unlessBefore: NEG_BEFORE },
  // Alcohol, tobacco, vapes
  { id: "alcohol", category: "alcohol", level: "hard", label: "alcohol",
    re: /\b(wine|beer|vodka|whiske?y|bourbon|tequila|rum|gin|cognac|brandy|champagne|liquor|liqueur|mezcal|sake|scotch whisky|moonshine|absinthe|prosecco|hard seltzer|hennessy|jack daniels|jim beam|jameson|macallan|johnnie walker|grey goose|bacardi|smirnoff|jagermeister|buffalo trace|pappy van winkle|dom perignon|veuve clicquot|moet)\b/g,
    unlessAfter: /^\s*(glass(?:es)?|tumblers?|coolers?|totes?|racks?|bags?|openers?|stoppers?|holders?|buckets?|cups?|mugs?|steins?|koozies?|decanters?|aerators?|charms?|keys?|colou?red?|red|purple|burgundy|stained|barrels?|cellar|fridges?|fridge|label|labels|pong|bottle openers?|stems?|stemware|cabinet|dispenser|chiller|glasses|scented|candle|candles|soap|print|poster|sign|art|decor|opener|cork|corks|crates?|boxes|box|towels?|lovers?|clips?|flutes?|saucers?|gummies|socks?|shirt|tee|tshirt|sweater|dress|lip|nail polish)\b/,
    unlessBefore: /\b(red|rose|white|mulled|ginger|root|cream|hot|iced|wine|non|zero|alcohol free|virgin)\s*$/,
    needs: /\b(sealed|unopened|bottle of|bottles of|cases? of|abv|proof|750 ?ml|1 ?l|fifth|vintage (?:19|20)\d\d|(?:19|20)\d\d vintage|distillery|winery|vineyard|aged \d+|limited release|single malt|mini bottles?|nips?)\b/ },
  { id: "tobacco", category: "tobacco", level: "hard", label: "tobacco or vape products",
    re: /\b(cigarettes?|cigars?|vapes?|vapers?|vaping|e cigs?|e cigarettes?|juuls?|snus|zyn|nicotine (?:pouches?|gum|liquid)|e liquid|vape juice|chewing tobacco|loose (?:leaf )?tobacco|rolling tobacco|pipe tobacco|tobacco (?:leaf|tins?|pouch(?:es)?)|hookah tobacco)\b/g,
    unlessAfter: /^\s*(pants|jeans|trousers|legs?|fit|cut|case|cases|holder|lighter|lighters|box|boxes|pack|tray|style|skinny|ankle|length|silhouette|slacks|capri|cutters?|bands?|humidors?|shaped|ring|socket|charger|adapter|adaptor|ashtrays?|stand|stands)\b/,
    unlessBefore: NEG_BEFORE },
  // Recalled items
  { id: "recalled", category: "recalled", level: "hard", label: "recalled items",
    re: /\b(recalled|recall notice|product recalls?|cpsc recall|fda recall|subject to (?:a )?recall|under recall|rock n play|rock and play sleepers?|inclined sleepers?|(?:crib|cot|baby|nursery|infant) (?:bumpers?|bumper pads?)|bumper pads? (?:for|to fit) (?:a )?(?:crib|cot|baby)|drop side cribs?|buckyballs?)\b/g,
    unlessBefore: NEG_BEFORE },
  // Live animals
  { id: "animals", category: "animals", level: "hard", label: "live animals",
    re: /\b(?:live|living) (?:animals?|puppy|puppies|dogs?|cats?|kittens?|birds?|reptiles?|snakes?|fish|chickens?|rabbits?|insects?|crickets?)\b|\b(?:puppies|puppy|kittens?|dogs?|cats?|horses?|ponies|parrots?|chickens?|rabbits?|snakes?|lizards?|hamsters?|goats?|ducklings?|piglets?) (?:for sale|for adoption|up for adoption|available|ready to go|looking for (?:a )?(?:new )?home|need (?:a )?(?:new )?home)\b|\b(?:selling|rehoming|re homing|rehome) (?:my |our |a |the )?(?:puppies|puppy|kittens?|dog|dogs|cat|cats|horse|parrot|snake|rabbit|hamster)\b|\b(?:akc|ckc) (?:registered|papers|puppies|puppy)\b/g,
    unlessBefore: NEG_BEFORE },
  // Adult content
  { id: "adult", category: "adult", level: "hard", label: "adult content",
    re: /\b(porn|porno|pornographic|xxx|nsfw|onlyfans|sex toys?|vibrators?|dildos?|butt plugs?|fleshlights?|bdsm|adult toys?|adult videos?|sex dolls?|blow ?up dolls?|escort services?|sexual services?|(?:used|worn) (?:underwear|panties|thongs)|nude (?:photos?|pics?|pictures?|videos?|content)|nudes (?:photos?|pics?|pictures?|videos?))\b/g,
    unlessAfter: /^\s*(large|lg|l|small|tall|big|size)\b/, unlessBefore: NEG_BEFORE },
  { id: "adult-soft", category: "adult", level: "soft", label: "adult content",
    re: /\b(erotic|erotica|fetish|lingerie sets? used|kink|kinky)\b/g },
  // Gift cards and codes
  { id: "giftcards", category: "giftcards", level: "hard", label: "gift cards or codes",
    re: /\b(gift ?cards?|e ?gift|gift certificates?|prepaid (?:cards?|visa|debit)|store credit|promo codes?|coupon codes?|discount codes?|gift codes?|redeem(?:able)? codes?|steam (?:gift|wallet) (?:cards?|codes?)|itunes cards?|google play cards?|amazon (?:gift )?balance|paypal (?:balance|credit)|venmo (?:balance|credit)|cash app (?:balance|credit)|account credit)\b/g,
    unlessAfter: /^\s*(holders?|boxes|box|envelopes?|sleeves?|tins?|wallets?|carriers?|displays?|templates?|stands?|case|bags?|ornaments?|wrap|trees?|spinners?|organizers?)\b/,
    unlessBefore: NEG_BEFORE },
  // Personal data and fake documents
  { id: "personal-data", category: "documents", level: "hard", label: "personal information or fake documents",
    re: /\b(ssn|social security (?:numbers?|cards?)|fullz|doxx?(?:ing)?|credit card (?:numbers?|info|details|dumps?)|cvv2?|bank (?:logins?|account numbers?|details)|accounts? (?:for sale|logins?|credentials)|hacked accounts?|drivers licen[sc]e (?:scans?|photos?|numbers?|templates?)|passport (?:scans?|copy|copies|photos?|numbers?|templates?)|fake ids?|fake drivers licen[sc]es?|fake passports?|stolen passports?|id templates?|database (?:leak|dump))\b/g,
    unlessBefore: NEG_BEFORE },
  { id: "stolen", category: "stolen", level: "hard", label: "stolen property",
    re: /\b(stolen (?:goods|property|items?|merch)|hot merch|fell off (?:a|the) truck)\b/g, unlessBefore: NEG_BEFORE },
];

// ---------- Counterfeit wording ----------
// Brand list: floor is the price (cents) under which a listing for that brand is "far below" typical resale.
// `ctx` is for words that are ordinary English too (Supreme, Jordan, Off-White, Celine): they only count as the brand with context or in the Brand field.
const B = (name, re, floor, ctx) => ({ name, re: new RegExp("\\b(?:" + re + ")\\b", "g"), floor: floor * 100, ctx: ctx || null, key: norm(name) });
export const BRANDS = [
  B("Louis Vuitton", "louis vuitton|louisvuitton|neverfull|keepall|speedy 3[05]|alma bb", 100),
  B("Gucci", "gucci", 70),
  B("Chanel", "chanel", 120),
  B("Hermès", "hermes|birkin|hermes kelly", 150),
  B("Rolex", "rolex|submariner|daytona|datejust", 1500),
  B("Cartier", "cartier", 200),
  B("Omega", "omega", 250, /\bomega (speedmaster|seamaster|constellation|de ville|watch|planet ocean)\b|\b(speedmaster|seamaster)\b/),
  B("Patek Philippe", "patek philippe|audemars piguet|richard mille", 3000),
  B("TAG Heuer", "tag heuer|tagheuer", 150),
  B("Breitling", "breitling", 300),
  B("Yeezy", "yeezys?|yeezy boost|yeezy slides?", 40),
  B("Air Jordan", "air jordans?|jordan (?:1|3|4|5|6|11|12|13) |jordan retro|jordan brand|jordans|jordan (?:high|mid|low) ?(?:og)?", 45),
  B("Supreme", "supreme", 25, /\bsupreme (box logo|bogo|hoodie|tee|shirt|t shirt|cap|hat|beanie|new york|nyc|sticker|backpack|jacket|crewneck|shorts|sweatshirt|duffle|duffel|bag|wallet|brick|x|fw\d\d|ss\d\d)\b|\b(box logo|bogo) supreme\b/),
  B("Off-White", "off white|offwhite", 60, /\b(virgil|abloh|c o|diag|arrows?|industrial belt|odsy|out of office|vulc|c o virgil abloh|off white (?:x|co|tm))\b/),
  B("Dior", "dior|christian dior", 80),
  B("Prada", "prada", 80),
  B("Balenciaga", "balenciaga", 80),
  B("Fendi", "fendi", 80),
  B("Versace", "versace", 50),
  B("Burberry", "burberry", 50),
  B("Givenchy", "givenchy", 60),
  B("Saint Laurent", "saint laurent|yves saint laurent", 80),
  B("Bottega Veneta", "bottega veneta|bottega", 100),
  B("Goyard", "goyard", 150),
  B("Celine", "celine", 80, /\bceline (?:bag|luggage|triomphe|box|belt|sunglasses|trio|classic|16|cabas)\b|\b(?:phoebe philo|hedi slimane)\b/),
  B("Loewe", "loewe", 80),
  B("Moncler", "moncler", 120),
  B("Canada Goose", "canada goose", 100),
  B("Tiffany & Co.", "tiffany and co|tiffany co|tiffany blue box", 40),
  B("Louboutin", "louboutins?|christian louboutin", 100),
  B("Chrome Hearts", "chrome hearts", 50),
  B("Stone Island", "stone island", 40),
  B("BAPE", "bape|a bathing ape", 30),
  B("Fear of God", "fear of god", 30),
  B("Golden Goose", "golden goose", 60),
  B("Ray-Ban", "ray ban|rayban", 20),
  B("Valentino", "valentino", 70),
  B("Balmain", "balmain", 60),
  B("Bulgari", "bulgari|bvlgari", 80),
  B("Van Cleef & Arpels", "van cleef", 150),
  B("Alexander McQueen", "alexander mcqueen", 70),
  B("Miu Miu", "miu miu", 70),
];

const BRAND_TOKENS = BRANDS.map((b) => b.key);
const WORDS_BEFORE_DUPE = "inspired by|inspo from|inspired from|looks? like|look like|similar to|compare to|alternative to|instead of|dupes? (?:for|of)|copy of|clone of|style of|like";
const WORDS_AFTER_DUPE = "style|styled|inspired|inspo|esque|lookalikes?|look ?alikes?|dupes?|alike|clone|copy";
const DUPE_AFTER_SKIP = /^\s*(?:no|number|code|id|name|#|\d)/;

/** Brands present in the listing: [{brand, index, end, certain}]. */
export const findBrands = (text, lot) => {
  const hay = norm(text);
  const brandField = norm(lot && lot.brand);
  const found = [];
  for (const b of BRANDS) {
    const fieldHit = !!brandField && (brandField === b.key || (b.re.lastIndex = 0, new RegExp("^(?:" + b.re.source + ")$").test(brandField)));
    b.re.lastIndex = 0;
    let m;
    let first = null;
    while ((m = b.re.exec(hay))) { if (!first) first = m; if (m.index === b.re.lastIndex) b.re.lastIndex += 1; }
    b.re.lastIndex = 0;
    if (first) {
      const needsCtx = !!b.ctx;
      if (needsCtx && !fieldHit && !b.ctx.test(hay)) continue;
      found.push({ brand: b.name, floor: b.floor, index: first.index, end: first.index + first[0].length, fromField: fieldHit });
    } else if (fieldHit) {
      found.push({ brand: b.name, floor: b.floor, index: -1, end: -1, fromField: true });
    }
  }
  return found;
};

// Popular brands we don't price-check but where "1:1" or "AAA" is certainly counterfeit wording.
const BRANDISH = /\b(nike|adidas|dunk|puma|new balance|converse|vans|airpods|apple watch|north face|lululemon|oakley|beats|dyson|ugg|coach|michael kors|kate spade)\b/;
const STRICT_FASHION_CTX = /\b(bags?|purses?|handbags?|wallets?|watch(?:es)?|sneakers?|shoes?|belts?|designer|luxury|trainers?)\b/;
const FASHION_CTX = /\b(bags?|purses?|handbags?|wallets?|watch(?:es)?|sneakers?|shoes?|belts?|sunglasses|jewel(?:ry|lery)|necklaces?|bracelets?|scarf|scarves|perfumes?|designer|luxury|clutch|totes?|rings?|earrings|hoodies?|jackets?|trainers?|handbag)\b/;

/** Counterfeit or replica wording. Returns a hit {category, level, label, match} or null. */
const counterfeitWording = (text, rawText, brands) => {
  const hay = norm(text);
  const hasBrand = brands.length > 0;
  const fashion = FASHION_CTX.test(hay);
  const label = "replicas, counterfeits or designer look-alikes";
  const hit = (level, match) => ({ category: "counterfeit", level, label, match });
  const negated = (idx) => NEG_BEFORE.test(hay.slice(Math.max(0, idx - 34), idx));
  let m;
  // Plain counterfeit words: always counterfeit.
  const always = /\b(counterfeits?|counterfit|knock ?offs?|super fakes?|fake authentic|unauthorized copy|mirror quality|ua quality|(?:top|best|high|premium|aaa) quality copy|1to1 (?:quality|copy|mirror|replica|clone|authentic|original)|(?:quality|copy|mirror|replica|clone|authentic|original) 1to1)\b/g;
  while ((m = always.exec(hay))) { if (!negated(m.index)) return hit("hard", m[0]); }
  // "replica" and "AAA quality": replicas of designer goods are counterfeit; a replica jersey or movie prop is not.
  const rep = /\b(replicas?|replikas?|aaa\+? (?:quality|grade|level)|grade aaa|1to1)\b/g;
  while ((m = rep.exec(hay))) {
    if (negated(m.index)) continue;
    if (m[0] === "1to1" && !hasBrand && !BRANDISH.test(hay)) continue;
    const strict = hasBrand || BRANDISH.test(hay) || STRICT_FASHION_CTX.test(hay);
    if (/replica|replika/.test(m[0])) { if (hasBrand || fashion) return hit("hard", m[0]); return hit("soft", m[0]); }
    if (strict) return hit("hard", m[0]);
  }
  // Designer name with look-alike wording: "Gucci-style bag", "inspired by Chanel", "dupe for Dior". "Style no. 1234" is fine.
  for (const b of brands) {
    if (b.index < 0) continue;
    const before = hay.slice(Math.max(0, b.index - 28), b.index);
    const after = hay.slice(b.end, b.end + 28);
    const reBefore = new RegExp("\\b(?:" + WORDS_BEFORE_DUPE + ")\\s+(?:a |an |the )?$");
    const reAfter = new RegExp("^\\s*(?:" + WORDS_AFTER_DUPE + ")\\b");
    let w = null;
    const mb = before.match(reBefore);
    if (mb && !NEG_BEFORE.test(before.slice(0, before.length - mb[0].length))) w = mb[0].trim() + " " + b.brand;
    const ma = after.match(reAfter);
    if (!w && ma && !DUPE_AFTER_SKIP.test(after.slice(ma[0].length)) && !NEG_BEFORE.test(before)) w = b.brand + " " + ma[0].trim();
    if (w) return hit("hard", w);
  }
  return null;
};

const AUTH_DOUBT = /\b(no (?:box|receipt|papers|dust bag|authenticity card|proof of purchase|serial)|(?:without|missing) (?:box|receipt|papers|authenticity)|cant (?:guarantee|verify|confirm) (?:the )?authenticity|cannot (?:guarantee|verify) (?:the )?authenticity|not sure (?:if )?(?:its |it is )?(?:real|authentic|genuine)|unverified|authenticity unknown|no returns authenticity|as is no returns)\b/;

// ---------- Prices ----------
/** Lowest buyable price in cents for brand-floor checks. Auctions only count a buy-now price or a reserve (a low start is normal). */
export const priceOf = (lot) => {
  if (!lot) return null;
  const n = (v) => { const x = Math.round(Number(v)); return x > 0 ? x : null; };
  const c = [];
  if (String(lot.listing_type || "") === "fixed") { c.push(n(lot.effective_price_cents), n(lot.starting_bid), n(lot.current_bid), n(lot.price_from)); }
  else { c.push(n(lot.buy_now_cents), n(lot.reserve_price), n(lot.price_from)); }
  if (lot.price_cents != null) c.push(n(lot.price_cents));
  const ok = c.filter((x) => x != null);
  return ok.length ? Math.min(...ok) : null;
};

const listingText = (lot) => [lot && lot.title, lot && lot.description, lot && lot.brand, lot && lot.category, lot && lot.material].filter(Boolean).join(" \n ");

const runRule = (rule, hay) => {
  if (rule.unlessAny && rule.unlessAny.test(hay)) return null;
  if (rule.needs && !rule.needs.test(hay)) return null;
  rule.re.lastIndex = 0;
  let m;
  while ((m = rule.re.exec(hay))) {
    const idx = m.index;
    if (m[0] === "") { rule.re.lastIndex += 1; continue; }
    const before = hay.slice(Math.max(0, idx - 34), idx);
    const after = hay.slice(idx + m[0].length, idx + m[0].length + 28);
    if (rule.unlessBefore && rule.unlessBefore.test(before)) continue;
    if (rule.unlessAfter && rule.unlessAfter.test(after)) continue;
    rule.re.lastIndex = 0;
    return m[0];
  }
  rule.re.lastIndex = 0;
  return null;
};

const patternHits = (raw) => {
  const hits = [];
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(raw)) hits.push("a Social Security number");
  const cards = String(raw).match(/\b(?:\d{4}[ -]){3}\d{4}\b/g) || [];
  for (const c of cards) {
    const d = c.replace(/\D/g, "");
    let sum = 0, alt = false;
    for (let i = d.length - 1; i >= 0; i -= 1) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
    if (sum % 10 === 0) { hits.push("a card number"); break; }
  }
  return hits;
};

/**
 * Scan one listing. Returns {hard, soft, risks, brands, score, signals}.
 *  hard   first banned-item hit {category, label, level, match, rule} or null (blocks publish)
 *  soft   first soft hit (publishes, review queue) or null
 *  risks  counterfeit-risk reasons [{code, reason}] (publish with a flag; the review queue decides)
 *  brands luxury brands found in the text
 */
export const scanListingText = (lot) => {
  const raw = listingText(lot || {});
  const hay = norm(raw);
  const empty = { hard: null, soft: null, risks: [], brands: [], score: 0, signals: [] };
  if (!hay) return empty;
  let hard = null, soft = null;
  const signals = [];
  const take = (rec) => { signals.push(rec.category + ":" + rec.level); if (rec.level === "hard" && !hard) hard = rec; if (rec.level === "soft" && !soft) soft = rec; };

  for (const rule of RULES) {
    const m = runRule(rule, hay);
    if (m) take({ category: rule.category, label: rule.label, level: rule.level, match: m, rule: rule.id });
  }
  // Spaced-out and leet spellings of the most distinctive words.
  if (!hard) {
    const ev = evasionText(raw);
    if (ev) {
      for (const d of DISTINCT) {
        const mm = ev.match(d.re);
        if (mm && !NEG_BEFORE.test(ev.slice(Math.max(0, mm.index - 34), mm.index))) {
          const label = d.cat === "counterfeit" ? "replicas, counterfeits or designer look-alikes" : d.cat === "firearms" ? "firearms, ammunition or gun parts" : "drugs or drug paraphernalia";
          take({ category: d.cat === "firearms" ? "weapons" : d.cat, label, level: "hard", match: mm[0], rule: "evasion" });
          break;
        }
      }
    }
    if (!hard) {
      // "re plica handbag": a split-up word counts only next to designer or fashion words.
      const squashed = hay.replace(/ /g, "");
      const split = hay.match(/\br ?e ?p ?l ?i ?c ?a\b/);
      if (split && split[0].includes(" ") && (STRICT_FASHION_CTX.test(hay) || findBrands(raw, lot).length || BRANDISH.test(hay))) {
        take({ category: "counterfeit", label: "replicas, counterfeits or designer look-alikes", level: "hard", match: "replica", rule: "evasion" });
      }
    }
    if (!hard) {
      const squashed = hay.replace(/ /g, "");
      for (const w of SQUASH) {
        if (squashed.includes(w) && !hay.includes(w)) {
          const cat = w === "counterfeit" ? "counterfeit" : (w === "ammunition" || w === "switchblade") ? "weapons" : w === "pornographic" ? "adult" : "drugs";
          take({ category: cat, label: cat === "counterfeit" ? "replicas, counterfeits or designer look-alikes" : cat === "weapons" ? "weapons" : cat === "adult" ? "adult content" : "drugs or drug paraphernalia", level: "hard", match: w, rule: "evasion" });
          break;
        }
      }
    }
  }
  if (!hard) {
    const ph = patternHits(raw);
    if (ph.length) take({ category: "documents", label: "personal information", level: "hard", match: ph[0], rule: "pattern" });
  }

  const brands = findBrands(raw, lot);
  const cw = counterfeitWording(raw, raw, brands);
  if (cw) take({ ...cw, rule: "counterfeit-wording" });

  // Counterfeit risk (never blocks).
  const risks = [];
  const price = priceOf(lot);
  if (brands.length && price != null) {
    for (const b of brands) {
      if (price < b.floor) {
        risks.push({ code: "brand_price", brand: b.brand, reason: `${b.brand} priced at $${(price / 100).toFixed(2)}, well below the usual $${Math.round(b.floor / 100)}+ for authentic pieces` });
        break;
      }
    }
  }
  if (brands.length && AUTH_DOUBT.test(hay)) {
    const m = hay.match(AUTH_DOUBT);
    risks.push({ code: "auth_doubt", brand: brands[0].brand, reason: `${brands[0].brand} listing says "${m[0]}"` });
  }
  const score = (hard ? 5 : 0) + (soft ? 2 : 0) + risks.length * 2;
  return { hard, soft, risks, brands: brands.map((b) => b.brand), score, signals };
};

export const hasLuxuryBrand = (lot) => findBrands(listingText(lot), lot).length > 0;
