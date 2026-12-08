// Feature 29: Help Center catalog. Articles describe how Lot-ly works today.
// Do not invent policies here — only document live product behavior.

export const HELP_CATEGORIES = [
  { slug: "buying", title: "Buying", blurb: "Browse, make offers, and check out." },
  { slug: "selling", title: "Selling", blurb: "List an item, get paid after the buyer confirms, and manage your shop." },
  { slug: "shipping", title: "Shipping", blurb: "Flat-rate shipping, local pickup, handling time, and tracking." },
  { slug: "payments-wallet", title: "Payments & wallet", blurb: "How checkout, your wallet, and seller payouts work." },
  { slug: "buyer-protection-claims", title: "Buyer Protection & claims", blurb: "The Buyer Protection fee, claim windows, and how disputes are decided." },
  { slug: "returns", title: "Returns", blurb: "Seller return policies and how a return request works." },
  { slug: "auctions-bidding", title: "Auctions & bidding", blurb: "Proxy bidding, increments, reserves, and anti-snipe extensions." },
  { slug: "bundles-offers", title: "Bundles & offers", blurb: "Multi-item discounts, bundle checkout, and offers." },
  { slug: "account-safety", title: "Account & safety", blurb: "Your account, reviews, follows, blocking, and reports." },
];

import { NEW_SELLER_SALES, STANDARD_HOLD_DAYS, NEW_SELLER_HOLD_DAYS, word, priceCapText } from "./new-seller-limits.js";
// "two days, or five days for a seller's first sales"
const HOLD = `${word(STANDARD_HOLD_DAYS)} days, or ${word(NEW_SELLER_HOLD_DAYS)} days for a seller’s first ${word(NEW_SELLER_SALES)} sales`;

const p = (text) => ({ t: "p", text });
const h2 = (text) => ({ t: "h2", text });
const ul = (items) => ({ t: "ul", items });
const note = (text) => ({ t: "note", text });
// Feature 30: payment copy depends on whether card payments (Stripe) are switched on. Blocks tagged "ledger" show
// while the flag is off (the default), blocks tagged "card" while it is on, untagged blocks always show.
const L = (block) => ({ ...block, when: "ledger" });
const C = (block) => ({ ...block, when: "card" });

/** The article body for the current payment mode (card = /api/config stripe_enabled). */
export const helpBody = (article, cardPayments) => {
  const mode = cardPayments ? "card" : "ledger";
  return (article.body || []).filter((b) => !b.when || b.when === mode);
};

export const HELP_ARTICLES = [
  {
    category: "buying",
    slug: "how-to-buy",
    title: "How to buy on Lot-ly",
    description: "Find an item, check out, and confirm you received it.",
    body: [
      p("Lot-ly is a marketplace for pre-loved and unique items. You can buy a listing at its listed price, send an offer on many buy-now items, or bid on an auction. Demo listings are samples and are not for sale."),
      h2("Finding something"),
      p("Use search, category pages, filters (price, condition, size, brand, color, material, and listing type), or a seller’s shop. You can save a search, follow a shop, and favorite items to watch them."),
      h2("Checking out"),
      L(p("Checkout records your order on Lot-ly’s ledger. Card payments are coming soon, and no real money is charged today. You choose shipping or local pickup when the seller offers it, enter an address for shipped orders, and see the item price, shipping (if any), and the Buyer Protection fee before you confirm.")),
      C(p("Checkout sends you to a secure Stripe page to pay by card. You choose shipping or local pickup when the seller offers it, enter an address for shipped orders, and pay the item price, shipping (if any), and the Buyer Protection fee in one card payment. Lot-ly never sees or stores your card number. The item is held for you for about 30 minutes while you pay; if the payment does not go through, it is released and you can try again.")),
      h2("After you pay"),
      p(`The seller is asked to ship (or hand off a pickup) within their handling time. When the order is marked delivered or picked up, you can tap Everything’s OK to confirm it right away, or open a claim if something is wrong. If you do neither, and there is no open claim or active return, the order is confirmed automatically after ${HOLD}. The seller’s payout is released only after confirmation.`),
      p("You can leave a review for 14 days after the order is confirmed."),
    ],
  },
  {
    category: "buying",
    slug: "making-an-offer",
    title: "Making an offer",
    description: "How offers work on buy-now listings.",
    body: [
      p("Many buy-now listings accept offers. Auctions do not. From the item page you can suggest a price; the seller can accept, decline, or counter. You can also counter or decline a seller’s reply."),
      p("There is a minimum offer the seller can set (or a site default). Offers apply to a single item. For several items from the same seller, you can also request a bundle offer from the bundle tray."),
      p("Offers work in two steps. First the seller accepts. That doesn’t charge you or create an order: the item is reserved for you for 24 hours and you get a notification and a message. Then you press Buy for the agreed price and go to checkout. Everyone else sees the item as Reserved while you decide."),
      p("If you don’t buy within 24 hours, the offer expires and the item is open to everyone again; you and the seller both get a short note. You can also withdraw an accepted offer before buying, which releases the item at once. Sold or removed items cannot be offered on."),
      p("Some sellers set automatic limits, so a good offer can be accepted instantly, and a very low one is declined with a polite note. See Auto-accept and auto-decline offers."),
    ],
  },
  {
    category: "buying",
    slug: "fees-at-checkout",
    title: "Fees at checkout",
    description: "What you pay: item price, shipping, and Buyer Protection.",
    body: [
      p("At checkout you pay three things when they apply: the item price (or the accepted offer, or a bundle subtotal after any bundle discount), shipping, and a Buyer Protection fee."),
      p("The Buyer Protection fee is 5% of the item subtotal plus $0.70, rounded to the nearest cent. On a bundle it is charged once on the discounted subtotal, not once per item. Shipping is not included in that subtotal. The seller does not receive this fee."),
      L(p("Checkout shows your total before you confirm. Card payments are coming soon; no real money is charged today.")),
      C(p("You pay the total by card on Stripe’s secure payment page. Lot-ly keeps the Buyer Protection fee; the item price and shipping go to the seller after the order is confirmed.")),
    ],
  },
  {
    category: "selling",
    slug: "how-to-list",
    title: "How to list an item",
    description: "Create a buy-now listing or an auction, add photos, and publish.",
    body: [
      p("From Sell you can list a buy-now item or start an auction. You add a title, description, category, condition, optional details (size, brand, color, material, measurements, and for clothing and shoes who it's for), photos (up to 10), a price or starting bid, shipping or pickup, a return policy, and optional handling time (the default is 3 days)."),
      p("You can save a draft and publish later. After you publish, you can edit many fields while the listing is active. Sold, ended, or reserved items follow the item and order rules on their pages. You can relist an ended unsold (or refunded) listing as a new listing — same details, a new duration, or convert it to buy-now. Auctions can also auto-relist up to a number of times you choose if they end unsold."),
      p("From My listings you can select several items at once to change the price (a drop notifies people watching the item), mark them sold elsewhere, move them to drafts, or delete them. Sell similar starts a new draft with the same details and a copy of the photos. You can export your listings as a CSV. The seller dashboard shows a short listing-health hint when a listing is missing photos, measurements, or other useful details."),
      p("Auctions can include a reserve price. The reserve is not shown as a dollar amount to bidders; the listing only shows whether it has been met."),
    ],
  },
  {
    category: "selling",
    slug: "getting-paid",
    title: "Getting paid",
    description: "When payouts are held, what you receive, and how you are paid.",
    body: [
      p(`When a buyer pays, the item price and shipping are held on the platform until the order is confirmed. Confirmation happens when the buyer confirms receipt, or automatically ${HOLD} after the order is marked delivered or picked up — unless there is an open claim or an active return.`),
      p("You receive the item price (or accepted offer / discounted bundle subtotal) plus shipping. You do not receive the Buyer Protection fee. Pending payouts appear in your wallet separately from your available balance."),
      L(note("Bank payouts are coming soon. Until then your earnings are recorded in your Lot-ly wallet.")),
      C(p("Payouts go to your bank through Stripe. Before you can be paid, set up payouts once from Account → Wallet → Set up payouts. Stripe asks for your identity and bank details; Lot-ly never stores them.")),
      C(p("When an order is confirmed, Lot-ly sends the item price plus shipping to your Stripe account, and Stripe pays it out to your bank on its normal schedule. If you have not finished setup yet, the money is kept safe and sent as soon as setup is complete.")),
      C(note("If a buyer disputes the charge with their bank, the payout for that order is held until the dispute is resolved.")),
    ],
  },
  {
    category: "selling",
    slug: "new-seller-limits",
    title: "New seller limits",
    description: "The price limit and the longer payout hold for a seller's first sales, and when they lift.",
    body: [
      p(`Everyone starts as a new seller. Until you have ${word(NEW_SELLER_SALES)} completed sales, two things are different: you can list items up to ${priceCapText()}, and your payout is held ${word(NEW_SELLER_HOLD_DAYS)} days after delivery instead of ${word(STANDARD_HOLD_DAYS)}.`),
      p(`A sale is completed when the buyer confirms the order, or it confirms automatically, and no claim was decided against you. Once you reach ${word(NEW_SELLER_SALES)} completed sales, both limits lift on their own.`),
      p("If a buyer taps Everything’s OK after delivery, you are paid right away. The longer hold only applies when the buyer doesn’t respond. If a claim or return is open, the payout waits until it is resolved, as it does for every seller."),
      p("Think a limit is holding back a trusted seller? Ask support in the app and we can lift it."),
    ],
  },
  {
    category: "selling",
    slug: "shop-settings",
    title: "Your shop and seller settings",
    description: "Profile, vacation mode, bundle discounts, and policies.",
    body: [
      p("Your public shop is at /shop/ followed by your username. In Account → Settings you can add a bio, location, and shop policies, plus an avatar. Buyers see your listings, reviews, about, and (if you enable them) bundle discount tiers."),
      p("In Account → Settings you can also turn on vacation mode, with an optional return date and a note. While you are away your listings stay visible with an “Away until” banner, but nobody can buy, bid, make an offer, or have an item reserved for them. You can also choose to hide your listings from browse and search while you are away. Running auctions are not cancelled — they keep counting down — and you’ll be asked to confirm before turning vacation mode on if any are live. Messages still arrive and get your automatic note. Vacation mode turns itself off on the return date and the people who follow your shop are told you’re back."),
      p("Followers can get an in-app notice when you list something new."),
    ],
  },
  {
    category: "shipping",
    slug: "shipping-and-pickup",
    title: "Shipping and local pickup",
    description: "How shipping rates, free shipping, and pickup work.",
    body: [
      p("Sellers choose how an item can be delivered: a flat shipping rate, free shipping, local pickup, or a mix of shipping and pickup. Buyers pick one of the options the seller offered at checkout."),
      p("For shipped orders the buyer enters a shipping address. For pickup, the seller and buyer arrange the handoff; the order is completed when it is marked picked up, then follows the same two-day confirmation window as a delivery."),
      p("Handling time is the number of days the seller has to ship after payment. If the seller does not set one, the default is 3 days."),
      p("On a bundle, shipping is charged once: either the seller’s bundle flat rate, or the highest shipping rate among the items, not a sum of every item’s rate."),
    ],
  },
  {
    category: "shipping",
    slug: "usps-and-tracking",
    title: "USPS, carriers, and tracking",
    description: "What tracking is live today, and what is still coming soon.",
    body: [
      p("After an order is paid, the seller can mark it shipped and optionally enter a carrier (including USPS, UPS, FedEx, or DHL) and a tracking number. Lot-ly can link that number to the carrier’s public tracking page so you can open it yourself."),
      note("Automatic USPS tracking updates and prepaid USPS shipping labels are not live yet. Both are coming soon. Until then, sellers add carrier and tracking details by hand, and there is no in-app label purchase."),
    ],
  },
  {
    category: "payments-wallet",
    slug: "how-payments-work",
    title: "How payments work",
    description: "How checkout, holds, and payouts work.",
    body: [
      L(p("Lot-ly currently runs on an on-platform ledger. Checkout records your order with the item, shipping, and Buyer Protection fee; no real money moves yet.")),
      L(note("Paying with a card is coming soon.")),
      L(p("Offers, auction wins, and bundles check out the same way. Funds for the seller stay pending until the order is confirmed.")),
      C(p("Buyers pay by card through Stripe. The whole total (item, shipping, and Buyer Protection fee) is charged once and held by Lot-ly while the order ships.")),
      C(p(`When the buyer confirms receipt — or ${HOLD} after delivery or pickup with no open claim or return — Lot-ly sends the item price plus shipping to the seller’s Stripe account and keeps the Buyer Protection fee.`)),
      C(p("Refunds from claims and returns go back to the buyer’s card. If the seller was already paid, that payout is reversed first.")),
      C(p("Offers, auction wins, and bundles all pay the same way. An order that is not paid within about 30 minutes is released so the item can sell to someone else.")),
    ],
  },
  {
    category: "payments-wallet",
    slug: "your-wallet",
    title: "Your wallet",
    description: "Your balance, pending payouts, and payout status.",
    body: [
      p("Your wallet shows an available balance and pending payouts from sales that are still in the confirmation window or held because of a claim or return."),
      L(p("Balances live on your Lot-ly account. There is no cash-out to a bank or card today.")),
      L(note("Bank withdrawals and payouts to a debit card are coming soon.")),
      C(p("Card sales are paid out through Stripe rather than added to a balance. Your wallet shows your payout status, any amount waiting for you to finish payout setup, and a history of payouts and refunds.")),
      C(p("Use Set up payouts in your wallet to add or update your bank details with Stripe.")),
    ],
  },
  {
    category: "buyer-protection-claims",
    slug: "how-buyer-protection-works",
    title: "How Buyer Protection works",
    description: "What the fee covers and when a seller is paid.",
    body: [
      p("Buyer Protection is included on checkout. The fee is 5% of the item subtotal plus $0.70, rounded to the nearest cent. On a bundle it is charged once on the discounted subtotal. The seller does not receive this fee."),
      p(`A seller’s payout is held until you confirm you received the order (tap Everything’s OK), or until ${HOLD} after it is marked delivered or picked up. If a claim or return is open, that automatic confirmation waits.`),
      p("If something is wrong — it never arrived, it is not as described, or it arrived damaged — you can open a claim during the claim window. Lot-ly can refund you, keep the payout held, or ask for a return, depending on how the claim is resolved."),
    ],
  },
  {
    category: "buyer-protection-claims",
    slug: "opening-a-claim",
    title: "Opening a claim",
    description: "When you can claim, what to include, and how many claims you get.",
    body: [
      p(`You can open a claim while the order is marked shipped, or until the order confirms automatically (${HOLD} after it is marked delivered or picked up). You cannot open a claim on an order that is still waiting to be shipped, already confirmed, already refunded, or after that window closes. Once you tap Everything’s OK, the order is confirmed and you can no longer open a claim.`),
      p("An order can have at most three claims, and only one claim open at a time. You can claim that the item was not received, is not as described, arrived damaged, appears counterfeit, or some other problem. Include a short description; you can attach up to five photos."),
      p("Opening a claim holds the seller’s payout until it is resolved. The seller can refund you, offer a return, or dispute the claim. You can accept a return or withdraw your claim (which lets confirmation go ahead again). Either of you can escalate to Lot-ly. An admin can refund you or release the payout to the seller."),
      L(p("If a claim is resolved in your favor, or the seller refunds the order, you get a full refund of the order total — the item amount (after any bundle discount), the Buyer Protection fee, and shipping — recorded on your Lot-ly ledger. The seller is not paid for a refunded order and can relist those items.")),
      C(p("If a claim is resolved in your favor, or the seller refunds the order, you get a full refund of the order total — the item amount (after any bundle discount), the Buyer Protection fee, and shipping — back to the card you paid with. It can take a few business days to show on your statement. The seller is not paid for a refunded order and can relist those items.")),
    ],
  },
  {
    category: "buying",
    slug: "cancelling-an-order",
    title: "Cancelling an order",
    description: "When a buyer or seller can cancel an order that hasn't shipped, and what happens to the money.",
    body: [
      p("You can cancel an order that has been paid but not shipped. Open Account → My orders, find the order, and choose Cancel order (or Request cancellation). Once an order has shipped, use a return or a Buyer Protection claim instead."),
      p("Buyers can cancel on their own for 30 minutes after paying, and any time after the seller misses the listing’s handling time. In between, the seller may already be packing it, so you send a cancellation request. The seller can approve it (you are refunded in full) or decline it."),
      p("Sellers can cancel an unshipped order at any time and pick a reason, such as the item no longer being available. The buyer is refunded in full. Cancelling because you can’t ship, or never shipping, is counted on your seller dashboard for 90 days. Approving a buyer’s own request is not."),
      p("If an order sits unshipped for 4 days after its handling time, it cancels itself and the buyer is refunded in full."),
      p("A seller’s shop page shows a cancellation rate once they have 5 or more orders in the last 90 days. It counts orders the seller cancelled themselves (not ones a buyer asked them to cancel, and not buyer cancellations) and orders that cancelled because they were never shipped."),
      L(p("The refund goes straight back to the buyer’s Lot-ly balance and appears in the wallet history as a refund. The item stays marked sold until the seller relists it from My listings.")),
      C(p("A card payment is refunded to the original card, which can take a few days to show up. The item stays marked sold until the seller relists it from My listings.")),
    ],
  },
  {
    category: "returns",
    slug: "return-policies",
    title: "Return policies",
    description: "No returns, 14-day, and 30-day policies set by the seller.",
    body: [
      p("Each listing has a return policy chosen by the seller: no returns, 14-day returns, or 30-day returns. The policy is shown on the item page. If the seller chose no returns, you cannot start a return request for that item (you may still be able to open a claim during the claim window if something is wrong)."),
      p("When returns are allowed, the window is 14 or 30 days from the time the order is marked delivered or picked up. Request the return from the order or Account → Returns after delivery or pickup (you can still request one if the order has already been confirmed, as long as the window is open and no return exists yet). The seller can accept or decline. If they accept, you send the item back and can add return tracking; after they mark it received, a refund can be issued."),
      p("A return in progress also holds the seller’s payout, similar to an open claim."),
    ],
  },
  {
    category: "auctions-bidding",
    slug: "how-bidding-works",
    title: "How bidding works",
    description: "Proxy (max) bids, increments, and reserves.",
    body: [
      p("Auctions use proxy bidding. You enter the most you are willing to pay (your max). Lot-ly places the public bid at the lowest amount needed to lead, up to your max. Your max is not shown to other bidders or in the public bid history."),
      p("The first bid can be the starting price. After that, each new bid must meet the current price plus an increment that depends on the current price:"),
      ul([
        "Under $1.00: increment $0.05",
        "Under $5.00: increment $0.25",
        "Under $25.00: increment $0.50",
        "Under $100.00: increment $1.00",
        "Under $250.00: increment $2.50",
        "Under $500.00: increment $5.00",
        "Under $1,000.00: increment $10.00",
        "Under $2,500.00: increment $25.00",
        "Under $5,000.00: increment $50.00",
        "$5,000.00 and up: increment $100.00",
      ]),
      p("You can use quick bid buttons to raise by one, two, or three increments. If two people set the same max, the earlier max wins the tie."),
      p("If the seller set a reserve, the listing shows whether the reserve has been met, but not the reserve amount. If the reserve is not met when the auction ends, there is no winner."),
    ],
  },
  {
    category: "auctions-bidding",
    slug: "auction-endings",
    title: "When an auction ends",
    description: "Anti-snipe extensions, then checkout for the winner.",
    body: [
      p("If a bid is placed in the last 2 minutes of an auction, the end time is extended by 2 minutes. Extensions can add up to 30 minutes in total. After that cap, the auction can end even if bids are still coming in near the close."),
      p("When the auction ends with a reserve met (or no reserve) and a leading bidder, that bidder wins and can check out at the final price, plus shipping and the Buyer Protection fee. If you are outbid, you will see it on the item and in your notifications and Account → Bids."),
      p("Bid history on the item shows public bids with masked bidder names and a feedback count, not anyone’s max bid."),
    ],
  },
  {
    category: "selling",
    slug: "quantity-and-variations",
    title: "Selling more than one: quantity and variations",
    description: "List several of the same item, or one listing with sizes and colours, each with its own stock and price.",
    body: [
      p("Buy-now listings can sell more than one unit. Auctions always sell a single item."),
      h2("Quantity"),
      p("Enter how many you have under \u201cQuantity and variations\u201d when you list. Buyers can choose how many to buy (up to 10 per order), and you get one order per checkout with the quantity on it. Shipping is charged once per order. Leave the field blank or at 1 for a single item; nothing changes for those listings."),
      h2("Variations"),
      p("Tick \u201cThis item comes in different options\u201d to add up to two option types, such as Size and Colour, with up to 12 values each and 40 combinations. Each combination has its own quantity, an optional price (leave it blank to use the listing price) and an optional photo from the listing\u2019s photos. Buyers pick an option on the item page; options that are sold out are crossed out and can\u2019t be chosen."),
      h2("Stock and sold out"),
      p("Stock comes off the moment an order is placed, so two buyers can never get the last one. If an order is cancelled or refunded, or an unpaid card order expires, the stock goes back automatically. A listing shows \u201cSold out\u201d and leaves search only when every option has run out. To restock, open the listing and choose \u201cRestock or edit listing\u201d."),
      h2("Offers, bundles and search"),
      p("On a listing with variations, choose an option before making an offer or adding it to a bundle; an accepted offer buys one unit of that option. Favourites and price-drop alerts work for the whole listing. Searching by size finds listings that still have that size in stock."),
    ],
  },
  {
    category: "selling",
    slug: "reserving-for-a-buyer",
    title: "Reserving an item for a buyer",
    description: "Hold a buy-now listing for one buyer for 24 or 48 hours, from a message thread or a pending offer.",
    body: [
      p("When a buyer says \u201cI\u2019ll take it, but I need until tomorrow\u201d, you can reserve the listing for them. Open the conversation (or the offer) and choose Reserve, then pick 24 or 48 hours. You can reserve for someone who has messaged you about the item or made an offer on it."),
      h2("What buyers see"),
      p("While the reservation is live only that buyer can buy it, offer on it or add it to a bundle. Everyone else sees \u201cReserved\u201d: the listing stays visible but can\u2019t be bought. The buyer gets a notification and a message in your conversation, and the item page shows how long they have."),
      h2("Quantity and variations"),
      p("A single-item listing is held whole. If you sell several units, you choose how many units to hold, and the rest stay on sale. If the listing has variations, you reserve one option (for example Size M in Blue), so every other option can still be bought. Only buy-now listings can be reserved; auctions are decided by bids."),
      h2("Ending a reservation"),
      p("It ends by itself when the time is up, when the buyer buys, or when you or the buyer release it early. Both of you are told when it ends. You can hold up to 30 reservations at once. An accepted offer already holds the item for the buyer for 24 hours, so there is nothing more to reserve."),
    ],
  },
  {
    category: "selling",
    slug: "buyer-requirements-and-blocking",
    title: "Buyer requirements, blocking and unpaid orders",
    description: "Choose who can buy from you, block members, and how unpaid orders are handled.",
    body: [
      p("Under Account \u2192 Settings you can set shop-wide buyer requirements. They apply to buying, bidding and offers on your listings."),
      ul([
        "Don\u2019t accept buyers with 2 or more unpaid orders in the last 90 days.",
        "Bidders need a verified email address.",
        "Bidders need at least 1 completed purchase on Lot-ly (an order that was delivered, picked up or confirmed).",
      ]),
      p("The last two can be limited to auctions over an amount you choose, such as $50, so small auctions stay open to everyone. Buyers who don\u2019t qualify see a short, polite message. Missing a verified email or a first purchase is explained so the buyer knows what to do; the unpaid-order rule never says why."),
      h2("Blocking"),
      p("You can block a member from their profile or from your message thread with them. A blocked member can\u2019t buy, bid, make offers or message you, you can\u2019t reserve an item for them, and you stop seeing each other\u2019s listings. They are not told that you blocked them. Your blocked members are listed under Account \u2192 Settings, where you can unblock them at any time."),
      h2("Unpaid orders and strikes"),
      p("When an auction ends or a buyer presses Buy on an accepted offer, the buyer has 3 days to check out. If checkout isn\u2019t finished in time the order is cancelled automatically, nothing is charged and the buyer gets an unpaid-item strike. You can also cancel an unpaid order yourself 24 hours after it was placed, which counts the same way. A strike is forgotten after 90 days, and an unpaid cancellation never counts against your own cancellation rate. After a cancellation you can relist the item, or for an auction offer it to another bidder."),
    ],
  },
  {
    category: "selling",
    slug: "second-chance-offers",
    title: "Second-chance offers",
    description: "Offer an auction item to the next bidder when the winner didn\u2019t pay or the reserve wasn\u2019t met.",
    body: [
      p("If an auction winner doesn\u2019t pay and the order is cancelled, or an auction ends without meeting its reserve, you can offer the item to another bidder. Open Seller dashboard \u2192 Second chance, choose the bidder and send the offer."),
      p("The offer is at that bidder\u2019s highest bid. Sending it waives your reserve. It is open for 48 hours. The bidder gets a notification and a message in your conversation, and can accept it to go straight to checkout or turn it down. You can withdraw it before then."),
      p("Only one offer can be open on a listing at a time, and each bidder can be offered the item once. If an offer runs out or is declined you can offer it to the next bidder, or relist the item. Second-chance offers are for single-item auctions; a listing that was already relisted can\u2019t get one."),
      p("A second-chance sale is paid and shipped like any other order. If the new buyer doesn\u2019t pay either, the order is cancelled the same way."),
    ],
  },
  {
    category: "selling",
    slug: "exporting-your-sales",
    title: "Exporting your sales to a spreadsheet",
    description: "Download a CSV of your orders for any date range, up to a year.",
    body: [
      p("On the Seller dashboard, choose Export sales, pick the first and last day and download the CSV. Dates follow your device\u2019s time zone, and a range can cover up to a year and 10,000 rows. For a longer history, download it in pieces."),
      p("There is one row per item with the date, order number, item, variant, quantity, source (buy now, auction, Buy It Now, offer, auto offer or bundle), price, discount, shipping, fees, net, status and the buyer\u2019s handle. A bundle has a row for each item, with the discount and shipping on its first row, so the net column adds up to what you are paid. Sellers pay no fees on Lot-ly, so the fees column is $0.00; the buyer pays the Buyer Protection fee. Cancelled and refunded orders are included with a net of $0.00 so your records match."),
    ],
  },
  {
    category: "selling",
    slug: "shipping-presets",
    title: "Shipping presets: save your usual parcels",
    description: "Name a parcel size, weight, handling time, ship-from ZIP and shipping price once, then reuse it on any listing.",
    body: [
      p("In Settings, open Shipping presets and add one for each kind of parcel you send, like \u201cSmall parcel\u201d or \u201cBooks\u201d. A preset has a size (small, medium or large), the measurements and weight, a handling time, the ZIP you ship from and a price: flat, free, or calculated. Calculated is an estimate for now. USPS rates aren\u2019t live yet, so buyers pay the estimate, and the real rate will be worked out from the size, weight and ZIP when labels turn on."),
      p("When you list or edit an item, pick the preset at the top of the shipping section and the fields fill in. To change many listings, tick them in My listings and choose Shipping preset. Auctions that already have bids, and local pickup listings, are skipped so a bidder never sees the shipping change under them."),
      p("A listing keeps a copy of the preset\u2019s values. Editing a preset doesn\u2019t change live listings unless you tick \u201cAlso update the listings using this preset\u201d. Your ship-from ZIP is private: buyers never see it. Set a default ship-from ZIP (and an optional return address) in Settings under Ship-from, and presets and listings without their own ZIP use it."),
    ],
  },
  {
    category: "selling",
    slug: "replying-to-reviews",
    title: "Replying to reviews",
    description: "Answer a buyer\u2019s review once, in public. You can edit your reply for 7 days.",
    body: [
      p("Open your shop, then Reviews, and use the box under a review to reply. You get one reply per review, and everyone who visits your shop sees it under the review. The buyer is notified when you reply."),
      p("You can edit a reply for 7 days after posting it; it is marked \u201cedited\u201d. After that it stays as written. Replies are public, so Lot-ly doesn\u2019t allow phone numbers, email addresses, links, or payment and chat apps in them. Keep it about the order: thank the buyer, or explain what happened and how you put it right."),
      p("If a reply breaks the rules, a moderator can remove it, and a removed reply can\u2019t be replaced."),
    ],
  },
  {
    category: "buying",
    slug: "saved-addresses",
    title: "Saved addresses and checkout",
    description: "Save up to ten addresses, choose a default, and switch between them at checkout. Only the seller of a paid order sees where it ships.",
    body: [
      p("Open Account, then Addresses to add, edit or delete addresses and pick a default. Checkout fills in your default and lets you switch to another saved address or add a new one. US addresses need a real state (OR or Oregon both work) and a ZIP of 5 digits or ZIP+4."),
      p("Your addresses are private. A seller sees the ship-to only after your order is paid, never while it is waiting for checkout or payment, and not after a refund. Other members never see it."),
    ],
  },
  {
    category: "selling",
    slug: "scheduling-a-listing",
    title: "Scheduling a listing to go live later",
    description: "Set a go-live time in your own time zone. The listing stays hidden until then, and followers are alerted when it goes live.",
    body: [
      p("When you list an item (or edit a draft) tick \u201cSchedule for later\u201d and pick a date and time. The time is in your own time zone, and we store it as an exact moment so daylight saving changes can\u2019t move it. You can schedule from a couple of minutes to 60 days ahead, and hold up to 100 scheduled listings."),
      h2("While it waits"),
      p("A scheduled listing is hidden from search, shops and public pages. You see it under My listings \u2192 Scheduled with its go-live time. You can change the time, publish it now, or move it back to drafts. It can\u2019t be bought, bid on or messaged about until it is live."),
      h2("At go-live"),
      p("Within about a minute of the time you chose, the listing turns active and counts as brand new in search. Auctions start their clock then and run for the length you picked. Shoppers who follow your shop and saved searches that match are alerted at go-live, not when you scheduled it. You get a notice when it goes live."),
    ],
  },
  {
    category: "selling",
    slug: "seller-insights",
    title: "Seller insights: sold prices, price nudges and sales by source",
    description: "See what similar items sold for, get a heads-up when a listing is priced high, and see how your sales happen.",
    body: [
      p("Lot-ly shows sellers a few private tools to help price and understand sales. Buyers never see them."),
      h2("Sold-price chart"),
      p("On your own item page, and while you write a listing, a small chart plots what similar items sold for over time, with the typical price marked. On your item page your own price is drawn on it too. Screen reader users get the same information as a summary sentence and a table; \u201cShow as table\u201d displays that table for everyone."),
      h2("Price above market"),
      p("If a fixed-price listing is priced well above similar items (more than 10% over the top of the typical range and more than 25% over the typical price, with at least three comparable items to go on), you will see a nudge on your seller dashboard and on the item page. \u201cLower to $X\u201d sets the price to the top of the typical range. It works like any price drop: people watching the listing are notified. Auctions are never nudged."),
      h2("Sales by source"),
      p("The seller dashboard breaks your sales down by how they happened: Buy now, Buy It Now on an auction, auction win, accepted offer, auto-accepted offer, and bundle. Pick 7 days, 30 days, 90 days or a year to see counts and totals. Totals are item prices before fees; refunded orders are left out."),
      h2("Watchers"),
      p("When a Buy It Now ends an auction early, people watching it are told. Anyone who bid gets the \u201cAuction ended early\u201d notice instead, so nobody is told twice."),
    ],
  },
  {
    category: "auctions-bidding",
    slug: "buy-it-now",
    title: "Buy It Now on auctions",
    description: "End an auction early at the seller’s Buy It Now price.",
    body: [
      p("Some auctions have a Buy It Now price. If you see a Buy It Now button, you can skip the bidding: tap it, confirm, and the auction ends right away with you as the buyer. You go straight to checkout at that price, plus shipping and the Buyer Protection fee."),
      h2("When it is available"),
      ul([
        "On an auction with no reserve, Buy It Now is available until the first bid is placed.",
        "On an auction with a reserve, it stays available until the reserve is met, so bids under the reserve do not remove it.",
        "It is not available once the auction has ended or sold.",
      ]),
      p("If someone bids a moment before you confirm, Buy It Now is gone and you are told; you can still bid. If you buy a moment before someone else bids, their bid is not placed. Only one of you can win."),
      p("Everyone who had bid on the item is notified that the auction ended early. Sellers can add a Buy It Now price when they list an auction, as long as it is at least 30% above the starting bid (and not below the reserve). It can only be set or changed while the auction has no bids."),
    ],
  },
  {
    category: "bundles-offers",
    slug: "offer-automation",
    title: "Auto-accept and auto-decline offers",
    description: "Sellers can set private limits so offers are settled instantly.",
    body: [
      p("On a buy-now listing, sellers can set two private limits. Buyers never see them."),
      ul([
        "Auto-accept: an offer at or above this amount is accepted at once, and the buyer goes straight to checkout.",
        "Auto-decline: an offer below this amount is declined at once with a polite note. The note never says what the limit is.",
      ]),
      p("The limits must make sense together: auto-decline is lower than auto-accept, and auto-accept is no higher than the price. Offers between the two limits wait for the seller as usual."),
      p("The limits also apply to a buyer’s counter-offer: a counter at or above auto-accept is accepted, and one below auto-decline is turned down politely while the seller’s counter stays open. For bundle offers, auto-accept applies when every item in the bundle has one (the bundle must reach the total), and auto-decline adds up the limits that are set."),
      p("Offers settled this way are marked “automatically” in Account → Offers and in the message thread."),
    ],
  },
  {
    category: "bundles-offers",
    slug: "shopping-a-bundle",
    title: "Shopping a bundle",
    description: "Add several items from one seller and use bundle discounts.",
    body: [
      p("When a seller offers bundle discounts, you can add more than one of their active buy-now items to a bundle (up to 20 items). Auction listings cannot be added. From the shop you can enter bundle mode, or add to a bundle from an item page when the seller allows it."),
      p("The seller can set discount tiers (for example a percentage off when you add a certain number of items). The discounted subtotal is what you pay for the items."),
      p("Shipping is a single charge: the seller’s bundle flat rate if they set one, otherwise the highest shipping rate among the items in the bundle. The Buyer Protection fee is charged once on the discounted item subtotal."),
    ],
  },
  {
    category: "bundles-offers",
    slug: "bundle-checkout-and-offers",
    title: "Bundle checkout and bundle offers",
    description: "One order, one conversation, and what happens if an item sells.",
    body: [
      p("A bundle checks out as one order, with one conversation thread and one total to pay. If any item sells, is removed, or changes price before you confirm checkout, the bundle does not go through."),
      p("You can also send a bundle offer — a price for the whole group — from the tray. The seller can accept, decline, or counter, the same way as a single-item offer."),
      p("Buy-now items only. You cannot bundle an auction."),
    ],
  },
  {
    category: "account-safety",
    slug: "your-account",
    title: "Your account",
    description: "Sign-in, settings, and notification preferences.",
    body: [
      p("Create an account with your email and a password, then verify your email when prompted. In Account you can update your profile, addresses, password, and email, and choose which notifications you want (in-app, and email for the types you enable)."),
      p("Wallet, orders, returns, claims, bids, offers, messages, favorites, shops you follow, recently viewed items, saved searches, and Preferences all live under Account."),
      p("When you are signed in, Home has a For you feed beside Newest. For you ranks active listings from things you have liked, viewed, saved, followed, and the interests you pick in Preferences (or during a short, skippable setup after you join). Tune your feed from the Home page whenever you want."),
      p("You can delete your account yourself under Account → Settings → Security. If you need help from Lot-ly, use Contact support from the Help Center or Account → Support. You must be signed in. Replies appear under Account → Support and as an in-app notification. Support does not send email copies of those replies."),
    ],
  },
  {
    category: "account-safety",
    slug: "deleting-your-account",
    title: "Deleting your account",
    description: "Delete your account yourself in Account settings. Here is what happens and what you need to finish first.",
    body: [
      p("Open Account, then Settings, then Security, and choose \u201cDelete my account.\u201d Enter your password and type the word DELETE to confirm. You can do this any time you are signed in."),
      h2("What happens"),
      p("Your name, email, username, photo, bio and saved addresses are removed. Your active listings end and your drafts are deleted. Your favorites, follows, saved searches, notifications and preferences are deleted, and you are signed out on every device."),
      p("Records that involve other people stay: past orders, claims, returns, payments, reviews and messages with other members. They show you as \u201cDeleted member.\u201d Deleting can\u2019t be undone. You can join again later with the same email, but you start with a fresh account."),
      h2("What to finish first"),
      p("You can\u2019t delete while you have an open purchase or sale, an open claim or return, a payout or refund still being sent, money in your Lot-ly balance, or an auction with bids. The screen lists what is in the way and links to it. Message support from Account \u2192 Support if you need money cashed out before you go."),
    ],
  },
  {
    category: "account-safety",
    slug: "prohibited-items",
    title: "Prohibited items",
    description: "What you can and can't list on Lot-ly.",
    body: [
      p("Lot-ly is a marketplace for secondhand and preloved goods. Some items aren't allowed, and listings that appear to include them are blocked or held for review."),
      p("You may not list weapons or explosives (including firearms and ammunition), illegal drugs, counterfeit or replica goods, live animals, recalled products, government IDs or personal documents, or stolen property."),
      p("Tobacco and vape products, cannabis or CBD items, and weapon-like objects such as swords or airsoft guns may be removed after review. “Inspired by,” lookalike, or dupe listings can also be held if they appear to copy a brand."),
      p("If you try to publish a prohibited item, you'll see a clear message and the listing won't go live. When we're unsure, the listing can still be published and our team will review it."),
      p("Keep payments and contact on Lot-ly. Paying off-platform (Venmo, Zelle, Cash App, PayPal Friends and Family, crypto, or gift cards) or moving the conversation to WhatsApp or Telegram isn't protected. If a message looks like it's heading off-platform, the other person sees a reminder to stay protected and pay only through Lot-ly."),
      p("New accounts are limited to 10 active listings, 8 new conversations a day, and 10 offers a day until the account is 7 days old and has a completed sale. The caps lift on their own once both are true."),
    ],
  },
  {
    category: "account-safety",
    slug: "reviews-follows-and-safety",
    title: "Reviews, follows, and safety",
    description: "Leaving a review, following a shop, blocking, and reporting.",
    body: [
      p("After an order is confirmed, the buyer and seller can leave a review for 14 days. Reviews can include a photo. A seller may reply to a review on their shop. Lot-ly can hide a review if it breaks the rules."),
      p("Buyers can also rate three details from 1 to 5 stars: item as described, shipping speed, and communication. They are optional, and each average appears on the shop and on the seller card once a seller has 3 or more ratings for it. Older reviews without these ratings still count toward the overall rating."),
      p("You can follow a shop to see it under Account → Following and to hear about new listings when those notices are on."),
      p("You can block a member from their profile or conversation, and you can report a listing, message, or user. Reports go to Lot-ly staff. Blocking stops new contact between you: a blocked member can\u2019t buy, bid, make offers or message you. Sellers can also set buyer requirements."),
      p("Pay only through Lot-ly. If someone asks you to use a payment app, share a phone number, or move to another chat app, stay on the thread and report the conversation. See Prohibited items for what can't be listed."),
    ],
  },
];

export const helpArticlePath = (article) =>
  `/help/${article.category}/${article.slug}`;

export const helpCategoryPath = (slug) => `/help/${slug}`;

export const helpCategory = (slug) => HELP_CATEGORIES.find((c) => c.slug === slug) || null;

export const helpArticle = (category, slug) =>
  HELP_ARTICLES.find((a) => a.category === category && a.slug === slug) || null;

export const helpArticleBySlug = (slug) => HELP_ARTICLES.find((a) => a.slug === slug) || null;

export const articlesInCategory = (slug) => HELP_ARTICLES.filter((a) => a.category === slug);

export const BUYER_PROTECTION_HELP = helpArticlePath(
  HELP_ARTICLES.find((a) => a.slug === "how-buyer-protection-works")
);

export const CLAIM_HELP = helpArticlePath(
  HELP_ARTICLES.find((a) => a.slug === "opening-a-claim")
);

export const BIDDING_HELP = helpArticlePath(
  HELP_ARTICLES.find((a) => a.slug === "how-bidding-works")
);

export const FEE_HELP = helpArticlePath(
  HELP_ARTICLES.find((a) => a.slug === "fees-at-checkout")
);

export const parseHelpPath = (path) => {
  const raw = String(path || "").replace(/\/+$/, "") || "/";
  if (raw === "/help") return { name: "help", kind: "hub" };
  if (raw === "/buyer-protection") {
    const a = HELP_ARTICLES.find((x) => x.slug === "how-buyer-protection-works");
    return { name: "help", kind: "article", category: a.category, slug: a.slug, alias: "buyer-protection" };
  }
  const m = raw.match(/^\/help\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/);
  if (!m) return null;
  if (m[2]) {
    const a = helpArticle(m[1], m[2]);
    if (!a) return { name: "help", kind: "missing", category: m[1], slug: m[2] };
    return { name: "help", kind: "article", category: m[1], slug: m[2] };
  }
  const c = helpCategory(m[1]);
  if (!c) return { name: "help", kind: "missing", category: m[1] };
  return { name: "help", kind: "category", category: m[1] };
};

const blockText = (b) => {
  if (!b) return "";
  if (b.text) return b.text;
  if (Array.isArray(b.items)) return b.items.join(" ");
  return "";
};

export const searchHelp = (query, opts = {}) => {
  const q = String(query || "").trim().toLowerCase();
  if (q.length < 2) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const score = (article) => {
    const hay = [
      article.title,
      article.description,
      article.slug,
      helpCategory(article.category)?.title || "",
      ...helpBody(article, !!opts.cardPayments).map(blockText),
    ].join(" ").toLowerCase();
    if (!words.every((w) => hay.includes(w))) return 0;
    let s = 0;
    const title = article.title.toLowerCase();
    for (const w of words) {
      if (title.includes(w)) s += 5;
      if (article.description.toLowerCase().includes(w)) s += 2;
      s += 1;
    }
    return s;
  };
  return HELP_ARTICLES.map((a) => ({ article: a, score: score(a) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title))
    .map((x) => x.article);
};

export const helpStaticMeta = (path) => {
  const parsed = parseHelpPath(path);
  if (!parsed) return null;
  if (parsed.kind === "hub" || parsed.alias === "buyer-protection") {
    if (parsed.alias === "buyer-protection") {
      const a = helpArticle(parsed.category, parsed.slug);
      return {
        title: `${a.title} — Lot-ly Help`,
        description: a.description,
        path: "/buyer-protection",
      };
    }
    return {
      title: "Lot-ly Help Center",
      description: "Guides to buying, selling, shipping, payments, Buyer Protection, auctions, and bundles on Lot-ly.",
      path: "/help",
    };
  }
  if (parsed.kind === "category") {
    const c = helpCategory(parsed.category);
    return {
      title: `${c.title} — Lot-ly Help`,
      description: c.blurb,
      path: helpCategoryPath(c.slug),
    };
  }
  if (parsed.kind === "article") {
    const a = helpArticle(parsed.category, parsed.slug);
    return {
      title: `${a.title} — Lot-ly Help`,
      description: a.description,
      path: helpArticlePath(a),
    };
  }
  return null;
};

export const helpSitemapPaths = () => {
  const paths = ["/help", "/buyer-protection"];
  for (const c of HELP_CATEGORIES) paths.push(helpCategoryPath(c.slug));
  for (const a of HELP_ARTICLES) paths.push(helpArticlePath(a));
  return paths;
};

export const SUPPORT_TOPICS = [
  "Buying",
  "Selling",
  "Shipping",
  "Payments & wallet",
  "Buyer Protection & claims",
  "Returns",
  "Auctions & bidding",
  "Bundles & offers",
  "Account & safety",
  "Other",
];

export const SUPPORT_STATUSES = ["open", "awaiting_user", "awaiting_staff", "resolved"];
