import { EMAIL_TYPE_LABELS, queueNotificationEmail, sendPasswordReset, sendVerification, consumeToken, rateAllow, forgotAllowed, rateBlocked, rateIncr, rateClear, emailPrefsFor, verifyUnsub, sendTestEmail, pruneEmailData, track, drain, undeliverableEmail, sendSavedSearchDigests, loadNotifyPrefs, syncEmailPrefsFromMatrix, flushEmailOutbox } from "./email.js";
import { offerTrust } from "./offer-trust.js";
import { importMany, importPublishError } from "./listing-import.js";
import { checkVariant, VARIANTS_MAX_PARTS } from "./image-variants.js";
import { IMPORT_MAX_LINKS } from "./listing-import-parse.js";
import { CART_MAX, CART_FULL_MSG, SAVED_FULL_MSG, normalizeCartInput, cartTotals, listCartLines, addCartLine, removeCartLines, mergeCartLines, buildCart, bundleOrderStatements, runOrderBatch, setCartSaved, setCartQty, shapeLine, countUnits, isSaved } from "./cart.js";
import { combineShipping, rulesOf, parseCombinedShip, describeCombinedShip } from "../../shared/combined-shipping.js";
import { cancelState, shipByOf, isValidCancelReason, cleanCancelNote, cancelReasonLabel } from "../../shared/cancel.js";
import { similarSold, priceSuggestion } from "./pricing.js";
import { dropAlertsApply, isMeaningfulDrop, priceDropNote, cartPriceDropNote, priceDropEventKey, underDropCap, DROP_NOTE_WINDOW } from "./price-drop.js";
import { claimBuyItNow } from "./buy-it-now.js";
import { priceNudgesFor, salesBreakdown, forgetInsights, watchersToNotify } from "./insights.js";
import { sellFromStock, pickStock, resolveStockInput, stockWriteStatements, stockEditTooLow, loadVariants, loadVariantsFor, publicVariant, decrementStatement, stockLineStatement, afterSaleStatements, purchaseLotGate } from "./stock.js";
import { variantLabel, lineLabel, parseDims, isStocked, normSize, MAX_BUY_QTY } from "../../shared/variants.js";
import { parseBuyNow, parseOfferRules, offerDecision, bundleOfferRules, AUTO_DECLINE_MESSAGE, buyNowAvailable } from "../../shared/negotiate.js";
import { cancelAndRefund, announceCancellation, autoCancelStale } from "./cancel.js";
import { parseStoredPrefs, applyPrefPatch, channelEnabled, isLockedType, NOTIFY_CATEGORIES, CHANNELS, normalizeImageAlts } from "../../shared/notify-prefs.js";
import { normalizeCondition, normalizeColor, normalizeMaterial, extractStructuredSize, parseMultiParam, conditionAliases, lotMatchesFilters } from "./catalog.js";
import { hashPassword, verifyPassword, dummyVerify, passwordError, normalizeEmail, validEmail, bearerToken, createSession, loadSession, revokeSession, revokeAllSessions, listSessions, corsHeaders, sniffImage, imageSize, MIN_PASSWORD } from "./auth.js";
import { parseImageDims, recordImageMeta, syncLotImageDims } from "./image-dims.js";
import { detectCarrier, trackingUrl, resolveTracking, parseReturnPolicy, parseHandlingDays, RETURN_REASONS, saveLotPackage, parsePackageFields, isUspsCarrier, PACKAGE_PRESETS } from "./shipping.js";
import { planClaimReturn, shapeClaimReturn, claimNeedsAction, CLAIM_RETURN_SELECT } from "./claim-returns.js";
import { uspsEnabled, pollUspsShipments, loadShipmentEvents } from "./usps.js";
import { labelsEnabled, createLabelProvider } from "./labels.js";
import { shipLabelsEnabled } from "./ship-provider.js";
import { orderColumnsSql, orderReturnSql, unpackOrder } from "./order-select.js";
import { whoForError, saveWhoFor, normalizeGender, normalizeAgeGroup } from "./who-for.js";
import { handleShipRoutes, buyDueLabels, buyLabelForOrder, voidOrderLabel, liveShipOverride, labelView } from "./ship-labels.js";
import { handlePickupRoutes, attachPickups } from "./ship-pickup.js";
import {
  normalizeImageKey, postThreadMessage, postThreadEvent, postOfferThreadMessage,
  postOrderThreadEvent, setThreadArchived, unarchiveThread, stateLotKey,
} from "./thread.js";
import {
  placeProxyBid, publicizeLot, publicizeLots, shapeBidHistory, notifyAuctionBidEffects,
  notifyEndingSoon, leadingBidderForClose, minNextBid, bidIncrement,
} from "./auction.js";
import { itemSlug, itemPath, shopPath, CATEGORY_PAGES, suggestUsernameBase, isReservedUsername, SITEMAP_PAGE_SIZE } from "../../shared/seo.js";
import { RESERVE_HOURS, RESERVED_MSG, NOT_RESERVED_BY_OTHERS_SQL, reservationBlock, reservationView, completeReservation, createReservation, releaseReservation, sweepExpired, activeReservations, publicReservation, MAX_ACTIVE_PER_SELLER } from "./reservations.js";
import { parseGoLive, MAX_SCHEDULED_PER_SELLER, formatInZone } from "../../shared/schedule.js";
import { SUB_RATINGS, parseSubRatings, subRatingSummary } from "../../shared/ratings.js";
import { shopStats, notifyFollowersOfNewListings, sanitizeShopFields, memberSinceLabel } from "./shop-profile.js";
import { reviewNewListing, logGuardBlock, afterListingReport, reviewRoutes } from "./listing-review.js";
import { handleInformRoutes, refreshInform, informSalesBlock, informListingInfo } from "./inform.js";
import { handleDmcaRoutes, sweepDmca } from "./dmca.js";
import {
  scanMessage, scanListing, publicizeMessageRow, prohibitedBlockMessage, PROHIBITED_HELP,
  loadAccountLimits, limitsPublic, assertAccountCap, isNewConversation,
  insertFlag, writeAudit, recordMessageSafety, listingFieldsOf,
  maybeQueueNewAccountAnomaly, loadTrustSignals, listModerationFlags, enrichFlag, SIGNAL_LABEL,
} from "./trust.js";
import {
  loadFeedPrefs, saveFeedPrefs, serveForYouFeed, bustFeedCache,
} from "./feed.js";

import {
  listingHealth, parseAutoRelistMax, shouldAutoRelist, parseRelistOptions,
  parseBulkBody, nextBulkPrice, listingsCsv, insertListingCopy, liveAuctionsOf, BULK_LIMIT,
} from "./seller-tools.js";
import { buyerGate, bidNotice, strikeCount, requirementsOf, parseRequirements, voidUnpaidOrder, sweepUnpaidOrders, SELLER_CANCEL_AFTER_SEC, CHECKOUT_WINDOW_SEC, STRIKE_LIMIT } from "./protections.js";
import { eligibility as secondChanceEligibility, createSecondChance, acceptSecondChance, closeSecondChance, sweepSecondChances, offersForViewer, activeOffer as activeSecondChance } from "./second-chance.js";
import { parseSalesRange, salesCsvStream } from "./sales-csv.js";
import { validateAddress, MAX_SAVED_ADDRESSES } from "../../shared/address.js";
import { parsePresetBody, presetPublic, applyPresetToLot, detachPreset, presetBlockReason, MAX_PRESETS, SIZE_CLASSES, PLACEHOLDER_CENTS } from "./shipping-presets.js";
import { attachBuyerRecords } from "./buyer-record.js";
import { shipToFor, sellerMaySeeShipTo } from "./ship-to.js";
import { handleSupportRoutes } from "./support.js";
import { handleSalesTaxRoutes, refreshSalesTax } from "./sales-tax.js";
import { sweepWelcome, handleWelcomeRoutes } from "./welcome.js";
import { handleE2eRoutes, purgeStaleQa } from "./e2e-admin.js";
import { withQaView, qaHideSql } from "./qa-hide.js";
import { loadHomePersonal } from "./home-personal.js";
import { attachSellerFollow, shapeShopSoldItem } from "./shop-sold.js";
import { NEWEST_SORT_SQL, NEWEST_SORT_EXPR, attachRefresh, countRecentRefreshes, refreshListing } from "./listing-refresh.js";
import { SPOTLIGHT_SEARCH_SLOTS, SPOTLIGHT_HOME_SLOTS, SPOTLIGHT_PRICE_CENTS, SPOTLIGHT_PURCHASE_ENABLED, attachInviter, spotlightStatus, useCredit, sweepMilestones } from "./spotlight.js";
import { listQuestions, askQuestion, answerQuestion, deleteQuestion, hideQuestion, countUnanswered, checkQuestionReport } from "./listing-questions.js";
import { checkoutUnitPrice, currentShopSale, endShopSale, expireShopSales, hydrateSales, loadActiveSale, publicSale, startShopSale, syncLotEffectivePrice } from "./shop-sale.js";
import { notBlockedByViewerSql, THREAD_MESSAGES_SQL } from "./blocks.js";
import { deletionBlockers, deleteAccount, DELETE_WORD } from "./delete-account.js";
import { NEW_SELLER_SALES, STANDARD_HOLD_DAYS, NEW_SELLER_HOLD_DAYS, holdSeconds, newSellerSql, sellerStatus, sellerStatuses, newSellerPriceError, ordersDueForAutoConfirm, acceptError } from "./new-seller.js";
import { servePublic, isD1Failure, clearPublicMemory, bumpCacheVersion, isPublicWrite } from "./snapshot.js";
import { promoteIfAdminEmail } from "./admin-emails.js";
import { handleTwoStepRoutes, createLoginChallenge, adminTwoStepRequired } from "./two-step.js";
import { logApiError, cronJob, pruneHealth, selfCheck, healthSummary } from "./health.js";
import { awayHideSql, vacationTransition, sweepVacations, accrueAwayPause, accrueShipPause, autoReplyOnce, cleanReplyTemplate } from "./away.js";
import { checkReplyReport, fileReplyReport, listReplyQueue, removeReply, restoreReply, closeReplyReports, countReplyReports, QUEUE_FILTERS, cleanNote as cleanModNote } from "./reply-moderation.js";
import { buildLabelPreview } from "../../shared/label-preview.js";
import { SHIP_FROM_SELECT, shipFromOf, parseShipFrom, sellerShipFromZip, presetWithDefaultZip } from "./ship-from.js";
import { checkReplyText, replyPublic, canEditReply, shapeReviewReplies } from "./review-replies.js";
import { apnsConfigured, fcmConfigured, PUSH_TYPES, sendPushForNotification, registerPushToken, unregisterPushToken } from "./push.js";
import { isLegacyHost, legacyHostAllows, bodyTooLarge, validImageKey, turnstileEnabled, verifyTurnstile, isAppOriginRequest, isQaRequest, TURNSTILE_ERROR } from "./abuse.js";
import { handleTrafficRoutes, rollupTraffic } from "./traffic.js";
import { handleProductFeedRoutes } from "./product-feeds.js";
import { handleAnalyticsRoutes, excludedUserSql, logEvent, rollupAnalytics, EVENT_VIEW, EVENT_CHECKOUT, EVENT_SEARCH_ZERO } from "./analytics.js";
import { stripeEnabled, stripeConfigured, stripePublicConfig, ORDER_PAY_HOLD_SEC } from "./stripe.js";
import {
  releaseStripeOrder, refundStripeOrder, expireUnpaidOrders, retryDueTransfers, pruneStripeEvents, startOrderPayment, connectOnboard,
  connectStatus, loadPayoutUser, payoutSummary, handleStripeWebhook, adminPayments, clearOrderFlag,
} from "./payments.js";
const CLAIM_WINDOW = STANDARD_HOLD_DAYS * 86400; // buyer can claim until 2 days after delivery (5 for a new seller's sales, see new-seller.js); also when auto-confirm happens
const ACTIVE_CLAIM = "('open','return_offered','return_accepted','disputed','escalated')";
const CLOSE_LIMIT = 25;
const STUCK_UNSHIPPED_DAYS = 10; // paid, unshipped this long (the seller is not away): the cron cancels at about this point, so a lingering order needs eyes
const STUCK_UNDELIVERED_DAYS = 30; // shipped this long ago and still not delivered

const orderFee = (itemPrice) => Math.round(itemPrice * 0.05) + 70;
const moneyText = (cents) => `$${(Number(cents) / 100).toFixed(2)}`;
const isUniqueError = (e) => /UNIQUE/i.test(String(e && e.message ? e.message : e));

const allocateUsername = async (env, { name, email, id }) => {
  const base = suggestUsernameBase(name, email);
  const taken = async (u) => {
    if (isReservedUsername(u)) return true;
    const row = await env.DB.prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?)").bind(u).first();
    return !!(row && row.id !== id);
  };
  if (!(await taken(base))) return base;
  for (let i = 2; i <= 9; i++) {
    const u = `${base.slice(0, 20)}-${i}`;
    if (!(await taken(u))) return u;
  }
  const suffix = String(id || "").replace(/-/g, "").slice(0, 8) || crypto.randomUUID().slice(0, 8);
  return `${base.slice(0, 16)}-${suffix}`;
};

const ensureUsername = async (env, user) => {
  if (!user) return user;
  if (user.username) return user;
  const username = await allocateUsername(env, { name: user.name, email: user.email, id: user.id });
  try {
    await env.DB.prepare("UPDATE users SET username = ? WHERE id = ? AND (username IS NULL OR username = '')").bind(username, user.id).run();
    user.username = username;
  } catch (_e) { /* unique race: leave unset and fall back to /seller/:id */ }
  return user;
};


const NOTIFY_TYPES = [
  "offer_received", "offer_accepted", "offer_declined", "offer_countered", "offer_expired",
  "saved_search_match", "price_drop",
  "item_sold", "order_shipped", "order_delivered", "order_confirmed", "order_picked_up", "late_shipment", "shipping_exception",
  "auction_won", "auction_outbid", "auction_ended", "auction_winning", "auction_ending_soon", "auction_lost", "watched_auction_ended",
  "new_message", "claim_opened", "claim_updated", "claim_resolved",
  "review_received", "new_follower", "checkout_needed",
  "return_requested", "return_accepted", "return_declined", "return_shipped", "return_received", "return_refunded", "return_escalated",
  "order_cancelled", "order_cancel_requested", "order_cancel_declined",
  "followed_seller_listing", "support_reply", "safety_warning", "seller_back", "review_reply",
  "question_asked", "question_answered",
];

const notifyEnabled = async (env, userId, type) => {
  if (isLockedType(type)) return true;
  const prefs = await loadNotifyPrefs(env, userId);
  return channelEnabled(prefs, type, "in_app");
};

/** Insert an in-app notification. Idempotent on (user_id, event_key). Never throws to the caller. */
// Feature 48: the seller's order list moved from Purchases > Orders to Selling > Sales, so seller-side notices open it directly.
const SELLER_ORDER_TYPES = new Set(["item_sold", "late_shipment", "order_cancel_requested"]);
const notify = async (env, now, rec) => {
  try {
    const userId = rec && rec.userId;
    const type = rec && rec.type;
    if (!userId || !type) return false;
    if (SELLER_ORDER_TYPES.has(type) && rec.link === "/account/orders") rec = { ...rec, link: "/account/sales" };
    if (rec.actorId && rec.actorId === userId) return false;
    if (!(await notifyEnabled(env, userId, type))) return false;
    const eventKey = rec.eventKey || `${type}:${rec.entityId || rec.entityType || "x"}`;
    const id = rec.id || crypto.randomUUID();
    const r = await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link, entity_type, entity_id, event_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id, userId, type,
      String(rec.title || "Lot-ly").slice(0, 160),
      rec.body != null ? String(rec.body).slice(0, 500) : "",
      rec.link ? String(rec.link).slice(0, 300) : "",
      rec.entityType || null,
      rec.entityId || null,
      String(eventKey).slice(0, 200),
      now
    ).run();
    const inserted = !!(r && r.meta && r.meta.changes);
    if (inserted && !rec.noEmail) {
      try { queueNotificationEmail(env, now, { ...rec, id, eventKey }); } catch (_e) { /* email must never break notify */ }
    }
    if (inserted && !rec.noPush && PUSH_TYPES.has(type)) {
      try { track(sendPushForNotification(env, now, { ...rec, id, eventKey })); } catch (_e) { /* push must never break notify */ }
    }
    return inserted;
  } catch (_e) {
    return false;
  }
};


const showDemo = (env) => {
  const v = String(env.SHOW_DEMO ?? "true").toLowerCase();
  return v !== "0" && v !== "false" && v !== "off" && v !== "no";
};

const lotShipping = (lot, override = null) => {
  // Live label rate (labels through EasyPost): replaces the placeholder estimate of a "calculated" listing at checkout.
  if (override && Number.isFinite(override.cents) && override.cents >= 0) return { type: "flat", cents: Math.round(override.cents), label: "Shipping " + moneyText(Math.round(override.cents)) };
  const typed = String((lot && lot.shipping_type) || "").toLowerCase();
  const centsCol = Math.max(0, parseInt(lot && lot.shipping_cents, 10) || 0);
  const text = String((lot && lot.shipping) || "").trim();
  const lower = text.toLowerCase();
  if (typed === "pickup" || (!typed && /\bpick\s*up\b|\bcollect in person\b/.test(lower))) {
    const city = String((lot && lot.pickup_city) || "").trim();
    return { type: "pickup", cents: 0, label: text || (city ? "Local pickup in " + city : "Local pickup"), city };
  }
  if (typed === "free" || (!typed && /\bfree\b|\bincluded\b|\bprepaid\b/.test(lower))) {
    return { type: "free", cents: 0, label: text || "Free shipping" };
  }
  const cents = typed === "flat" || centsCol > 0 ? centsCol : 0;
  return { type: "flat", cents, label: text || (cents ? "Flat-rate shipping " + moneyText(cents) : "Shipping") };
};

const DEMO_SALE_MSG = "This is a demo listing and isn\u2019t for sale.";

const isDemoSeller = async (env, sellerId) => {
  if (!sellerId) return false;
  const u = await env.DB.prepare("SELECT is_demo FROM users WHERE id = ?").bind(sellerId).first();
  return !!(u && u.is_demo);
};

const isDemoUser = async (env, userId) => {
  if (!userId) return false;
  const u = await env.DB.prepare("SELECT is_demo FROM users WHERE id = ?").bind(userId).first();
  return !!(u && u.is_demo);
};

const blockedPair = async (env, a, b) => {
  if (!a || !b || a === b) return false;
  const row = await env.DB.prepare(
    "SELECT 1 AS ok FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)"
  ).bind(a, b, b, a).first();
  return !!(row && row.ok);
};

const BLOCK_MSG = "You can\u2019t do that because one of you has blocked the other.";


// Feature 44: US addresses need a real state and a ZIP (shared/address.js); `label` is an optional nickname.
const parseAddress = (raw) => validateAddress(raw);

const loadAddress = async (env, userId, body) => {
  if (body && body.address_id) {
    const row = await env.DB.prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?").bind(body.address_id, userId).first();
    if (!row) return { error: "Saved address not found" };
    return { address: { name: row.name, line1: row.line1, line2: row.line2 || "", city: row.city, state: row.state, zip: row.zip, country: row.country || "US" }, saved_id: row.id };
  }
  return parseAddress(body && (body.address || body));
};

const saveAddressForUser = async (env, userId, address, now, makeDefault) => {
  // The same address saved twice is one address: reuse it (and honour a request to make it the default).
  const dupe = await env.DB.prepare(
    "SELECT id FROM addresses WHERE user_id = ? AND LOWER(name) = LOWER(?) AND LOWER(line1) = LOWER(?) AND LOWER(COALESCE(line2, '')) = LOWER(?) AND LOWER(city) = LOWER(?) AND UPPER(state) = UPPER(?) AND zip = ? AND country = ?"
  ).bind(userId, address.name, address.line1, address.line2 || "", address.city, address.state, address.zip, address.country || "US").first();
  if (dupe) {
    if (makeDefault) {
      await env.DB.batch([
        env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").bind(userId),
        env.DB.prepare("UPDATE addresses SET is_default = 1, updated_at = ? WHERE id = ?").bind(now, dupe.id),
      ]);
    }
    return dupe.id;
  }
  const id = crypto.randomUUID();
  const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?").bind(userId).first();
  if (others && Number(others.n) >= MAX_SAVED_ADDRESSES) return null; // full: checkout still works, it just isn't saved
  const isDefault = makeDefault || !others || !others.n ? 1 : 0;
  const stmts = [];
  if (isDefault) stmts.push(env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").bind(userId));
  stmts.push(env.DB.prepare(
    "INSERT INTO addresses (id, user_id, name, line1, line2, city, state, zip, country, is_default, created_at, updated_at, label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, userId, address.name, address.line1, address.line2 || "", address.city, address.state, address.zip, address.country || "US", isDefault, now, now, address.label || null));
  await env.DB.batch(stmts);
  return id;
};

// Feature 44: apply a shipping preset to a set of the seller's listings. Returns { updated: [ids], errors: [{ id, error }] }.
const applyPresetToLots = async (env, presetIn, lots, sellerId) => {
  const updated = [], errors = [];
  const preset = await presetWithDefaultZip(env, presetIn, sellerId); // a preset with no ZIP ships from the profile default
  for (const lot of lots) {
    const hasBids = lot.listing_type !== "fixed" && ["active", "scheduled", "draft"].includes(lot.status) ? (await lotHasBids(env, lot.id)) > 0 : false;
    const why = presetBlockReason(lot, hasBids);
    if (why) { errors.push({ id: lot.id, error: why }); continue; }
    if (await applyPresetToLot(env, preset, lot.id, sellerId)) updated.push(lot.id);
    else errors.push({ id: lot.id, error: "Listing could not be updated" });
  }
  return { updated, errors };
};

const loadOwnPreset = (env, userId, id) => env.DB.prepare("SELECT * FROM shipping_presets WHERE id = ? AND user_id = ?").bind(String(id || ""), userId).first();

const createOrder = async (env, now, { lot, buyerId, amount, source, id, status, address, card, shipOverride = null }) => {
  const orderId = id || crypto.randomUUID();
  const fee = orderFee(amount);
  const ship = lotShipping(lot, shipOverride);
  const st = status || (address ? "pending" : "awaiting_checkout");
  const total = amount + fee + ship.cents;
  const a = address || {};
  const checked = address ? now : null;
  // orders + order_items in one atomic batch (UNIQUE(order_items.lot_id) makes a double sale impossible)
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, shipping_type, total, source, status, created_at, updated_at,
        ship_name, ship_line1, ship_line2, ship_city, ship_state, ship_zip, ship_country, checkout_completed_at, subtotal, discount, discount_percent, item_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1)`
    ).bind(
      orderId, lot.id, buyerId, lot.seller_id, amount, fee, ship.cents, ship.type, total, source, st, now, now,
      a.name || null, a.line1 || null, a.line2 || null, a.city || null, a.state || null, a.zip || null, a.country || null, checked, amount
    ),
    env.DB.prepare(
      "INSERT INTO order_items (id, order_id, lot_id, price, position, title, image_keys, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)"
    ).bind(crypto.randomUUID(), orderId, lot.id, amount, lot.title || null, lot.image_keys || null, now),
    ...(card ? [cardOrderSql(env, orderId, now)] : []),
  ]);
  forgetInsights(lot.seller_id);
  await completeReservation(env, now, lot.id, buyerId);
  try { await logEvent(env, { name: EVENT_CHECKOUT, lotId: lot.id, at: now }); } catch (_e) { /* analytics is best-effort */ }
  return { id: orderId, amount, fee, shipping: ship.cents, shipping_type: ship.type, total, status: st, checkout_completed_at: checked };
};

/**
 * Feature 41: an order out of a stocked listing (quantity and/or variations). The guarded decrement, the order and its
 * line are one batch (see stock.js), so it returns null instead of overselling when the stock just ran out.
 */
const createStockOrder = async (env, now, { lot, variant = null, qty = 1, unit, amount, buyerId, source, status, address, card, shipOverride = null }) => {
  const amt = amount != null ? amount : unit * qty;
  const fee = orderFee(amt);
  const ship = lotShipping(lot, shipOverride);
  const st = status || (address ? "pending" : "awaiting_checkout");
  const r = await sellFromStock(env, now, {
    lot, variant, qty, unit, buyerId,
    order: { amount: amt, fee, shipping: ship.cents, shippingType: ship.type, source, status: st, address },
    extra: card ? [(oid) => cardOrderSql(env, oid, now)] : [],
  });
  if (!r.ok) return null;
  forgetInsights(lot.seller_id);
  await completeReservation(env, now, lot.id, buyerId);
  try { await logEvent(env, { name: EVENT_CHECKOUT, lotId: lot.id, at: now }); } catch (_e) { /* analytics is best-effort */ }
  const label = variant ? variantLabel(lot.variant_dims, variant) : null;
  return {
    id: r.orderId, amount: amt, fee, shipping: ship.cents, shipping_type: ship.type, total: r.total, status: st,
    checkout_completed_at: address ? now : null, variant_id: variant ? variant.id : null, variant_label: label, quantity: qty, unit_price: unit,
  };
};

/** "Tee (Size: M × 2)" style text for notifications and threads; plain title for classic listings. */
const itemWithLine = (title, label, qty) => {
  const line = lineLabel(label, qty);
  return line ? `${title || "a listing"} (${line})` : (title || "a listing");
};

/** After a stocked sale: pending offers go only when the listing is sold out (each later accept is stock-checked anyway). */
const afterStockSale = async (env, now, lot) => {
  const left = await env.DB.prepare("SELECT status, quantity FROM lots WHERE id = ?").bind(lot.id).first();
  if (left && left.status === "sold") await declineOtherPendingOffers(env, now, lot.id, null, lot.title);
  return left;
};

/** After a bundle sale: classic items take their pending offers down; stocked items only when sold out. */
const afterBundleSale = async (env, now, lots, exceptOfferId) => {
  for (const l of lots) {
    if (isStocked(l)) await afterStockSale(env, now, l);
    else await declineOtherPendingOffers(env, now, l.id, exceptOfferId, l.title);
  }
};

/** Feature 30: marks an order as a card order (held until paid). Only used when Stripe is enabled. */
const cardOrderSql = (env, orderId, now) =>
  env.DB.prepare("UPDATE orders SET payment_method = 'stripe', payment_status = 'unpaid', payment_expires_at = ? WHERE id = ?").bind(now + ORDER_PAY_HOLD_SEC, orderId);

const checkoutQuote = (lot, amount, shipOverride = null) => {
  const item = Number(amount);
  const fee = orderFee(item);
  const ship = lotShipping(lot, shipOverride);
  return {
    item_price: item,
    fee,
    shipping: ship.cents,
    shipping_type: ship.type,
    shipping_label: ship.label,
    total: item + fee + ship.cents,
  };
};


const walletInsert = (env, { userId, type, amount, orderId, lotId, description, now, id, ifPayout }) => {
  const tid = id || crypto.randomUUID();
  if (ifPayout) {
    return env.DB.prepare(
      `INSERT INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT payout_status FROM orders WHERE id = ?) = ?`
    ).bind(tid, userId, type, amount, orderId || null, lotId || null, description || null, now, orderId, ifPayout);
  }
  return env.DB.prepare(
    `INSERT INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(tid, userId, type, amount, orderId || null, lotId || null, description || null, now);
};

const pendingBalanceSql = `SELECT COALESCE(SUM(COALESCE(amount,0)+COALESCE(shipping,0)),0) AS n
     FROM orders WHERE seller_id = ? AND payout_status = 'pending' AND status IN ('pending','shipped','delivered','picked_up')`;

const releaseToSeller = async (env, now, order, extraSets, extraBinds, guardSql) => {
  // Feature 30: card-paid orders pay the seller's Connect account instead of the ledger balance.
  const pm = order.payment_method !== undefined ? order.payment_method : ((await env.DB.prepare("SELECT payment_method FROM orders WHERE id = ?").bind(order.id).first()) || {}).payment_method;
  if (pm === "stripe") return releaseStripeOrder(env, now, order, extraSets, extraBinds, guardSql, payDeps);
  const credit = (order.amount || 0) + (order.shipping || 0);
  const batch = await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET status = 'confirmed', confirmed_at = ?, updated_at = ?, payout_status = 'due'${extraSets} WHERE id = ? AND status IN ('delivered', 'shipped', 'picked_up') AND payout_status = 'pending' ${guardSql}`).bind(now, now, ...extraBinds, order.id),
    env.DB.prepare("UPDATE users SET balance = COALESCE(balance, 0) + ? WHERE id = ? AND (SELECT payout_status FROM orders WHERE id = ?) = 'due'").bind(credit, order.seller_id, order.id),
    env.DB.prepare("UPDATE orders SET payout_status = 'paid' WHERE id = ? AND payout_status = 'due'").bind(order.id),
    walletInsert(env, { userId: order.seller_id, type: "sale_credit", amount: credit, orderId: order.id, lotId: order.lot_id, description: "Sale credit", now, ifPayout: "paid" }),
  ]);
  return batch[0].meta.changes > 0;
};

const refundBuyer = async (env, now, order) => {
  const fresh = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(order.id).first();
  if (!fresh || fresh.status === "refunded" || fresh.payout_status === "refunded") return false;
  const total = Number(fresh.total != null ? fresh.total : (fresh.amount || 0) + (fresh.fee || 0) + (fresh.shipping || 0));
  const sellerPayout = (Number(fresh.amount) || 0) + (Number(fresh.shipping) || 0);
  if (fresh.payment_method === "stripe") return refundStripeOrder(env, now, fresh, total, sellerPayout);
  if (fresh.payout_status === "paid") {
    const batch = await env.DB.batch([
      env.DB.prepare("UPDATE orders SET status = 'refunded', refunded_at = ?, updated_at = ?, payout_status = 'refund_reversing' WHERE id = ? AND payout_status = 'paid' AND status != 'refunded'").bind(now, now, fresh.id),
      env.DB.prepare("UPDATE users SET balance = COALESCE(balance, 0) - ? WHERE id = ? AND (SELECT payout_status FROM orders WHERE id = ?) = 'refund_reversing'").bind(sellerPayout, fresh.seller_id, fresh.id),
      env.DB.prepare("UPDATE users SET balance = COALESCE(balance, 0) + ? WHERE id = ? AND (SELECT payout_status FROM orders WHERE id = ?) = 'refund_reversing'").bind(total, fresh.buyer_id, fresh.id),
      env.DB.prepare("UPDATE orders SET payout_status = 'refunded' WHERE id = ? AND payout_status = 'refund_reversing'").bind(fresh.id),
      walletInsert(env, { userId: fresh.seller_id, type: "reversal", amount: -sellerPayout, orderId: fresh.id, lotId: fresh.lot_id, description: "Payout reversal", now, ifPayout: "refunded" }),
      walletInsert(env, { userId: fresh.buyer_id, type: "refund", amount: total, orderId: fresh.id, lotId: fresh.lot_id, description: "Refund", now, ifPayout: "refunded" }),
    ]);
    return batch[0].meta.changes > 0;
  }
  const batch = await env.DB.batch([
    env.DB.prepare("UPDATE orders SET status = 'refunded', refunded_at = ?, updated_at = ?, payout_status = 'refund_due' WHERE id = ? AND payout_status = 'pending' AND status != 'refunded'").bind(now, now, fresh.id),
    env.DB.prepare("UPDATE users SET balance = COALESCE(balance, 0) + ? WHERE id = ? AND (SELECT payout_status FROM orders WHERE id = ?) = 'refund_due'").bind(total, fresh.buyer_id, fresh.id),
    env.DB.prepare("UPDATE orders SET payout_status = 'refunded' WHERE id = ? AND payout_status = 'refund_due'").bind(fresh.id),
    walletInsert(env, { userId: fresh.buyer_id, type: "refund", amount: total, orderId: fresh.id, lotId: fresh.lot_id, description: "Refund", now, ifPayout: "refunded" }),
  ]);
  return batch[0].meta.changes > 0;
};

const autoConfirmDue = async (env, now) => {
  // 2 days after delivery, or 5 for a new seller's sales (new-seller.js). The buyer can confirm sooner with "Everything's OK".
  const results = await ordersDueForAutoConfirm(env, now, ACTIVE_CLAIM);
  for (const o of results) {
    const ok = await releaseToSeller(env, now, o, "", [], `AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.order_id = orders.id AND c.status IN ${ACTIVE_CLAIM})`);
    if (ok) {
      const title = "Order confirmed automatically";
      const sellerBody = "The buyer didn't report a problem, so this order was confirmed automatically and your payout was released.";
      const buyerBody = "You didn't report a problem in time, so this order was confirmed automatically and the seller was paid.";
      await notify(env, now, { userId: o.seller_id, type: "order_confirmed", title, body: sellerBody, link: "/account/sales", entityType: "order", entityId: o.id, eventKey: `order_confirmed:${o.id}` });
      await notify(env, now, { userId: o.buyer_id, type: "order_confirmed", title, body: buyerBody, link: "/account/orders", entityType: "order", entityId: o.id, eventKey: `order_confirmed:${o.id}`, noEmail: true });
    }
  }
};

const highestBid = async (env, lotId) => {
  return env.DB.prepare(
    "SELECT bidder_id, amount FROM bids WHERE lot_id = ? AND bidder_id != (SELECT seller_id FROM lots WHERE id = ?) ORDER BY amount DESC, created_at ASC LIMIT 1"
  ).bind(lotId, lotId).first();
};

const notifyAuctionWon = async (env, now, lot, bid, order) => {
  const body = `Auction ended: this listing sold for ${moneyText(bid.amount)}. Complete checkout under Purchases to add a shipping address (Buyer Protection fee ${moneyText(order.fee)}, shipping ${moneyText(order.shipping || 0)}, total ${moneyText(order.total)}). The seller can ship after you check out.`;
  try {
    await env.DB.prepare(
      "INSERT INTO messages (id, lot_id, from_user, to_user, body, created_at, kind) VALUES (?, ?, ?, ?, ?, ?, 'system')"
    ).bind(`msg_au_${lot.id}`, lot.id, lot.seller_id, bid.bidder_id, body, now).run();
  } catch (e) {
    if (!isUniqueError(e)) throw e;
  }
};

const closeOneAuction = async (env, now, lot) => {
  const fresh = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first() || lot;
  if (fresh.ends_at && Number(fresh.ends_at) > now) return { id: lot.id, outcome: "extended" };
  lot = fresh;
  const bid = await leadingBidderForClose(env, lot);
  const reserve = Number(lot.reserve_price) || 0;
  if (!bid || (reserve > 0 && bid.amount < reserve)) {
    const reason = !bid ? "no_bids" : "reserve_not_met";
    const closed = await env.DB.prepare(
      "UPDATE lots SET status = 'ended', closed_reason = COALESCE(closed_reason, ?) WHERE id = ? AND status IN ('active', 'ended') AND listing_type != 'fixed' AND ends_at <= ?"
    ).bind(reason, lot.id, now).run();
    if (!closed.meta.changes) return { id: lot.id, outcome: "extended" };
    const endedBody = reason === "no_bids"
      ? `${lot.title || "Your listing"} ended with no bids.`
      : `${lot.title || "Your listing"} ended without meeting the reserve.`;
    await notify(env, now, {
      userId: lot.seller_id, type: "auction_ended", title: "Auction ended",
      body: endedBody, link: "/item/" + encodeURIComponent(lot.id),
      entityType: "lot", entityId: lot.id, eventKey: `auction_ended:${lot.id}`,
    });
    try {
      const { results: losers } = await env.DB.prepare("SELECT bidder_id FROM auction_maxes WHERE lot_id = ?").bind(lot.id).all();
      for (const r of losers || []) {
        await notify(env, now, {
          userId: r.bidder_id, type: "auction_lost", title: "Auction ended",
          body: reason === "reserve_not_met"
            ? `${lot.title || "The listing"} ended without meeting the reserve.`
            : `${lot.title || "The listing"} ended with no winning bid.`,
          link: "/item/" + encodeURIComponent(lot.id),
          entityType: "lot", entityId: lot.id, eventKey: `auction_lost:${lot.id}:${r.bidder_id}`,
        });
      }
    } catch (_e) { /* auction_maxes may not exist during rollout */ }
    try { await maybeAutoRelist(env, now, { ...lot, status: "ended", closed_reason: reason }); } catch (_e) { /* relist is best-effort */ }
    return { id: lot.id, outcome: reason };
  }
  const orderId = `ord_au_${lot.id}`;
  let order;
  try {
    order = await createOrder(env, now, { lot, buyerId: bid.bidder_id, amount: bid.amount, source: "auction", id: orderId });
  } catch (e) {
    if (!isUniqueError(e)) throw e;
    order = await env.DB.prepare("SELECT * FROM orders WHERE lot_id = ? OR id = ?").bind(lot.id, orderId).first();
  }
  const sold = await env.DB.prepare(
    "UPDATE lots SET status = 'sold', closed_reason = 'sold', current_bid = ? WHERE id = ? AND status IN ('active', 'ended') AND ends_at <= ?"
  ).bind(bid.amount, lot.id, now).run();
  if (!sold.meta.changes) return { id: lot.id, outcome: "extended" };
  if (order) {
    await notifyAuctionWon(env, now, lot, bid, order);
    const price = moneyText(bid.amount);
    const title = lot.title || "the listing";
    await notify(env, now, {
      userId: bid.bidder_id, type: "auction_won", title: "You won the auction",
      body: `You won ${title} for ${price}. Complete checkout so the seller can ship.`,
      link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `auction_won:${lot.id}`,
    });
    await notify(env, now, {
      userId: bid.bidder_id, type: "checkout_needed", title: "Complete checkout",
      body: `Add a shipping address for ${title} (${price}).`,
      link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `checkout_needed:${order.id}`,
    });
    await notify(env, now, {
      userId: lot.seller_id, type: "item_sold", title: "Your item sold",
      body: `${title} sold at auction for ${price}. You can ship after the buyer checks out.`,
      link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `item_sold:${order.id}`,
    });
    try {
      const { results: losers } = await env.DB.prepare("SELECT bidder_id FROM auction_maxes WHERE lot_id = ? AND bidder_id != ?").bind(lot.id, bid.bidder_id).all();
      for (const r of losers || []) {
        await notify(env, now, {
          userId: r.bidder_id, type: "auction_lost", title: "Auction ended",
          body: `You didn't win ${title}. It sold for ${price}.`,
          link: "/item/" + encodeURIComponent(lot.id),
          entityType: "lot", entityId: lot.id, eventKey: `auction_lost:${lot.id}:${r.bidder_id}`,
        });
      }
    } catch (_e) { /* auction_maxes may not exist during rollout */ }
  }
  return { id: lot.id, outcome: "sold", order_id: order && order.id };
};

/** Feature 42(c): what a listing triggers when it becomes visible: saved-search matches (follower notices follow in the maintenance pass). */
const alertsForNewListing = async (env, now, lot) => {
  try {
    if (parseDims(lot.variant_dims)) {
      const { results } = await env.DB.prepare("SELECT size FROM lot_variants WHERE lot_id = ? AND quantity > 0 AND size IS NOT NULL").bind(lot.id).all();
      lot.variant_sizes = (results || []).map((r) => r.size);
    }
    await notifySavedSearchMatches(env, now, lot);
  } catch (_e) { /* alerts are best-effort */ }
};

/** Make one scheduled listing live: active, "new" as of now, the auction clock (or 90 days) starts now. Returns false if it was not scheduled any more. */
const goLiveLot = async (env, now, lot, { manual = false } = {}) => {
  const span = Math.max(3600, (Number(lot.ends_at) || 0) - (Number(lot.scheduled_at) || now));
  const ends = now + span;
  const r = await env.DB.prepare("UPDATE lots SET status = 'active', created_at = ?, ends_at = ?, original_ends_at = ? WHERE id = ? AND status = 'scheduled'").bind(now, ends, ends, lot.id).run();
  try { await syncLotEffectivePrice(env, lot.id, now); } catch (_e) { /* price column arrives with migration 0056 */ }
  if (!r.meta || !r.meta.changes) return false;
  const live = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
  if (live) await alertsForNewListing(env, now, live);
  if (!manual) {
    await notify(env, now, {
      userId: lot.seller_id, type: "listing_live",
      title: "Your scheduled listing is live", body: `${lot.title || "Your listing"} just went live.`,
      link: "/item/" + encodeURIComponent(lot.id), entityType: "lot", entityId: lot.id, eventKey: `listing_live:${lot.id}`,
    });
  }
  return true;
};

/** Cron (every minute): activate scheduled listings that are due, then tell followers. One indexed query when nothing is due. */
const activateScheduledListings = async (env, now) => {
  const { results } = await env.DB.prepare("SELECT * FROM lots WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 50").bind(now).all();
  let n = 0;
  for (const lot of results || []) { if (await goLiveLot(env, now, lot)) n += 1; }
  if (n) { try { await notifyFollowersOfNewListings(env, now, notify); } catch (_e) { /* follower notices are best-effort */ } }
  return n;
};

/** Cron (every minute): end lapsed reservations and tell both sides. */
const expireDueReservations = async (env, now) => {
  const gone = await sweepExpired(env, now);
  for (const r of gone) {
    const lot = await env.DB.prepare("SELECT id, title FROM lots WHERE id = ?").bind(r.lot_id).first();
    const title = (lot && lot.title) || "the listing";
    await notify(env, now, {
      userId: r.buyer_id, type: "reservation_ended", title: "Your reservation ended",
      body: `The hold on ${title} has ended. It's open to everyone again, so buy it now if you still want it.`,
      link: "/item/" + encodeURIComponent(r.lot_id), entityType: "reservation", entityId: r.id, eventKey: `reservation_ended:${r.id}`,
    });
    await notify(env, now, {
      userId: r.seller_id, type: "reservation_ended", title: "A reservation ended",
      body: `${title} wasn't bought in time and is available to everyone again.`,
      link: "/item/" + encodeURIComponent(r.lot_id), entityType: "reservation", entityId: r.id + ":seller", eventKey: `reservation_ended:${r.id}:seller`,
    });
    try {
      await postThreadEvent(env, { id: `msg_resv_exp_${r.id}`, lotId: r.lot_id, fromUser: r.seller_id, toUser: r.buyer_id, kind: "system", now, body: "The reservation ended. The listing is available to everyone again." });
    } catch (_e) { /* best-effort */ }
  }
  return gone.length;
};

const closeExpiredAuctions = async (env, now) => {
  const { results } = await env.DB.prepare(
    `SELECT l.* FROM lots l
     WHERE l.listing_type != 'fixed' AND l.ends_at IS NOT NULL AND l.ends_at <= ?1
       AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.lot_id = l.id)
       AND (l.status = 'active' OR (l.status = 'ended' AND l.closed_reason IS NULL))
     LIMIT ${CLOSE_LIMIT}`
  ).bind(now).all();
  const out = [];
  for (const lot of results) out.push(await closeOneAuction(env, now, lot));
  return out;
};

const remindLateShipments = async (env, now) => {
  try {
    const { results } = await env.DB.prepare(`
      SELECT o.id, o.seller_id, o.buyer_id, o.checkout_completed_at, o.created_at,
        l.title, l.handling_days
      FROM orders o JOIN lots l ON l.id = o.lot_id
      WHERE o.status = 'pending' AND COALESCE(o.shipping_type, '') != 'pickup'
        AND o.checkout_completed_at IS NOT NULL AND o.late_ship_reminded_at IS NULL
        AND o.usps_accepted_at IS NULL
        AND o.checkout_completed_at + COALESCE(o.handling_paused_seconds, 0) <= ?1 - (COALESCE(l.handling_days, 3) * 86400)
        AND NOT EXISTS (SELECT 1 FROM users su WHERE su.id = o.seller_id AND su.vacation_mode = 1 AND (su.vacation_until IS NULL OR su.vacation_until > ?1))
      LIMIT 25
    `).bind(now).all();
    for (const o of results || []) {
      const r = await env.DB.prepare("UPDATE orders SET late_ship_reminded_at = ? WHERE id = ? AND late_ship_reminded_at IS NULL AND status = 'pending'").bind(now, o.id).run();
      if (!r.meta.changes) continue;
      const days = o.handling_days || 3;
      await notify(env, now, {
        userId: o.seller_id, actorId: o.buyer_id, type: "late_shipment",
        title: "A shipment is running late",
        body: `${o.title || "An order"} was due to ship within ${days} day${days === 1 ? "" : "s"}. Add tracking so the buyer knows it's on the way.`,
        link: "/account/orders", entityType: "order", entityId: o.id, eventKey: `late_shipment:${o.id}`,
      });
    }
  } catch (_e) { /* returns/handling columns may not exist yet during rollout */ }
};

let lastBadgeAt = 0;
const computeSellerBadges = async (env, now) => {
  if (now && lastBadgeAt && now - lastBadgeAt < 300) return;
  lastBadgeAt = now || Math.floor(Date.now() / 1000);
  await env.DB.prepare(`
    UPDATE users SET
      seller_rating_avg = (SELECT AVG(r.rating) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL),
      seller_rating_count = (SELECT COUNT(*) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL)
  `).run();
  try { await env.DB.prepare(`UPDATE users SET ${SUB_RATING_SET} WHERE id IN (SELECT DISTINCT reviewee_id FROM reviews WHERE rating_item IS NOT NULL OR rating_shipping IS NOT NULL OR rating_comms IS NOT NULL) OR COALESCE(sub_item_n, 0) + COALESCE(sub_ship_n, 0) + COALESCE(sub_comm_n, 0) > 0`).run(); } catch (_e) { /* best-effort */ }
  await env.DB.prepare(`
    UPDATE users SET badge_top_rated = CASE
      WHEN COALESCE(seller_rating_count, 0) >= 10 AND COALESCE(seller_rating_avg, 0) >= 4.8 THEN 1 ELSE 0 END
  `).run();
  const { results } = await env.DB.prepare(`
    SELECT seller_id, COALESCE(shipped_at, picked_up_at) - checkout_completed_at - COALESCE(handling_paused_seconds, 0) AS secs
    FROM orders
    WHERE checkout_completed_at IS NOT NULL
      AND (shipped_at IS NOT NULL OR picked_up_at IS NOT NULL)
      AND COALESCE(shipped_at, picked_up_at) >= checkout_completed_at
  `).all();  // Feature 46: time the seller spent away is not counted against them
  const by = {};
  for (const r of results || []) {
    if (!r.seller_id) continue;
    (by[r.seller_id] ||= []).push(Math.max(0, Number(r.secs) || 0));
  }
  const qualifies = [];
  for (const [id, times] of Object.entries(by)) {
    if (times.length < 5) continue;
    times.sort((a, b) => a - b);
    const mid = Math.floor(times.length / 2);
    const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
    if (median < 2 * 86400) qualifies.push(id);
  }
  await env.DB.prepare("UPDATE users SET badge_fast_shipper = 0").run();
  if (qualifies.length) {
    const ph = qualifies.map(() => "?").join(",");
    await env.DB.prepare(`UPDATE users SET badge_fast_shipper = 1 WHERE id IN (${ph})`).bind(...qualifies).run();
  }
};


const attachShipment = async (env, orders) => {
  let list = orders || [];
  const map = await loadShipmentEvents(env, list.map((o) => o.id));
  list = await attachPickups(env, list);
  const labelsOn = labelsEnabled(env);
  // Feature 67: how long each delivered order is held before it confirms by itself (2 days, or 5 for a new seller's sales).
  const waiting = list.filter((o) => o.status === "delivered" || o.status === "picked_up");
  let sellers = new Map();
  if (waiting.length) { try { sellers = await sellerStatuses(env, waiting.map((o) => o.seller_id)); } catch (_e) { /* falls back to the standard hold */ } }
  return list.map((o) => {
    const st = sellers.get(o.seller_id);
    return { ...o, shipment_events: map[o.id] || [], usps_labels_enabled: labelsOn, ship_labels_enabled: shipLabelsEnabled(env), ...(waiting.includes(o) ? { hold_days: st && st.is_new ? NEW_SELLER_HOLD_DAYS : STANDARD_HOLD_DAYS } : {}) };
  });
};

const runMaintenance = async (env, now, { hourly = true } = {}) => {
  await closeExpiredAuctions(env, now);
  try { await notifyEndingSoon(env, now, notify); } catch (_e) { /* auction alerts are best-effort */ }
  try { await sendSavedSearchDigests(env, now); } catch (_e) { /* digest is best-effort */ }
  try { await notifyFollowersOfNewListings(env, now, notify); } catch (_e) { /* follower notices are best-effort */ }
  await autoConfirmDue(env, now);
  if (stripeConfigured(env)) {
    try { await expireUnpaidOrders(env, now); } catch (_e) { /* retried next run */ }
    try { await retryDueTransfers(env, now, payDeps); } catch (_e) { /* retried next run */ }
    try { await pruneStripeEvents(env, now); } catch (_e) { /* best-effort */ }
  }
  await expireOffers(env, now);
  await remindLateShipments(env, now);
  try { await autoCancelStale(env, now, cancelDeps); } catch (_e) { /* retried next run; columns may not exist yet during rollout */ }
  if (hourly) await pruneEmailData(env, now).catch(() => {});
  if (hourly) { try { await computeSellerBadges(env, now); } catch (_e) { /* badges are best-effort */ } }
  try { await backfillLotImageDims(env, now); } catch (_e) { /* image dims are best-effort */ }
  try { await buyDueLabels(env, now, { deps: { notify } }); } catch (_e) { /* labels retry next run; no-op without EASYPOST_API_KEY */ }
  try {
    await pollUspsShipments(env, now, {
      hooks: {
        onDelivered: async (order) => {
          await notify(env, now, {
            userId: order.buyer_id, type: "order_delivered",
            title: "Order delivered",
            body: "USPS marked this package as out for delivery or delivered. Confirm when it arrives so the seller can be paid.",
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_delivered:${order.id}`,
          });
          await postOrderThreadEvent(env, now, order, "delivered");
        },
        onFlagged: async (order, mapped) => {
          const reason = mapped.flag === "return_to_sender" ? "USPS is returning this package to the sender." : "USPS reported an exception on this shipment.";
          const payload = {
            title: "Shipment needs attention", body: reason,
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `shipping_exception:${order.id}:${mapped.flag}`,
          };
          await notify(env, now, { userId: order.buyer_id, type: "shipping_exception", ...payload });
          await notify(env, now, { userId: order.seller_id, type: "shipping_exception", ...payload });
        },
      },
    });
  } catch (_e) { /* USPS polling is best-effort and no-ops when disabled */ }
};

const OFFER_TTL = 48 * 3600;
const OFFER_MAX_ROUNDS = 3;
const PRICE_DROP_WINDOW = 7 * 86400;
const SAVED_SEARCH_LIMIT = 30;

const parseMinOffer = (body) => {
  if (!body || typeof body !== "object") return null;
  if (body.min_offer_cents != null && body.min_offer_cents !== "") {
    const n = parseInt(body.min_offer_cents, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  if (body.min_offer != null && body.min_offer !== "") {
    const n = Math.round(parseFloat(body.min_offer) * 100);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
};

/** Reads an amount from `body[centsKey]` (cents) or `body[dollarKey]` (dollars). undefined = not sent, null = cleared. */
const bodyCents = (body, centsKey, dollarKey) => {
  if (!body || typeof body !== "object") return undefined;
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  if (has(centsKey)) return body[centsKey] == null || body[centsKey] === "" ? null : Math.round(Number(body[centsKey]));
  if (dollarKey && has(dollarKey)) return body[dollarKey] == null || body[dollarKey] === "" ? null : Math.round(parseFloat(body[dollarKey]) * 100);
  return undefined;
};

/** Feature 39: validates the Buy It Now price (auctions) or the private offer thresholds (fixed price) for a lot. */
const resolveLotRules = (body, { listingType, price, reserve, current }) => {
  const cur = current || {};
  if (listingType === "fixed") {
    const a = bodyCents(body, "auto_accept_cents", "auto_accept");
    const d = bodyCents(body, "auto_decline_cents", "auto_decline");
    const touched = a !== undefined || d !== undefined;
    const accept = a !== undefined ? a : (cur.auto_accept_cents || null);
    const decline = d !== undefined ? d : (cur.auto_decline_cents || null);
    if (!touched && !(accept || decline)) return { touched: false };
    const r = parseOfferRules(accept, decline, price);
    if (r.error) return { error: r.error };
    return { touched, kind: "fixed", accept: r.accept, decline: r.decline };
  }
  const b = bodyCents(body, "buy_now_cents", "buy_now");
  const touched = b !== undefined;
  const raw = b !== undefined ? b : (cur.buy_now_cents || null);
  if (!touched && !raw) return { touched: false };
  const r = parseBuyNow(raw, { startingBid: price, reserve });
  if (r.error) return { error: r.error };
  return { touched, kind: "auction", buyNow: r.value };
};

const escapeLikeSafe = (s) => String(s || "").replace(/[\\%_]/g, (ch) => "\\" + ch);

const lotMatchesSavedFilters = (lot, filters) => lotMatchesFilters(lot, filters);

/** Feature 48: how many saved searches one new listing is checked against. Searches with a different category are never read. */
const SAVED_SEARCH_SCAN = 400;

const notifySavedSearchMatches = async (env, now, lot) => {
  try {
    if (!lot || !lot.id) return;
    if (lot.status && lot.status !== "active") return;
    if (!showDemo(env) && (await isDemoSeller(env, lot.seller_id))) return;
    if (await sellerIsAway(env, lot.seller_id, now)) return;
    // Only searches that want alerts and could match this category (a search with no category matches any). One indexed read.
    const { results } = await env.DB.prepare(
      "SELECT id, user_id, name, filters, email_digest FROM saved_searches WHERE alerts = 1 AND category IN ('', ?) AND user_id != ? LIMIT ?"
    ).bind(String(lot.category || ""), lot.seller_id, SAVED_SEARCH_SCAN).all();
    const matched = [];
    for (const s of results || []) {
      let filters = {};
      try { filters = JSON.parse(s.filters || "{}"); } catch { filters = {}; }
      // The cheap in-memory check first; the block lookup (a D1 read) only for searches that really match.
      if (!lotMatchesSavedFilters(lot, filters)) continue;
      matched.push(s);
    }
    const blockedCache = new Map();
    for (const s of matched) {
      if (!blockedCache.has(s.user_id)) blockedCache.set(s.user_id, await blockedPair(env, s.user_id, lot.seller_id));
      if (blockedCache.get(s.user_id)) continue;
      const fresh = await notify(env, now, {
        userId: s.user_id, actorId: lot.seller_id, type: "saved_search_match",
        title: "New listing matches your search",
        body: `${lot.title || "A new listing"} matches “${s.name}”.`,
        link: "/item/" + encodeURIComponent(lot.id),
        entityType: "lot", entityId: lot.id, eventKey: `saved_search_match:${s.id}:${lot.id}`,
      });
      if (s.email_digest) {
        await env.DB.prepare(
          "INSERT OR IGNORE INTO saved_search_hits (search_id, lot_id, user_id, search_name, title, price_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(s.id, lot.id, s.user_id, String(s.name || "").slice(0, 80), String(lot.title || "").slice(0, 120), Number(lot.current_bid) || null, now).run();
      }
      await env.DB.prepare("UPDATE saved_searches SET last_match_at = ?, new_matches = MIN(new_matches + ?, 99) WHERE id = ?").bind(now, fresh ? 1 : 0, s.id).run();
    }
  } catch (_e) { /* don't fail the listing write */ }
};

/** Accepted offers the buyer never bought: after 24 hours the offer expires, the hold ends and both sides get a quiet note. */
const expireAcceptedOffers = async (env, now) => {
  const { results } = await env.DB.prepare(
    `SELECT o.*, l.seller_id, l.title FROM offers o JOIN lots l ON l.id = o.lot_id
     WHERE o.status = 'accepted' AND o.two_step = 1 AND o.bought_at IS NULL AND o.expires_at IS NOT NULL AND o.expires_at <= ? LIMIT 50`
  ).bind(now).all();
  for (const o of results || []) {
    const r = await env.DB.prepare("UPDATE offers SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'accepted' AND two_step = 1 AND bought_at IS NULL AND expires_at <= ?").bind(now, o.id, now).run();
    if (!(r && r.meta && r.meta.changes)) continue;
    await env.DB.prepare("UPDATE reservations SET status = 'expired', ended_at = ? WHERE offer_id = ? AND status = 'active'").bind(now, o.id).run();
    const title = o.title || "a listing";
    await notify(env, now, {
      userId: o.buyer_id, type: "offer_expired", title: "Offer expired",
      body: `The accepted ${moneyText(o.amount)} offer on ${title} wasn't bought within 24 hours, so it has ended and the item is open to everyone again.`,
      link: "/account/offers", entityType: "offer", entityId: o.id, eventKey: `offer_expired:${o.id}`,
    });
    await notify(env, now, {
      userId: o.seller_id, type: "offer_expired", title: "Offer expired",
      body: `The buyer didn't buy ${title} at ${moneyText(o.amount)} within 24 hours. It's available to everyone again.`,
      link: "/account/offers", entityType: "offer", entityId: o.id + ":seller", eventKey: `offer_expired:${o.id}:seller`,
    });
    await postOfferThreadMessage(env, now, { action: "expired", offerId: o.id, lotId: o.lot_id, lotTitle: o.title, amount: o.amount, fromUser: o.seller_id, toUser: o.buyer_id });
  }
  return (results || []).length;
};

const expireOffers = async (env, now) => {
  try { await expireAcceptedOffers(env, now); } catch (_e) { /* retried next run; columns arrive with migration 0061 */ }
  const { results } = await env.DB.prepare(
    `SELECT o.*, l.seller_id, l.title FROM offers o JOIN lots l ON l.id = o.lot_id
     WHERE o.status = 'pending' AND o.expires_at IS NOT NULL AND o.expires_at <= ? LIMIT 50`
  ).bind(now).all();
  for (const o of results || []) {
    const r = await env.DB.prepare("UPDATE offers SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
    if (!(r && r.meta && r.meta.changes)) continue;
    const title = o.title || "a listing";
    const body = `The offer of ${moneyText(o.amount)} on ${title} expired after 48 hours.`;
    for (const uid of [o.buyer_id, o.seller_id]) {
      await notify(env, now, {
        userId: uid, type: "offer_expired", title: "Offer expired", body,
        link: "/account/offers", entityType: "offer", entityId: o.id, eventKey: `offer_expired:${o.id}`,
      });
    }
  }
};

const attachOfferItems = async (env, offers) => {
  if (!offers || !offers.length) return offers || [];
  const ids = offers.map((o) => o.id);
  const ph = ids.map(() => "?").join(",");
  let results = [];
  try {
    const q = await env.DB.prepare(
      `SELECT offer_id, lot_id, price, position, title, image_keys, variant_id, variant_label FROM offer_items WHERE offer_id IN (${ph}) ORDER BY position`
    ).bind(...ids).all();
    results = q.results || [];
  } catch (_e) { results = []; }
  const by = {};
  for (const r of results) (by[r.offer_id] ||= []).push({ lot_id: r.lot_id, title: r.title, image_keys: r.image_keys, price: r.price, position: r.position, variant_id: r.variant_id || null, variant_label: r.variant_label || null });
  return offers.map((o) => {
    const items = by[o.id] || [];
    const itemCount = items.length || 1;
    return { ...o, items, item_count: itemCount, is_bundle: itemCount > 1 };
  });
};

/** Feature 41: { lotId: variantId } for a bundle offer's items. */
const offerVariantsOf = (offered) => Object.fromEntries(((offered && offered.items) || []).filter((i) => i.variant_id).map((i) => [i.lot_id, i.variant_id]));

const declineOtherPendingOffers = async (env, now, lotId, exceptId, lotTitle) => {
  const { results } = await env.DB.prepare(
    `SELECT o.*, l.seller_id, l.title FROM offers o JOIN lots l ON l.id = o.lot_id
     WHERE o.status = 'pending' AND o.id != ?
       AND (o.lot_id = ? OR EXISTS (SELECT 1 FROM offer_items oi WHERE oi.offer_id = o.id AND oi.lot_id = ?))`
  ).bind(exceptId || "", lotId, lotId).all();
  for (const o of results || []) {
    const r = await env.DB.prepare("UPDATE offers SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
    if (!(r && r.meta && r.meta.changes)) continue;
    await notify(env, now, {
      userId: o.buyer_id, actorId: o.seller_id, type: "offer_declined",
      title: "Your offer was declined",
      body: `${o.title || lotTitle || "This item"} sold, so your offer of ${moneyText(o.amount)} was automatically declined.`,
      link: "/account/offers", entityType: "offer", entityId: o.id, eventKey: `offer_declined:${o.id}:sold`,
    });
  }
};

/**
 * Accepts a pending offer: sells the lot (or the whole bundle) and creates the awaiting-checkout order.
 * `auto` marks an acceptance made by the seller's auto-accept threshold. Returns { order_id } or { fail: { body, status } }.
 */
const sellOffer = async (env, now, { offer, offered, isBundle, bundleNow, actorId, role, auto, claimed }) => {
          // claimed: the buyer pressed Buy on an offer the seller accepted; the offer row was already claimed (bought_at set).
          const markAccepted = () => claimed ? Promise.resolve({ meta: { changes: 1 } })
            : env.DB.prepare("UPDATE offers SET status = 'accepted', auto_action = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(auto ? "accepted" : null, now, offer.id).run();
          const undoAccepted = () => claimed ? Promise.resolve()
            : env.DB.prepare("UPDATE offers SET status = 'pending', auto_action = NULL, updated_at = ? WHERE id = ? AND status = 'accepted'").bind(now, offer.id).run();
          if (isBundle && bundleNow) {
            const subtotal = bundleNow.quote.subtotal;
            const agreed = offer.amount;
            const discount = Math.max(0, subtotal - agreed);
            const pct = subtotal ? Math.round((discount * 1000) / subtotal) / 10 : 0;
            const fee = orderFee(agreed);
            const quote = {
              ...bundleNow.quote,
              item_price: agreed,
              discount,
              discount_percent: pct,
              fee,
              total: agreed + fee + bundleNow.quote.shipping,
            };
            const accepted = await markAccepted();
            if (!accepted.meta.changes) return { fail: { body: { error: "This offer was already updated" }, status: 409 } };
            const made = await createBundleOrder(env, now, {
              lots: bundleNow.lots, seller: bundleNow.seller, buyerId: offer.buyer_id, quote,
              address: null, status: "awaiting_checkout", source: "offer",
            });
            if (made.conflict) {
              await undoAccepted();
              return { fail: { body: { error: "One or more items just sold or changed. Review the bundle and try again.", conflict: true }, status: 409 } };
            }
            await afterBundleSale(env, now, bundleNow.lots, offer.id);
            const title = (bundleNow.lots[0].title || offer.title || "the listing") + " + " + (bundleNow.lots.length - 1) + " more";
            const otherId = role === "seller" ? offer.buyer_id : offer.seller_id;
            if (!claimed) await notify(env, now, {
              userId: otherId, actorId: actorId, type: "offer_accepted",
              title: auto ? "Bundle offer accepted automatically" : "Bundle offer accepted",
              body: `The ${moneyText(offer.amount)} offer on ${title} was accepted${auto ? " automatically" : ""}. Complete checkout so the seller can ship.`,
              link: "/account/orders", entityType: "order", entityId: made.id, eventKey: `offer_accepted:${offer.id}`,
            });
            await notify(env, now, {
              userId: offer.buyer_id, actorId: offer.seller_id, type: "checkout_needed",
              title: "Complete checkout", body: `Add a shipping address for ${title}.`,
              link: "/account/orders", entityType: "order", entityId: made.id, eventKey: `checkout_needed:${made.id}`,
            });
            await notify(env, now, {
              userId: offer.seller_id, actorId: offer.buyer_id, type: "item_sold",
              title: "Your bundle sold", body: `${title} sold by ${auto ? "an auto-accepted" : "an accepted"} offer for ${moneyText(offer.amount)}. You can ship after the buyer checks out.`,
              link: "/account/orders", entityType: "order", entityId: made.id, eventKey: `item_sold:${made.id}`,
            });
            await postOfferThreadMessage(env, now, {
              action: claimed ? "bought" : "accepted_now", offerId: offer.id, lotId: offer.lot_id, lotTitle: offer.title, amount: offer.amount,
              fromUser: actorId, toUser: otherId, itemCount: bundleNow.lots.length,
            });
            await postOrderThreadEvent(env, now, { id: made.id, lot_id: offer.lot_id, buyer_id: offer.buyer_id, seller_id: offer.seller_id, status: "awaiting_checkout", item_count: bundleNow.lots.length }, "placed");
            for (const l of bundleNow.lots) await completeReservation(env, now, l.id, offer.buyer_id);
            return { order_id: made.id };
          }
          if (offer.lot_status !== "active") return { fail: { body: { error: "Lot is no longer available" }, status: 409 } };
          let lot = null;
          let order = null;
          const stockLot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(offer.lot_id).first();
          if (stockLot && isStocked(stockLot)) {
            // Feature 41: an offer buys one unit (of the offer's variant). The listing price is never touched.
            const pick = await pickStock(env, stockLot, offer.variant_id, 1, { single: true, buyerId: offer.buyer_id, now });
            if (pick.error) return { fail: { body: { error: pick.code === "out_of_stock" ? "That option has sold out" : pick.error, code: pick.code }, status: 409 } };
            const accepted = await markAccepted();
            if (!accepted.meta.changes) return { fail: { body: { error: "This offer was already updated" }, status: 409 } };
            order = await createStockOrder(env, now, { lot: stockLot, variant: pick.variant, qty: 1, unit: offer.amount, amount: offer.amount, buyerId: offer.buyer_id, source: "offer" });
            if (!order) {
              await undoAccepted();
              return { fail: { body: { error: "That option has sold out", code: "out_of_stock" }, status: 409 } };
            }
            lot = stockLot;
            await afterStockSale(env, now, lot);
          } else {
            if (offer.lot_status !== "active") return { fail: { body: { error: "Lot is no longer available" }, status: 409 } };
            const sold = await env.DB.prepare(`UPDATE lots SET status = 'sold', current_bid = ? WHERE id = ? AND status = 'active' AND ${NOT_RESERVED_BY_OTHERS_SQL}`).bind(offer.amount, offer.lot_id, now, offer.buyer_id).run();
            if (!sold.meta.changes) {
              const held = await env.DB.prepare("SELECT 1 AS x FROM reservations WHERE lot_id = ? AND status = 'active' AND expires_at > ? AND buyer_id != ?").bind(offer.lot_id, now, offer.buyer_id).first();
              if (held) return { fail: { body: { error: "This listing is reserved for another buyer. Release the reservation first, or wait for it to end.", code: "reserved" }, status: 409 } };
              return { fail: { body: { error: "Lot is no longer available" }, status: 409 } };
            }
            const accepted = await markAccepted();
            if (!accepted.meta.changes) {
              await env.DB.prepare("UPDATE lots SET status = 'active', current_bid = ? WHERE id = ? AND status = 'sold'").bind(offer.list_price, offer.lot_id).run();
              return { fail: { body: { error: "This offer was already updated" }, status: 409 } };
            }
            lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(offer.lot_id).first();
            order = await createOrder(env, now, { lot, buyerId: offer.buyer_id, amount: offer.amount, source: "offer" });
            await declineOtherPendingOffers(env, now, offer.lot_id, offer.id, offer.title);
          }
          const title = itemWithLine((lot && lot.title) || offer.title || "the listing", order.variant_label, 1);
          const otherId = role === "seller" ? offer.buyer_id : offer.seller_id;
          if (!claimed) await notify(env, now, {
            userId: otherId, actorId: actorId, type: "offer_accepted",
            title: auto ? "Offer accepted automatically" : "Offer accepted",
            body: `The ${moneyText(offer.amount)} offer on ${title} was accepted${auto ? " automatically" : ""}. Complete checkout so the seller can ship.`,
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `offer_accepted:${offer.id}`,
          });
          await notify(env, now, {
            userId: offer.buyer_id, actorId: offer.seller_id, type: "checkout_needed",
            title: "Complete checkout", body: `Add a shipping address for ${title}.`,
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `checkout_needed:${order.id}`,
          });
          await notify(env, now, {
            userId: offer.seller_id, actorId: offer.buyer_id, type: "item_sold",
            title: "Your item sold", body: `${title} sold by ${auto ? "an auto-accepted" : "an accepted"} offer for ${moneyText(offer.amount)}. You can ship after the buyer checks out.`,
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `item_sold:${order.id}`,
          });
          await postOfferThreadMessage(env, now, {
            action: claimed ? "bought" : "accepted_now", offerId: offer.id, lotId: offer.lot_id, lotTitle: title, amount: offer.amount,
            fromUser: actorId, toUser: otherId,
          });
          await postOrderThreadEvent(env, now, { ...order, lot_id: offer.lot_id, buyer_id: offer.buyer_id, seller_id: offer.seller_id, status: "awaiting_checkout" }, "placed");
          await completeReservation(env, now, offer.lot_id, offer.buyer_id);
          return { order_id: order.id };
};

/** How long the buyer has to press Buy after the seller accepts. */
const OFFER_HOLD_SECONDS = 24 * 3600;

/**
 * Accepting an offer. When the seller accepts (by hand or by their auto-accept threshold) nothing is sold and no order is made:
 * the offer becomes 'accepted' for 24 hours and the item (one unit, for quantity listings) is reserved for that buyer.
 * The buyer then presses Buy (POST /api/offers/buy). When the buyer accepts the seller's counter-offer, that already is the
 * buyer saying yes, so it goes straight to checkout as before.
 * Returns { reserved: true, expires_at } (seller side), { order_id } (buyer side) or { fail: { body, status } }.
 */
const acceptOffer = async (env, now, args) => {
  const { offer, offered, isBundle, actorId, role, auto } = args;
  if (role === "buyer") return sellOffer(env, now, args);
  const expires = now + OFFER_HOLD_SECONDS;
  const items = isBundle ? offered.items : [{ lot_id: offer.lot_id, variant_id: offer.variant_id || null }];
  const made = [];
  const giveBack = async () => { for (const id of made) await releaseReservation(env, now, id).catch(() => {}); };
  for (const it of items) {
    const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(it.lot_id).first();
    if (!lot || lot.status !== "active") { await giveBack(); return { fail: { body: { error: isBundle ? "One or more items just sold or changed. Review the bundle and try again.": "Lot is no longer available", conflict: isBundle }, status: 409 } }; }
    const variant = it.variant_id ? { id: it.variant_id } : null;
    const r = await createReservation(env, now, { lot, buyerId: offer.buyer_id, hours: 24, variant, quantity: 1, offerId: offer.id });
    if (r.ok) { made.push(r.id); continue; }
    if (r.code === "already_reserved_for_buyer") {
      // The seller already holds it for this same buyer: the 24 hours start now, on this offer.
      await env.DB.prepare("UPDATE reservations SET offer_id = ?, expires_at = MAX(expires_at, ?), hours = 24 WHERE lot_id = ? AND buyer_id = ? AND status = 'active'").bind(offer.id, expires, lot.id, offer.buyer_id).run();
      continue;
    }
    await giveBack();
    const held = r.code === "already_reserved" || r.code === "not_enough_stock";
    return { fail: { body: { error: held ? "This item is already reserved for another buyer. You can accept this offer when the hold ends." : r.error, code: held ? "reserved" : r.code }, status: r.status || 409 } };
  }
  const moved = await env.DB.prepare(
    "UPDATE offers SET status = 'accepted', two_step = 1, expires_at = ?, auto_action = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
  ).bind(expires, auto ? "accepted" : null, now, offer.id).run();
  if (!moved.meta.changes) { await giveBack(); return { fail: { body: { error: "This offer was already updated" }, status: 409 } }; }
  const title = isBundle ? ((offered.items[0].title || offer.title || "the listing") + " + " + (offered.items.length - 1) + " more") : (offer.title || "the listing");
  await notify(env, now, {
    userId: offer.buyer_id, actorId, type: "offer_accepted",
    title: auto ? "Offer accepted. Buy it within 24 hours" : "Your offer was accepted",
    body: `The ${moneyText(offer.amount)} offer on ${title} was accepted${auto ? " automatically" : ""}. It's reserved for you for 24 hours. Press Buy to finish.`,
    link: "/account/offers", entityType: "offer", entityId: offer.id, eventKey: `offer_accepted:${offer.id}`,
  });
  await postOfferThreadMessage(env, now, {
    action: auto ? "auto_accepted" : "accepted", offerId: offer.id, lotId: offer.lot_id, lotTitle: offer.title, amount: offer.amount,
    fromUser: actorId, toUser: offer.buyer_id, itemCount: isBundle ? items.length : 1,
  });
  return { reserved: true, expires_at: expires, id: offer.id };
};

/** Feature 39: the seller's auto-accept threshold was met. On any problem the offer simply stays pending for the seller. */
const autoAcceptOffer = async (env, now, offerId) => {
  try {
    const offer = await env.DB.prepare(
      "SELECT o.*, l.seller_id, l.title, l.current_bid AS list_price, l.min_offer_cents, l.status AS lot_status, l.listing_type FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?"
    ).bind(offerId).first();
    if (!offer || offer.status !== "pending") return null;
    const [offered] = await attachOfferItems(env, [offer]);
    const isBundle = !!(offered && offered.is_bundle);
    let bundleNow = null;
    if (isBundle) {
      const q = await bundleQuote(env, now, offer.buyer_id, { lot_ids: offered.items.map((i) => i.lot_id), variants: offerVariantsOf(offered) });
      if (q.error) return null;
      bundleNow = q;
      offer.list_price = q.quote.item_price;
    }
    const done = await acceptOffer(env, now, { offer, offered, isBundle, bundleNow, actorId: offer.seller_id, role: "seller", auto: true });
    return done && (done.order_id || done.reserved) ? done : null;
  } catch (_e) { return null; }
};

const payDeps = { notify, postOrderThreadEvent, declineOtherPendingOffers };
const cancelDeps = { refundBuyer, walletInsert, notify, postOrderThreadEvent, activeClaimSql: ACTIVE_CLAIM, voidLabel: voidOrderLabel };

const offerRoleOf = (offer, userId) => {
  if (!userId) return null;
  if (userId === offer.seller_id) return "seller";
  if (userId === offer.buyer_id) return "buyer";
  return null;
};

const offerCanRespond = (offer, userId, now) => {
  if (!offer || offer.status !== "pending") return false;
  if (offer.expires_at && Number(offer.expires_at) <= now) return false;
  const role = offerRoleOf(offer, userId);
  if (!role) return false;
  const last = offer.from_role || "buyer";
  return role !== last;
};

// Only the buyer can take back a pending offer, and only one they sent (their own offer or their counter).
// An offer the seller accepted (two steps) that the buyer has not bought yet, and whose 24 hours are still running.
const offerHoldLive = (o, now) => !!(o && o.status === "accepted" && Number(o.two_step) === 1 && !o.order_id && !o.bought_at && o.expires_at && Number(o.expires_at) > now);

const offerCanWithdraw = (o, userId, now) => {
  if (o && userId && userId === o.buyer_id && offerHoldLive(o, now)) return true;
  if (!o || !userId || o.status !== "pending") return false;
  if (o.expires_at && Number(o.expires_at) <= now) return false;
  return userId === o.buyer_id && (o.from_role || "buyer") === "buyer";
};

const shapeOffer = (o, userId, now) => {
  const can = offerCanRespond(o, userId, now);
  const round = Number(o.round) || 1;
  return {
    ...o,
    from_role: o.from_role || "buyer",
    chain_id: o.chain_id || o.id,
    round,
    can_accept: can,
    can_decline: can,
    can_counter: can && round < OFFER_MAX_ROUNDS,
    can_withdraw: offerCanWithdraw(o, userId, now),
    can_buy: !!(userId && userId === o.buyer_id && offerHoldLive(o, now)),
    awaiting_buy: offerHoldLive(o, now),
    buy_by: offerHoldLive(o, now) ? Number(o.expires_at) : null,
    expired: o.status === "expired" || !!(o.status === "pending" && o.expires_at && Number(o.expires_at) <= now),
  };
};

const notifyPriceDropFavoriters = async (env, now, lot, oldPrice, newPrice) => {
  try {
    if (!dropAlertsApply(lot) || !isMeaningfulDrop(oldPrice, newPrice)) return;
    const fav = await env.DB.prepare("SELECT user_id FROM favorites WHERE lot_id = ? LIMIT 500").bind(lot.id).all();
    const cart = await env.DB.prepare("SELECT DISTINCT user_id FROM cart_items WHERE lot_id = ? LIMIT 500").bind(lot.id).all();
    const inCart = new Set((cart.results || []).map((r) => r.user_id).filter(Boolean));
    const users = [...new Set([
      ...(fav.results || []).map((r) => r.user_id),
      ...inCart,
    ].filter((id) => id && id !== lot.seller_id))];
    if (!users.length) return;
    const recent = await env.DB.prepare(
      `SELECT user_id, COUNT(*) AS n FROM notifications
       WHERE type = 'price_drop' AND created_at > ? AND user_id IN (${users.map(() => "?").join(",")})
       GROUP BY user_id`
    ).bind(now - DROP_NOTE_WINDOW, ...users).all();
    const counts = Object.fromEntries((recent.results || []).map((r) => [r.user_id, r.n]));
    const eventKey = priceDropEventKey(lot.id, newPrice);
    const favorited = new Set((fav.results || []).map((r) => r.user_id).filter(Boolean));
    for (const userId of users) {
      if (!underDropCap(counts[userId])) continue;
      // Favoriters keep the existing item-page notice. Cart-only shoppers get a cart notice. One event key, so both is one notice.
      const note = favorited.has(userId) ? priceDropNote(lot, oldPrice, newPrice) : cartPriceDropNote(lot, oldPrice, newPrice);
      await notify(env, now, {
        userId, actorId: lot.seller_id, type: "price_drop",
        title: note.title, body: note.body, link: note.link,
        entityType: "lot", entityId: lot.id, eventKey,
      });
    }
  } catch (_e) { /* ignore */ }
};



// ---- Feature 12: vacation mode, photos, bundles ----
const MAX_PHOTOS = 10;
const BUNDLE_MAX_ITEMS = 20;

const isAwayRow = (u, now) => !!(u && Number(u.vacation_mode) === 1 && (!u.vacation_until || Number(u.vacation_until) > now));

const sellerIsAway = async (env, sellerId, now) => {
  if (!sellerId) return false;
  const u = await env.DB.prepare("SELECT vacation_mode, vacation_until FROM users WHERE id = ?").bind(sellerId).first();
  return isAwayRow(u, now);
};

const fmtAwayDate = (ts) => new Date(Number(ts) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const awayBlockMessage = (until) => `This seller is away${until ? " until " + fmtAwayDate(until) : ""}. Purchases, bids, and offers are paused until they're back.`;

/** Returns an error message if the seller is on vacation, otherwise null. */
const awayError = async (env, sellerId, now) => {
  if (!sellerId) return null;
  const u = await env.DB.prepare("SELECT vacation_mode, vacation_until FROM users WHERE id = ?").bind(sellerId).first();
  return isAwayRow(u, now) ? awayBlockMessage(u.vacation_until) : null;
};

// Feature 46: the seller's own template, once per conversation per stint (away.js). Best effort; never blocks the message.
const maybeAutoReply = async (env, now, args) => { await autoReplyOnce(env, now, args); };

/** Normalise a comma-separated photo list: trim, drop blanks and duplicates, cap at MAX_PHOTOS. */

const lotHasBids = async (env, lotId) => {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM bids WHERE lot_id = ?").bind(lotId).first();
  return Number(r && r.n) || 0;
};

const lotActiveOrder = async (env, lotId) => {
  return env.DB.prepare(
    `SELECT o.id, o.status FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE oi.lot_id = ? AND o.status != 'refunded' LIMIT 1`
  ).bind(lotId).first();
};

const listingGuards = async (env, lotId) => {
  const bid_count = await lotHasBids(env, lotId);
  const order = await lotActiveOrder(env, lotId);
  return { bid_count, has_bids: bid_count > 0, has_active_order: !!order, order_status: order ? order.status : null };
};

const pruneRecent = async (env, table, userCol, tsCol, userId, keep) => {
  const { results } = await env.DB.prepare(
    `SELECT rowid FROM ${table} WHERE ${userCol} = ? ORDER BY ${tsCol} DESC LIMIT 100`
  ).bind(userId).all();
  const drop = (results || []).slice(keep).map((r) => r.rowid);
  if (!drop.length) return;
  await env.DB.prepare(`DELETE FROM ${table} WHERE rowid IN (${drop.map(() => "?").join(",")})`).bind(...drop).run();
};

const recordRecentView = async (env, userId, lotId, now) => {
  if (!userId || !lotId) return;
  const lot = await env.DB.prepare("SELECT seller_id, status FROM lots WHERE id = ?").bind(lotId).first();
  if (!lot || lot.seller_id === userId || lot.status === "draft" || lot.status === "deleted") return;
  await env.DB.prepare(
    `INSERT INTO recent_views (user_id, lot_id, viewed_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, lot_id) DO UPDATE SET viewed_at = excluded.viewed_at`
  ).bind(userId, lotId, now).run();
  await pruneRecent(env, "recent_views", "user_id", "viewed_at", userId, 40);
};

const recordRecentSearch = async (env, userId, query, now) => {
  const q = String(query || "").trim().slice(0, 80);
  if (!userId || q.length < 2) return;
  await env.DB.prepare(
    `INSERT INTO recent_searches (user_id, query, searched_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, query) DO UPDATE SET searched_at = excluded.searched_at`
  ).bind(userId, q, now).run();
  await pruneRecent(env, "recent_searches", "user_id", "searched_at", userId, 12);
};

const relatedLots = async (env, lot, viewer) => {
  const demoSql = (showDemo(env) ? "" : "AND COALESCE(u.is_demo, 0) = 0") + qaHideSql(env, "u", viewer);
  const blockSql = viewer
    ? "AND l.seller_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?) AND l.seller_id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)"
    : "";
  const price = Number(lot.current_bid || lot.starting_bid || 0);
  const lo = Math.max(0, Math.round(price * 0.75));
  const hi = Math.max(lo, Math.round(price * 1.25) || lo);
  const brand = String(lot.brand || "").trim();
  const cat = String(lot.category || "").trim();
  const similarBinds = [lot.id, cat, brand.toLowerCase(), lo, hi];
  if (viewer) similarBinds.push(viewer, viewer);
  similarBinds.push(cat, brand.toLowerCase(), lo, hi, price);
  const { results: similar } = await env.DB.prepare(
    `SELECT ${LOT_LIST_SELECT}
     FROM lots l LEFT JOIN users u ON u.id = l.seller_id
     WHERE l.id != ? AND l.status = 'active'
       AND (l.category = ? OR (TRIM(COALESCE(l.brand,'')) != '' AND LOWER(l.brand) = ?) OR (l.current_bid BETWEEN ? AND ?))
       ${demoSql} AND NOT ${awaySql("u")} ${blockSql}
     ORDER BY
       (CASE WHEN l.category = ? THEN 2 ELSE 0 END)
       + (CASE WHEN TRIM(COALESCE(l.brand,'')) != '' AND LOWER(l.brand) = ? THEN 2 ELSE 0 END)
       + (CASE WHEN l.current_bid BETWEEN ? AND ? THEN 1 ELSE 0 END) DESC,
       ABS(l.current_bid - ?) ASC,
       l.created_at DESC
     LIMIT 8`
  ).bind(...similarBinds).all();
  const moreBinds = [lot.seller_id, lot.id];
  if (viewer) moreBinds.push(viewer, viewer);
  const { results: more } = await env.DB.prepare(
    `SELECT ${LOT_LIST_SELECT}
     FROM lots l LEFT JOIN users u ON u.id = l.seller_id
     WHERE l.seller_id = ? AND l.id != ? AND l.status = 'active'
       ${demoSql} ${blockSql}
     ORDER BY (l.listing_type = 'fixed') DESC, l.created_at DESC
     LIMIT 8`
  ).bind(...moreBinds).all();
  return { similar: similar || [], more_from_seller: more || [] };
};

const normalizeImageKeys = (raw) => {
  const list = [];
  for (const part of String(raw == null ? "" : raw).split(",")) {
    const k = part.trim();
    if (k && !list.includes(k)) list.push(k);
  }
  if (list.length > MAX_PHOTOS) return { error: `You can add up to ${MAX_PHOTOS} photos per listing` };
  const joined = list.join(",");
  if (joined.length > 4000) return { error: "Photo list is too long" };
  return { keys: joined, count: list.length };
};

const firstImageKey = (raw) => String(raw == null ? "" : raw).split(",").map((s) => s.trim()).filter(Boolean)[0] || "";

let lastDimsAt = 0;
const backfillLotImageDims = async (env, now, limit = 15) => {
  if (now - lastDimsAt < 20) return;
  lastDimsAt = now;
  try {
    const { results } = await env.DB.prepare("SELECT id, image_keys FROM lots WHERE (image_width IS NULL OR image_width = 0) AND image_keys IS NOT NULL AND image_keys != '' LIMIT ?").bind(limit).all();
    for (const lot of results || []) await syncLotImageDims(env, lot.id, lot.image_keys, now);
  } catch (_e) { /* best-effort */ }
};

const parseBundleTiers = (raw) => {
  let arr = raw;
  if (typeof raw === "string") { try { arr = JSON.parse(raw); } catch { return { error: "Invalid bundle discounts" }; } }
  if (arr == null) return { tiers: [] };
  if (!Array.isArray(arr)) return { error: "Bundle discounts must be a list" };
  if (arr.length > 6) return { error: "You can set up to 6 bundle discount tiers" };
  const byMin = new Map();
  for (const t of arr) {
    const min = parseInt(t && t.min, 10);
    const pct = parseInt(t && t.pct, 10);
    if (!Number.isFinite(min) || min < 2 || min > BUNDLE_MAX_ITEMS) return { error: `Each tier needs an item count from 2 to ${BUNDLE_MAX_ITEMS}` };
    if (!Number.isFinite(pct) || pct < 1 || pct > 50) return { error: "Each discount must be between 1% and 50%" };
    byMin.set(min, pct);
  }
  const tiers = [...byMin.entries()].map(([min, pct]) => ({ min, pct })).sort((a, b) => a.min - b.min);
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].pct < tiers[i - 1].pct) return { error: "Bigger bundles should get an equal or larger discount" };
  }
  return { tiers };
};

const bundleTiersOf = (u) => {
  try {
    const r = parseBundleTiers(u && u.bundle_tiers);
    return r.tiers || [];
  } catch { return []; }
};

const bundleDiscountPct = (tiers, n) => {
  let pct = 0;
  for (const t of tiers) if (n >= t.min) pct = t.pct;
  return pct;
};

// Feature 46: the seller's combined-shipping rules (shared/combined-shipping.js) on top of the older single bundle rate.
const bundleShippingFor = (lots, seller, itemPrice = 0) => {
  const custom = seller && seller.bundle_shipping_cents != null ? Math.max(0, parseInt(seller.bundle_shipping_cents, 10) || 0) : null;
  const r = combineShipping(lots.map(lotShipping), rulesOf(seller && seller.combined_ship), { flatCents: custom, itemPrice });
  return { type: r.type, cents: r.cents, label: r.label, source: r.source, saved: r.saved };
};

/** Validate a bundle selection and price it. Returns { error, status } or { quote, lots, seller }. */
const bundleQuote = async (env, now, buyerId, body, opts = {}) => {
  const ids = [];
  for (const x of Array.isArray(body && body.lot_ids) ? body.lot_ids : []) {
    if (typeof x === "string" && x && !ids.includes(x)) ids.push(x);
  }
  if (ids.length < (opts.minItems || 2)) return { error: "Pick at least 2 items for a bundle", status: 400 };
  if (ids.length > BUNDLE_MAX_ITEMS) return { error: `A bundle can have up to ${BUNDLE_MAX_ITEMS} items`, status: 400 };
  const ph = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(`SELECT * FROM lots WHERE id IN (${ph})`).bind(...ids).all();
  const byId = Object.fromEntries((results || []).map((l) => [l.id, l]));
  const lots = ids.map((id) => byId[id]);
  if (lots.some((l) => !l)) return { error: "One of those listings no longer exists", status: 404, unavailable_ids: ids.filter((id) => !byId[id]) };
  const sellerId = lots[0].seller_id;
  if (lots.some((l) => l.seller_id !== sellerId)) return { error: "A bundle can only include items from one seller", status: 400 };
  if (body && body.seller_id && body.seller_id !== sellerId) return { error: "A bundle can only include items from one seller", status: 400 };
  if (sellerId === buyerId) return { error: "You can't buy your own listings", status: 400 };
  const seller = await env.DB.prepare("SELECT id, name, is_demo, bundle_tiers, bundle_shipping_cents, combined_ship, vacation_mode, vacation_until FROM users WHERE id = ?").bind(sellerId).first();
  if (!seller) return { error: "Seller not found", status: 404 };
  if (seller.is_demo) return { error: DEMO_SALE_MSG, status: 409 };
  { const g = await buyerGate(env, now, { actorId: buyerId, otherId: sellerId, action: "buy" }); if (g) return { error: g.error, code: g.code, status: g.status }; }
  if (isAwayRow(seller, now)) return { error: awayBlockMessage(seller.vacation_until), status: 409 };
  const picked = (body && body.variants && typeof body.variants === "object") ? body.variants : {};
  const qtys = (body && body.quantities && typeof body.quantities === "object") ? body.quantities : {};
  for (const l of lots) {
    if (l.listing_type !== "fixed") return { error: `${l.title} is an auction and can't be bundled`, status: 400, lot_id: l.id, unavailable_ids: [l.id] };
    if (l.status !== "active") return { error: `${l.title} is no longer available`, status: 409, lot_id: l.id, unavailable_ids: [l.id] };
    l._unit = Number(l.current_bid) || 0;
    l._qty = 1;
    if (!isStocked(l)) {
      // Feature 42: a listing held for another buyer can't be bundled.
      const held = await reservationBlock(env, l, buyerId, now);
      if (held) return { error: `${l.title} is reserved for another buyer`, code: "reserved", status: 409, lot_id: l.id, unavailable_ids: [l.id] };
    }
    if (isStocked(l)) {
      // Feature 41 / 62: one unit by default; the cart may ask for more, capped at stock and MAX_BUY_QTY.
      const want = qtys[l.id] != null ? qtys[l.id] : 1;
      const pick = await pickStock(env, l, picked[l.id], want, { buyerId, now });
      if (pick.error) {
        const msg = pick.code === "variant_required" ? `Choose an option for ${l.title}` : pick.code === "reserved" ? `${l.title} is reserved for another buyer` : pick.code === "out_of_stock" && pick.stock > 0 ? `Only ${pick.stock} left of ${l.title}` : `${l.title}${pick.label ? ` (${pick.label})` : ""} is sold out`;
        return { error: msg, code: pick.code, status: pick.code === "variant_required" ? 400 : 409, lot_id: l.id, unavailable_ids: pick.code === "variant_required" ? [] : [l.id], stock: pick.stock };
      }
      l._variant = pick.variant;
      l._label = pick.label;
      l._unit = pick.unit;
      l._qty = pick.qty;
      l._stock = pick.stock;
    }
  }
  const sale = await loadActiveSale(env, sellerId, now);
  for (const l of lots) {
    l._list = Number(l.current_bid) || 0;
    l._unit = checkoutUnitPrice(l, sale, now, l._unit);
  }
  const tiers = bundleTiersOf(seller);
  const units = lots.reduce((n, l) => n + (l._qty || 1), 0);
  const subtotal = lots.reduce((n, l) => n + l._unit * (l._qty || 1), 0);
  const pct = bundleDiscountPct(tiers, units);
  const discount = Math.round(subtotal * pct / 100);
  const amount = subtotal - discount;
  const ship = bundleShippingFor(lots, seller, amount);
  const fee = orderFee(amount);
  const quote = {
    item_count: units, subtotal, discount_percent: pct, discount, item_price: amount,
    fee, shipping: ship.cents, shipping_type: ship.type, shipping_label: ship.label, shipping_source: ship.source, shipping_saved: ship.saved || 0,
    total: amount + fee + ship.cents,
    tiers,
    items: lots.map((l) => ({
      id: l.id, title: l.title, image_keys: (l._variant && l._variant.image_key) || l.image_keys,
      price: l._unit * (l._qty || 1), unit_price: l._unit, qty: l._qty || 1,
      max_qty: isStocked(l) ? Math.min(MAX_BUY_QTY, l._stock != null ? l._stock : (l._qty || 1)) : 1,
      brand: l.brand, shipping: lotShipping(l), variant_id: l._variant ? l._variant.id : null, variant_label: l._label || null,
    })),
  };
  return { quote, lots, seller };
};

/** Create one order for all lots atomically. All-or-nothing inside one D1 batch (a transaction). */
const createBundleOrder = async (env, now, { lots, seller, buyerId, quote, address, status, source, card }) => {
  const built = bundleOrderStatements(env, now, { lots, seller, buyerId, quote, address, status, source });
  const stmts = built.stmts;
  if (card) stmts.push(cardOrderSql(env, built.orderId, now));
  const ran = await runOrderBatch(env, stmts);
  if (ran.conflict) return { conflict: true };
  await bundleOrderAfter(env, now, { lots, seller, buyerId });
  return { id: built.orderId };
};

/** Work that follows a successful bundle (or cart) order for one seller. */
const bundleOrderAfter = async (env, now, { lots, seller, buyerId }) => {
  forgetInsights(seller.id);
  for (const l of lots) await completeReservation(env, now, l.id, buyerId);
  try { await logEvent(env, { name: EVENT_CHECKOUT, lotId: lots[0] && lots[0].id, at: now }); } catch (_e) { /* analytics is best-effort */ }
};

// Feature 47: the lines of an order with the package facts the label preview needs.
const loadLabelLines = async (env, orderId) => {
  const { results } = await env.DB.prepare(
    `SELECT COALESCE(l.title, oi.title) AS title, oi.variant_label, COALESCE(oi.quantity, 1) AS quantity,
            l.package_weight_oz AS weight_oz, l.package_length_in AS length_in, l.package_width_in AS width_in, l.package_height_in AS height_in, l.package_preset
     FROM order_items oi LEFT JOIN lots l ON l.id = oi.lot_id WHERE oi.order_id = ? ORDER BY oi.position`
  ).bind(orderId).all();
  return results || [];
};

const attachOrderItems = async (env, orders) => {
  if (!orders.length) return orders;
  const ids = orders.map((o) => o.id);
  const ph = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT oi.order_id, oi.lot_id, oi.price, oi.position, COALESCE(l.title, oi.title) AS title,
            CASE WHEN oi.variant_id IS NOT NULL AND oi.image_keys IS NOT NULL THEN oi.image_keys ELSE COALESCE(l.image_keys, oi.image_keys) END AS image_keys,
            oi.variant_id, oi.variant_label, COALESCE(oi.quantity, 1) AS quantity, oi.unit_price
     FROM order_items oi LEFT JOIN lots l ON l.id = oi.lot_id WHERE oi.order_id IN (${ph}) ORDER BY oi.order_id, oi.position`
  ).bind(...ids).all();
  const by = {};
  for (const r of results || []) {
    (by[r.order_id] ||= []).push({
      lot_id: r.lot_id, title: r.title, image_keys: r.image_keys, price: r.price,
      variant_id: r.variant_id || null, variant_label: r.variant_label || null, quantity: Number(r.quantity) || 1, unit_price: r.unit_price != null ? r.unit_price : r.price,
    });
  }
  return orders.map((o) => {
    const items = by[o.id] || [];
    const one = items.length === 1 ? items[0] : null;
    return {
      ...o, items, subtotal: o.subtotal != null ? o.subtotal : o.amount, discount: o.discount || 0, discount_percent: o.discount_percent || 0, item_count: o.item_count || 1,
      // Feature 41: the variant and quantity of a single-line order, shown next to its title everywhere.
      variant_label: one ? one.variant_label : null, quantity: one ? one.quantity : 1, unit_price: one ? one.unit_price : null,
      line_label: one ? lineLabel(one.variant_label, one.quantity) : "",
    };
  });
};

const canRelistLot = async (env, lot) => {
  if (!lot) return false;
  if (lot.relisted_to) return false;
  if (lot.quantity != null) return false; // Feature 41: a stocked listing is restocked by editing it, not relisted
  if (lot.status === "ended") return true;
  if (lot.status === "sold") {
    const order = await env.DB.prepare("SELECT o.status FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = ?").bind(lot.id).first();
    return !!(order && order.status === "refunded");
  }
  return false;
};

const maybeAutoRelist = async (env, now, lot) => {
  if (!shouldAutoRelist(lot)) return null;
  const opts = parseRelistOptions({ auto_relist_max: lot.auto_relist_max }, lot, now);
  if (opts.error) return null;
  if (scanListing(listingFieldsOf(lot)).hard) return null;
  const cap = await assertAccountCap(env, lot.seller_id, now, "listing", { extraActive: 1 });
  if (cap.error) return null;
  const count = (Math.max(0, parseInt(lot.auto_relist_count, 10) || 0)) + 1;
  const id = await insertListingCopy(env, now, lot, {
    listingType: "auction", starting: opts.starting, reserve: opts.reserve, endsAt: opts.endsAt,
    status: "active", relistedFrom: lot.id, autoRelistMax: opts.autoRelistMax, autoRelistCount: count,
  });
  const linked = await env.DB.prepare("UPDATE lots SET relisted_to = ? WHERE id = ? AND relisted_to IS NULL").bind(id, lot.id).run();
  if (!linked.meta.changes) {
    await env.DB.prepare("UPDATE lots SET status = 'ended' WHERE id = ? AND status = 'active' AND relisted_from = ?").bind(id, lot.id).run();
    return null;
  }
  const relistedLot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(id).first();
  if (relistedLot) await notifySavedSearchMatches(env, now, relistedLot);
  await notify(env, now, {
    userId: lot.seller_id, type: "auction_ended", title: "Auction relisted",
    body: `${lot.title || "Your listing"} ended unsold and was automatically relisted (${count} of ${opts.autoRelistMax}).`,
    link: "/item/" + encodeURIComponent(id),
    entityType: "lot", entityId: id, eventKey: `auction_auto_relisted:${lot.id}:${id}`,
  });
  return id;
};



const awaySql = (a) => `(${a}.vacation_mode = 1 AND (${a}.vacation_until IS NULL OR ${a}.vacation_until > CAST(strftime('%s','now') AS INTEGER)))`;

const SELLER_SELECT = `u.name AS seller_name, u.username AS seller_username, u.is_demo AS seller_is_demo,
          (CASE WHEN ${awaySql("u")} THEN 1 ELSE 0 END) AS seller_away,
          (CASE WHEN ${awaySql("u")} THEN u.vacation_until END) AS seller_away_until,
          u.bundle_tiers AS seller_bundle_tiers, u.bundle_shipping_cents AS seller_bundle_ship_cents, u.combined_ship AS seller_combined_ship,
          u.seller_rating_avg AS seller_rating_avg,
          u.seller_rating_count AS seller_rating_count,
          COALESCE(u.badge_fast_shipper, 0) AS seller_fast_shipper,
          COALESCE(u.badge_top_rated, 0) AS seller_top_rated`;

const LOT_LIST_SELECT = `l.id, l.seller_id, l.spotlight_until, l.title, l.brand, l.category, l.condition, l.size, l.listing_type, l.starting_bid, l.current_bid, l.effective_price_cents, l.reserve_price, l.ends_at, l.image_keys, l.image_alts, l.image_width, l.image_height, l.status, l.views, l.created_at, l.sold_at, l.sold_price, l.shipping_type, l.shipping_cents, l.pickup_city, l.min_offer_cents, l.buy_now_cents, l.closed_reason, l.quantity, l.variant_dims, l.price_from, l.previous_price, l.price_dropped_at,
          ${SELLER_SELECT},
          (SELECT COUNT(*) FROM bids WHERE lot_id = l.id) as bid_count,
          (SELECT COUNT(*) FROM favorites f WHERE f.lot_id = l.id) AS favorite_count,
          (SELECT COALESCE(SUM(r.quantity), 0) FROM reservations r WHERE r.lot_id = l.id AND r.status = 'active' AND r.expires_at > CAST(strftime('%s','now') AS INTEGER)) AS held_units`;

const LOT_SELECT = `l.*, ${SELLER_SELECT},
          (SELECT COALESCE(SUM(r.quantity), 0) FROM reservations r WHERE r.lot_id = l.id AND r.status = 'active' AND r.expires_at > CAST(strftime('%s','now') AS INTEGER)) AS held_units,
          u.sub_item_avg AS seller_sub_item_avg, u.sub_item_n AS seller_sub_item_n, u.sub_ship_avg AS seller_sub_ship_avg, u.sub_ship_n AS seller_sub_ship_n, u.sub_comm_avg AS seller_sub_comm_avg, u.sub_comm_n AS seller_sub_comm_n,
          (SELECT COUNT(*) FROM bids WHERE lot_id = l.id) as bid_count,
          (SELECT COUNT(*) FROM favorites f WHERE f.lot_id = l.id) AS favorite_count`;

const REVIEW_WINDOW = 14 * 86400;
const UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/jpg"];

const ratingSummary = async (env, userId) => {
  const row = await env.DB.prepare(`
    SELECT
      AVG(CASE WHEN role = 'buyer' THEN rating END) AS seller_avg,
      COUNT(CASE WHEN role = 'buyer' THEN 1 END) AS seller_count,
      AVG(CASE WHEN role = 'seller' THEN rating END) AS buyer_avg,
      COUNT(CASE WHEN role = 'seller' THEN 1 END) AS buyer_count,
      AVG(rating) AS avg,
      COUNT(*) AS count,
      AVG(CASE WHEN role = 'buyer' THEN rating_item END) AS sub_item_avg, COUNT(CASE WHEN role = 'buyer' THEN rating_item END) AS sub_item_n,
      AVG(CASE WHEN role = 'buyer' THEN rating_shipping END) AS sub_ship_avg, COUNT(CASE WHEN role = 'buyer' THEN rating_shipping END) AS sub_ship_n,
      AVG(CASE WHEN role = 'buyer' THEN rating_comms END) AS sub_comm_avg, COUNT(CASE WHEN role = 'buyer' THEN rating_comms END) AS sub_comm_n
    FROM reviews WHERE reviewee_id = ? AND hidden_at IS NULL
  `).bind(userId).first();
  const num = (v) => (v == null ? null : Math.round(Number(v) * 10) / 10);
  return {
    rating_avg: num(row && row.seller_avg),
    rating_count: (row && row.seller_count) || 0,
    buyer_rating_avg: num(row && row.buyer_avg),
    buyer_rating_count: (row && row.buyer_count) || 0,
    overall_avg: num(row && row.avg),
    overall_count: (row && row.count) || 0,
    // Feature 42: averages for item as described, shipping speed and communication, once there are 3+ of each.
    sub_ratings: row ? subRatingSummary(row) : [],
  };
};

/** Feature 42: keep the per-seller sub-rating averages (used on item pages) in step with their visible buyer reviews. */
const SUB_RATING_SET = `
  sub_item_avg = (SELECT AVG(r.rating_item) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL),
  sub_item_n = (SELECT COUNT(r.rating_item) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL),
  sub_ship_avg = (SELECT AVG(r.rating_shipping) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL),
  sub_ship_n = (SELECT COUNT(r.rating_shipping) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL),
  sub_comm_avg = (SELECT AVG(r.rating_comms) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL),
  sub_comm_n = (SELECT COUNT(r.rating_comms) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer' AND r.hidden_at IS NULL)`;
const refreshSubRatings = async (env, userId) => {
  try { await env.DB.prepare(`UPDATE users SET ${SUB_RATING_SET} WHERE id = ?`).bind(userId).run(); } catch (_e) { /* columns arrive with migration 0040 */ }
};

const attachReviews = async (env, now, orders, userId) => {
  if (!orders.length) return orders;
  const ids = orders.map((o) => o.id);
  const ph = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(`SELECT id, order_id, reviewer_id, reviewee_id, role, rating, rating_item, rating_shipping, rating_comms, body, created_at, reply, reply_at, reply_edited_at, reply_removed_at FROM reviews WHERE order_id IN (${ph})`).bind(...ids).all();
  const byOrder = {};
  for (const r of shapeReviewReplies(results)) (byOrder[r.order_id] ||= []).push(r);
  return orders.map((o) => {
    const revs = byOrder[o.id] || [];
    const mine = revs.find((r) => r.reviewer_id === userId) || null;
    const theirs = revs.find((r) => r.reviewer_id !== userId) || null;
    const deadline = o.confirmed_at ? o.confirmed_at + REVIEW_WINDOW : null;
    const can_review = o.status === "confirmed" && !mine && !!deadline && now < deadline;
    return { ...o, my_review: mine, their_review: theirs, can_review, review_deadline: can_review || mine ? deadline : null };
  });
};

const b64urlEnc = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlDec = (str) => {
  try {
    const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
    const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
    return JSON.parse(atob(s + pad));
  } catch {
    return null;
  }
};
const escapeLike = (s) => String(s).replace(/([\\%_])/g, "\\$1");

const listLots = async (env, url, userId = null) => {
  const q = url.searchParams;
  const requestedStatus = q.get("status") || "active";
  let status = ["active", "sold", "ended"].includes(requestedStatus) ? requestedStatus : "active";
  const category = (q.get("category") || "").trim().slice(0, 60);
  const sellerId = (q.get("seller_id") || q.get("seller") || "").trim().slice(0, 64);
  const conditions = parseMultiParam(q, "condition");
  const sizes = parseMultiParam(q, "size");
  const brands = parseMultiParam(q, "brand");
  const colors = parseMultiParam(q, "color");
  const materials = parseMultiParam(q, "material");
  let type = (q.get("type") || q.get("listing_type") || "").trim().toLowerCase();
  if (type === "buy_now" || type === "buynow" || type === "buy-now") type = "fixed";
  const text = (q.get("q") || q.get("query") || "").trim().slice(0, 80);
  // Feature 38: type=sold is the "Sold" toggle: recent sales, newest sale first (cancelled and refunded sales are excluded).
  const soldOnly = type === "sold";
  if (soldOnly) status = "sold";
  const requestedSort = (q.get("sort") || "newest").trim().toLowerCase();
  const minPrice = q.get("min_price") != null && q.get("min_price") !== "" ? parseInt(q.get("min_price"), 10) : null;
  const maxPrice = q.get("max_price") != null && q.get("max_price") !== "" ? parseInt(q.get("max_price"), 10) : null;
  const limit = Math.min(60, Math.max(1, parseInt(q.get("limit") || "24", 10) || 24));
  let page = Math.min(200, Math.max(1, parseInt(q.get("page") || "1", 10) || 1)); // deep OFFSETs read every skipped row

  const SORT = {
    newest: { sql: NEWEST_SORT_SQL, col: "newest_at", colExpr: NEWEST_SORT_EXPR, dir: "desc" },
    price_asc: { sql: "l.effective_price_cents ASC, l.id ASC", col: "effective_price_cents", dir: "asc" },
    price_desc: { sql: "l.effective_price_cents DESC, l.id DESC", col: "effective_price_cents", dir: "desc" },
    ending: { sql: "l.ends_at ASC, l.id ASC", col: "ends_at", dir: "asc" },
    ending_soon: { sql: "l.ends_at ASC, l.id ASC", col: "ends_at", dir: "asc" },
    views: { sql: "COALESCE(l.views, 0) DESC, l.id DESC", col: "views", dir: "desc" },
    most_viewed: { sql: "COALESCE(l.views, 0) DESC, l.id DESC", col: "views", dir: "desc" },
  };
  if (soldOnly) SORT.newest = { sql: "l.sold_at DESC, l.id DESC", col: "sold_at", dir: "desc" };
  const sortKey = SORT[requestedSort] ? requestedSort : "newest";
  const sort = SORT[sortKey];

  const where = ["l.status = ?"];
  const binds = [status];
  if (soldOnly) where.push("l.sold_at IS NOT NULL");
  // Spotlight: spotlight=1 lists only listings in Spotlight right now (the home page row).
  const nowSecs = Math.floor(Date.now() / 1000);
  const spotlightOnly = q.get("spotlight") === "1" && status === "active" && !soldOnly;
  if (spotlightOnly) { where.push("l.spotlight_until > ?"); binds.push(nowSecs); }
  if (category && category !== "All") { where.push("l.category = ?"); binds.push(category); }
  if (sellerId) { where.push("l.seller_id = ?"); binds.push(sellerId); }
  if (q.get("following") === "1") {
    if (!userId) return { lots: [], total: 0, limit, page: 1, sort: "newest", next_cursor: null, next_page: null, has_more: false };
    where.push("l.seller_id IN (SELECT seller_id FROM follows WHERE follower_id = ?)");
    binds.push(userId);
  }
  if (!showDemo(env)) {
    where.push("COALESCE(u.is_demo, 0) = 0");
  }
  { const qaSql = qaHideSql(env, "u", userId).replace(/^ AND /, ""); if (qaSql) where.push(qaSql); }
  if (!sellerId) where.push(`NOT ${awayHideSql("u")}`);
  if (userId) {
    where.push("l.seller_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?) AND l.seller_id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)");
    binds.push(userId, userId);
  }
  if (conditions.length) {
    const aliases = [];
    for (const c of conditions) aliases.push(...conditionAliases(c));
    const uniq = [...new Set(aliases.map((s) => String(s).toLowerCase()))];
    where.push("LOWER(COALESCE(l.condition, '')) IN (" + uniq.map(() => "?").join(",") + ")");
    binds.push(...uniq);
  }
  if (sizes.length) {
    // Feature 41: also match a variation listing that still has one of these sizes in stock.
    const ph = sizes.map(() => "?").join(",");
    where.push(`(LOWER(TRIM(COALESCE(l.size, ''))) IN (${ph}) OR (l.variant_dims IS NOT NULL AND EXISTS (SELECT 1 FROM lot_variants v WHERE v.lot_id = l.id AND v.size IN (${ph}) AND v.size IS NOT NULL AND v.quantity > 0)))`);
    binds.push(...sizes.map((s) => s.toLowerCase()), ...sizes.map((s) => normSize(s)));
  }
  if (brands.length) {
    const parts = brands.map(() => "LOWER(COALESCE(l.brand, '')) LIKE LOWER(?) ESCAPE '\\'");
    where.push("(" + parts.join(" OR ") + ")");
    binds.push(...brands.map((b) => "%" + escapeLike(b) + "%"));
  }
  if (colors.length) {
    where.push("LOWER(TRIM(COALESCE(l.color, ''))) IN (" + colors.map(() => "?").join(",") + ")");
    binds.push(...colors.map((s) => s.toLowerCase()));
  }
  if (materials.length) {
    where.push("LOWER(TRIM(COALESCE(l.material, ''))) IN (" + materials.map(() => "?").join(",") + ")");
    binds.push(...materials.map((s) => s.toLowerCase()));
  }
  if (type === "fixed") where.push("l.listing_type = 'fixed'");
  else if (soldOnly) { /* any listing type */ }
  else if (type === "auction") where.push("(l.listing_type IS NULL OR l.listing_type != 'fixed')");
  // Feature 61: price filters and the price sort use effective_price_cents (the sale price when
  // a shop sale is running, otherwise the list price). The column is maintained when a price
  // changes or a sale starts, ends, or expires, and is indexed for active listings.
  if (minPrice != null && !Number.isNaN(minPrice)) { where.push("l.effective_price_cents >= ?"); binds.push(minPrice); }
  if (maxPrice != null && !Number.isNaN(maxPrice)) { where.push("l.effective_price_cents <= ?"); binds.push(maxPrice); }
  if (text) {
    const like = "%" + escapeLike(text) + "%";
    where.push("(LOWER(l.title) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(l.description, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(l.brand, '')) LIKE LOWER(?) ESCAPE '\\')");
    binds.push(like, like, like);
  }

  const baseWhere = where.join(" AND ");
  if (spotlightOnly) {
    const favSel = userId ? ", EXISTS(SELECT 1 FROM favorites f WHERE f.lot_id = l.id AND f.user_id = ?) AS favorited" : ", 0 AS favorited";
    const { results: spot } = await env.DB.prepare(`SELECT ${LOT_LIST_SELECT}${favSel} FROM lots l LEFT JOIN users u ON u.id = l.seller_id WHERE ${baseWhere} ORDER BY l.spotlight_until DESC, l.id DESC LIMIT ?`)
      .bind(...(userId ? [userId] : []), ...binds, Math.min(limit, SPOTLIGHT_HOME_SLOTS)).all();
    const rows = spot || [];
    try { await hydrateSales(env, rows, nowSecs); } catch (_e) { /* sale tags are optional */ }
    return { lots: publicizeLots(rows, userId), total: rows.length, limit, page: 1, sort: "spotlight", next_cursor: null, next_page: null, has_more: false, show_demo: showDemo(env) };
  }
  const countRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM lots l LEFT JOIN users u ON u.id = l.seller_id WHERE ${baseWhere}`).bind(...binds).first();
  const total = countRow?.n || 0;

  let listWhere = baseWhere;
  const listBinds = binds.slice();
  const cursor = q.get("cursor") ? b64urlDec(q.get("cursor")) : null;
  const useCursor = !!(cursor && cursor.id && cursor.k != null && cursor.sort === sortKey);
  if (useCursor) {
    const sortCol = sort.colExpr || ("l." + sort.col);
    if (sort.dir === "desc") listWhere += ` AND (${sortCol} < ? OR (${sortCol} = ? AND l.id < ?))`;
    else listWhere += ` AND (${sortCol} > ? OR (${sortCol} = ? AND l.id > ?))`;
    listBinds.push(cursor.k, cursor.k, cursor.id);
  }
  const offset = useCursor ? 0 : (page - 1) * limit;

  const favSelect = userId
    ? ", EXISTS(SELECT 1 FROM favorites f WHERE f.lot_id = l.id AND f.user_id = ?) AS favorited"
    : ", 0 AS favorited";
  const selectBinds = userId ? [userId] : [];
  const newestSelect = sortKey === "newest" && !soldOnly ? `, ${NEWEST_SORT_EXPR} AS newest_at` : "";
  const { results } = await env.DB.prepare(`
    SELECT ${LOT_LIST_SELECT}${favSelect}${newestSelect}
    FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE ${listWhere}
    ORDER BY ${sort.sql}
    LIMIT ? OFFSET ?
  `).bind(...selectBinds, ...listBinds, limit + 1, offset).all();

  const extra = results.length > limit;
  const lots = extra ? results.slice(0, limit) : results;
  const last = lots[lots.length - 1];
  const next_cursor = last && (useCursor ? extra : offset + lots.length < total)
    ? b64urlEnc({ sort: sortKey, k: last[sort.col] ?? 0, id: last.id })
    : null;
  const has_more = useCursor ? extra : (offset + lots.length) < total;
  if (userId && lots.length) {
    try {
      const ids = lots.map((l) => l.id);
      const ph = ids.map(() => "?").join(",");
      const { results: mine } = await env.DB.prepare(
        `SELECT lot_id, max_amount FROM auction_maxes WHERE bidder_id = ? AND lot_id IN (${ph})`
      ).bind(userId, ...ids).all();
      const map = Object.fromEntries((mine || []).map((m) => [m.lot_id, m.max_amount]));
      for (const l of lots) if (map[l.id] != null) l.my_max = map[l.id];
    } catch (_e) { /* auction_maxes may not exist during rollout */ }
  }
  for (const l of lots) { if (l && "newest_at" in l) delete l.newest_at; }
  // Spotlight boost: on page 1 of a matching "Newest" browse or search (not a shop page or Following),
  // up to SPOTLIGHT_SEARCH_SLOTS listings in Spotlight are returned separately so the app can show them first.
  let spotlight = [];
  if (!useCursor && page === 1 && status === "active" && !soldOnly && sortKey === "newest" && !sellerId && q.get("following") !== "1" && q.get("boost") !== "0") {
    try {
      const { results: spot } = await env.DB.prepare(`
        SELECT ${LOT_LIST_SELECT}${favSelect}
        FROM lots l LEFT JOIN users u ON u.id = l.seller_id
        WHERE ${baseWhere} AND l.spotlight_until > ?
        ORDER BY l.spotlight_until DESC, l.id DESC
        LIMIT ?`).bind(...selectBinds, ...binds, nowSecs, SPOTLIGHT_SEARCH_SLOTS).all();
      spotlight = spot || [];
    } catch (_e) { spotlight = []; /* the column may not exist during rollout */ }
  }
  try { await hydrateSales(env, lots.concat(spotlight), Math.floor(Date.now() / 1000)); } catch (_e) { /* sale tags are optional on a list */ }
  return {
    spotlight: publicizeLots(spotlight, userId),
    lots: publicizeLots(lots, userId), total, limit,
    page: useCursor ? null : page,
    sort: sortKey,
    next_cursor,
    next_page: !useCursor && has_more ? page + 1 : null,
    has_more,
    show_demo: showDemo(env),
  };
};


export default {
  async scheduled(_event, env, ctx) {
    const now = Math.floor(Date.now() / 1000);
    // The cron fires every minute. Closing expired auctions is a single indexed query, so it runs every minute.
    // The full maintenance pass runs every 10 minutes, and the heavy prune/badge pass once an hour.
    const at = new Date(Number(_event && _event.scheduledTime) || Date.now());
    const minute = at.getUTCMinutes();
    try {
      // Feature 42: both are one small indexed query when nothing is due.
      // Feature 46: anything below that changes what visitors see bumps the shared cache version once at the end.
      let changed = false;
      try { if (await activateScheduledListings(env, now)) changed = true; } catch (_e) { /* retried next minute */ }
      // Accepted offers first, so their hold ends with one quiet note instead of two.
      try { if (await expireAcceptedOffers(env, now)) changed = true; } catch (_e) { /* retried next minute */ }
      try { if (await expireDueReservations(env, now)) changed = true; } catch (_e) { /* retried next minute */ }
      // Feature 43: unpaid checkouts and lapsed second-chance offers, one small indexed query each when nothing is due.
      try { const r = await sweepUnpaidOrders(env, now, { notify, postOrderThreadEvent }); if (r && (Array.isArray(r) ? r.length : (typeof r === "object" ? Object.values(r).some((x) => Number(x) > 0) : Number(r) > 0))) changed = true; } catch (_e) { /* retried next minute */ }
      try { const r = await sweepSecondChances(env, now, { notify }); if (r && (Array.isArray(r) ? r.length : (typeof r === "object" ? Object.values(r).some((x) => Number(x) > 0) : Number(r) > 0))) changed = true; } catch (_e) { /* retried next minute */ }
      // Feature 45: vacations end on their return date and followers hear about it; two small indexed statements when idle.
      try { const r = await sweepVacations(env, now, { notify }); if (r && r.ended) changed = true; } catch (_e) { /* retried next minute */ }
      // Feature 61: close expired shop sales and restore list prices. One indexed query when nothing is due.
      try { if (await expireShopSales(env, now)) changed = true; } catch (_e) { /* retried next minute */ }
      if (minute % 10 !== 0) {
        const closed = await cronJob(env, "auctions-every-minute", () => closeExpiredAuctions(env, now));
        if (closed && closed.length) changed = true;
      } else {
        changed = true;
        await cronJob(env, minute === 0 ? "maintenance-hourly" : "maintenance-10min", () => runMaintenance(env, now, { hourly: minute === 0 }));
        try { await flushEmailOutbox(env, now); } catch (_e) { /* outbox flush is best-effort */ }
        try { await sweepWelcome(env, now); } catch (_e) { /* welcome emails retry on the next pass */ }
        try { await sweepDmca(env, now); } catch (_e) { /* counter-notice restores retry on the next pass */ }
        try { await rollupAnalytics(env, now); } catch (_e) { /* analytics rollup is best-effort */ }
        try { await rollupTraffic(env, now); } catch (_e) { /* traffic rollup is best-effort */ }
      }
      // Sales-tax groundwork: once an hour, total sales per ship-to state and record "approaching" / "crossed". No emails.
      if (minute === 0) { try { await cronJob(env, "sales-tax-hourly", () => refreshSalesTax(env, now)); } catch (_e) { /* retried next hour */ } }
      // Health: self-check every 5 minutes (home page, /api/lots, checkout config, D1); prune error/uptime logs hourly.
      if (minute % 5 === 3) { try { await cronJob(env, "self-check-5min", () => selfCheck(env, now)); } catch (_e) { /* recorded in cron_runs */ } }
      if (minute === 7) { try { await cronJob(env, "health-prune-hourly", () => pruneHealth(env, now)); } catch (_e) { /* retried next hour */ } }
      // INFORM Act: once an hour, find high-volume sellers and move them along (notices and suspension only run once card payments are live).
      if (minute === 15) { try { await cronJob(env, "inform-hourly", () => refreshInform(env, now)); } catch (_e) { /* retried next hour */ } }
      try { if (await purgeStaleQa(env, now)) changed = true; } catch (_e) { /* retried next minute */ }
      // Spotlight credits: award members who reached "5 listed, 1 sale" without opening their account. Hourly, bounded.
      if (minute === 30) { try { await cronJob(env, "spotlight-milestones-hourly", () => sweepMilestones(env, now, { notify })); } catch (_e) { /* retried next hour */ } }
      if (changed) await bumpCacheVersion(env);
    } finally { drain(ctx); }
  },
  async fetch(request, env, ctx) {
    let res;
    try {
      try {
        res = await handleRequest(request, withQaView(env, isQaRequest(env, request)), ctx);
      } catch (e) {
        // Unhandled error: log it (route, not the full URL or body) and answer with a plain 500.
        const u = new URL(request.url);
        ctx.waitUntil(logApiError(env, Math.floor(Date.now() / 1000), { method: request.method, path: u.pathname, status: 500, message: (e && (e.stack || e.message)) || String(e), ray: request.headers.get("cf-ray") }));
        return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500, headers: corsHeaders(request.headers.get("Origin")) });
      }
      if (res && res.status >= 500 && new URL(request.url).pathname.startsWith("/api/")) {
        ctx.waitUntil(logApiError(env, Math.floor(Date.now() / 1000), { method: request.method, path: new URL(request.url).pathname, status: res.status, message: "returned " + res.status, ray: request.headers.get("cf-ray") }));
      }
      // A successful write drops this isolate's short public-read cache, so the next anonymous read of a listing or shop
      // sees the change (a sale, a bid, a vacation) instead of a copy up to 15 seconds old.
      if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS" && res && res.status < 400) {
        // Feature 46: a write that can change what anonymous visitors see also bumps the shared cache version, so the other
        // isolates drop their copies within a few seconds too. Private-only writes (messages, notifications) just clear this isolate.
        if (isPublicWrite(request.method, new URL(request.url).pathname)) await bumpCacheVersion(env); else clearPublicMemory();
      }
      return res;
    } finally {
      drain(ctx); // background email sends run via ctx.waitUntil, never blocking the response
    }
  },
};

const handleRequest = async (request, env, ctx) => {
  {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = corsHeaders(request.headers.get("Origin"));
    // The public workers.dev address bypasses the zone's WAF and rate limits, so it only serves what old emails and
    // webhooks still point at. Everything else is reached through https://lot-ly.com/api (the site Worker guards it).
    if (isLegacyHost(url.hostname) && !legacyHostAllows(request.method, path)) {
      return Response.json({ error: "This address is no longer used for the app. Please use https://lot-ly.com." }, { status: 403, headers: cors });
    }
    if (bodyTooLarge(request, path)) return Response.json({ error: "That request is too large." }, { status: 413, headers: cors });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const json = (data, status = 200, extraHeaders = {}) => Response.json(data, { status, headers: { ...cors, "Content-Type": "application/json", ...extraHeaders } });
    const PUBLIC_CATALOG_CACHE = { "Cache-Control": "public, max-age=45, s-maxage=45, stale-while-revalidate=180" };
    const isAnonymousRequest = !request.headers.get("Authorization") && !env.QA_VIEW; // QA requests never read or fill the shared caches
    const catalogCacheHeaders = () => (isAnonymousRequest ? PUBLIC_CATALOG_CACHE : { "Cache-Control": "private, no-store" });
    // `fresh` asks for a current copy: skip the shared edge cache and don't store the answer in it.
    const wantsFresh = url.searchParams.has("fresh");
    const cachePublicJson = async (payload) => {
      const headers = wantsFresh ? { "Cache-Control": "private, no-store" } : catalogCacheHeaders();
      const res = json(payload, 200, headers);
      if (isAnonymousRequest && !wantsFresh && url.searchParams.get("following") !== "1") {
        try {
          const cache = caches.default;
          const key = new Request(new URL(request.url), { method: "GET" });
          ctx.waitUntil(cache.put(key, res.clone()));
        } catch (_e) { /* cache is best-effort */ }
      }
      return res;
    };
    const matchPublicCatalog = async () => {
      if (!isAnonymousRequest || wantsFresh || url.searchParams.get("following") === "1") return null;
      try { return await caches.default.match(new Request(new URL(request.url), { method: "GET" })); }
      catch (_e) { return null; }
    };

    // Hot public GETs: short in-isolate reuse plus a last-good R2 snapshot served (marked stale) if D1 errors.
    const publicGet = (ttl, produce, opts = {}) => servePublic({
      env, ctx, url, cors, ttl, produce, anon: !bearerToken(request) && !env.QA_VIEW, // the SPA sends "Bearer " even when signed out
      cacheable: opts.cacheable !== false && url.searchParams.get("following") !== "1",
      bypass: url.searchParams.has("fresh"),
    });

    const now = Math.floor(Date.now() / 1000);
    const clientIp = request.headers.get("CF-Connecting-IP") || (request.headers.get("X-Forwarded-For") || "unknown").split(",")[0].trim();
    const requestToken = bearerToken(request);
    let cachedSession = undefined; // undefined = not loaded, null = invalid
    const getSession = async () => {
      if (cachedSession !== undefined) return cachedSession;
      cachedSession = requestToken ? await loadSession(env, requestToken, now, request) : null;
      return cachedSession;
    };
    const userIdFromRequest = async () => {
      const session = await getSession();
      return session ? session.user_id : null;
    };
    const tooMany = () => json({ error: "Too many attempts. Try again later." }, 429);
    // Feature 43: blocks plus the seller's shop-wide buyer requirements. Returns a ready 4xx response, or null when allowed.
    const gateResponse = async (env, now, args) => {
      const g = await buyerGate(env, now, args);
      return g ? json({ error: g.error, code: g.code }, g.status) : null;
    };
    const genericLogin = () => json({ error: "Invalid email or password" }, 401);
    const ORDER_SELECT = `
      SELECT ${orderColumnsSql()}, CASE WHEN o.item_count > 1 THEN l.title || ' + ' || (o.item_count - 1) || ' more' ELSE l.title END AS title, l.image_keys, l.brand, l.condition,
        bu.name AS buyer_name, bu.username AS buyer_username,
        su.name AS seller_name, su.username AS seller_username,
        su.vacation_mode AS seller_vac_mode, su.vacation_until AS seller_vac_until, su.vacation_started_at AS seller_vac_since,
        (SELECT c.id FROM claims c WHERE c.order_id = o.id ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1) AS claim_id,
        (SELECT c.status FROM claims c WHERE c.order_id = o.id ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1) AS claim_status,
        (SELECT COUNT(*) FROM claims c WHERE c.order_id = o.id) AS claim_count,
        l.handling_days, l.return_policy, l.pickup_city,
        ${orderReturnSql()}
      FROM orders o
      JOIN lots l ON l.id = o.lot_id
      LEFT JOIN users bu ON bu.id = o.buyer_id
      LEFT JOIN users su ON su.id = o.seller_id`;
    const CLAIM_REASONS = ["not_received", "not_as_described", "damaged", "counterfeit", "other"];
    // Feature 46: an order whose seller is away right now has its handling clock stopped (shared/cancel.js reads these two fields).
    const clockOf = (o) => {
      const away = isAwayRow({ vacation_mode: o.seller_vac_mode, vacation_until: o.seller_vac_until }, now) && o.status === "pending";
      return { ...o, seller_away: away, seller_away_since: away ? o.seller_vac_since : null };
    };
    const withRole = (o0, userId) => {
      const o = clockOf(o0);
      const role = o.seller_id === userId ? "seller" : "buyer";
      const deliveredAt = o.delivered_at || o.picked_up_at;
      const holdDays = Number(o.hold_days) || STANDARD_HOLD_DAYS;
      const deadline = deliveredAt ? deliveredAt + holdDays * 86400 : null;
      const claimActive = ["open", "return_offered", "return_accepted", "disputed", "escalated"].includes(o.claim_status);
      const windowOpen = o.status === "shipped" || ((o.status === "delivered" || o.status === "picked_up") && now < deadline);
      const policy = parseReturnPolicy(o.return_policy);
      const policyDays = policy === "none" ? 0 : parseInt(policy, 10) || 0;
      const returnDeadline = deliveredAt && policyDays ? deliveredAt + policyDays * 86400 : null;
      const retActive = o.return_id && !["refunded", "declined"].includes(o.return_status);
      const canReturn = role === "buyer" && policy !== "none" && (o.status === "delivered" || o.status === "picked_up" || o.status === "confirmed")
        && deliveredAt && now <= returnDeadline && !o.return_id && o.status !== "refunded";
      const handling = o.handling_days ? Number(o.handling_days) : null;
      const shipBy = shipByOf(o, now);
      const shipLabel = role === "seller" && o.label_status ? labelView(o) : null;
      return { ...o, role, label_provider: undefined, label_status: undefined, label_shipment_id: undefined, label_tracker_id: undefined, label_service: undefined, label_cost_cents: undefined, label_pdf_url: undefined, label_qr_url: undefined, label_error: undefined, label_attempts: undefined, label_next_attempt_at: undefined, label_bought_at: undefined, label_voided_at: undefined, ship_label: shipLabel, usps_pickup: role === "seller" ? o.usps_pickup : undefined, stripe_session_id: undefined, stripe_payment_intent: undefined, stripe_charge_id: undefined, stripe_transfer_id: undefined, stripe_refund_id: undefined, stripe_dispute_id: undefined, admin_flag: undefined, admin_flag_note: undefined, admin_flagged_at: undefined, payment_error: o.payment_status === 'failed' || o.status === 'awaiting_payment' ? o.payment_error : undefined,
        needs_payment: o.status === "awaiting_payment" && role === "buyer", claim_deadline: (o.status === "delivered" || o.status === "picked_up") ? deadline : null, auto_confirm_at: (o.status === "delivered" || o.status === "picked_up") && o.payout_status === "pending" ? deadline : null, hold_days: (o.status === "delivered" || o.status === "picked_up") ? holdDays : undefined, claim_active: claimActive,
        can_claim: role === "buyer" && windowOpen && !claimActive && (o.claim_count || 0) < 3,
        needs_checkout: o.status === "awaiting_checkout" && role === "buyer",
        pay_by: o.status === "awaiting_checkout" ? (Number(o.checkout_due_at) || (Number(o.created_at) + CHECKOUT_WINDOW_SEC)) : null,
        can_cancel_unpaid: role === "seller" && o.status === "awaiting_checkout" && now - Number(o.created_at) >= SELLER_CANCEL_AFTER_SEC,
        can_cancel_unpaid_at: role === "seller" && o.status === "awaiting_checkout" ? Number(o.created_at) + SELLER_CANCEL_AFTER_SEC : null,
        ...shipToFor(o, role),
        tracking_url: trackingUrl(o.carrier, o.tracking_number),
        return_tracking_url: trackingUrl(o.return_carrier, o.return_tracking_number),
        cancel: cancelState(o, role, now, { claimActive }),
        can_return: canReturn,
        return_deadline: returnDeadline,
        return_window_days: policyDays,
        return_active: !!retActive,
        ship_by: o.shipping_type === "pickup" ? null : shipBy,
        handling_paused: !!o.seller_away && o.shipping_type !== "pickup",
        seller_vac_mode: undefined, seller_vac_until: undefined, seller_vac_since: undefined, seller_away: undefined, seller_away_since: undefined,
        handling_days: handling };
    };
    const isAdminBase = async (userId) => {
      if (!userId) return false;
      if ((env.ADMIN_USER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean).includes(userId)) return true;
      const u = await env.DB.prepare("SELECT is_admin FROM users WHERE id = ?").bind(userId).first();
      return !!(u && u.is_admin);
    };
    // Two-step sign-in for admins: the signed-in admin's own powers need a session that passed two-step sign-in
    // on an account that has it on. Checks about other users (is this seller an admin?) use the plain flag.
    let adminMfaCache;
    const adminSessionVerified = async () => {
      if (adminMfaCache !== undefined) return adminMfaCache;
      const s = await getSession();
      if (!s || !s.mfa_at) return (adminMfaCache = false);
      const u = await env.DB.prepare("SELECT totp_enabled_at FROM users WHERE id = ?").bind(s.user_id).first();
      return (adminMfaCache = !!(u && u.totp_enabled_at && u.totp_enabled_at <= s.mfa_at + 1));
    };
    const isAdmin = async (userId) => {
      if (!(await isAdminBase(userId))) return false;
      if (!adminTwoStepRequired(env)) return true;
      const s = await getSession();
      if (!s || s.user_id !== userId) return true;
      return adminSessionVerified();
    };
    // Maintenance (auction close, digests, pruning) runs from the cron only: it used to run on most API requests and
    // was the biggest D1 read cost. Auctions are also closed lazily for the one listing being viewed or bid on.
    const suspendedMutations = request.method !== "GET" && request.method !== "OPTIONS"
      && !["/api/login", "/api/login/two-step", "/api/register", "/api/logout", "/api/auth/forgot", "/api/auth/reset", "/api/auth/verify", "/api/unsubscribe"].includes(path)
      && !path.startsWith("/api/auth/reset") && !path.startsWith("/api/auth/verify");
    if (suspendedMutations) {
      const uid = await userIdFromRequest();
      if (uid) {
        const su = await env.DB.prepare("SELECT suspended_at, suspend_reason FROM users WHERE id = ?").bind(uid).first();
        if (su && su.suspended_at) return json({ error: su.suspend_reason ? ("This account is suspended: " + su.suspend_reason) : "This account is suspended.", suspended: true }, 403);
      }
    }

    // Admin tools answer with a clear "set up two-step sign-in" state until this session has passed it.
    if (path.startsWith("/api/admin/") && adminTwoStepRequired(env)) {
      const uid = await userIdFromRequest();
      if (uid && await isAdminBase(uid) && !(await isAdmin(uid))) {
        return json({ error: "Set up two-step sign-in to use admin tools. Go to Account > Security.", code: "admin_two_step_required", setup_path: "/account/security" }, 403);
      }
    }
    if (path.startsWith("/api/auth/two-step") || path === "/api/login/two-step") {
      const readJsonTs = async () => { try { return await request.json(); } catch (_e) { return {}; } };
      const finishLogin = async (user) => ({ token: undefined, user: { id: user.id, email: user.email, name: user.name, balance: user.balance, is_admin: user.is_admin, email_verified: !!user.email_verified_at, feed_prefs: await loadFeedPrefs(env, user.id) } });
      const tsRes = await handleTwoStepRoutes({ path, request, env, now, json, getSession, readJson: readJsonTs, rateAllow, rateBlocked, rateIncr, clientIp, verifyPassword, createSession,
        finishLogin: async (user, created) => { const p = await finishLogin(user); p.token = created.token; return p; }, isAdminBase });
      if (tsRes) return tsRes;
    }
    if (path === "/api/admin/health" && request.method === "GET") {
      const uid = await userIdFromRequest();
      if (!uid || !(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
      return json(await healthSummary(env, now), 200, { "Cache-Control": "private, no-store" });
    }
    // Runs the self-check now without emailing (QA and the Health tab's "Check now").
    if (path === "/api/admin/health/check" && request.method === "POST") {
      const uid = await userIdFromRequest();
      if (!uid || !(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
      if (!(await rateAllow(env, `healthcheck:${uid}`, 10, 600, now))) return tooMany();
      const out = await selfCheck(env, now, { send: async () => ({ ok: false, skipped: true }) });
      return json(out);
    }
    // INFORM: a high-volume seller who hasn't finished their information (after notice and 10 days) can't start new sales.
    if (request.method !== "GET" && (path === "/api/lots" || /^\/api\/lots\/[^/]+\/(publish|relist|duplicate)$/.test(path))) {
      const uid = await userIdFromRequest();
      const blocked = uid ? await informSalesBlock(env, uid) : null;
      if (blocked) return json({ error: blocked, inform_suspended: true }, 403);
    }

    const welcomeRes = await handleWelcomeRoutes({ path, request, url, env, userIdFromRequest, isAdmin, json, cors });
    if (welcomeRes) return welcomeRes;
    const salesTaxRes = await handleSalesTaxRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, json, cors, rateAllow });
    if (salesTaxRes) return salesTaxRes;
    const shipRes = await handleShipRoutes({ path, request, env, now, userIdFromRequest, json, deps: { notify, postOrderThreadEvent }, rateAllow });
    if (shipRes) return shipRes;
    const pickupRes = await handlePickupRoutes({ path, request, env, now, userIdFromRequest, json, rateAllow });
    if (pickupRes) return pickupRes;
    const supportRes = await handleSupportRoutes({ path, request, env, now, userIdFromRequest, isAdmin, rateAllow, json, clientIp, notify });
    if (supportRes) return supportRes;
    // INFORM Consumers Act (high-volume sellers) and DMCA copyright takedowns.
    const informRes = await handleInformRoutes({ path, request, env, now, userIdFromRequest, isAdmin, json, rateAllow });
    if (informRes) return informRes;
    const dmcaRes = await handleDmcaRoutes({ path, request, env, now, userIdFromRequest, isAdmin, json, rateAllow, clientIp });
    if (dmcaRes) return dmcaRes;

    // ---- Feature 34: admin-only seed/cleanup for the e2e regression suite (qa-e2e-*@lot-ly.test only) ----
    const e2eRes = await handleE2eRoutes({ path, request, env, now, userIdFromRequest, isAdmin, json, deps: { allocateUsername, hashPassword, createSession, closeAuctions: closeExpiredAuctions, sweeps: async (e, t) => ({ unpaid: await sweepUnpaidOrders(e, t, { notify, postOrderThreadEvent }), second_chance: await sweepSecondChances(e, t, { notify }), vacation: await sweepVacations(e, t, { notify }), auto_confirm: await autoConfirmDue(e, t) }) } });
    if (e2eRes) return e2eRes;
    const feedRes = await handleProductFeedRoutes({ path, request, url, env });
    if (feedRes) return feedRes;
    const trafficRes = await handleTrafficRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, rateAllow, json, clientIp, cors });
    if (trafficRes) return trafficRes;
    const analyticsRes = await handleAnalyticsRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, rateAllow, json, ctx, clientIp, cors });
    if (analyticsRes) return analyticsRes;

    // ---- Feature 30: Stripe Connect (404s unless STRIPE_ENABLED=true and all three secrets are set) ----
    if (path.startsWith("/api/stripe/") || /^\/api\/orders\/[^/]+\/pay$/.test(path) || path === "/api/admin/payments" || /^\/api\/admin\/orders\/[^/]+\/clear-flag$/.test(path)) {
      if (!stripeConfigured(env)) return json({ error: "Card payments are not enabled" }, 404);
      if (path === "/api/stripe/webhook" && request.method === "POST") {
        const out = await handleStripeWebhook(env, request, now, payDeps);
        return json(out.body, out.status);
      }
      const uid = await userIdFromRequest();
      if (!uid) return json({ error: "Sign in" }, 401);
      if (path === "/api/stripe/connect/onboard" && request.method === "POST") {
        if (!(await rateAllow(env, `stripe_onboard:${uid}`, 10, 3600, now))) return tooMany();
        const out = await connectOnboard(env, now, uid);
        return json(out.error ? { error: out.error } : { url: out.url }, out.status);
      }
      if (path === "/api/stripe/connect/status" && request.method === "GET") {
        const out = await connectStatus(env, now, uid, url.searchParams.get("refresh") === "1");
        return json(out.error ? { error: out.error } : { payouts: out.payouts }, out.status, { "Cache-Control": "private, no-store" });
      }
      const payM = path.match(/^\/api\/orders\/([^/]+)\/pay$/);
      if (payM && request.method === "POST") {
        const out = await startOrderPayment(env, now, payM[1], uid);
        return json(out.error ? { error: out.error } : { url: out.url }, out.status);
      }
      if (path === "/api/admin/payments" && request.method === "GET") {
        if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
        return json(await adminPayments(env), 200, { "Cache-Control": "private, no-store" });
      }
      const clr = path.match(/^\/api\/admin\/orders\/([^/]+)\/clear-flag$/);
      if (clr && request.method === "POST") {
        if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
        return json({ cleared: await clearOrderFlag(env, now, clr[1]) });
      }
      return json({ error: "Not found" }, 404);
    }

    if (path === "/api/config" && request.method === "GET") {
      return json({ show_demo: showDemo(env), usps_enabled: uspsEnabled(env), usps_labels_enabled: labelsEnabled(env), ship_labels_enabled: shipLabelsEnabled(env), ...stripePublicConfig(env), push: { ios: apnsConfigured(env), android: fcmConfigured(env) }, ...(turnstileEnabled(env) ? { turnstile_site_key: env.TURNSTILE_SITE_KEY } : {}) });
    }
    if (path === "/api/sitemap" && request.method === "GET") {
      return publicGet(600, async () => {
      try {
        const demoSql = (showDemo(env) ? "" : "AND COALESCE(u.is_demo, 0) = 0") + qaHideSql(env, "u");
        const where = `l.status = 'active' ${demoSql} AND NOT ${awayHideSql("u")}`;
        const pageSize = SITEMAP_PAGE_SIZE;
        const page = Math.max(1, Math.min(1000, Math.floor(Number(url.searchParams.get("page") || 1) || 1)));
        const offset = (page - 1) * pageSize;
        const countRow = await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM lots l JOIN users u ON u.id = l.seller_id WHERE ${where}`
        ).first();
        const total_lots = Number(countRow && countRow.n) || 0;
        const pages = Math.max(1, Math.ceil(total_lots / pageSize));
        const { results: lots } = await env.DB.prepare(
          `SELECT l.id, l.title, l.seller_id, l.created_at AS updated_at, u.username AS seller_username, u.name AS seller_name, u.email AS seller_email
           FROM lots l JOIN users u ON u.id = l.seller_id
           WHERE ${where}
           ORDER BY l.created_at DESC LIMIT ? OFFSET ?`
        ).bind(pageSize, offset).all();
        const sellers = [];
        if (page === 1) {
          const { results: shopRows } = await env.DB.prepare(
            `SELECT u.id AS seller_id, u.username AS seller_username, u.name AS seller_name, u.email AS seller_email, MAX(l.created_at) AS updated_at
             FROM lots l JOIN users u ON u.id = l.seller_id
             WHERE ${where}
             GROUP BY u.id
             ORDER BY updated_at DESC LIMIT 5000`
          ).all();
          const seen = new Set();
          for (const l of shopRows || []) {
            if (seen.has(l.seller_id)) continue;
            seen.add(l.seller_id);
            let username = l.seller_username;
            if (!username) {
              const filled = await ensureUsername(env, { id: l.seller_id, name: l.seller_name, email: l.seller_email, username: l.seller_username });
              username = filled.username;
            }
            sellers.push({
              id: l.seller_id,
              username: username || null,
              path: shopPath({ id: l.seller_id, username }),
              updated_at: l.updated_at,
            });
          }
        }
        return json({
          show_demo: showDemo(env),
          generated_at: now,
          page,
          page_size: pageSize,
          total_lots,
          pages,
          lots: (lots || []).map((l) => ({
            id: l.id,
            title: l.title,
            slug: itemSlug(l),
            path: itemPath(l),
            seller_id: l.seller_id,
            updated_at: l.updated_at,
          })),
          sellers,
          shops: sellers,
          categories: page === 1 ? CATEGORY_PAGES.map((c) => ({ slug: c.slug, label: c.label, path: `/c/${c.slug}` })) : [],
        });
      } catch (e) {
        return json({ error: e.message }, 500);
      }
    });
    }
    // ---- Feature 14: password reset, email verification, email settings, unsubscribe ----
    const readJson = async () => { try { return await request.json(); } catch (_e) { return {}; } };
    if (path === "/api/auth/forgot" && request.method === "POST") {
      // Always 200 with the same body: no account enumeration. Sending happens in the background.
      const generic = json({ ok: true, message: "If that email has a Lot-ly account, a reset link is on its way." });
      try {
        const body = await readJson();
        if (!isQaRequest(env, request) && !(await verifyTurnstile(env, body.turnstile_token, clientIp, fetch, { appOrigin: isAppOriginRequest(request) })).ok) return json({ error: TURNSTILE_ERROR, turnstile: true }, 400);
        const email = String(body.email || "").trim().toLowerCase();
        if (!email || email.length > 254 || !email.includes("@")) return generic;
        if (!(await forgotAllowed(env, clientIp, email, now))) return generic;
        const user = await env.DB.prepare("SELECT id, email, name, is_demo FROM users WHERE email = ?").bind(email).first();
        if (user) track(sendPasswordReset(env, now, user));
      } catch (e) {
        console.error("forgot failed:", e && e.message ? e.message : "error");
      }
      return generic;
    }
    if (path === "/api/auth/reset" && request.method === "POST") {
      const body = await readJson();
      if (!(await rateAllow(env, `reset:ip:${clientIp}`, 20, 3600, now))) return json({ error: "Too many attempts. Try again later." }, 429);
      const password = String(body.password || "");
      if (password.length < 8) return json({ error: "Password must be at least 8 characters." }, 400);
      if (password.length > 200) return json({ error: "Password is too long." }, 400);
      const tok = await consumeToken(env, now, "reset", body.token);
      if (!tok) return json({ error: "This reset link is invalid or has expired. Request a new one." }, 400);
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").bind(await hashPassword(password), now, tok.user_id),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(tok.user_id),
        env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND kind = 'reset' AND used_at IS NULL").bind(now, tok.user_id),
      ]);
      try { await promoteIfAdminEmail(env, tok.user_id); } catch (_e) { /* admin promotion is best-effort */ }
      const created = await createSession(env, now, tok.user_id, request);
      const user = await env.DB.prepare("SELECT id, email, name, balance, is_admin FROM users WHERE id = ?").bind(tok.user_id).first();
      return json({ ok: true, token: created.token, user: { ...user, email_verified: true } });
    }
    if (path === "/api/auth/verify" && request.method === "POST") {
      const body = await readJson();
      if (!(await rateAllow(env, `verify:ip:${clientIp}`, 30, 3600, now))) return json({ error: "Too many attempts. Try again later." }, 429);
      const tok = await consumeToken(env, now, "verify", body.token);
      if (!tok) return json({ error: "This verification link is invalid or has expired. Sign in and request a new one." }, 400);
      // Only verify if the token's email is still the account email.
      await env.DB.prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ? AND email = ?").bind(now, tok.user_id, tok.email).run();
      try { await promoteIfAdminEmail(env, tok.user_id); } catch (_e) { /* admin promotion is best-effort */ }
      return json({ ok: true, email: tok.email });
    }
    if (path === "/api/auth/resend-verification" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      const user = await env.DB.prepare("SELECT id, email, name, is_demo, email_verified_at FROM users WHERE id = ?").bind(userId).first();
      if (!user) return json({ error: "Unauthorized" }, 401);
      if (user.email_verified_at) return json({ ok: true, already_verified: true });
      if (!(await rateAllow(env, `resendverify:user:${userId}`, 3, 3600, now))) return json({ error: "Too many requests. Try again in an hour." }, 429);
      track(sendVerification(env, now, user));
      return json({ ok: true, message: "Verification email sent." });
    }
    if (path === "/api/email-settings" && (request.method === "GET" || request.method === "PUT")) {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      if (request.method === "PUT") {
        const body = await readJson();
        const cur = await emailPrefsFor(env, userId);
        const types = { ...cur.types };
        if (body.types && typeof body.types === "object") {
          for (const t of Object.keys(EMAIL_TYPE_LABELS)) if (typeof body.types[t] === "boolean") types[t] = body.types[t];
        }
        const unsubAll = typeof body.unsub_all === "boolean" ? body.unsub_all : cur.unsub_all;
        const stored = {};
        for (const t of Object.keys(types)) if (types[t] === false) stored[t] = false;
        await env.DB.prepare("INSERT INTO email_prefs (user_id, prefs, unsub_all, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, unsub_all = excluded.unsub_all, updated_at = excluded.updated_at")
          .bind(userId, JSON.stringify(stored), unsubAll ? 1 : 0, now).run();
      }
      const u = await env.DB.prepare("SELECT email, email_verified_at FROM users WHERE id = ?").bind(userId).first();
      const prefs = await emailPrefsFor(env, userId);
      return json({ email: u.email, verified: !!u.email_verified_at, unsub_all: prefs.unsub_all, types: prefs.types,
        labels: EMAIL_TYPE_LABELS, deliverable: !undeliverableEmail(u.email) });
    }
    if (path === "/api/email/unsubscribe" && (request.method === "POST" || request.method === "GET")) {
      const uid = url.searchParams.get("u") || "";
      const scope = url.searchParams.get("t") || "all";
      const sig = url.searchParams.get("s") || "";
      if (request.method === "GET") {
        // Mail clients/scanners may GET the header link: never change state on GET; send people to the confirmation page.
        return Response.redirect(`${String(env.SITE_URL || "https://lot-ly.com").replace(/\/+$/, "")}/unsubscribe?u=${encodeURIComponent(uid)}&t=${encodeURIComponent(scope)}&s=${encodeURIComponent(sig)}`, 302);
      }
      if (!(await rateAllow(env, `unsub:ip:${clientIp}`, 60, 3600, now))) return json({ error: "Too many requests" }, 429);
      if (!uid || !(await verifyUnsub(env, uid, scope, sig))) return json({ error: "This unsubscribe link is invalid." }, 400);
      const cur = await emailPrefsFor(env, uid);
      const stored = {};
      for (const t of Object.keys(cur.types)) if (cur.types[t] === false) stored[t] = false;
      let unsubAll = cur.unsub_all;
      if (scope === "all") unsubAll = true;
      else if (EMAIL_TYPE_LABELS[scope]) stored[scope] = false;
      else return json({ error: "This unsubscribe link is invalid." }, 400);
      await env.DB.prepare("INSERT INTO email_prefs (user_id, prefs, unsub_all, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, unsub_all = excluded.unsub_all, updated_at = excluded.updated_at")
        .bind(uid, JSON.stringify(stored), unsubAll ? 1 : 0, now).run();
      return json({ ok: true, scope });
    }
    if (path === "/api/admin/email-test" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Forbidden" }, 403);
      const body = await readJson();
      const to = String(body.to || "").toLowerCase();
      const allowedTest = to === "dean_holdings@pm.me" || /^[a-z0-9._+-]+@resend\.dev$/.test(to);
      if (!allowedTest) return json({ error: "Test emails may only go to an allowlisted test address." }, 400);
      const templates = {
        late_shipment: { subject: "A shipment is running late — Lot-ly", heading: "A shipment is running late", lines: ["A buyer is waiting on an order that has passed its handling time. Add a tracking number on the order page so they know it's on the way."] },
        return_requested: { subject: "A buyer requested a return — Lot-ly", heading: "A buyer requested a return", lines: ["A buyer asked to return an item. Open My orders to accept or decline the request within the return window."] },
      };
      const tmpl = templates[body.template] || null;
      const r = await sendTestEmail(env, now, to, tmpl ? { template: body.template, subject: tmpl.subject, heading: tmpl.heading, lines: tmpl.lines } : {});
      return json(r.ok ? { ok: true, id: r.id, template: body.template || "test" } : { ok: false, error: r.error }, r.ok ? 200 : 502);
    }
    if (path === "/api/register" && request.method === "POST") {
      try {
        if (!(await rateAllow(env, `register:ip:${clientIp}`, 8, 3600, now))) return tooMany();
        const body = await readJson();
        // Bot check before any password hashing or database work (only when Turnstile keys are configured).
        if (!isQaRequest(env, request) && !(await verifyTurnstile(env, body.turnstile_token, clientIp, fetch, { appOrigin: isAppOriginRequest(request) })).ok) return json({ error: TURNSTILE_ERROR, turnstile: true }, 400);
        const email = normalizeEmail(body.email);
        const password = typeof body.password === "string" ? body.password : "";
        const name = String(body.name || "").trim().slice(0, 80);
        if (!validEmail(email)) return json({ error: "Enter a valid email address" }, 400);
        const pwErr = passwordError(password);
        if (pwErr) return json({ error: pwErr }, 400);
        const id = crypto.randomUUID();
        const username = await allocateUsername(env, { name, email, id });
        await env.DB.prepare("INSERT INTO users (id, email, password_hash, name, username) VALUES (?, ?, ?, ?, ?)").bind(id, email, await hashPassword(password), name, username).run();
        // Spotlight invites: remember who invited this member (self-invites are ignored). Checked before this session exists.
        if (body.ref) {
          try { await attachInviter(env, { userId: id, email, code: body.ref, ip: clientIp, ua: request.headers.get("User-Agent") || "", now }); } catch (_e) { /* an invite is optional */ }
        }
        const created = await createSession(env, now, id, request);
        track(sendVerification(env, now, { id, email, name, is_demo: 0 }));
        return json({ token: created.token, user: { id, email, name, email_verified: false, feed_prefs: { categories: [], sizes: [], brands: [], min_price: null, max_price: null, onboarded: false } } });
      } catch (e) {
        return json({ error: (e.message || "").includes("UNIQUE") ? "Email already registered" : e.message }, 400);
      }
    }
    if (path === "/api/login" && request.method === "POST") {
      try {
        const body = await readJson();
        const email = normalizeEmail(body.email);
        const password = typeof body.password === "string" ? body.password : "";
        const ipKey = `login:ip:${clientIp}`;
        const emailKey = `login:email:${email || "empty"}`;
        // Same 429 for unknown and known emails (we count every address). Check before spending PBKDF2.
        if (await rateBlocked(env, ipKey, 30, 900, now) || await rateBlocked(env, emailKey, 8, 900, now)) return tooMany();
        const user = validEmail(email) ? await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first() : null;
        let ok = false, needsRehash = false;
        if (user && user.password_hash) {
          const r = await verifyPassword(password, user.password_hash);
          ok = r.ok; needsRehash = r.needsRehash;
        } else {
          await dummyVerify(password);
        }
        if (!ok) {
          await rateIncr(env, ipKey, 900, now);
          await rateIncr(env, emailKey, 900, now);
          return genericLogin();
        }
        await rateClear(env, emailKey);
        if (user.suspended_at) {
          return json({
            error: user.suspend_reason ? ("This account is suspended: " + user.suspend_reason) : "This account is suspended.",
            suspended: true,
            reason: user.suspend_reason || null,
          }, 403);
        }
        if (needsRehash) {
          try { await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(password), user.id).run(); }
          catch (e) { console.error("rehash failed:", e && e.message ? e.message : "error"); }
        }
        try { if (user.email_verified_at && !user.is_admin && await promoteIfAdminEmail(env, user.id)) user.is_admin = 1; } catch (_e) { /* admin promotion is best-effort */ }
        if (user.totp_enabled_at) {
          // Password is right; the session is only created after the authenticator code (POST /api/login/two-step).
          return json({ two_step: true, challenge: await createLoginChallenge(env, now, user.id), expires_in: 300 });
        }
        const created = await createSession(env, now, user.id, request);
        const loginPrefs = await loadFeedPrefs(env, user.id);
        return json({ token: created.token, user: { id: user.id, email: user.email, name: user.name, balance: user.balance, is_admin: user.is_admin, email_verified: !!user.email_verified_at, feed_prefs: loginPrefs } });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/logout" && request.method === "POST") {
      if (requestToken) await revokeSession(env, requestToken);
      return json({ ok: true });
    }
    if (path === "/api/logout-all" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      await revokeAllSessions(env, userId);
      return json({ ok: true });
    }
    if (path === "/api/auth/change-password" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      if (!(await rateAllow(env, `changepw:user:${userId}`, 8, 3600, now))) return tooMany();
      const body = await readJson();
      const pwErr = passwordError(body.new_password);
      if (pwErr) return json({ error: pwErr }, 400);
      const user = await env.DB.prepare("SELECT id, password_hash FROM users WHERE id = ?").bind(userId).first();
      const r = await verifyPassword(String(body.current_password || ""), user && user.password_hash);
      if (!r.ok) return json({ error: "Current password is incorrect" }, 401);
      const sess = await getSession();
      await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(body.new_password), userId).run();
      await revokeAllSessions(env, userId, sess && sess.token_hash);
      return json({ ok: true });
    }
    // Self-serve account deletion (App Store rule 5.1.1(v)). GET says what must be finished first; POST needs the password and the word DELETE.
    if (path === "/api/me/delete-check" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      const blockers = await deletionBlockers(env, userId);
      return json({ can_delete: blockers.length === 0, blockers });
    }
    if (path === "/api/me/delete" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      if (!(await rateAllow(env, `deleteacct:user:${userId}`, 6, 3600, now))) return tooMany();
      const body = await readJson();
      if (String(body.confirm || "").trim() !== DELETE_WORD) return json({ error: `Type ${DELETE_WORD} to confirm.` }, 400);
      const user = await env.DB.prepare("SELECT id, password_hash FROM users WHERE id = ?").bind(userId).first();
      const r = await verifyPassword(String(body.password || ""), user && user.password_hash);
      if (!r.ok) return json({ error: "That password isn't right." }, 401);
      const done = await deleteAccount(env, now, userId);
      if (!done.ok) return json({ error: done.blockers[0].text, blockers: done.blockers }, 409);
      return json({ ok: true });
    }
    // The apps register their phone push token here after the member says yes to notifications, and remove it on sign-out.
    if (path === "/api/me/push-token" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      if (!(await rateAllow(env, `pushtoken:user:${userId}`, 30, 3600, now))) return tooMany();
      if (!(await rateAllow(env, `pushtoken:ip:${clientIp}`, 120, 3600, now))) return tooMany();
      const r = await registerPushToken(env, userId, await readJson(), now);
      return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
    }
    if (path === "/api/me/push-token/remove" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Unauthorized" }, 401);
      if (!(await rateAllow(env, `pushtoken:user:${userId}`, 30, 3600, now))) return tooMany();
      const r = await unregisterPushToken(env, userId, await readJson());
      return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
    }
    if (path === "/api/sessions" && request.method === "GET") {
      const sess = await getSession();
      if (!sess) return json({ error: "Unauthorized" }, 401);
      return json({ sessions: await listSessions(env, sess.user_id, now, sess.token_hash) });
    }
    if (path.match(/^\/api\/sessions\/[^/]+$/) && request.method === "DELETE") {
      const sess = await getSession();
      if (!sess) return json({ error: "Unauthorized" }, 401);
      const sid = path.split("/")[3];
      if (!sid || sid === "unknown") return json({ error: "Session not found" }, 404);
      if (sid === sess.id) {
        await revokeSession(env, requestToken);
        return json({ ok: true, current: true });
      }
      const r = await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND (id = ? OR token_hash = ?)").bind(sess.user_id, sid, sid).run();
      if (!r.meta.changes) return json({ error: "Session not found" }, 404);
      return json({ ok: true });
    }
    if (path === "/api/me" && request.method === "GET") {
      const session = await getSession();
      if (!session) return json({ error: requestToken ? "Invalid session" : "No token" }, 401);
      const user = await env.DB.prepare("SELECT id, email, name, balance, is_admin, email_verified_at, suspended_at, suspend_reason, totp_enabled_at FROM users WHERE id = ?").bind(session.user_id).first();
      if (user) {
        user.two_step_enabled = !!user.totp_enabled_at; delete user.totp_enabled_at;
        user.admin_two_step_required = !!user.is_admin && adminTwoStepRequired(env) && !(await isAdmin(user.id));
        user.email_verified = !!user.email_verified_at; delete user.email_verified_at;
        user.suspended = !!user.suspended_at;
        const pendingRow = await env.DB.prepare(pendingBalanceSql).bind(user.id).first();
        user.pending_balance = (pendingRow && pendingRow.n) || 0;
        user.available_balance = user.balance || 0;
        try {
          const lim = await loadAccountLimits(env, user.id, now);
          user.limits = limitsPublic(lim);
        } catch (_e) { user.limits = { new_account: false }; }
        // New-seller limits (price cap, longer payout hold): the listing form shows one quiet line when this is true.
        try { user.limits = { ...(user.limits || {}), seller_new: !!(await sellerStatus(env, user.id)).is_new }; } catch (_e) { /* leave unset */ }
        try { user.feed_prefs = await loadFeedPrefs(env, user.id); }
        catch (_e) { user.feed_prefs = { categories: [], sizes: [], brands: [], min_price: null, max_price: null, onboarded: false }; }
      }
      return json({ user });
    }
    if (path === "/api/spotlight" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const out = await spotlightStatus(env, userId, now, { origin: "https://lot-ly.com", notify });
      return json(out, 200, { "Cache-Control": "private, no-store" });
    }
    if (path === "/api/spotlight/buy" && request.method === "POST") {
      // Paid Spotlights need Stripe. Until SPOTLIGHT_PURCHASE_ENABLED is on (and checkout is built), nothing can be bought.
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      return json({ error: "Buying Spotlights is coming soon.", coming_soon: true, enabled: false, price_cents: SPOTLIGHT_PRICE_CENTS }, 503);
    }
    if (path === "/api/me/feed-prefs" && (request.method === "GET" || request.method === "PUT" || request.method === "POST")) {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (request.method === "GET") return json({ prefs: await loadFeedPrefs(env, userId) });
      const body = await request.json().catch(() => ({}));
      const complete = !!(body.done || body.skipped || body.onboarded);
      const prefs = await saveFeedPrefs(env, userId, now, body, { complete });
      try { await bustFeedCache(userId); } catch (_e) {}
      return json({ prefs });
    }
    if (path === "/api/me/limits" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const lim = await loadAccountLimits(env, userId, now);
      return json({ limits: limitsPublic(lim) });
    }
    if ((path === "/api/wallet" || path === "/api/wallet.csv") && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const user = await env.DB.prepare("SELECT balance FROM users WHERE id = ?").bind(userId).first();
      const pendingRow = await env.DB.prepare(pendingBalanceSql).bind(userId).first();
      const { results } = await env.DB.prepare(
        `SELECT t.*, l.title AS lot_title
         FROM wallet_transactions t
         LEFT JOIN lots l ON l.id = t.lot_id
         WHERE t.user_id = ?
         ORDER BY t.created_at DESC, t.id DESC
         LIMIT 200`
      ).bind(userId).all();
      const available = (user && user.balance) || 0;
      const pending = (pendingRow && pendingRow.n) || 0;
      const asCsv = path.endsWith(".csv") || url.searchParams.get("format") === "csv";
      const rows = results || [];
      if (asCsv) {
        const header = ["date","type","amount_cents","amount","order_id","lot_id","lot_title","description"];
        const lines = [header.join(",")];
        const esc = (v) => {
          const str = v == null ? "" : String(v);
          return /[",\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
        };
        for (const t of rows) {
          const when = t.created_at ? new Date(Number(t.created_at) * 1000).toISOString() : "";
          lines.push([when, t.type, t.amount, ((t.amount || 0) / 100).toFixed(2), t.order_id || "", t.lot_id || "", esc(t.lot_title || ""), esc(t.description || "")].join(","));
        }
        return new Response(lines.join("\n") + "\n", {
          status: 200,
          headers: { ...cors, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="lot-ly-wallet.csv"', "Cache-Control": "private, no-store" },
        });
      }
      const out = { available, pending, balance: available, transactions: rows };
      out.payouts = { enabled: false };
      if (stripeConfigured(env)) {
        // Shown while card payments are on, or while a seller still has card-sale money/an account to look after.
        const pu = await loadPayoutUser(env, userId);
        const waiting = await env.DB.prepare("SELECT COALESCE(SUM(COALESCE(amount,0)+COALESCE(shipping,0)),0) AS n FROM orders WHERE seller_id = ? AND payment_method = 'stripe' AND payout_status IN ('transfer_due','transferring')").bind(userId).first();
        const owed = (waiting && waiting.n) || 0;
        if (stripeEnabled(env) || (pu && pu.stripe_account_id) || owed > 0) {
          out.payouts = payoutSummary(pu);
          out.awaiting_payout = owed;
        }
      }
      return json(out, 200, { "Cache-Control": "private, no-store" });
    }
    if (path === "/api/feed" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in to see your feed" }, 401);
      const explainWanted = url.searchParams.get("explain") === "1";
      const explain = explainWanted && !!(await isAdmin(userId));
      const payload = await serveForYouFeed(env, {
        userId, now, url, explain, includeDemo: showDemo(env),
        decodeCursor: b64urlDec, encodeCursor: b64urlEnc,
      });
      return json(payload, 200, { "Cache-Control": "private, no-store" });
    }
    if (path === "/api/lots" && request.method === "GET") {
      return publicGet(30, async () => {
      try {
        const hit = await matchPublicCatalog();
        if (hit) return hit;
        const viewer = await userIdFromRequest();
        const result = await listLots(env, url, viewer);
        const q = (url.searchParams.get("q") || "").trim();
        if (q && !(result && result.lots && result.lots.length)) {
          const pending = logEvent(env, { name: EVENT_SEARCH_ZERO, query: q, at: now });
          if (ctx && ctx.waitUntil) ctx.waitUntil(pending);
          else await pending;
        }
        return await cachePublicJson(result);
      } catch (e) {
        if (isD1Failure(e)) throw e; // let the snapshot layer serve the last good list
        return json({ error: e.message }, 400);
      }
    });
    }
    if (path === "/api/me/price-nudges" && request.method === "GET") {
      // Feature 40: my active fixed-price listings that are priced well above similar items.
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      return json(await priceNudgesFor(env, userId, { showDemo: showDemo(env), bypass: url.searchParams.has("fresh") }));
    }
    if (path === "/api/me/sales-breakdown" && request.method === "GET") {
      // Feature 40: my sales by source (Buy now, Buy It Now, auction win, offers, bundles) over a chosen range.
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      return json(await salesBreakdown(env, userId, url.searchParams.get("days"), now, { bypass: url.searchParams.has("fresh") }));
    }
    if (path === "/api/price-suggest" && request.method === "GET") {
      return publicGet(120, async () => {
        const sp = url.searchParams;
        const out = await priceSuggestion(env, { title: sp.get("title"), brand: sp.get("brand"), category: sp.get("category"), condition: sp.get("condition") }, { showDemo: showDemo(env) });
        return await cachePublicJson(out);
      });
    }
    if (path.match(/^\/api\/lots\/[^/]+\/sold-similar$/) && request.method === "GET") {
      return publicGet(120, async () => {
        const lotId = decodeURIComponent(path.split("/")[3] || "");
        const out = await similarSold(env, lotId, { showDemo: showDemo(env), bypass: url.searchParams.has("fresh") });
        if (!out) return json({ error: "Listing not found" }, 404);
        return await cachePublicJson(out);
      });
    }
    if (path.match(/^\/api\/lots\/[^/]+\/live$/) && request.method === "GET") {
      // Cheap poll for an open auction: one indexed lookup plus a bid count. The client only refetches the full
      // listing when the version changes, so idle viewers cost a few rows instead of ~6 queries per poll.
      const lotId = decodeURIComponent(path.split("/")[3] || "");
      const row = await env.DB.prepare(
        `SELECT l.id, l.status, l.ends_at, l.current_bid, l.listing_type, l.closed_reason,
                (SELECT COUNT(*) FROM bids b WHERE b.lot_id = l.id) AS bid_count
         FROM lots l WHERE l.id = ?`
      ).bind(lotId).first();
      if (!row) return json({ error: "Listing not found" }, 404);
      if (row.listing_type !== "fixed" && row.ends_at && row.ends_at <= now && (row.status === "active" || (row.status === "ended" && !row.closed_reason))) {
        try { await closeExpiredAuctions(env, now); } catch (_e) { /* the cron retries */ }
      }
      const version = [row.status, row.ends_at || 0, row.current_bid || 0, row.bid_count || 0].join(":");
      return json({ id: row.id, version, status: row.status, ends_at: row.ends_at, current_bid: row.current_bid, bid_count: row.bid_count }, 200, { "Cache-Control": "no-store" });
    }
    if (path.match(/^\/api\/lots\/[^/]+$/) && request.method === "GET") {
      return publicGet(15, async () => {
      const lotId = decodeURIComponent(path.split("/")[3] || "");
      const viewer = await userIdFromRequest();
      let lot = await env.DB.prepare(`
        SELECT ${LOT_SELECT},
          EXISTS(SELECT 1 FROM favorites f WHERE f.lot_id = l.id AND f.user_id = ?) AS favorited
        FROM lots l LEFT JOIN users u ON u.id = l.seller_id
        WHERE l.id = ? OR ? LIKE (l.id || '-%')
        ORDER BY length(l.id) DESC
        LIMIT 1
      `).bind(viewer || "", lotId, lotId).first();
      if (!lot) return json({ error: "Listing not found" }, 404);
      if (lot.listing_type !== "fixed" && lot.ends_at && lot.ends_at <= now && (lot.status === "active" || (lot.status === "ended" && !lot.closed_reason))) {
        // Close just this listing now (the cron closes the rest), then read it again.
        try {
          const raw = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
          if (raw) await closeOneAuction(env, now, raw);
          const again = await env.DB.prepare(`
            SELECT ${LOT_SELECT},
              EXISTS(SELECT 1 FROM favorites f WHERE f.lot_id = l.id AND f.user_id = ?) AS favorited
            FROM lots l LEFT JOIN users u ON u.id = l.seller_id
            WHERE l.id = ?`).bind(viewer || "", lot.id).first();
          if (again) lot = again;
        } catch (_e) { /* the cron retries */ }
      }
      if (!showDemo(env) && lot.seller_is_demo) return json({ error: "Listing not found" }, 404);
      if (viewer && await blockedPair(env, viewer, lot.seller_id)) return json({ error: "Listing not found" }, 404);
      const isOwnerOrAdmin = viewer === lot.seller_id || !!(viewer && await isAdmin(viewer));
      if ((lot.status === "draft" || lot.status === "scheduled") && !isOwnerOrAdmin) return json({ error: "Listing not found" }, 404);
      if ((lot.status === "deleted" || lot.status === "hidden") && !isOwnerOrAdmin) {
        const rel = await relatedLots(env, lot, viewer);
        return json({
          lot: publicizeLot(lot, viewer),
          similar: publicizeLots(rel.similar, viewer),
          more_from_seller: publicizeLots(rel.more_from_seller, viewer),
          removed: true,
        });
      }
      let similar = [];
      let more_from_seller = [];
      if (lot.status === "active" || lot.status === "sold" || lot.status === "ended") {
        const rel = await relatedLots(env, lot, viewer);
        similar = rel.similar;
        more_from_seller = rel.more_from_seller;
      }
      if (viewer && viewer !== lot.seller_id) {
        try { await recordRecentView(env, viewer, lot.id, now); } catch (_e) { /* table may not exist yet */ }
      }
      if (viewer) { try { await expireAcceptedOffers(env, now); } catch (_e) { /* retried next run */ } }
      let liker_offer = null;
      let accepted_offer = null;
      if (viewer) {
        const off = await env.DB.prepare(
          `SELECT o.* FROM offers o
           WHERE o.lot_id = ? AND o.buyer_id = ? AND o.from_role = 'seller' AND o.status = 'pending'
             AND (o.expires_at IS NULL OR o.expires_at > ?)
           ORDER BY o.created_at DESC LIMIT 1`
        ).bind(lot.id, viewer, now).first();
        if (off) liker_offer = shapeOffer({ ...off, seller_id: lot.seller_id, title: lot.title, list_price: lot.current_bid }, viewer, now);
        // The seller accepted this viewer's offer: it's held for them, and the item page offers a Buy button until it ends.
        try {
          const acc = await env.DB.prepare(
            `SELECT o.* FROM offers o WHERE o.lot_id = ? AND o.buyer_id = ? AND o.status = 'accepted' AND o.two_step = 1 AND o.bought_at IS NULL AND o.expires_at > ?
             ORDER BY o.created_at DESC LIMIT 1`
          ).bind(lot.id, viewer, now).first();
          if (acc) accepted_offer = shapeOffer({ ...acc, seller_id: lot.seller_id, title: lot.title, list_price: lot.current_bid }, viewer, now);
        } catch (_e) { /* columns arrive with migration 0061 */ }
      }
      if (viewer) {
        try {
          const mine = await env.DB.prepare("SELECT max_amount FROM auction_maxes WHERE lot_id = ? AND bidder_id = ?").bind(lot.id, viewer).first();
          if (mine) lot.my_max = mine.max_amount;
        } catch (_e) { /* rollout */ }
      }
      let bid_history = [];
      try {
        const { results: bidRows } = await env.DB.prepare(
          `SELECT b.id, b.bidder_id, b.amount, b.created_at, b.kind, u.name AS bidder_name,
                  COALESCE(u.seller_rating_count, 0) AS feedback_count
           FROM bids b LEFT JOIN users u ON u.id = b.bidder_id
           WHERE b.lot_id = ? ORDER BY b.created_at DESC, b.rowid DESC LIMIT 100`
        ).bind(lot.id).all();
        bid_history = shapeBidHistory(bidRows, { viewerId: viewer, sellerId: lot.seller_id });
        if (viewer && viewer === lot.seller_id) await attachBuyerRecords(env, bid_history, (b) => b.bidder_id);
      } catch (_e) { bid_history = []; }
      let variantRows = [];
      if (parseDims(lot.variant_dims)) {
        try { variantRows = await loadVariants(env, lot.id); } catch (_e) { variantRows = []; }
      }
      // Feature 42: who is holding what. Variants carry the units held for someone else, from this viewer's side.
      let resv = null;
      if (lot.status === "active" && lot.listing_type === "fixed") {
        try { resv = await reservationView(env, lot, variantRows, viewer, now); } catch (_e) { resv = null; }
      }
      if (variantRows.length) lot.variants = variantRows.map((v) => ({ ...publicVariant(v), held: v.held || 0 }));
      try { await hydrateSales(env, [lot, ...similar, ...more_from_seller], now); } catch (_e) { /* sale tags are optional */ }
      const presented = publicizeLot(lot, viewer);
      if (resv) { presented.reserved = resv.reserved; presented.reservation = { held_others: resv.held_others, mine: resv.mine, reservations: resv.reservations }; }
      presented.seller_sub_ratings = subRatingSummary({ sub_item_avg: lot.seller_sub_item_avg, sub_item_n: lot.seller_sub_item_n, sub_ship_avg: lot.seller_sub_ship_avg, sub_ship_n: lot.seller_sub_ship_n, sub_comm_avg: lot.seller_sub_comm_avg, sub_comm_n: lot.seller_sub_comm_n });
      for (const k of ["seller_sub_item_avg", "seller_sub_item_n", "seller_sub_ship_avg", "seller_sub_ship_n", "seller_sub_comm_avg", "seller_sub_comm_n"]) delete presented[k];
      // Feature 56: follower count and whether this viewer follows the seller. Two indexed lookups, not cached for signed-in users.
      try {
        const [followRow, followingRow] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS n FROM follows WHERE seller_id = ?").bind(lot.seller_id).first(),
          viewer ? env.DB.prepare("SELECT 1 AS ok FROM follows WHERE follower_id = ? AND seller_id = ?").bind(viewer, lot.seller_id).first() : null,
        ]);
        Object.assign(presented, attachSellerFollow({}, { follower_count: followRow && followRow.n, following: !!(followingRow && followingRow.ok) }));
      } catch (_e) {
        Object.assign(presented, attachSellerFollow({}, {}));
      }
      // INFORM Act: reporting options (and the seller's identity, for $20,000+ sellers) on a high-volume seller's listing.
      try { const inf = await informListingInfo(env, lot.seller_id); if (inf) presented.inform = inf; } catch (_e) { /* table arrives with migration 0069 */ }
      if (viewer && viewer === lot.seller_id) {
        try {
          const usage = await countRecentRefreshes(env, lot.seller_id, now);
          attachRefresh(presented, usage, now);
        } catch (_e) { /* refresh fields are optional on read */ }
      }
      return json({ lot: presented, similar: publicizeLots(similar, viewer), more_from_seller: publicizeLots(more_from_seller, viewer), liker_offer, accepted_offer, bid_history, show_demo: showDemo(env) });
      });
    }
    if (path.match(/^\/api\/lots\/[^/]+$/) && (request.method === "PUT" || request.method === "PATCH")) {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to edit a listing" }, 401);
        const lotId = path.split("/")[3];
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Listing not found" }, 404);
        if (lot.seller_id !== userId) return json({ error: "Only the seller can edit this listing" }, 403);
        // Feature 41: a sold-out stocked listing stays editable so the seller can restock it.
        const soldOutStock = lot.status === "sold" && lot.quantity != null;
        if (!soldOutStock && (lot.status === "sold" || lot.status === "ended" || lot.status === "deleted")) return json({ error: "This listing can no longer be edited" }, 409);
        if (!soldOutStock && lot.status !== "active" && lot.status !== "draft" && lot.status !== "scheduled") return json({ error: "This listing can no longer be edited" }, 409);
        const bidCount = await lotHasBids(env, lot.id);
        if (bidCount > 0) return json({ error: "A listing with bids can't be edited" }, 409);
        const body = await request.json().catch(() => ({}));
        const publishing = !!(body.publish || (body.status === "active" && (lot.status === "draft" || lot.status === "scheduled")));
        // Feature 42(c): reschedule a scheduled listing, schedule a draft, or take a scheduled listing back to drafts.
        const sched = parseGoLive(body, now);
        if (sched && sched.error) return json({ error: sched.error }, 400);
        if (sched && lot.status !== "draft" && lot.status !== "scheduled") return json({ error: "Only a draft or a scheduled listing can be scheduled" }, 409);
        const unschedule = !!body.unschedule && lot.status === "scheduled" && !publishing;
        const scheduling = !!sched && !publishing && !unschedule;
        const schedSpan = lot.status === "scheduled" && lot.scheduled_at && lot.ends_at ? Math.max(3600, Number(lot.ends_at) - Number(lot.scheduled_at)) : (lot.listing_type === "fixed" ? 90 * 86400 : 86400);
        const sets = [];
        const binds = [];
        const str = (key, col, max) => {
          if (body[key] == null) return;
          sets.push(col + " = ?");
          binds.push(String(body[key]).trim().slice(0, max));
        };
        str("title", "title", 120);
        str("description", "description", 4000);
        str("brand", "brand", 80);
        str("category", "category", 40);
        if (body.condition != null) {
          sets.push("condition = ?");
          binds.push(normalizeCondition(body.condition) || String(body.condition).trim().slice(0, 40));
        }
        str("size", "size", 40);
        if (body.color != null) { sets.push("color = ?"); binds.push(normalizeColor(body.color) || String(body.color).trim().slice(0, 40)); }
        if (body.material != null) { sets.push("material = ?"); binds.push(normalizeMaterial(body.material) || String(body.material).trim().slice(0, 40)); }
        str("measurements", "measurements", 200);
        { const wf = whoForError(body); if (wf) return json({ error: wf }, 400); }
        if (body.gender != null) { sets.push("gender = ?"); binds.push(normalizeGender(body.gender) || null); }
        if (body.age_group != null) { sets.push("age_group = ?"); binds.push(normalizeAgeGroup(body.age_group) || null); }
        str("shipping", "shipping", 200);
        if (body.image_key != null || body.image_keys != null) {
          const imgs = normalizeImageKeys(body.image_keys != null ? body.image_keys : body.image_key);
          if (imgs.error) return json({ error: imgs.error }, 400);
          if (!imgs.count) return json({ error: "A listing needs at least one photo" }, 400);
          sets.push("image_keys = ?");
          binds.push(imgs.keys);
          if (body.image_alts != null) { sets.push("image_alts = ?"); binds.push(normalizeImageAlts(imgs.keys, body.image_alts)); }
        } else if (body.image_alts != null) {
          sets.push("image_alts = ?");
          binds.push(normalizeImageAlts(lot.image_keys, body.image_alts));
        }
        if (body.shipping_type != null || body.shipping_method != null) {
          let shippingType = String(body.shipping_type || body.shipping_method || "flat").toLowerCase();
          if (!["flat", "free", "pickup"].includes(shippingType)) shippingType = "flat";
          sets.push("shipping_type = ?");
          binds.push(shippingType);
          if (shippingType !== "flat") { sets.push("shipping_cents = ?"); binds.push(0); }
        }
        if (body.shipping_cents != null || body.shipping_cost != null) {
          const cents = body.shipping_cents != null ? Math.max(0, parseInt(body.shipping_cents, 10) || 0) : Math.max(0, Math.round((parseFloat(body.shipping_cost) || 0) * 100));
          sets.push("shipping_cents = ?");
          binds.push(cents);
        }

        if (body.pickup_city != null) { sets.push("pickup_city = ?"); binds.push(String(body.pickup_city).trim().slice(0, 80) || null); }
        if (Object.prototype.hasOwnProperty.call(body, "handling_days") || Object.prototype.hasOwnProperty.call(body, "handling")) {
          const raw = body.handling_days != null ? body.handling_days : body.handling;
          if (raw == null || raw === "") { sets.push("handling_days = ?"); binds.push(null); }
          else {
            const h = parseHandlingDays(raw);
            if (h.error) return json({ error: h.error }, 400);
            sets.push("handling_days = ?"); binds.push(h.days);
          }
        }
        if (body.return_policy != null) { sets.push("return_policy = ?"); binds.push(parseReturnPolicy(body.return_policy)); }
        if (body.package_preset != null || body.package_length_in != null || body.package_width_in != null || body.package_height_in != null || body.package_weight_oz != null) {
          const pack = parsePackageFields(body);
          sets.push("package_preset = ?", "package_length_in = ?", "package_width_in = ?", "package_height_in = ?", "package_weight_oz = ?");
          binds.push(pack.package_preset, pack.package_length_in, pack.package_width_in, pack.package_height_in, pack.package_weight_oz);
        }
        // Feature 44: a preset id applies the preset after the other fields are saved; an empty one unlinks it.
        let editPreset = null, detachEdit = false;
        if (Object.prototype.hasOwnProperty.call(body, "shipping_preset_id")) {
          if (body.shipping_preset_id) {
            editPreset = await loadOwnPreset(env, userId, body.shipping_preset_id);
            if (!editPreset) return json({ error: "That shipping preset no longer exists. Pick another or enter shipping by hand." }, 400);
            if (!sets.length) sets.push("id = id");
          } else { detachEdit = true; if (!sets.length) sets.push("id = id"); }
        }
        if (Object.prototype.hasOwnProperty.call(body, "min_offer") || Object.prototype.hasOwnProperty.call(body, "min_offer_cents")) {
          if (lot.listing_type !== "fixed") return json({ error: "A minimum offer can only be set on buy-now listings" }, 400);
          sets.push("min_offer_cents = ?");
          binds.push(parseMinOffer(body));
        }
        if (Object.prototype.hasOwnProperty.call(body, "auto_relist_max")) {
          const type = body.listing_type || lot.listing_type || "auction";
          sets.push("auto_relist_max = ?");
          binds.push(type === "auction" ? parseAutoRelistMax(body.auto_relist_max) : 0);
        }
        let priceDropped = false;
        let oldPrice = Number(lot.current_bid) || 0;
        let newPrice = oldPrice;
        let parsedPrice = null;
        const capPrices = []; // Feature 67: every price this edit sets, checked against the new-seller cap below
        if (body.starting_bid != null && body.starting_bid !== "") parsedPrice = Math.round(Number(body.starting_bid));
        else if (body.current_bid != null && body.current_bid !== "" && body.price == null) parsedPrice = Math.round(Number(body.current_bid));
        else if (body.price != null && body.price !== "") parsedPrice = Math.round(parseFloat(body.price) * 100);
        if (parsedPrice != null) {
          if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) return json({ error: "Enter a valid price" }, 400);
          capPrices.push(parsedPrice);
          if (lot.listing_type !== "fixed") {
            const bidCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM bids WHERE lot_id = ?").bind(lot.id).first();
            if ((bidCount && bidCount.n) || (Number(lot.current_bid) || 0) !== (Number(lot.starting_bid) || 0)) {
              return json({ error: "You can't change the price of an auction that already has bids" }, 409);
            }
            sets.push("starting_bid = ?"); binds.push(parsedPrice);
            sets.push("current_bid = ?"); binds.push(parsedPrice);
          } else {
            newPrice = parsedPrice;
            sets.push("starting_bid = ?"); binds.push(parsedPrice);
            sets.push("current_bid = ?"); binds.push(parsedPrice);
            if (newPrice < oldPrice) {
              priceDropped = true;
              sets.push("previous_price = ?"); binds.push(oldPrice);
              sets.push("price_dropped_at = ?"); binds.push(now);
            } else {
              const prev = Number(lot.previous_price) || 0;
              if (!prev || newPrice >= prev) {
                sets.push("previous_price = ?"); binds.push(null);
                sets.push("price_dropped_at = ?"); binds.push(null);
              }
            }
          }
        }
        {
          // Feature 39: Buy It Now (auctions) and private offer thresholds (fixed price) must still fit the price.
          const isFixed = lot.listing_type === "fixed";
          const priceNow = parsedPrice != null ? parsedPrice : (isFixed ? Number(lot.current_bid) : Number(lot.starting_bid)) || 0;
          const rules = resolveLotRules(body, { listingType: isFixed ? "fixed" : "auction", price: priceNow, reserve: lot.reserve_price, current: lot });
          if (rules.error) return json({ error: rules.error + (parsedPrice != null && !rules.touched ? " Adjust it along with the new price." : "") }, 400);
          if (rules.touched) {
            if (rules.kind === "fixed") { sets.push("auto_accept_cents = ?", "auto_decline_cents = ?"); binds.push(rules.accept, rules.decline); }
            else { sets.push("buy_now_cents = ?"); binds.push(rules.buyNow); capPrices.push(rules.buyNow); }
          }
        }
        if (publishing) {
          const title = body.title != null ? String(body.title).trim() : String(lot.title || "").trim();
          if (!title) return json({ error: "Add a title before publishing" }, 400);
          const imgs = body.image_keys != null || body.image_key != null
            ? normalizeImageKeys(body.image_keys != null ? body.image_keys : body.image_key)
            : normalizeImageKeys(lot.image_keys);
          if (imgs.error) return json({ error: imgs.error }, 400);
          if (!imgs.count) return json({ error: "Add at least one photo before publishing" }, 400);
          sets.push("status = ?"); binds.push("active");
          if (lot.ends_at == null || Number(lot.ends_at) <= now) {
            const hours = Math.max(1, parseInt(body.hours, 10) || 0);
            const listingType = body.listing_type || lot.listing_type || "auction";
            const endsAt = body.ends_at || now + (listingType === "fixed" ? (hours ? hours * 3600 : 90 * 86400) : (hours ? hours * 3600 : 86400));
            sets.push("ends_at = ?"); binds.push(endsAt);
          }
        }
        if (scheduling) {
          const title = body.title != null ? String(body.title).trim() : String(lot.title || "").trim();
          if (!title || title === "Untitled draft") return json({ error: "Add a title before scheduling" }, 400);
          const imgs = body.image_keys != null || body.image_key != null
            ? normalizeImageKeys(body.image_keys != null ? body.image_keys : body.image_key)
            : normalizeImageKeys(lot.image_keys);
          if (imgs.error) return json({ error: imgs.error }, 400);
          if (!imgs.count) return json({ error: "Add at least one photo before scheduling" }, 400);
          sets.push("status = ?", "scheduled_at = ?", "scheduled_tz = ?", "ends_at = ?", "original_ends_at = ?");
          binds.push("scheduled", sched.at, sched.tz, sched.at + schedSpan, sched.at + schedSpan);
        }
        if (unschedule) { sets.push("status = ?", "scheduled_at = ?", "scheduled_tz = ?"); binds.push("draft", null, null); }
        if (publishing && lot.status === "scheduled") {
          // Publish now: the clock for an auction (or the 90 days of a fixed listing) starts now, and it counts as new.
          sets.push("ends_at = ?", "original_ends_at = ?", "created_at = ?");
          binds.push(now + schedSpan, now + schedSpan, now);
        }
        let stockEdit = null;
        {
          const priceNow = parsedPrice != null ? parsedPrice : Number(lot.current_bid) || 0;
          const keysNow = body.image_keys != null || body.image_key != null ? normalizeImageKeys(body.image_keys != null ? body.image_keys : body.image_key).keys : lot.image_keys;
          const stockIn = resolveStockInput(body, { listingType: lot.listing_type === "fixed" ? "fixed" : "auction", basePrice: priceNow, imageKeys: keysNow });
          if (stockIn.error) return json({ error: stockIn.error }, 400);
          if (stockIn.touched && stockIn.stock) capPrices.push(stockIn.stock.priceFrom, ...((stockIn.stock.rows || []).map((r) => r.price_cents)));
          if (stockIn.touched) {
            const wasClassic = lot.quantity == null;
            const nowClassic = !stockIn.stock.dims && stockIn.stock.quantity == null;
            if (soldOutStock && nowClassic) return json({ error: "Add stock to put this listing back on sale" }, 400);
            if (!(wasClassic && nowClassic)) {
              const floor = await stockEditTooLow(env, lot, stockIn.stock, now);
              if (floor) return json({ error: floor }, 400);
              stockEdit = stockIn.stock; if (!sets.length) sets.push("id = id");
            }
          }
          if (stockEdit == null && parsedPrice != null && parseDims(lot.variant_dims)) {
            // the cheapest in-stock price may move with the listing price
            const vs = await loadVariants(env, lot.id);
            const inStock = vs.filter((v) => Number(v.quantity) > 0);
            const prices = inStock.map((v) => (v.price_cents != null ? Number(v.price_cents) : parsedPrice));
            const from = prices.length && prices.some((p) => p !== parsedPrice) ? Math.min(...prices) : null;
            sets.push("price_from = ?"); binds.push(from);
          }
        }
        if (!sets.length) return json({ error: "No changes" }, 400);
        {
          // Feature 67: going live (publish or schedule) checks the price already on the listing too.
          if (publishing || scheduling) capPrices.push(lot.current_bid, lot.buy_now_cents, lot.reserve_price);
          const capErr = await newSellerPriceError(env, userId, capPrices);
          if (capErr) return json({ error: capErr, code: "new_seller_price_cap" }, 400);
        }
        if (body.title != null && !String(body.title).trim() && (lot.status !== "draft" || publishing)) return json({ error: "Title is required" }, 400);
        if (publishing || scheduling) {
          // Feature 66: an imported draft needs a category, a condition and a price chosen first.
          const impErr = importPublishError(lot, { category: body.category, condition: body.condition, starting_bid: parsedPrice });
          if (impErr) return json({ error: impErr, code: "import_incomplete" }, 400);
        }
        const mergedListing = {
          title: body.title != null ? body.title : lot.title,
          description: body.description != null ? body.description : lot.description,
          brand: body.brand != null ? body.brand : lot.brand,
          category: body.category != null ? body.category : lot.category,
          material: body.material != null ? body.material : lot.material,
        };
        const editScan = scanListing(mergedListing);
        if (editScan.hard) { await logGuardBlock(env, now, userId, editScan.hard); return json({ error: prohibitedBlockMessage(editScan.hard), help: PROHIBITED_HELP, code: "prohibited_item" }, 400); }
        if (publishing || scheduling) {
          const cap = await assertAccountCap(env, userId, now, "listing", { extraActive: lot.status === "scheduled" ? 0 : 1 });
          if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
        }
        const updated = await env.DB.prepare("UPDATE lots SET " + sets.join(", ") + ` WHERE id = ? AND seller_id = ? AND (status IN ('active', 'draft', 'scheduled')${soldOutStock ? " OR (status = 'sold' AND quantity IS NOT NULL)" : ""})`).bind(...binds, lot.id, userId).run();
        if (!updated.meta.changes) return json({ error: "Listing could not be updated" }, 409);
        try { await syncLotEffectivePrice(env, lot.id, now); } catch (_e) { /* price column arrives with migration 0056 */ }
        {
          const finalType = String(body.shipping_type || body.shipping_method || lot.shipping_type || "").toLowerCase();
          if (editPreset && finalType !== "pickup") await applyPresetToLot(env, await presetWithDefaultZip(env, editPreset, userId), lot.id, userId);
          else if (detachEdit || (editPreset && finalType === "pickup")) await detachPreset(env, lot.id, userId);
        }
        if (stockEdit) await env.DB.batch(stockWriteStatements(env, lot.id, stockEdit, await loadVariants(env, lot.id), now));
        if (body.image_key != null || body.image_keys != null) {
          const imgs = normalizeImageKeys(body.image_keys != null ? body.image_keys : body.image_key);
          if (imgs.keys) await syncLotImageDims(env, lot.id, imgs.keys, now, body);
        } else if (parseImageDims(body) && !(lot.image_width && lot.image_height)) {
          await syncLotImageDims(env, lot.id, lot.image_keys, now, body);
        }
        const fresh = await env.DB.prepare(`
          SELECT ${LOT_SELECT},
            EXISTS(SELECT 1 FROM favorites f WHERE f.lot_id = l.id AND f.user_id = ?) AS favorited
          FROM lots l LEFT JOIN users u ON u.id = l.seller_id
          WHERE l.id = ?
        `).bind(userId, lot.id).first();
        if (priceDropped && fresh) await notifyPriceDropFavoriters(env, now, fresh, oldPrice, newPrice);
        if (publishing && lot.status === "scheduled" && fresh) {
          const live = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
          if (live) await alertsForNewListing(env, now, live);
        }
        if (parsedPrice != null) forgetInsights(lot.seller_id);
        if (fresh) await reviewNewListing(env, now, fresh, editScan, userId);
        return json({ lot: fresh, price_dropped: priceDropped });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path.match(/^\/api\/sellers\/[^/]+\/sold$/) && request.method === "GET") {
      // Feature 56: paginated past sales for the public shop Sold tab. Cheaper than the full shop payload
      // (no reviews or profile). QA sellers stay hidden through listLots. Rows are not buyable.
      return publicGet(30, async () => {
        const sellerId = decodeURIComponent(path.split("/")[3]);
        let seller = await env.DB.prepare("SELECT id, is_demo FROM users WHERE id = ?").bind(sellerId).first();
        if (!seller) seller = await env.DB.prepare("SELECT id, is_demo FROM users WHERE LOWER(username) = LOWER(?)").bind(sellerId).first();
        if (!seller) return json({ error: "Seller not found" }, 404);
        if (!showDemo(env) && seller.is_demo) return json({ error: "Seller not found" }, 404);
        const viewer = await userIdFromRequest();
        const listUrl = new URL(url);
        listUrl.searchParams.set("seller_id", seller.id);
        listUrl.searchParams.set("type", "sold");
        if (!listUrl.searchParams.get("limit")) listUrl.searchParams.set("limit", "24");
        try {
          const result = await listLots(env, listUrl, viewer);
          return json({
            lots: (result.lots || []).map(shapeShopSoldItem).filter(Boolean),
            total: result.total,
            limit: result.limit,
            next_cursor: result.next_cursor,
            has_more: result.has_more,
          });
        } catch (e) {
          if (isD1Failure(e)) throw e;
          return json({ error: e.message }, 400);
        }
      });
    }
    if (path.match(/^\/api\/sellers\/[^/]+$/) && request.method === "GET") {
      return publicGet(30, async () => {
      const sellerId = decodeURIComponent(path.split("/")[3]);
      let seller = await env.DB.prepare("SELECT id, name, username, email, is_demo, deleted_at, created_at, bundle_tiers, bundle_shipping_cents, combined_ship, vacation_mode, vacation_until, badge_fast_shipper, badge_top_rated, avatar_key, shop_city, shop_bio, shop_policies, shop_shipping, shop_returns FROM users WHERE id = ?").bind(sellerId).first();
      if (!seller) seller = await env.DB.prepare("SELECT id, name, username, email, is_demo, deleted_at, created_at, bundle_tiers, bundle_shipping_cents, combined_ship, vacation_mode, vacation_until, badge_fast_shipper, badge_top_rated, avatar_key, shop_city, shop_bio, shop_policies, shop_shipping, shop_returns FROM users WHERE LOWER(username) = LOWER(?)").bind(sellerId).first();
      if (!seller) return json({ error: "Seller not found" }, 404);
      if (seller.deleted_at) return json({ error: "This member has deleted their account." }, 404);
      await ensureUsername(env, seller);
      const resolvedSellerId = seller.id;
      if (!showDemo(env) && seller.is_demo) return json({ error: "Seller not found" }, 404);
      const viewer = await userIdFromRequest();
      const listUrl = new URL(url);
      if (!listUrl.searchParams.get("seller_id") && !listUrl.searchParams.get("seller")) listUrl.searchParams.set("seller_id", resolvedSellerId);
      if (!listUrl.searchParams.get("status")) listUrl.searchParams.set("status", "active");
      try {
        const result = await listLots(env, listUrl, viewer);
        const [counts, rating, followRow, followingRow, blockedRow, reviewPage, shopMeta, shopSale] = await Promise.all([
          env.DB.prepare("SELECT SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END) AS sold FROM lots WHERE seller_id = ?").bind(resolvedSellerId).first(),
          ratingSummary(env, resolvedSellerId),
          env.DB.prepare("SELECT COUNT(*) AS n FROM follows WHERE seller_id = ?").bind(resolvedSellerId).first(),
          viewer ? env.DB.prepare("SELECT 1 AS ok FROM follows WHERE follower_id = ? AND seller_id = ?").bind(viewer, resolvedSellerId).first() : null,
          viewer ? env.DB.prepare("SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(viewer, resolvedSellerId).first() : null,
          env.DB.prepare(`SELECT r.id, r.order_id, r.reviewer_id, r.reviewee_id, r.role, r.rating, r.rating_item, r.rating_shipping, r.rating_comms, r.body, r.photo_key, r.reply, r.reply_at, r.reply_edited_at, r.reply_removed_at, r.is_demo, r.created_at, u.name AS reviewer_name,
              l.id AS lot_id, l.title AS lot_title, l.image_keys AS lot_image_keys
            FROM reviews r LEFT JOIN users u ON u.id = r.reviewer_id
            LEFT JOIN orders o ON o.id = r.order_id
            LEFT JOIN lots l ON l.id = o.lot_id
            WHERE r.reviewee_id = ? AND r.hidden_at IS NULL AND r.role = 'buyer' ${showDemo(env) ? "" : "AND COALESCE(r.is_demo, 0) = 0"} ORDER BY r.created_at DESC LIMIT 30`).bind(resolvedSellerId).all(),
          shopStats(env, resolvedSellerId, now),
          loadActiveSale(env, resolvedSellerId, now),
        ]);
        return json({
          seller: {
            id: seller.id, name: seller.name || seller.username || "Seller", username: seller.username,
            is_demo: seller.is_demo, member_since: seller.created_at,
            member_since_label: memberSinceLabel(seller.created_at),
            avatar_key: seller.avatar_key || null,
            city: seller.shop_city || null,
            bio: seller.shop_bio || "",
            policies: seller.shop_policies || "",
            shipping_note: seller.shop_shipping || "",
            returns_note: seller.shop_returns || "",
            last_active: (shopMeta && shopMeta.last_active) || "",
            last_active_at: (shopMeta && shopMeta.last_active_at) || null,
            response_time: (shopMeta && shopMeta.response_time) || "",
            cancellation: (shopMeta && shopMeta.cancellation) || null,
            badge_fast_shipper: !!seller.badge_fast_shipper, badge_top_rated: !!seller.badge_top_rated,
            away: isAwayRow(seller, now), away_until: isAwayRow(seller, now) ? seller.vacation_until : null,
            sale: publicSale(shopSale, now),
            bundle_tiers: bundleTiersOf(seller), bundle_shipping_cents: seller.bundle_shipping_cents != null ? seller.bundle_shipping_cents : null, combined_ship: rulesOf(seller.combined_ship),
            ...rating, follower_count: followRow?.n || 0, following: !!(followingRow && followingRow.ok), blocked: !!(blockedRow && blockedRow.ok),
          },
          reviews: shapeReviewReplies(reviewPage.results),
          active_count: counts?.active || 0, sold_count: counts?.sold || 0,
          ...result,
        });
      } catch (e) {
        if (isD1Failure(e)) throw e;
        return json({ error: e.message }, 400);
      }
    });
    }
    // Feature 66: import drafts from the seller's own listings on other sites. Never publishes.
    if (path === "/api/listings/import" && request.method === "POST") {
      try {
        const importer = await userIdFromRequest();
        if (!importer) return json({ error: "Sign in to import a listing" }, 401);
        const body = await request.json().catch(() => ({}));
        if (body.own !== true) return json({ error: "Please confirm this is your own listing and you own these photos.", code: "attest_required" }, 400);
        const urls = Array.isArray(body.urls) ? body.urls : (body.url ? [body.url] : []);
        if (!urls.length) return json({ error: "Paste a link to your listing." }, 400);
        if (urls.length > IMPORT_MAX_LINKS) return json({ error: `You can import up to ${IMPORT_MAX_LINKS} links at a time.` }, 400);
        const results = await importMany(env, importer, urls, now);
        const shaped = results.map((r) => (r.lot ? { ...r, lot: publicizeLots([r.lot], importer)[0] } : r));
        return json({ results: shaped, imported: shaped.filter((r) => r.ok && !r.duplicate).length });
      } catch (e) {
        return json({ error: "We couldn't read that page, you can still fill it in yourself.", fallback: true }, 502);
      }
    }
    if (path === "/api/lots" && request.method === "POST") {
      try {
        const sellerId = await userIdFromRequest();
        if (!sellerId) return json({ error: "Sign in to list an item" }, 401);
        if (!(await rateAllow(env, `lots:user:${sellerId}`, 20, 3600, now))) return tooMany();
        const body = await request.json();
        const id = crypto.randomUUID();
        const listingType = body.listing_type || "auction";
        const asDraft = !!(body.draft || body.status === "draft");
        // Feature 42(c): a go-live time in the seller's time zone (stored in UTC) holds the listing back until then.
        const sched = parseGoLive(body, now);
        if (sched && sched.error) return json({ error: sched.error }, 400);
        if (sched && asDraft) return json({ error: "Save a draft first, then schedule it from My listings" }, 400);
        const asScheduled = !!sched;
        if (asScheduled) {
          const have = await env.DB.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND status = 'scheduled'").bind(sellerId).first();
          if (have && Number(have.n) >= MAX_SCHEDULED_PER_SELLER) return json({ error: `You can have up to ${MAX_SCHEDULED_PER_SELLER} scheduled listings at once` }, 409);
        }
        const wantedSpan = body.ends_at ? Math.max(3600, Number(body.ends_at) - now) : null;
        const endsAt = asScheduled
          ? sched.at + (listingType === "fixed" ? 90 * 86400 : (wantedSpan || 86400))
          : (body.ends_at || (listingType === "fixed" || asDraft ? now + 90 * 86400 : now + 86400));
        const reserve = body.reserve_price != null && body.reserve_price !== "" ? Math.max(0, Math.round(Number(body.reserve_price))) : null;
        let shippingType = String(body.shipping_type || body.shipping_method || "flat").toLowerCase();
        if (!["flat", "free", "pickup"].includes(shippingType)) shippingType = "flat";
        const shippingCents = shippingType === "flat" ? Math.max(0, parseInt(body.shipping_cents, 10) || Math.round((parseFloat(body.shipping_cost) || 0) * 100)) : 0;
        const pickupCity = shippingType === "pickup" ? String(body.pickup_city || "").trim().slice(0, 80) || null : null;
        const handling = parseHandlingDays(body.handling_days != null ? body.handling_days : body.handling);
        if (handling && handling.error) return json({ error: handling.error }, 400);
        const returnPolicy = parseReturnPolicy(body.return_policy);
        let shipPreset = null;
        if (body.shipping_preset_id) {
          shipPreset = await loadOwnPreset(env, sellerId, body.shipping_preset_id);
          if (!shipPreset) return json({ error: "That shipping preset no longer exists. Pick another or enter shipping by hand." }, 400);
        }
        const minOffer = listingType === "fixed" ? parseMinOffer(body) : null;
        const imgs = normalizeImageKeys(body.image_key != null ? body.image_key : body.image_keys);
        if (imgs.error) return json({ error: imgs.error }, 400);
        if (!asDraft && !imgs.count) return json({ error: "A listing needs at least one photo" }, 400);
        const title = String(body.title || "").trim() || (asDraft ? "Untitled draft" : "");
        if (!asDraft && !title) return json({ error: "Title is required" }, 400);
        const category = body.category || "general";
        const condition = normalizeCondition(body.condition) || "good";
        const color = normalizeColor(body.color) || "";
        const material = normalizeMaterial(body.material) || "";
        { const wf = whoForError(body); if (wf) return json({ error: wf }, 400); }
        const measurements = String(body.measurements || "").trim().slice(0, 200);
        let size = String(body.size || "").trim().slice(0, 40);
        if (!size && measurements) size = extractStructuredSize(category, measurements) || "";
        const autoRelistMax = listingType === "auction" ? parseAutoRelistMax(body.auto_relist_max) : 0;
        const imageAlts = normalizeImageAlts(imgs.keys, body.image_alts);
        const lotRules = resolveLotRules(body, { listingType: listingType === "fixed" ? "fixed" : "auction", price: Math.round(Number(body.starting_bid)) || 100, reserve });
        if (lotRules.error) return json({ error: lotRules.error }, 400);
        const listingScan = scanListing({ title, description: body.description, brand: body.brand, category, material });
        if (listingScan.hard) { await logGuardBlock(env, now, sellerId, listingScan.hard); return json({ error: prohibitedBlockMessage(listingScan.hard), help: PROHIBITED_HELP, code: "prohibited_item" }, 400); }
        // Feature 41: quantity and variations (buy now only).
        const stockIn = resolveStockInput(body, { listingType: listingType === "fixed" ? "fixed" : "auction", basePrice: Math.round(Number(body.starting_bid)) || 100, imageKeys: imgs.keys });
        if (stockIn.error) return json({ error: stockIn.error }, 400);
        {
          // Feature 67: new sellers can't list over the price cap.
          const st = stockIn.stock || {};
          const capErr = await newSellerPriceError(env, sellerId, [Math.round(Number(body.starting_bid)) || 100, reserve, lotRules.buyNow, st.priceFrom, ...((st.rows || []).map((r) => r.price_cents))]);
          if (capErr) return json({ error: capErr, code: "new_seller_price_cap" }, 400);
        }
        if (!asDraft) {
          const cap = await assertAccountCap(env, sellerId, now, "listing", { extraActive: 1 });
          if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
        }
        const createDims = parseImageDims(body);
        await env.DB.prepare(`INSERT INTO lots (id, seller_id, title, description, brand, category, condition, size, shipping, shipping_type, shipping_cents, listing_type, starting_bid, current_bid, reserve_price, ends_at, original_ends_at, image_keys, image_alts, image_width, image_height, min_offer_cents, status, pickup_city, handling_days, return_policy, color, material, measurements, auto_relist_max, auto_relist_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, sellerId, title, body.description || "", body.brand || "", category, condition, size, body.shipping || "", shippingType, shippingCents, listingType, body.starting_bid || 100, body.starting_bid || 100, reserve, endsAt, endsAt, imgs.keys || null, imageAlts, createDims && createDims.width, createDims && createDims.height, minOffer, asDraft ? "draft" : (asScheduled ? "scheduled" : "active"), pickupCity, handling && handling.days || null, returnPolicy, color, material, measurements || null, autoRelistMax, 0).run();
        if (asScheduled) await env.DB.prepare("UPDATE lots SET scheduled_at = ?, scheduled_tz = ? WHERE id = ?").bind(sched.at, sched.tz, id).run();
        if (imgs.keys) await syncLotImageDims(env, id, imgs.keys, now, body);
        if (stockIn.touched && (stockIn.stock.dims || stockIn.stock.quantity != null)) await env.DB.batch(stockWriteStatements(env, id, stockIn.stock, [], now));
        try { await saveLotPackage(env, id, body); } catch (_e) { /* package columns may not exist yet during rollout */ }
        await saveWhoFor(env, id, body);
        if (shipPreset && shippingType !== "pickup") await applyPresetToLot(env, await presetWithDefaultZip(env, shipPreset, sellerId), id, sellerId);
        else if (shippingType !== "pickup") {
          // Feature 45: no preset, so the listing ships from the seller's profile default (when they set one).
          try { const z = await sellerShipFromZip(env, sellerId); if (z) await env.DB.prepare("UPDATE lots SET ship_from_zip = ? WHERE id = ? AND ship_from_zip IS NULL").bind(z, id).run(); } catch (_e) { /* column may not exist yet during rollout */ }
        }
        if (lotRules.touched) {
          await env.DB.prepare("UPDATE lots SET buy_now_cents = ?, auto_accept_cents = ?, auto_decline_cents = ? WHERE id = ?")
            .bind(lotRules.kind === "auction" ? lotRules.buyNow : null, lotRules.kind === "fixed" ? lotRules.accept : null, lotRules.kind === "fixed" ? lotRules.decline : null, id).run();
        }
        const createdLot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(id).first();
        try { await syncLotEffectivePrice(env, createdLot || id, now); } catch (_e) { /* price column arrives with migration 0056 */ }
        if (createdLot) await reviewNewListing(env, now, createdLot, listingScan, sellerId);
        if (createdLot && !asDraft && !asScheduled) {
          if (stockIn.touched && stockIn.stock.dims) createdLot.variant_sizes = stockIn.stock.rows.filter((r) => r.size && r.quantity > 0).map((r) => r.size);
          await notifySavedSearchMatches(env, now, createdLot);
          try {
            const lim = await loadAccountLimits(env, sellerId, now);
            await maybeQueueNewAccountAnomaly(env, now, sellerId, lim);
          } catch (_e) { /* anomaly queue is best-effort */ }
        }
        return json({ id, status: asDraft ? "draft" : (asScheduled ? "scheduled" : "created"), lot: createdLot });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    // ---- Feature 42(b): reserve a listing (or some units of it) for one buyer, 24 or 48 hours ----
    {
      const rv = path.match(/^\/api\/lots\/([^/]+)\/(reserve|release|reservations)$/);
      if (rv && (request.method === "POST" || (rv[2] === "reservations" && request.method === "GET"))) {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const lotId = decodeURIComponent(rv[1]);
        const op = rv[2];
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Listing not found" }, 404);
        const variantRows = parseDims(lot.variant_dims) ? await loadVariants(env, lot.id) : [];
        if (op === "reservations") {
          const view = await reservationView(env, lot, variantRows, userId, now);
          const mine = view.mine ? [view.mine] : [];
          return json({ reservations: lot.seller_id === userId ? (view.reservations || []) : mine, mine: view.mine, reserved: view.reserved }, 200, { "Cache-Control": "private, no-store" });
        }
        const body = await request.json().catch(() => ({}));
        const titleOf = (label, qty) => itemWithLine(lot.title, label, qty);
        if (op === "reserve") {
          if (lot.seller_id !== userId) return json({ error: "Only the seller can reserve a listing" }, 403);
          if (lot.listing_type !== "fixed") return json({ error: "Only buy-now listings can be reserved. Auctions are decided by bids." }, 400);
          if (lot.status !== "active") return json({ error: "Only an active listing can be reserved" }, 409);
          { const away = await awayError(env, userId, now); if (away) return json({ error: "You're in vacation mode, so buyers can't check out. Turn it off before you hold an item for someone.", seller_away: true }, 409); }
          const hours = parseInt(body.hours, 10) || 24;
          if (!RESERVE_HOURS.includes(hours)) return json({ error: "Choose 24 or 48 hours" }, 400);
          let buyerId = body.buyer_id ? String(body.buyer_id) : "";
          let offerId = null;
          let variantId = body.variant_id ? String(body.variant_id) : null;
          if (body.offer_id) {
            const off = await env.DB.prepare("SELECT * FROM offers WHERE id = ? AND lot_id = ?").bind(String(body.offer_id), lot.id).first();
            if (!off) return json({ error: "Offer not found for this listing" }, 404);
            if (off.status === "accepted") return json({ error: "That offer was accepted, so the item is already held for the buyer's checkout.", code: "offer_accepted" }, 409);
            if (off.status !== "pending") return json({ error: "That offer is no longer open" }, 409);
            const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM offer_items WHERE offer_id = ?").bind(off.id).first();
            if (n && Number(n.n) > 1) return json({ error: "Reserve each item of a bundle offer from its own conversation" }, 400);
            buyerId = off.buyer_id;
            offerId = off.id;
            if (off.variant_id) variantId = off.variant_id;
          }
          if (!buyerId) return json({ error: "Choose who to reserve it for" }, 400);
          if (buyerId === userId) return json({ error: "You can't reserve a listing for yourself" }, 400);
          const buyer = await env.DB.prepare("SELECT id, name FROM users WHERE id = ?").bind(buyerId).first();
          if (!buyer) return json({ error: "Buyer not found" }, 404);
          { const gr = await gateResponse(env, now, { actorId: userId, otherId: buyerId, action: "message" }); if (gr) return gr; }
          if (!offerId) {
            const talked = await env.DB.prepare(
              `SELECT 1 AS ok FROM messages WHERE lot_id = ? AND ((from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?)) LIMIT 1`
            ).bind(lot.id, buyerId, userId, userId, buyerId).first();
            const offered = talked ? null : await env.DB.prepare("SELECT 1 AS ok FROM offers WHERE lot_id = ? AND buyer_id = ? LIMIT 1").bind(lot.id, buyerId).first();
            if (!talked && !offered) return json({ error: "You can reserve a listing for someone who has messaged you about it or made an offer." }, 400);
          }
          const live = await env.DB.prepare("SELECT COUNT(*) AS n FROM reservations WHERE seller_id = ? AND status = 'active' AND expires_at > ?").bind(userId, now).first();
          if (live && Number(live.n) >= MAX_ACTIVE_PER_SELLER) return json({ error: `You can hold up to ${MAX_ACTIVE_PER_SELLER} reservations at once. Release one first.` }, 409);
          let variant = null;
          let qty = 1;
          if (isStocked(lot)) {
            const dims = parseDims(lot.variant_dims);
            if (dims) {
              if (!variantId) return json({ error: `Choose which ${dims.join(" and ").toLowerCase()} to reserve`, code: "variant_required" }, 400);
              variant = variantRows.find((v) => v.id === variantId) || null;
              if (!variant) return json({ error: "That option isn't available", code: "variant_required" }, 400);
            }
            qty = Math.max(1, Math.min(MAX_BUY_QTY, parseInt(body.quantity, 10) || 1));
          }
          const made = await createReservation(env, now, { lot, buyerId, hours, variant, quantity: qty, offerId });
          if (made.error) return json({ error: made.error, code: made.code }, made.status || 400);
          const label = variant ? variantLabel(parseDims(lot.variant_dims), variant) : null;
          const sellerRow = await env.DB.prepare("SELECT name, username FROM users WHERE id = ?").bind(userId).first();
          const sellerName = (sellerRow && (sellerRow.name || sellerRow.username)) || "The seller";
          await notify(env, now, {
            userId: buyerId, actorId: userId, type: "item_reserved",
            title: "Reserved for you",
            body: `${sellerName} is holding ${titleOf(label, qty)} for you for ${hours} hours. Buy it before the reservation ends.`,
            link: "/item/" + encodeURIComponent(lot.id), entityType: "reservation", entityId: made.id, eventKey: `item_reserved:${made.id}`,
          });
          try {
            await postThreadEvent(env, { id: `msg_resv_${made.id}`, lotId: lot.id, fromUser: userId, toUser: buyerId, kind: "system", now,
              body: `Reserved for ${buyer.name || "the buyer"} for ${hours} hours${label ? ` (${label}${qty > 1 ? ` × ${qty}` : ""})` : qty > 1 ? ` (${qty} units)` : ""}. Only they can buy it until then.` });
            await unarchiveThread(env, { userId: buyerId, otherId: userId, lotId: lot.id });
          } catch (_e) { /* never block a reservation on messaging */ }
          const row = await env.DB.prepare("SELECT r.*, u.name AS buyer_name FROM reservations r LEFT JOIN users u ON u.id = r.buyer_id WHERE r.id = ?").bind(made.id).first();
          return json({ status: "reserved", reservation: publicReservation({ ...row, variant_label: label }) }, 201);
        }
        // release
        const live = await activeReservations(env, lot.id, now);
        let target = null;
        if (body.reservation_id) target = live.find((r) => r.id === String(body.reservation_id)) || null;
        else if (body.buyer_id) target = live.find((r) => r.buyer_id === String(body.buyer_id)) || null;
        else if (live.length === 1) target = live[0];
        else if (lot.seller_id !== userId) target = live.find((r) => r.buyer_id === userId) || null;
        if (!target) return json({ error: live.length > 1 ? "Say which reservation to release" : "There is no active reservation to release" }, live.length > 1 ? 400 : 404);
        const byBuyer = target.buyer_id === userId;
        if (lot.seller_id !== userId && !byBuyer) return json({ error: "Only the seller or the reserved buyer can release it" }, 403);
        const done = await releaseReservation(env, now, target.id);
        if (!done) return json({ error: "That reservation already ended" }, 409);
        const otherId = byBuyer ? lot.seller_id : target.buyer_id;
        await notify(env, now, {
          userId: otherId, actorId: userId, type: "reservation_released",
          title: byBuyer ? "A buyer released their reservation" : "Reservation released",
          body: byBuyer ? `${lot.title || "Your listing"} is back on sale for everyone.` : `The seller released the reservation on ${lot.title || "the listing"}. Anyone can buy it now.`,
          link: byBuyer ? "/account/listings" : "/item/" + encodeURIComponent(lot.id), entityType: "reservation", entityId: target.id, eventKey: `reservation_released:${target.id}`,
        });
        try {
          await postThreadEvent(env, { id: `msg_resv_rel_${target.id}`, lotId: lot.id, fromUser: userId, toUser: otherId, kind: "system", now,
            body: byBuyer ? "The buyer released the reservation. The listing is available to everyone again." : "The seller released the reservation. The listing is available to everyone again." });
        } catch (_e) { /* best-effort */ }
        return json({ status: "released", id: target.id });
      }
    }
    const lotAction = path.match(/^\/api\/lots\/([^/]+)\/(duplicate|sold-elsewhere|publish|unpublish)$/);
    if (lotAction && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const lotId = lotAction[1];
        const action = lotAction[2];
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Listing not found" }, 404);
        if (lot.seller_id !== userId) return json({ error: "Only the seller can do that" }, 403);
        if (action === "duplicate") {
          const title = String(lot.title || "Listing").replace(/^\s*Copy of\s+/i, "").slice(0, 100);
          const id = await insertListingCopy(env, now, lot, {
            title, status: "draft", listingType: lot.listing_type || "auction",
            starting: lot.starting_bid || 100, reserve: lot.reserve_price || null,
            endsAt: now + 90 * 86400, copyImages: true,
            autoRelistMax: lot.listing_type === "fixed" ? 0 : lot.auto_relist_max, autoRelistCount: 0,
          });
          const copy = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(id).first();
          return json({ id, status: "draft", lot: copy });
        }
        const guards = await listingGuards(env, lot.id);
        if (action === "sold-elsewhere") {
          if (lot.status !== "active") return json({ error: "Only an active listing can be marked sold elsewhere" }, 409);
          if (guards.has_bids) return json({ error: "A listing with bids can't be marked sold elsewhere" }, 409);
          if (guards.has_active_order) return json({ error: "This listing has an active order and can't be marked sold elsewhere" }, 409);
          const r = await env.DB.prepare("UPDATE lots SET status = 'sold', closed_reason = 'sold_elsewhere' WHERE id = ? AND seller_id = ? AND status = 'active'").bind(lot.id, userId).run();
          if (!r.meta.changes) return json({ error: "Listing could not be updated" }, 409);
          try {
            const { results: offers } = await env.DB.prepare("SELECT id FROM offers WHERE lot_id = ? AND status = 'pending'").bind(lot.id).all();
            for (const o of offers || []) {
              await env.DB.prepare("UPDATE offers SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
            }
          } catch (_e) {}
          const fresh = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
          return json({ lot: fresh, status: "sold_elsewhere" });
        }
        if (action === "publish") {
          if (lot.status !== "draft" && lot.status !== "scheduled") return json({ error: "Only a draft or a scheduled listing can be published" }, 409);
          if (!String(lot.title || "").trim() || lot.title === "Untitled draft") return json({ error: "Add a title before publishing" }, 400);
          { const impErr = importPublishError(lot); if (impErr) return json({ error: impErr, code: "import_incomplete" }, 400); }
          const imgs = normalizeImageKeys(lot.image_keys);
          if (!imgs.count) return json({ error: "Add at least one photo before publishing" }, 400);
          const pubScan = scanListing(listingFieldsOf(lot));
          if (pubScan.hard) { await logGuardBlock(env, now, userId, pubScan.hard); return json({ error: prohibitedBlockMessage(pubScan.hard), help: PROHIBITED_HELP, code: "prohibited_item" }, 400); }
          if (lot.status === "scheduled") {
            // Publish now: the scheduled listing already counted against the account cap.
            const went = await goLiveLot(env, now, lot, { manual: true });
            if (!went) return json({ error: "Listing could not be published" }, 409);
            const live = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
            if (live) await reviewNewListing(env, now, live, pubScan, userId);
            return json({ lot: live, status: "created" });
          }
          {
            // Feature 67: a draft over the new-seller price cap can't go live.
            const capErr = await newSellerPriceError(env, userId, [lot.current_bid, lot.starting_bid, lot.buy_now_cents, lot.reserve_price, lot.price_from]);
            if (capErr) return json({ error: capErr, code: "new_seller_price_cap" }, 400);
          }
          const cap = await assertAccountCap(env, userId, now, "listing", { extraActive: 1 });
          if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
          const body = await request.json().catch(() => ({}));
          const hours = Math.max(1, parseInt(body.hours, 10) || 0);
          const listingType = lot.listing_type || "auction";
          const endsAt = body.ends_at || now + (listingType === "fixed" ? (hours > 1 ? hours * 3600 : 90 * 86400) : (hours > 1 ? hours * 3600 : 86400));
          await env.DB.prepare("UPDATE lots SET status = 'active', ends_at = ? WHERE id = ? AND seller_id = ? AND status = 'draft'").bind(endsAt, lot.id, userId).run();
          const createdLot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
          if (createdLot) {
            await reviewNewListing(env, now, createdLot, pubScan, userId);
            await notifySavedSearchMatches(env, now, createdLot);
          }
          return json({ lot: createdLot, status: "created" });
        }
        if (action === "unpublish") {
          if (lot.status !== "active") return json({ error: "Only an active listing can be moved to drafts" }, 409);
          if (guards.has_bids) return json({ error: "A listing with bids can't be moved to drafts" }, 409);
          if (guards.has_active_order) return json({ error: "This listing has an active order and can't be moved to drafts" }, 409);
          const r = await env.DB.prepare("UPDATE lots SET status = 'draft', closed_reason = NULL WHERE id = ? AND seller_id = ? AND status = 'active'").bind(lot.id, userId).run();
          if (!r.meta.changes) return json({ error: "Listing could not be updated" }, 409);
          try {
            const { results: offers } = await env.DB.prepare("SELECT id FROM offers WHERE lot_id = ? AND status = 'pending'").bind(lot.id).all();
            for (const o of offers || []) {
              await env.DB.prepare("UPDATE offers SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
            }
          } catch (_e) {}
          const fresh = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
          return json({ lot: fresh, status: "draft" });
        }
        return json({ error: "Unknown action" }, 404);
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path.match(/^\/api\/lots\/[^/]+$/) && request.method === "DELETE") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const lotId = path.split("/")[3];
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Listing not found" }, 404);
        if (lot.seller_id !== userId) return json({ error: "Only the seller can delete this listing" }, 403);
        const guards = await listingGuards(env, lot.id);
        if (guards.has_bids) return json({ error: "A listing with bids can't be deleted" }, 409);
        if (guards.has_active_order) return json({ error: "This listing has an active order and can't be deleted" }, 409);
        await env.DB.prepare("UPDATE lots SET status = 'deleted' WHERE id = ? AND seller_id = ?").bind(lot.id, userId).run();
        try { await env.DB.prepare("UPDATE reservations SET status = 'released', ended_at = ? WHERE lot_id = ? AND status = 'active'").bind(now, lot.id).run(); } catch (_e) {}
        try { await env.DB.prepare("DELETE FROM favorites WHERE lot_id = ?").bind(lot.id).run(); } catch (_e) {}
        return json({ ok: true, status: "deleted" });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/search/suggest" && request.method === "GET") {
      try {
        const hit = await matchPublicCatalog();
        if (hit) return hit;
        const q = (url.searchParams.get("q") || "").trim().slice(0, 40);
        if (q.length < 2) return json({ suggestions: [] }, 200, catalogCacheHeaders());
        if (!(await rateAllow(env, `suggest:ip:${clientIp}`, 60, 60, now))) return tooMany();
        const like = "%" + escapeLike(q) + "%";
        const demoSql = (showDemo(env) ? "" : "AND COALESCE(u.is_demo, 0) = 0") + qaHideSql(env, "u");
        const { results: titles } = await env.DB.prepare(
          `SELECT l.id, l.title FROM lots l LEFT JOIN users u ON u.id = l.seller_id
           WHERE l.status = 'active' ${demoSql} AND NOT ${awayHideSql("u")} AND LOWER(l.title) LIKE LOWER(?) ESCAPE '\\'
           ORDER BY l.created_at DESC LIMIT 5`
        ).bind(like).all();
        const { results: brands } = await env.DB.prepare(
          `SELECT DISTINCT l.brand AS brand FROM lots l LEFT JOIN users u ON u.id = l.seller_id
           WHERE l.status = 'active' ${demoSql} AND NOT ${awayHideSql("u")} AND TRIM(COALESCE(l.brand,'')) != '' AND LOWER(l.brand) LIKE LOWER(?) ESCAPE '\\'
           LIMIT 5`
        ).bind(like).all();
        const { results: cats } = await env.DB.prepare(
          `SELECT DISTINCT l.category AS category FROM lots l LEFT JOIN users u ON u.id = l.seller_id
           WHERE l.status = 'active' ${demoSql} AND NOT ${awayHideSql("u")} AND TRIM(COALESCE(l.category,'')) != '' AND LOWER(l.category) LIKE LOWER(?) ESCAPE '\\'
           LIMIT 5`
        ).bind(like).all();
        const suggestions = [];
        const seen = new Set();
        const push = (item) => {
          const k = item.type + ":" + String(item.text).toLowerCase();
          if (seen.has(k)) return;
          seen.add(k);
          suggestions.push(item);
        };
        for (const b of brands || []) if (b.brand) push({ type: "brand", text: b.brand });
        for (const c of cats || []) if (c.category) push({ type: "category", text: c.category });
        for (const t of titles || []) if (t.title) push({ type: "title", text: t.title, lot_id: t.id });
        return await cachePublicJson({ suggestions: suggestions.slice(0, 8) });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/home-personal" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      try {
        const data = await loadHomePersonal(env, userId, { listSelect: LOT_LIST_SELECT, publicizeLots, showDemo: showDemo(env) });
        return json(data);
      } catch (e) {
        return json({ because: null, error: e.message });
      }
    }
    if (path === "/api/recent-views" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      try {
        const { results } = await env.DB.prepare(
          `SELECT ${LOT_LIST_SELECT}, rv.viewed_at
           FROM recent_views rv
           JOIN lots l ON l.id = rv.lot_id
           LEFT JOIN users u ON u.id = l.seller_id
           WHERE rv.user_id = ? AND l.status IN ('active', 'sold', 'ended')
           ORDER BY rv.viewed_at DESC LIMIT 24`
        ).bind(userId).all();
        return json({ lots: publicizeLots(results || [], userId) });
      } catch (e) {
        return json({ lots: [], error: e.message });
      }
    }
    if (path === "/api/recent-views" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const body = await request.json().catch(() => ({}));
      const ids = body.lot_ids || (body.lot_id ? [body.lot_id] : []);
      for (const id of ids.slice(0, 40)) {
        try { await recordRecentView(env, userId, String(id), now); } catch (_e) {}
      }
      return json({ ok: true });
    }
    if (path === "/api/recent-views" && request.method === "DELETE") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      try { await env.DB.prepare("DELETE FROM recent_views WHERE user_id = ?").bind(userId).run(); } catch (_e) {}
      return json({ ok: true });
    }
    if (path === "/api/recent-searches" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ searches: [] });
      try {
        const { results } = await env.DB.prepare(
          "SELECT query, searched_at FROM recent_searches WHERE user_id = ? ORDER BY searched_at DESC LIMIT 12"
        ).bind(userId).all();
        return json({ searches: results || [] });
      } catch (e) {
        return json({ searches: [] });
      }
    }
    if (path === "/api/recent-searches" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const body = await request.json().catch(() => ({}));
      await recordRecentSearch(env, userId, body.query, now);
      return json({ ok: true });
    }
    if (path === "/api/recent-searches" && request.method === "DELETE") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const q = (url.searchParams.get("q") || "").trim();
      if (q) await env.DB.prepare("DELETE FROM recent_searches WHERE user_id = ? AND query = ?").bind(userId, q).run();
      else await env.DB.prepare("DELETE FROM recent_searches WHERE user_id = ?").bind(userId).run();
      return json({ ok: true });
    }
    if (path === "/api/shop/sale" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      return json(await currentShopSale(env, { userId, now }));
    }
    if (path === "/api/shop/sale" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const body = await request.json().catch(() => ({}));
        const out = await startShopSale(env, {
          userId, body, now,
          onPriceDrop: (lot, oldP, newP) => notifyPriceDropFavoriters(env, now, lot, oldP, newP),
        });
        if (out.error) return json({ error: out.error, sale: out.sale || undefined }, out.status || 400);
        return json(out);
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if ((path === "/api/shop/sale" && request.method === "DELETE") || (path === "/api/shop/sale/end" && request.method === "POST")) {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const out = await endShopSale(env, { userId, now });
      if (out.error) return json({ error: out.error }, out.status || 400);
      return json(out);
    }
    if (path === "/api/my-lots" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const { results } = await env.DB.prepare(`
        SELECT l.*,
          (SELECT COUNT(*) FROM bids WHERE lot_id = l.id) AS bid_count,
          (SELECT COUNT(*) FROM favorites f WHERE f.lot_id = l.id) AS favorite_count,
          (SELECT o.status FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = l.id AND o.status != 'refunded' LIMIT 1) AS order_status,
          (SELECT o.id FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = l.id AND o.status != 'refunded' LIMIT 1) AS order_id,
          CASE WHEN COALESCE(l.listing_type, '') != 'fixed' AND l.relisted_to IS NULL AND l.quantity IS NULL THEN
            CASE WHEN l.status = 'ended' AND l.closed_reason = 'reserve_not_met' AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.lot_id = l.id) THEN 'reserve_not_met'
                 WHEN l.status = 'sold' AND (SELECT o.cancel_reason FROM orders o WHERE o.lot_id = l.id AND o.stock_line IS NULL ORDER BY o.created_at DESC LIMIT 1) = 'nonpayment' THEN 'nonpayment' END
          END AS sc_kind,
          CASE WHEN COALESCE(l.listing_type, '') != 'fixed' AND l.status IN ('ended', 'sold') THEN
            (SELECT s.id FROM second_chance_offers s WHERE s.lot_id = l.id AND s.status = 'pending' AND s.expires_at > ?2 LIMIT 1) END AS sc_offer_id,
          CASE WHEN COALESCE(l.listing_type, '') != 'fixed' AND l.status IN ('ended', 'sold') THEN
            (SELECT s.expires_at FROM second_chance_offers s WHERE s.lot_id = l.id AND s.status = 'pending' AND s.expires_at > ?2 LIMIT 1) END AS sc_offer_expires
        FROM lots l WHERE l.seller_id = ?1 AND COALESCE(l.status, 'active') != 'deleted'
        ORDER BY l.created_at DESC LIMIT 200
      `).bind(userId, now).all();
      const lots = [];
      for (const l of results) {
        const hasBids = Number(l.bid_count) > 0;
        const hasOrder = !!l.order_id;
        lots.push({
          ...l,
          can_relist: !l.sc_offer_id && await canRelistLot(env, l),
          can_second_chance: !!l.sc_kind && !l.sc_offer_id,
          can_edit: (l.status === "active" || l.status === "draft" || l.status === "scheduled") && !hasBids,
          can_delete: !hasBids && !hasOrder,
          can_sold_elsewhere: l.status === "active" && !hasBids && !hasOrder,
          can_publish: l.status === "draft" || l.status === "scheduled",
          can_unschedule: l.status === "scheduled",
          scheduled_label: l.status === "scheduled" && l.scheduled_at ? formatInZone(l.scheduled_at, l.scheduled_tz) : null,
          can_draft: l.status === "active" && !hasBids && !hasOrder,
          health: listingHealth(l),
        });
      }
      let usage = { used: 0, oldest: null };
      try { usage = await countRecentRefreshes(env, userId, now); } catch (_e) { /* optional */ }
      try { await hydrateSales(env, lots, now); } catch (_e) { /* sale tags are optional */ }
      const mine = publicizeLots(lots, userId);
      for (const l of mine) attachRefresh(l, usage, now);
      return json({ lots: mine });
    }
    if (path === "/api/my-lots.csv" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const { results } = await env.DB.prepare(`
        SELECT l.id, l.title, l.current_bid, l.starting_bid, l.status, l.views, l.created_at,
          (SELECT COUNT(*) FROM favorites f WHERE f.lot_id = l.id) AS favorite_count
        FROM lots l WHERE l.seller_id = ? AND COALESCE(l.status, 'active') != 'deleted'
        ORDER BY l.created_at DESC LIMIT 500
      `).bind(userId).all();
      const csv = listingsCsv(results || [], { origin: String(env.SITE_URL || "https://lot-ly.com") });
      return new Response(csv, {
        status: 200,
        headers: { ...cors, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=lot-ly-listings.csv", "Cache-Control": "no-store" },
      });
    }
    if (path === "/api/my-lots/bulk" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const parsed = parseBulkBody(await request.json().catch(() => ({})));
        if (parsed.error) return json({ error: parsed.error }, 400);
        const ph = parsed.ids.map(() => "?").join(",");
        const { results } = await env.DB.prepare(`SELECT * FROM lots WHERE seller_id = ? AND id IN (${ph})`).bind(userId, ...parsed.ids).all();
        const byId = Object.fromEntries((results || []).map((l) => [l.id, l]));
        const updated = [];
        const errors = [];
        let priceDroppedN = 0;
        // Feature 44: one preset, many listings.
        if (parsed.action === "shipping_preset") {
          const preset = await loadOwnPreset(env, userId, parsed.presetId);
          if (!preset) return json({ error: "Shipping preset not found" }, 404);
          const mine = parsed.ids.filter((id) => byId[id] && byId[id].status !== "deleted");
          const res = await applyPresetToLots(env, preset, mine.map((id) => byId[id]), userId);
          for (const id of parsed.ids) if (!byId[id] || byId[id].status === "deleted") res.errors.push({ id, error: "Listing not found" });
          return json({ ok: res.errors.length === 0, updated: res.updated.map((id) => ({ id, status: byId[id].status })), errors: res.errors, price_dropped: 0 });
        }
        for (const id of parsed.ids) {
          const lot = byId[id];
          if (!lot) { errors.push({ id, error: "Listing not found" }); continue; }
          if (lot.status === "deleted") { errors.push({ id, error: "Listing was already deleted" }); continue; }
          try {
            if (parsed.action === "price") {
              if (lot.status !== "active" && lot.status !== "draft") { errors.push({ id, error: "Only active or draft listings can change price" }); continue; }
              const guards = await listingGuards(env, lot.id);
              if (lot.listing_type !== "fixed" && (guards.has_bids || (Number(lot.current_bid) || 0) !== (Number(lot.starting_bid) || 0))) {
                errors.push({ id, error: "You can't change the price of an auction that already has bids" }); continue;
              }
              const { oldPrice, newPrice } = nextBulkPrice(lot, parsed.price);
              if (newPrice === oldPrice) { updated.push({ id, status: lot.status, price: newPrice }); continue; }
              if (newPrice > oldPrice) {
                const capErr = await newSellerPriceError(env, userId, [newPrice]);
                if (capErr) { errors.push({ id, error: capErr }); continue; }
              }
              {
                const fits = lot.listing_type === "fixed"
                  ? parseOfferRules(lot.auto_accept_cents, lot.auto_decline_cents, newPrice)
                  : (lot.buy_now_cents ? parseBuyNow(lot.buy_now_cents, { startingBid: newPrice, reserve: lot.reserve_price }) : {});
                if (fits.error) { errors.push({ id, error: "The new price doesn't fit this listing's " + (lot.listing_type === "fixed" ? "auto-accept / auto-decline limits" : "Buy It Now price") + ". Edit the listing to adjust them." }); continue; }
              }
              const sets = ["starting_bid = ?", "current_bid = ?"];
              const binds = [newPrice, newPrice];
              const dropped = lot.status === "active" && lot.listing_type === "fixed" && newPrice < oldPrice;
              if (dropped) { sets.push("previous_price = ?", "price_dropped_at = ?"); binds.push(oldPrice, now); }
              const r = await env.DB.prepare(`UPDATE lots SET ${sets.join(", ")} WHERE id = ? AND seller_id = ? AND status IN ('active', 'draft')`).bind(...binds, lot.id, userId).run();
              if (!r.meta.changes) { errors.push({ id, error: "Listing could not be updated" }); continue; }
              try { await syncLotEffectivePrice(env, lot.id, now); } catch (_e) { /* price column arrives with migration 0056 */ }
              if (dropped) {
                const fresh = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lot.id).first();
                if (fresh) await notifyPriceDropFavoriters(env, now, fresh, oldPrice, newPrice);
                priceDroppedN++;
              }
              updated.push({ id, status: lot.status, price: newPrice, price_dropped: dropped });
              continue;
            }
            if (parsed.action === "sold_elsewhere" || parsed.action === "draft" || parsed.action === "delete") {
              const guards = await listingGuards(env, lot.id);
              if (guards.has_bids) { errors.push({ id, error: "A listing with bids can't be updated that way" }); continue; }
              if (guards.has_active_order) { errors.push({ id, error: "This listing has an active order" }); continue; }
              if (parsed.action === "sold_elsewhere") {
                if (lot.status !== "active") { errors.push({ id, error: "Only an active listing can be marked sold elsewhere" }); continue; }
                const r = await env.DB.prepare("UPDATE lots SET status = 'sold', closed_reason = 'sold_elsewhere' WHERE id = ? AND seller_id = ? AND status = 'active'").bind(lot.id, userId).run();
                if (!r.meta.changes) { errors.push({ id, error: "Listing could not be updated" }); continue; }
                try {
                  const { results: offers } = await env.DB.prepare("SELECT id FROM offers WHERE lot_id = ? AND status = 'pending'").bind(lot.id).all();
                  for (const o of offers || []) await env.DB.prepare("UPDATE offers SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
                } catch (_e) {}
                updated.push({ id, status: "sold" });
              } else if (parsed.action === "draft") {
                if (lot.status !== "active") { errors.push({ id, error: "Only an active listing can be moved to drafts" }); continue; }
                const r = await env.DB.prepare("UPDATE lots SET status = 'draft', closed_reason = NULL WHERE id = ? AND seller_id = ? AND status = 'active'").bind(lot.id, userId).run();
                if (!r.meta.changes) { errors.push({ id, error: "Listing could not be updated" }); continue; }
                try {
                  const { results: offers } = await env.DB.prepare("SELECT id FROM offers WHERE lot_id = ? AND status = 'pending'").bind(lot.id).all();
                  for (const o of offers || []) await env.DB.prepare("UPDATE offers SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
                } catch (_e) {}
                updated.push({ id, status: "draft" });
              } else {
                await env.DB.prepare("UPDATE lots SET status = 'deleted' WHERE id = ? AND seller_id = ?").bind(lot.id, userId).run();
                try { await env.DB.prepare("DELETE FROM favorites WHERE lot_id = ?").bind(lot.id).run(); } catch (_e) {}
                updated.push({ id, status: "deleted" });
              }
            }
          } catch (e) {
            errors.push({ id, error: e.message || "Could not update" });
          }
        }
        return json({ ok: errors.length === 0, updated, errors, price_dropped: priceDroppedN });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    {
      const rm = path.match(/^\/api\/lots\/([^/]+)\/relist$/);
      if (rm && request.method === "POST") {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in to relist" }, 401);
          const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(rm[1]).first();
          if (!lot) return json({ error: "Listing not found" }, 404);
          if (lot.seller_id !== userId) return json({ error: "Only the seller can relist this item" }, 403);
          if (!(await canRelistLot(env, lot))) {
            if (lot.relisted_to) return json({ error: "This listing was already relisted", relisted_to: lot.relisted_to }, 409);
            return json({ error: "Only ended unsold or refunded listings can be relisted" }, 409);
          }
          const body = await request.json().catch(() => ({}));
          const opts = parseRelistOptions(body, lot, now);
          if (opts.error) return json({ error: opts.error }, 400);
          const relistScan = scanListing(listingFieldsOf(lot));
          if (relistScan.hard) { await logGuardBlock(env, now, userId, relistScan.hard); return json({ error: prohibitedBlockMessage(relistScan.hard), help: PROHIBITED_HELP, code: "prohibited_item" }, 400); }
          {
            // Feature 67: new sellers can't relist over the price cap either.
            const capErr = await newSellerPriceError(env, userId, [opts.starting, opts.reserve, lot.buy_now_cents]);
            if (capErr) return json({ error: capErr, code: "new_seller_price_cap" }, 400);
          }
          const cap = await assertAccountCap(env, userId, now, "listing", { extraActive: 1 });
          if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
          const id = await insertListingCopy(env, now, lot, {
            listingType: opts.listingType, starting: opts.starting, reserve: opts.reserve, endsAt: opts.endsAt,
            status: "active", relistedFrom: lot.id, autoRelistMax: opts.autoRelistMax, autoRelistCount: 0,
          });
          const linked = await env.DB.prepare("UPDATE lots SET relisted_to = ? WHERE id = ? AND relisted_to IS NULL").bind(id, lot.id).run();
          if (!linked.meta.changes) {
            await env.DB.prepare("UPDATE lots SET status = 'ended' WHERE id = ? AND status = 'active' AND relisted_from = ?").bind(id, lot.id).run();
            const again = await env.DB.prepare("SELECT relisted_to FROM lots WHERE id = ?").bind(lot.id).first();
            return json({ error: "This listing was already relisted", relisted_to: again && again.relisted_to }, 409);
          }
          const relistedLot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(id).first();
          if (relistedLot) {
            await reviewNewListing(env, now, relistedLot, relistScan, userId);
            await notifySavedSearchMatches(env, now, relistedLot);
          }
          return json({ id, status: "relisted", relisted_from: lot.id });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }
    {
      // Spotlight: use one free credit on an active listing (3 days). Paid Spotlights wait on Stripe.
      const sp = path.match(/^\/api\/lots\/([^/]+)\/spotlight$/);
      if (sp && request.method === "POST") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to Spotlight this listing" }, 401);
        if (!(await rateAllow(env, `spotlight:${userId}`, 20, 3600, now))) return tooMany();
        const body = await readJson().catch(() => ({}));
        if (body && body.pay) {
          return json({ error: "Buying Spotlights is coming soon.", coming_soon: true, price_cents: SPOTLIGHT_PRICE_CENTS }, 503);
        }
        const out = await useCredit(env, { userId, lotId: decodeURIComponent(sp[1]), now });
        if (out.error) return json(out, out.status);
        return json(out);
      }
    }
    {
      const rf = path.match(/^\/api\/lots\/([^/]+)\/refresh$/);
      if (rf && request.method === "POST") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to refresh this listing" }, 401);
        const out = await refreshListing(env, { userId, lotId: rf[1], now });
        if (out.error) {
          const headers = out.retry_after ? { "Retry-After": String(Math.min(86400, out.retry_after)) } : undefined;
          return json({
            error: out.error,
            can_refresh: out.can_refresh,
            refresh_next_at: out.refresh_next_at,
            refresh_remaining: out.refresh_remaining,
            refresh_label: out.refresh_label,
          }, out.status, headers);
        }
        return json(out);
      }
    }
    {
      const qs = path.match(/^\/api\/lots\/([^/]+)\/questions(?:\/([^/]+)(?:\/(answer))?)?$/);
      if (qs) {
        const lotId = decodeURIComponent(qs[1]);
        const questionId = qs[2] ? decodeURIComponent(qs[2]) : null;
        const isAnswer = qs[3] === "answer";
        if (!questionId && request.method === "GET") {
          const viewerId = await userIdFromRequest();
          const admin = viewerId ? await isAdmin(viewerId) : false;
          const out = await listQuestions(env, { lotId, viewerId, isAdmin: admin });
          if (out.error) return json({ error: out.error }, out.status);
          return json(out, 200, { "Cache-Control": "private, no-store" });
        }
        if (!questionId && request.method === "POST") {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in to ask a question" }, 401);
          if (!(await rateAllow(env, `questions:user:${userId}`, 8, 3600, now))) return tooMany();
          if (!(await rateAllow(env, `questions:ip:${clientIp}`, 12, 3600, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          const u = await env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?").bind(userId).first();
          const out = await askQuestion(env, { userId, lotId, body, now, verified: !!(u && u.email_verified_at) });
          if (out.error) return json({ error: out.error, code: out.code || undefined }, out.status, out.status === 429 ? { "Retry-After": "60" } : undefined);
          if (out.notify) await notify(env, now, out.notify);
          return json({ question: out.question }, 201);
        }
        if (questionId && isAnswer && request.method === "POST") {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          if (!(await rateAllow(env, `questions:answer:${userId}`, 20, 3600, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          const out = await answerQuestion(env, { userId, questionId, body, now });
          if (out.error) return json({ error: out.error }, out.status);
          if (out.notify) await notify(env, now, out.notify);
          return json({ question: out.question });
        }
        if (questionId && !isAnswer && request.method === "DELETE") {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const out = await deleteQuestion(env, { userId, questionId, now });
          if (out.error) return json({ error: out.error }, out.status);
          return json({ ok: true, id: out.id });
        }
        return json({ error: "Method not allowed" }, 405);
      }
    }
    {
      const qh = path.match(/^\/api\/admin\/questions\/([^/]+)\/(hide|unhide)$/);
      if (qh && request.method === "POST") {
        const adminId = await userIdFromRequest();
        if (!adminId) return json({ error: "Sign in" }, 401);
        if (!(await isAdmin(adminId))) return json({ error: "Admin only" }, 403);
        const out = await hideQuestion(env, { adminId, questionId: decodeURIComponent(qh[1]), now, hide: qh[2] === "hide" });
        if (out.error) return json({ error: out.error }, out.status);
        return json({ ok: true, id: out.id, hidden: out.hidden });
      }
    }
    if (path.startsWith("/api/lots/") && path.endsWith("/bids") && request.method === "GET") {
      const lotId = path.split("/")[3];
      const viewer = await userIdFromRequest();
      const lot = await env.DB.prepare("SELECT id, seller_id FROM lots WHERE id = ?").bind(lotId).first();
      if (!lot) return json({ error: "Listing not found" }, 404);
      const { results } = await env.DB.prepare(
        `SELECT b.id, b.bidder_id, b.amount, b.created_at, b.kind, u.name AS bidder_name,
                COALESCE(u.seller_rating_count, 0) AS feedback_count
         FROM bids b LEFT JOIN users u ON u.id = b.bidder_id
         WHERE b.lot_id = ? ORDER BY b.created_at DESC, b.rowid DESC LIMIT 100`
      ).bind(lotId).all();
      const shaped = shapeBidHistory(results, { viewerId: viewer, sellerId: lot.seller_id });
      if (viewer && viewer === lot.seller_id) await attachBuyerRecords(env, shaped, (b) => b.bidder_id);
      return json({ bids: shaped });
    }
    {
      const vm = path.match(/^\/api\/lots\/([^/]+)\/view$/);
      if (vm && request.method === "POST") {
        const viewer = await userIdFromRequest();
        // the seller looking at their own listing doesn't count as a view
        const r = await env.DB.prepare("UPDATE lots SET views = views + 1 WHERE id = ? AND seller_id != ?").bind(vm[1], viewer || "").run();
        if (viewer) { try { await recordRecentView(env, viewer, vm[1], now); } catch (_e) {} }
        if (r.meta.changes > 0) { try { await logEvent(env, { name: EVENT_VIEW, lotId: vm[1], at: now }); } catch (_e) {} }
        return json({ counted: r.meta.changes > 0 });
      }
    }
    if (path === "/api/upload" && request.method === "POST") {
      try {
        const uploader = await userIdFromRequest();
        if (!uploader) return json({ error: "Sign in to upload" }, 401);
        const uploaderId = await userIdFromRequest(); // already required above
        if (!(await rateAllow(env, `upload:user:${uploaderId}`, 60, 3600, now))) return tooMany();
        const form = await request.formData();
        const file = form.get("file");
        if (!file || typeof file === "string") return json({ error: "No file" }, 400);
        const size = Number(file.size) || 0;
        if (size > UPLOAD_MAX_BYTES) return json({ error: "Image must be 8 MB or smaller" }, 400);
        const buf = new Uint8Array(await file.arrayBuffer());
        if (buf.byteLength > UPLOAD_MAX_BYTES) return json({ error: "Image must be 8 MB or smaller" }, 400);
        const sniffed = sniffImage(buf.subarray(0, 16));
        if (!sniffed) return json({ error: "Please upload a JPEG, PNG, WebP, or GIF image" }, 400);
        const dim = imageSize(buf);
        const key = crypto.randomUUID() + "." + sniffed.ext;
        await env.IMAGES.put(key, buf, { httpMetadata: { contentType: sniffed.type, cacheControl: "public, max-age=31536000, immutable" } });
        if (dim) await recordImageMeta(env, key, dim, now);
        return json({ key, content_type: sniffed.type, width: dim && dim.width, height: dim && dim.height });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/image-variants" && request.method === "POST") {
      try {
        const uploader = await userIdFromRequest();
        if (!uploader) return json({ error: "Sign in to upload" }, 401);
        const form = await request.formData();
        const base = String(form.get("key") || "");
        if (!validImageKey(base) || base.includes("__w")) return json({ error: "Invalid key" }, 400);
        const exists = await env.IMAGES.head(base);
        if (!exists) return json({ error: "Photo not found" }, 404);
        let stored = 0;
        let rejected = 0;
        let seen = 0;
        for (const [name, file] of form.entries()) {
          if (name === "key" || !file || typeof file === "string") continue;
          const m = /^v_(\d+)_(webp|avif)$/.exec(name);
          if (!m) continue;
          const vkey = `${base}__w${m[1]}.${m[2]}`;
          if (!validImageKey(vkey)) continue;
          const buf = new Uint8Array(await file.arrayBuffer());
          // Trust the bytes, not the part name: the file must be the format and the width it claims, and at most 600 KB.
          if (!checkVariant(buf, m[2], Number(m[1])).ok) { rejected += 1; continue; }
          if (++seen > VARIANTS_MAX_PARTS) break;
          const type = m[2] === "avif" ? "image/avif" : "image/webp";
          await env.IMAGES.put(vkey, buf, { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" } });
          stored += 1;
        }
        return json({ ok: true, stored, rejected });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path.startsWith("/api/image/")) {
      let key = "";
      try { key = decodeURIComponent(path.replace("/api/image/", "")); } catch (_e) { /* bad escape */ }
      if (!validImageKey(key)) return new Response("Not found", { status: 404, headers: cors });
      const imgHeaders = (ctype) => ({ ...cors, "Content-Type": ctype, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'none'; sandbox" });
      // The original is served for every ?w= size: no resize variants (the old resize path re-fetched this URL, a second
      // Worker request per image, and Cloudflare Images transformations are billed per unique image). Keys are immutable.
      const obj = await env.IMAGES.get(key);
      if (!obj) return new Response("Not found", { status: 404, headers: cors });
      return new Response(obj.body, { headers: imgHeaders(obj.httpMetadata?.contentType || "image/jpeg") });
    }
    if (path === "/api/my-bids" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ lots: [] });
      const { results } = await env.DB.prepare(`
        SELECT DISTINCT l.*, b.amount as my_bid, m.max_amount AS my_max
        FROM lots l JOIN bids b ON b.lot_id = l.id
        LEFT JOIN auction_maxes m ON m.lot_id = l.id AND m.bidder_id = ?
        WHERE b.bidder_id = ? ORDER BY b.created_at DESC
      `).bind(userId, userId).all();
      return json({ lots: publicizeLots(results, userId) });
    }

    if (path.match(/^\/api\/lots\/[^/]+\/offer-to-likers$/) && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const lotId = decodeURIComponent(path.split("/")[3]);
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Listing not found" }, 404);
        if (lot.seller_id !== userId) return json({ error: "Only the seller can send an offer to likers" }, 403);
        if (lot.listing_type !== "fixed") return json({ error: "Offers only on fixed price listings" }, 400);
        if (parseDims(lot.variant_dims)) return json({ error: "Offers to likers aren't available on listings with variations. Lower the price of a variation instead." }, 400);
        if (lot.status !== "active") return json({ error: "Lot not available" }, 400);
        const body = await request.json().catch(() => ({}));
        const amount = Math.round(parseFloat(body.amount) * 100);
        if (!Number.isFinite(amount) || amount <= 0) return json({ error: "Enter a valid offer amount" }, 400);
        const price = checkoutUnitPrice(lot, await loadActiveSale(env, lot.seller_id, now), now);
        const maxOffer = Math.floor(price * 0.9);
        if (amount > maxOffer || amount >= price) return json({ error: "Offer must be at least 10% below the listing price" }, 400);
        const hours = [24, 48, 72].includes(Number(body.expires_hours)) ? Number(body.expires_hours) : 48;
        const expires = now + hours * 3600;
        const last = await env.DB.prepare(
          "SELECT created_at FROM offers WHERE lot_id = ? AND from_role = 'seller' AND parent_id IS NULL ORDER BY created_at DESC LIMIT 1"
        ).bind(lot.id).first();
        if (last && last.created_at && now - last.created_at < 86400) {
          return json({ error: "You can send an offer to likers once every 24 hours for this listing", retry_at: last.created_at + 86400 }, 429);
        }
        const { results: likers } = await env.DB.prepare("SELECT user_id FROM favorites WHERE lot_id = ?").bind(lot.id).all();
        const ids = [];
        for (const row of likers || []) {
          const uid = row.user_id;
          if (!uid || uid === userId) continue;
          if (await blockedPair(env, userId, uid)) continue;
          ids.push(uid);
        }
        if (!ids.length) return json({ error: "No one has favorited this listing yet" }, 400);
        const created = [];
        for (const buyerId of ids) {
          const existing = await env.DB.prepare(
            "SELECT id FROM offers WHERE lot_id = ? AND buyer_id = ? AND status = 'pending' LIMIT 1"
          ).bind(lot.id, buyerId).first();
          if (existing) continue;
          const id = crypto.randomUUID();
          await env.DB.prepare(
            `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at)
             VALUES (?, ?, ?, ?, 'pending', ?, ?, 1, NULL, 'seller', ?, ?)`
          ).bind(id, lot.id, buyerId, amount, now, id, expires, now).run();
          await notify(env, now, {
            userId: buyerId, actorId: userId, type: "offer_received",
            title: "Special offer",
            body: `The seller offered you ${moneyText(amount)} on ${lot.title || "a listing you liked"}.`,
            link: "/item/" + encodeURIComponent(lot.id),
            entityType: "offer", entityId: id, eventKey: `offer_received:${id}`,
          });
          await postOfferThreadMessage(env, now, {
            action: "seller_sent", offerId: id, lotId: lot.id, lotTitle: lot.title, amount,
            fromUser: userId, toUser: buyerId,
          });
          created.push(id);
        }
        if (!created.length) return json({ error: "Every liker already has a pending offer on this listing" }, 409);
        return json({ status: "offers sent", count: created.length, expires_at: expires, amount });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/offers" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to make an offer" }, 401);
        if (!(await rateAllow(env, `offers:user:${userId}`, 20, 900, now))) return tooMany();
        const body = await request.json();
        const amount = Math.round(parseFloat(body.amount) * 100);
        if (!Number.isFinite(amount) || amount <= 0) return json({ error: "Enter a valid offer amount" }, 400);
        {
          const cap = await assertAccountCap(env, userId, now, "offer");
          if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
        }
        // Feature 46: buyers without a verified email get a smaller allowance, and their offers are never auto-accepted.
        const ot = await offerTrust(env, userId, amount);
        if (ot.blocked) return json(ot.blocked.body, ot.blocked.status);
        const bundleIds = [];
        for (const x of Array.isArray(body.lot_ids) ? body.lot_ids : []) {
          if (typeof x === "string" && x && !bundleIds.includes(x)) bundleIds.push(x);
        }
        if (bundleIds.length >= 2) {
          const q = await bundleQuote(env, now, userId, { lot_ids: bundleIds, seller_id: body.seller_id, variants: body.variants });
          if (q.error) return json({ error: q.error, code: q.code, conflict: q.status === 409, lot_id: q.lot_id, unavailable_ids: q.unavailable_ids }, q.status || 400);
          if (amount >= q.quote.item_price) return json({ error: "Offer must be below the bundled price of " + moneyText(q.quote.item_price), list_price: q.quote.item_price }, 400);
          const minSum = q.lots.reduce((n, l) => n + (parseInt(l.min_offer_cents, 10) || 0), 0);
          const id = crypto.randomUUID();
          const expires = now + OFFER_TTL;
          if (minSum && amount < minSum) {
            await env.DB.prepare(
              `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at)
               VALUES (?, ?, ?, ?, 'declined', ?, ?, 1, NULL, 'buyer', ?, ?)`
            ).bind(id, q.lots[0].id, userId, amount, now, id, now, now).run();
            await postOfferThreadMessage(env, now, {
              action: "auto_declined", offerId: id, lotId: q.lots[0].id, lotTitle: q.lots[0].title, amount,
              fromUser: userId, toUser: q.seller.id, itemCount: q.lots.length,
            });
            return json({ error: `This seller's minimum offer for this bundle is ${moneyText(minSum)}.`, status: "auto_declined", min_offer_cents: minSum, id }, 409);
          }
          const bundleRules = bundleOfferRules(q.lots);
          const bundleDecision = offerDecision(amount, bundleRules);
          if (bundleDecision === "decline") {
            await env.DB.prepare(
              `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at, auto_action)
               VALUES (?, ?, ?, ?, 'declined', ?, ?, 1, NULL, 'buyer', ?, ?, 'declined')`
            ).bind(id, q.lots[0].id, userId, amount, now, id, now, now).run();
            await postOfferThreadMessage(env, now, {
              action: "auto_declined_rule", offerId: id, lotId: q.lots[0].id, lotTitle: q.lots[0].title, amount,
              fromUser: userId, toUser: q.seller.id, itemCount: q.lots.length,
            });
            return json({ error: AUTO_DECLINE_MESSAGE, status: "auto_declined", id }, 409);
          }
          const pending = await env.DB.prepare(
            `SELECT o.id FROM offers o
             WHERE o.buyer_id = ? AND o.status = 'pending'
               AND (SELECT COUNT(*) FROM offer_items oi WHERE oi.offer_id = o.id) = ?
               AND (SELECT COUNT(*) FROM offer_items oi WHERE oi.offer_id = o.id AND oi.lot_id IN (${q.lots.map(() => "?").join(",")})) = ?`
          ).bind(userId, q.lots.length, ...q.lots.map((l) => l.id), q.lots.length).first();
          if (pending) return json({ error: "You already have a pending offer on this bundle. Wait for a response, or counter from the thread.", offer_id: pending.id }, 409);
          await env.DB.prepare(
            `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at)
             VALUES (?, ?, ?, ?, 'pending', ?, ?, 1, NULL, 'buyer', ?, ?)`
          ).bind(id, q.lots[0].id, userId, amount, now, id, expires, now).run();
          const itemStmts = q.lots.map((l, i) => env.DB.prepare(
            "INSERT INTO offer_items (offer_id, lot_id, price, position, title, image_keys, variant_id, variant_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
          ).bind(id, l.id, l._unit, i, l.title || null, l.image_keys || null, l._variant ? l._variant.id : null, l._label || null));
          if (itemStmts.length) await env.DB.batch(itemStmts);
          await postOfferThreadMessage(env, now, {
            action: "sent", offerId: id, lotId: q.lots[0].id, lotTitle: q.lots[0].title, amount,
            fromUser: userId, toUser: q.seller.id, itemCount: q.lots.length,
          });
          if (bundleDecision === "accept" && ot.verified) {
            const done = await autoAcceptOffer(env, now, id);
            if (done) return json({ status: "accepted", auto_accepted: true, order_id: done.order_id || null, reserved: !!done.reserved, buy_by: done.expires_at || null, id });
          }
          await notify(env, now, {
            userId: q.seller.id, actorId: userId, type: "offer_received",
            title: "New bundle offer", body: `Someone offered ${moneyText(amount)} on a bundle of ${q.lots.length} items (listed at ${moneyText(q.quote.item_price)}).`,
            link: "/account/offers", entityType: "offer", entityId: id, eventKey: `offer_received:${id}`,
          });
          const fresh = await env.DB.prepare(
            "SELECT o.*, l.title, l.image_keys, l.current_bid AS list_price, l.min_offer_cents, l.seller_id, l.status AS lot_status FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?"
          ).bind(id).first();
          const [shaped] = await attachOfferItems(env, [fresh]);
          return json({ status: "sent", id, offer: shapeOffer({ ...shaped, list_price: q.quote.item_price }, userId, now) });
        }
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(body.lot_id).first();
        if (!lot) return json({ error: "Lot not found" }, 404);
        if (lot.seller_id === userId) return json({ error: "You can't offer on your own listing" }, 400);
        { const gr = await gateResponse(env, now, { actorId: userId, otherId: lot.seller_id, action: "offer", lot }); if (gr) return gr; }
        if (await isDemoSeller(env, lot.seller_id) && !(await isDemoUser(env, userId))) return json({ error: DEMO_SALE_MSG }, 409);
        if (lot.listing_type !== "fixed") return json({ error: "Offers only on fixed price listings" }, 400);
        if (lot.status !== "active") return json({ error: "Lot not available" }, 400);
        { const away = await awayError(env, lot.seller_id, now); if (away) return json({ error: away, seller_away: true }, 409); }
        // Feature 41: an offer on a variation listing is for one chosen variant; offers on stocked listings buy one unit.
        let offerVariant = null;
        let offerLabel = null;
        let offerPrice = Number(lot.current_bid) || 0;
        if (!isStocked(lot)) {
          // Feature 42: a listing held for another buyer takes no offers from anyone else.
          const held = await reservationBlock(env, lot, userId, now);
          if (held) return json({ error: held.error, code: held.code }, 409);
        }
        if (isStocked(lot)) {
          const pick = await pickStock(env, lot, body.variant_id, 1, { single: true, buyerId: userId, now });
          if (pick.error) return json({ error: pick.error, code: pick.code }, pick.status || 400);
          offerVariant = pick.variant ? pick.variant.id : null;
          offerLabel = pick.label;
          offerPrice = pick.unit;
        }
        offerPrice = checkoutUnitPrice(lot, await loadActiveSale(env, lot.seller_id, now), now, offerPrice);
        if (amount >= offerPrice) return json({ error: "Offer must be below the price" }, 400);
        const existing = await env.DB.prepare(
          "SELECT * FROM offers WHERE lot_id = ? AND buyer_id = ? AND status = 'pending' AND COALESCE(variant_id, '') = ? ORDER BY created_at DESC LIMIT 1"
        ).bind(lot.id, userId, offerVariant || "").first();
        if (existing) return json({ error: "You already have a pending offer on this listing. Wait for a response, or counter from Offers.", offer_id: existing.id }, 409);
        const minOffer = parseInt(lot.min_offer_cents, 10) || 0;
        const id = crypto.randomUUID();
        const expires = now + OFFER_TTL;
        if (minOffer && amount < minOffer) {
          await env.DB.prepare(
            `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at, variant_id, variant_label)
             VALUES (?, ?, ?, ?, 'declined', ?, ?, 1, NULL, 'buyer', ?, ?, ?, ?)`
          ).bind(id, lot.id, userId, amount, now, id, now, now, offerVariant, offerLabel).run();
          await postOfferThreadMessage(env, now, {
            action: "auto_declined", offerId: id, lotId: lot.id, lotTitle: itemWithLine(lot.title, offerLabel, 1), amount,
            fromUser: userId, toUser: lot.seller_id,
          });
          return json({ error: `This seller's minimum offer is ${moneyText(minOffer)}.`, status: "auto_declined", min_offer_cents: minOffer, id }, 409);
        }
        // Feature 39: the seller's private thresholds. The decline message never reveals the number.
        const decision = offerDecision(amount, { accept: lot.auto_accept_cents, decline: lot.auto_decline_cents });
        if (decision === "decline") {
          await env.DB.prepare(
            `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at, auto_action, variant_id, variant_label)
             VALUES (?, ?, ?, ?, 'declined', ?, ?, 1, NULL, 'buyer', ?, ?, 'declined', ?, ?)`
          ).bind(id, lot.id, userId, amount, now, id, now, now, offerVariant, offerLabel).run();
          await postOfferThreadMessage(env, now, {
            action: "auto_declined_rule", offerId: id, lotId: lot.id, lotTitle: itemWithLine(lot.title, offerLabel, 1), amount,
            fromUser: userId, toUser: lot.seller_id,
          });
          return json({ error: AUTO_DECLINE_MESSAGE, status: "auto_declined", id }, 409);
        }
        await env.DB.prepare(
          `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at, variant_id, variant_label)
           VALUES (?, ?, ?, ?, 'pending', ?, ?, 1, NULL, 'buyer', ?, ?, ?, ?)`
        ).bind(id, lot.id, userId, amount, now, id, expires, now, offerVariant, offerLabel).run();
        await postOfferThreadMessage(env, now, {
          action: "sent", offerId: id, lotId: lot.id, lotTitle: itemWithLine(lot.title, offerLabel, 1), amount,
          fromUser: userId, toUser: lot.seller_id,
        });
        if (decision === "accept" && ot.verified) {
          const done = await autoAcceptOffer(env, now, id);
          if (done) return json({ status: "accepted", auto_accepted: true, order_id: done.order_id || null, reserved: !!done.reserved, buy_by: done.expires_at || null, id, chain_id: id, round: 1 });
        }
        await notify(env, now, {
          userId: lot.seller_id, actorId: userId, type: "offer_received",
          title: "New offer", body: `Someone offered ${moneyText(amount)} on ${itemWithLine(lot.title || "your listing", offerLabel, 1)}.`,
          link: "/account/offers", entityType: "offer", entityId: id, eventKey: `offer_received:${id}`,
        });
        return json({ status: "offer sent", id, expires_at: expires, chain_id: id, round: 1 });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/offers" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ offers: [] });
      await expireOffers(env, now);
      const lotFilter = (url.searchParams.get("lot_id") || "").trim();
      const where = lotFilter
        ? "WHERE (o.buyer_id = ? OR l.seller_id = ?) AND (o.lot_id = ? OR EXISTS (SELECT 1 FROM offer_items oi WHERE oi.offer_id = o.id AND oi.lot_id = ?))"
        : "WHERE o.buyer_id = ? OR l.seller_id = ?";
      const binds = lotFilter ? [userId, userId, lotFilter, lotFilter] : [userId, userId];
      const { results } = await env.DB.prepare(`
        SELECT o.*, l.title, l.image_keys, l.current_bid AS list_price, l.min_offer_cents, l.seller_id, l.status AS lot_status,
          bu.name AS buyer_name, su.name AS seller_name
        FROM offers o
        JOIN lots l ON l.id = o.lot_id
        LEFT JOIN users bu ON bu.id = o.buyer_id
        LEFT JOIN users su ON su.id = l.seller_id
        ${where}
        ORDER BY o.created_at DESC
      `).bind(...binds).all();
      const attached = await attachOfferItems(env, results || []);
      // Feature 44: sellers see a buyer track-record chip on offers made to them (never on offers they made).
      await attachBuyerRecords(env, attached.filter((o) => o.seller_id === userId), (o) => o.buyer_id);
      return json({ offers: attached.map((o) => shapeOffer(o, userId, now)), max_rounds: OFFER_MAX_ROUNDS, ttl_seconds: OFFER_TTL });
    }
    {
      // Feature 39: Buy It Now on an auction. Rule (eBay's): on offer until the first bid, or until the reserve is met
      // when the auction has a reserve. One batch ends the auction and creates the order; see buy-it-now.js.
      const bin = path.match(/^\/api\/lots\/([^/]+)\/buy-it-now$/);
      if (bin && request.method === "POST") {
        try {
          const buyerId = await userIdFromRequest();
          if (!buyerId) return json({ error: "Sign in to buy" }, 401);
          if (!(await rateAllow(env, `bin:user:${buyerId}`, 10, 900, now))) return tooMany();
          const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(decodeURIComponent(bin[1])).first();
          if (!lot) return json({ error: "Lot not found" }, 404);
          if (lot.seller_id === buyerId) return json({ error: "You can't buy your own listing" }, 400);
          { const gr = await gateResponse(env, now, { actorId: buyerId, otherId: lot.seller_id, action: "buy", lot }); if (gr) return gr; }
          if (await isDemoSeller(env, lot.seller_id) && !(await isDemoUser(env, buyerId))) return json({ error: DEMO_SALE_MSG }, 409);
          if (lot.listing_type === "fixed") return json({ error: "Buy It Now is only for auctions. Use Buy on this listing." }, 400);
          { const away = await awayError(env, lot.seller_id, now); if (away) return json({ error: away, seller_away: true }, 409); }
          const price = Number(lot.buy_now_cents) || 0;
          if (!price) return json({ error: "This auction doesn't have a Buy It Now price", code: "no_bin" }, 409);
          if (lot.status !== "active" || (lot.ends_at && Number(lot.ends_at) <= now)) return json({ error: "This auction has ended.", code: "ended" }, 409);
          const hasBids = !!lot.leading_bidder_id || (await lotHasBids(env, lot.id)) > 0;
          if (!buyNowAvailable({ ...lot, bid_count: hasBids ? 1 : 0 }, now)) {
            return json({ error: "Buy It Now is no longer available because the bidding has started. You can still bid.", code: "bid_first" }, 409);
          }
          const ship = lotShipping(lot);
          const claimed = await claimBuyItNow(env, now, {
            lot, buyerId, price, fee: orderFee(price), shipping: ship.cents, shippingType: ship.type, orderId: `ord_bin_${lot.id}`,
          });
          if (claimed.error) return json({ error: claimed.error, code: claimed.code }, claimed.status);
          const order = claimed.order;
          try { await logEvent(env, { name: EVENT_CHECKOUT, lotId: lot.id, at: now }); } catch (_e) { /* analytics is best-effort */ }
          const title = lot.title || "the listing";
          const priceText = moneyText(price);
          await notify(env, now, {
            userId: buyerId, type: "checkout_needed", title: "Complete checkout",
            body: `You bought ${title} with Buy It Now for ${priceText}. Add a shipping address so the seller can ship.`,
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `checkout_needed:${order.id}`,
          });
          await notify(env, now, {
            userId: lot.seller_id, actorId: buyerId, type: "item_sold", title: "Your item sold",
            body: `${title} sold with Buy It Now for ${priceText}. You can ship after the buyer checks out.`,
            link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `item_sold:${order.id}`,
          });
          try {
            const { results: bidders } = await env.DB.prepare("SELECT DISTINCT bidder_id FROM auction_maxes WHERE lot_id = ? AND bidder_id != ?").bind(lot.id, buyerId).all();
            for (const r of bidders || []) {
              await notify(env, now, {
                userId: r.bidder_id, type: "auction_lost", title: "Auction ended early",
                body: `${title} was bought with Buy It Now for ${priceText}, so the auction ended before it closed.`,
                link: "/item/" + encodeURIComponent(lot.id), entityType: "lot", entityId: lot.id, eventKey: `auction_lost:${lot.id}:${r.bidder_id}`,
              });
            }
          } catch (_e) { /* bidder notices are best-effort */ }
          try {
            // Feature 40: people watching the auction hear that it ended early. Bidders already got "Auction ended early" above, so
            // anyone who bid is skipped (one notice each), and so are the buyer and the seller.
            const watchers = await watchersToNotify(env, lot.id, buyerId, lot.seller_id);
            for (const uid of watchers) {
              await notify(env, now, {
                userId: uid, type: "watched_auction_ended", title: "A watched auction ended early",
                body: `${title} was bought with Buy It Now for ${priceText}, so it's no longer up for bidding.`,
                link: "/item/" + encodeURIComponent(lot.id), entityType: "lot", entityId: lot.id, eventKey: `watched_auction_ended:${lot.id}:${uid}`,
              });
            }
          } catch (_e) { /* watcher notices are best-effort */ }
          forgetInsights(lot.seller_id);
          await postOrderThreadEvent(env, now, { ...order, lot_id: lot.id, buyer_id: buyerId, seller_id: lot.seller_id, status: "awaiting_checkout" }, "placed");
          return json({ status: "bought", order_id: order.id, amount: price, total: order.total, fee: order.fee, shipping: order.shipping });
        } catch (e) {
          if (isD1Failure(e)) throw e;
          return json({ error: e.message }, 400);
        }
      }
    }
    if (path === "/api/bids" && request.method === "POST") {
      try {
        const bidderId = await userIdFromRequest();
        if (!bidderId) return json({ error: "Sign in to bid" }, 401);
        if (!(await rateAllow(env, `bids:user:${bidderId}`, 40, 900, now))) return tooMany();
        const body = await request.json();
        const amount = Math.round(parseFloat(body.amount) * 100);
        const lotId = body.lot_id;
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Lot not found" }, 404);
        if (lot.seller_id === bidderId) return json({ error: "You can't bid on your own listing" }, 400);
        { const gr = await gateResponse(env, now, { actorId: bidderId, otherId: lot.seller_id, action: "bid", amountCents: amount, lot }); if (gr) return gr; }
        if (await isDemoSeller(env, lot.seller_id) && !(await isDemoUser(env, bidderId))) return json({ error: DEMO_SALE_MSG }, 409);
        if (lot.ends_at && lot.ends_at <= now) {
          await closeExpiredAuctions(env, now);
          return json({ error: "Auction has ended" }, 400);
        }
        if (lot.status !== "active") return json({ error: "Auction has ended" }, 400);
        { const away = await awayError(env, lot.seller_id, now); if (away) return json({ error: away, seller_away: true }, 409); }
        if (lot.listing_type === "fixed") return json({ error: "This listing is not an auction" }, 400);
        const placed = await placeProxyBid(env, {
          lot, bidderId, maxAmount: amount, now,
          notify: (rec) => notifyAuctionBidEffects(env, now, rec, notify),
        });
        if (placed.error) return json({ error: placed.error, min_bid: placed.min_bid }, placed.status || 400);
        return json(placed);
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/messages/safety-check" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (!(await rateAllow(env, `safetycheck:user:${userId}`, 60, 3600, now))) return tooMany();
      const body = await request.json().catch(() => ({}));
      const text = typeof body.body === "string" ? body.body : "";
      const scan = scanMessage(text);
      return json(scan.flagged ? { notice: true } : {});
    }
    if (path === "/api/messages" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to message" }, 401);
        if (!(await rateAllow(env, `messages:user:${userId}`, 40, 900, now))) return tooMany();
        const body = await request.json();
        const text = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
        const imageKey = normalizeImageKey(body.image_key);
        if (!text && !imageKey) return json({ error: "Message can't be empty" }, 400);
        if (!body.to_user || body.to_user === userId) return json({ error: "Invalid recipient" }, 400);
        { const gr = await gateResponse(env, now, { actorId: userId, otherId: body.to_user, action: "message" }); if (gr) return gr; }
        const startingNewChat = await isNewConversation(env, userId, body.to_user, body.lot_id || null);
        const cap = await assertAccountCap(env, userId, now, "chat", { startingNewChat });
        if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
        const id = crypto.randomUUID();
        await postThreadMessage(env, { id, lotId: body.lot_id || null, fromUser: userId, toUser: body.to_user, body: text, now, imageKey });
        const safety = await recordMessageSafety(env, now, { id, userId, text });
        await unarchiveThread(env, { userId: body.to_user, otherId: userId, lotId: body.lot_id || null });
        await maybeAutoReply(env, now, { senderId: userId, recipientId: body.to_user, lotId: body.lot_id || null });
        await notify(env, now, {
          userId: body.to_user, actorId: userId, type: "new_message",
          title: "New message", body: text || "Sent a photo",
          link: "/account/messages/" + encodeURIComponent((body.lot_id || "none") + "." + userId),
          entityType: "message", entityId: id, eventKey: `new_message:${id}`,
        });
        return json({ status: "sent", id, image_key: imageKey, safety_notice: safety.safety_notice });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/messages" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ messages: [] });
      const { results } = await env.DB.prepare(`
        SELECT m.*, u.name as from_name FROM messages m
        LEFT JOIN users u ON u.id = m.from_user
        WHERE m.from_user = ? OR m.to_user = ?
        ORDER BY m.created_at DESC LIMIT 50
      `).bind(userId, userId).all();
      return json({ messages: (results || []).map((m) => publicizeMessageRow(m, userId)) });
    }
    {
      // Conversation = messages between the current user and one other user about one listing (or none).
      // Conversation id format: "<lot_id|none>.<other_user_id>"
      const parseConv = (raw) => {
        const i = raw.indexOf(".");
        if (i < 1) return null;
        const lot = raw.slice(0, i);
        const other = raw.slice(i + 1);
        return other ? { lotId: lot === "none" ? null : lot, otherId: other } : null;
      };
      const cm = path.match(/^\/api\/conversations(?:\/([^/]+)(?:\/(messages|read|archive|unarchive))?)?$/);
      if (cm) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          if (!cm[1]) {
            if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
            const wantArchived = url.searchParams.get("archived") === "1";
            const { results } = await env.DB.prepare(`
              WITH c AS (
                SELECT m.*,
                  CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END AS other_id,
                  ROW_NUMBER() OVER (PARTITION BY COALESCE(m.lot_id, ''), CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END ORDER BY m.created_at DESC, m.rowid DESC) AS rn,
                  SUM(CASE WHEN m.to_user = ?1 AND m.read_at IS NULL THEN 1 ELSE 0 END) OVER (PARTITION BY COALESCE(m.lot_id, ''), CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END) AS unread
                FROM messages m WHERE m.from_user = ?1 OR m.to_user = ?1
              )
              SELECT c.id AS last_message_id, c.lot_id, c.other_id, c.body AS last_body, c.from_user AS last_from, c.kind AS last_kind, c.image_key AS last_image_key, c.created_at AS last_at, c.unread,
                l.title AS lot_title, l.image_keys AS lot_image_keys, u.name AS other_name, s.archived_at
              FROM c LEFT JOIN lots l ON l.id = c.lot_id LEFT JOIN users u ON u.id = c.other_id
              LEFT JOIN conversation_state s ON s.user_id = ?1 AND s.other_id = c.other_id AND s.lot_id = COALESCE(c.lot_id, '')
              WHERE c.rn = 1 AND ${wantArchived ? "s.archived_at IS NOT NULL" : "s.archived_at IS NULL"}
                AND ${notBlockedByViewerSql("?1", "c.other_id")}
              ORDER BY c.created_at DESC LIMIT 100`).bind(userId).all();
            const conversations = results.map((r) => ({
              id: `${r.lot_id || "none"}.${r.other_id}`,
              lot_id: r.lot_id, lot_title: r.lot_title, lot_image_keys: r.lot_image_keys,
              other_id: r.other_id, other_name: r.other_name || (r.other_id === "demo" ? "Lot-ly seller" : "User"),
              last_body: r.last_body || (r.last_image_key ? "Photo" : ""), last_from_me: r.last_from === userId, last_kind: r.last_kind || "user", last_image_key: r.last_image_key || null, last_at: r.last_at, unread: r.unread || 0,
              archived: !!r.archived_at,
            }));
            const unreadRow = await env.DB.prepare(`
              SELECT COUNT(*) AS n FROM messages m
              LEFT JOIN conversation_state s ON s.user_id = ?1 AND s.other_id = CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END AND s.lot_id = COALESCE(m.lot_id, '')
              WHERE m.to_user = ?1 AND m.read_at IS NULL AND s.archived_at IS NULL
                AND ${notBlockedByViewerSql("?1", "m.from_user")}
            `).bind(userId).first();
            return json({ conversations, unread_total: Number(unreadRow && unreadRow.n) || 0, archived: wantArchived });
          }
          const conv = parseConv(decodeURIComponent(cm[1]));
          if (!conv || conv.otherId === userId) return json({ error: "Invalid conversation" }, 400);
          const sub = cm[2];
          if (!sub || sub === "messages") {
            if (request.method === "GET") {
              const { results } = await env.DB.prepare(THREAD_MESSAGES_SQL).bind(userId, conv.otherId, conv.lotId || "").all();
              const lot = conv.lotId ? await env.DB.prepare("SELECT id, title, image_keys, current_bid, status, seller_id, listing_type, ends_at FROM lots WHERE id = ?").bind(conv.lotId).first() : null;
              if (conv.lotId && !lot && results.length === 0) return json({ error: "Listing not found" }, 404);
              const other = await env.DB.prepare("SELECT id, name FROM users WHERE id = ?").bind(conv.otherId).first();
              if (!other && results.length === 0 && !(lot && lot.seller_id === conv.otherId)) return json({ error: "User not found" }, 404);
              let order = null;
              if (conv.lotId) {
                order = await env.DB.prepare(
                  `SELECT o.id, o.status, o.total, o.amount, o.buyer_id, o.seller_id, o.created_at, o.item_count, o.lot_id, o.subtotal, o.discount, o.discount_percent
                   FROM orders o
                   WHERE ((o.buyer_id = ? AND o.seller_id = ?) OR (o.buyer_id = ? AND o.seller_id = ?))
                     AND (o.lot_id = ? OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.lot_id = ?))
                   ORDER BY o.created_at DESC LIMIT 1`
                ).bind(userId, conv.otherId, conv.otherId, userId, conv.lotId, conv.lotId).first();
                if (order) {
                  const attached = await attachOrderItems(env, [order]);
                  order = attached[0] || order;
                }
              }
              const state = await env.DB.prepare(
                "SELECT archived_at FROM conversation_state WHERE user_id = ? AND other_id = ? AND lot_id = ?"
              ).bind(userId, conv.otherId, stateLotKey(conv.lotId)).first();
              const iamSeller = !!(lot && lot.seller_id === userId);
              const blockedByMe = await env.DB.prepare("SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(userId, conv.otherId).first();
              return json({
                conversation: {
                  id: `${conv.lotId || "none"}.${conv.otherId}`,
                  lot, order, other_id: conv.otherId, blocked: !!(blockedByMe && blockedByMe.ok),
                  other_name: other?.name || (conv.otherId === "demo" ? "Lot-ly seller" : "User"),
                  archived: !!(state && state.archived_at),
                  role: iamSeller ? "seller" : "buyer",
                },
                messages: results.map((m) => publicizeMessageRow(m, userId)),
              });
            }
            if (request.method === "POST" && sub === "messages") {
              if (!(await rateAllow(env, `messages:user:${userId}`, 40, 900, now))) return tooMany();
              { const gr = await gateResponse(env, now, { actorId: userId, otherId: conv.otherId, action: "message" }); if (gr) return gr; }
              const body = await request.json();
              const text = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
              const imageKey = normalizeImageKey(body.image_key);
              if (!text && !imageKey) return json({ error: "Message can't be empty" }, 400);
              if (conv.lotId) {
                const lot = await env.DB.prepare("SELECT id, seller_id FROM lots WHERE id = ?").bind(conv.lotId).first();
                if (!lot) return json({ error: "Listing not found" }, 404);
              }
              const startingNewChat = await isNewConversation(env, userId, conv.otherId, conv.lotId);
              const cap = await assertAccountCap(env, userId, now, "chat", { startingNewChat });
              if (cap.error) return json({ error: cap.error, limits: limitsPublic(cap.limits) }, cap.status);
              const id = crypto.randomUUID();
              await postThreadMessage(env, { id, lotId: conv.lotId, fromUser: userId, toUser: conv.otherId, body: text, now, imageKey });
              const safety = await recordMessageSafety(env, now, { id, userId, text });
              await unarchiveThread(env, { userId: conv.otherId, otherId: userId, lotId: conv.lotId });
              await maybeAutoReply(env, now, { senderId: userId, recipientId: conv.otherId, lotId: conv.lotId });
              await notify(env, now, {
                userId: conv.otherId, actorId: userId, type: "new_message",
                title: "New message", body: text || "Sent a photo",
                link: "/account/messages/" + encodeURIComponent((conv.lotId || "none") + "." + userId),
                entityType: "message", entityId: id, eventKey: `new_message:${id}`,
              });
              return json({ message: { id, lot_id: conv.lotId, from_user: userId, to_user: conv.otherId, body: text, created_at: now, read_at: null, kind: "user", image_key: imageKey, offer_id: null, mine: true, safety_notice: safety.safety_notice } });
            }
            return json({ error: "Method not allowed" }, 405);
          }
          if (sub === "read") {
            if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
            const r = await env.DB.prepare("UPDATE messages SET read_at = ? WHERE to_user = ? AND from_user = ? AND COALESCE(lot_id, '') = ? AND read_at IS NULL").bind(now, userId, conv.otherId, conv.lotId || "").run();
            return json({ marked: r.meta.changes });
          }
          if (sub === "archive" || sub === "unarchive") {
            if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
            await setThreadArchived(env, { userId, otherId: conv.otherId, lotId: conv.lotId, archived: sub === "archive", now });
            return json({ status: sub === "archive" ? "archived" : "unarchived" });
          }
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }
    {
      // ---- Buyer protection claims ----
      const claimActions = (c, role) => {
        const a = [];
        const st = c.status;
        if (role === "buyer") {
          if (["open", "return_offered", "return_accepted", "disputed"].includes(st)) a.push("withdraw", "escalate");
          if (st === "return_offered") a.push("accept_return");
        } else if (role === "seller") {
          if (["open", "return_offered", "return_accepted", "disputed", "escalated"].includes(st)) a.push("refund");
          if (["open", "disputed"].includes(st)) a.push("offer_return");
          if (["open", "return_offered"].includes(st)) a.push("dispute");
          if (["open", "return_offered", "return_accepted", "disputed"].includes(st)) a.push("escalate");
        } else if (role === "admin" && st === "escalated") a.push("resolve");
        return a;
      };
      const CLAIM_SELECT = `
        SELECT c.*,
          CASE WHEN o.item_count > 1 THEN l.title || ' + ' || (o.item_count - 1) || ' more' ELSE l.title END AS lot_title,
          l.image_keys AS lot_image_keys, o.item_count AS item_count,
          o.status AS order_status, o.amount AS order_amount, o.fee AS order_fee, o.total AS order_total, o.delivered_at AS order_delivered_at,
          bu.name AS buyer_name, su.name AS seller_name,
          ${CLAIM_RETURN_SELECT}
        FROM claims c
        JOIN orders o ON o.id = c.order_id
        JOIN lots l ON l.id = c.lot_id
        LEFT JOIN users bu ON bu.id = c.buyer_id
        LEFT JOIN users su ON su.id = c.seller_id
        LEFT JOIN returns ret ON ret.order_id = c.order_id`;
      const shapeClaim = (c, role) => {
        const ret = shapeClaimReturn(c);
        return {
          ...c, photo_urls: (() => { try { return JSON.parse(c.photo_urls || "[]"); } catch { return []; } })(),
          role, actions: claimActions(c, role), return: ret,
          needs_action: claimNeedsAction(role, c.status, ret && ret.status),
        };
      };
      const openReturnForClaim = async (claimRow) => {
        const existing = await env.DB.prepare("SELECT * FROM returns WHERE order_id = ?").bind(claimRow.order_id).first();
        const plan = planClaimReturn(existing, claimRow, now, crypto.randomUUID());
        if (plan.error) return null;
        if (plan.action === "insert") {
          const r = plan.row;
          await env.DB.prepare(
            `INSERT INTO returns (id, order_id, lot_id, buyer_id, seller_id, status, reason, claim_id, source, requested_at, accepted_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(r.id, r.order_id, r.lot_id, r.buyer_id, r.seller_id, r.status, r.reason, r.claim_id, r.source, r.requested_at, r.accepted_at, r.updated_at).run();
          return r.id;
        }
        if (plan.action === "update") {
          await env.DB.prepare(
            "UPDATE returns SET status = ?, accepted_at = COALESCE(accepted_at, ?), claim_id = ?, source = COALESCE(source, 'claim'), declined_at = NULL, decline_reason = NULL, updated_at = ? WHERE id = ?"
          ).bind(plan.status, now, plan.claim_id, now, plan.id).run();
          return plan.id;
        }
        return plan.row && plan.row.id;
      };
      const closeLinkedReturn = async (orderId, status, extraSets = "", extraBinds = []) => {
        const sets = `status = ?, updated_at = ?${extraSets}`;
        await env.DB.prepare(`UPDATE returns SET ${sets} WHERE order_id = ? AND status NOT IN ('refunded', 'received')`).bind(status, now, ...extraBinds, orderId).run();
      };
      const addClaimMsg = (claimId, userId, role, kind, body) =>
        env.DB.prepare("INSERT INTO claim_messages (id, claim_id, user_id, role, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), claimId, userId, role, kind, body.slice(0, 2000), now);
      const roleIn = async (c, userId) => (c.seller_id === userId ? "seller" : c.buyer_id === userId ? "buyer" : (await isAdmin(userId)) ? "admin" : null);

      if (path === "/api/admin/claims" && request.method === "GET") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        if (!(await isAdmin(userId))) return json({ error: "Admins only" }, 403);
        const st = url.searchParams.get("status") || "escalated";
        const { results } = await env.DB.prepare(`${CLAIM_SELECT} WHERE c.status = ? ORDER BY c.escalated_at ASC, c.created_at ASC LIMIT 100`).bind(st).all();
        return json({ claims: results.map((c) => shapeClaim(c, "admin")) });
      }

      const cm = path.match(/^\/api\/claims(?:\/([^/]+)(?:\/(messages|action|resolve))?)?$/);
      if (cm) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const [, claimId, sub] = cm;

          // list / create
          if (!claimId) {
            if (request.method === "GET") {
              const { results } = await env.DB.prepare(`${CLAIM_SELECT} WHERE c.buyer_id = ? OR c.seller_id = ? ORDER BY c.updated_at DESC LIMIT 100`).bind(userId, userId).all();
              return json({ claims: results.map((c) => shapeClaim(c, c.seller_id === userId ? "seller" : "buyer")) });
            }
            if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
            const body = await request.json();
            let order = null;
            if (body.order_id) order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(body.order_id).first();
            else if (body.lot_id) order = await env.DB.prepare("SELECT o.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = ? ORDER BY (o.buyer_id = ?) DESC, o.created_at DESC LIMIT 1").bind(body.lot_id, userId).first();
            if (!order) return json({ error: "Order not found" }, 404);
            if (order.buyer_id !== userId) return json({ error: "Only the buyer can open a claim" }, 403);
            const reason = body.reason;
            if (!CLAIM_REASONS.includes(reason)) return json({ error: "Choose a valid reason: " + CLAIM_REASONS.join(", ") }, 400);
            const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
            if (description.length < 5) return json({ error: "Please describe the problem (at least 5 characters)" }, 400);
            let photos = Array.isArray(body.photo_urls) ? body.photo_urls : [];
            photos = photos.filter((u) => typeof u === "string" && /^https?:\/\//.test(u.trim()) && u.length <= 500).map((u) => u.trim()).slice(0, 5);
            if (order.status === "confirmed") return json({ error: "This order is already confirmed, so a claim can't be opened" }, 409);
            if (order.status === "refunded") return json({ error: "This order was already refunded" }, 409);
            if (order.status === "pending") return json({ error: "The order hasn't shipped yet" }, 409);
            const deliveredAt = order.delivered_at || order.picked_up_at;
            if ((order.status === "delivered" || order.status === "picked_up") && deliveredAt) {
              const claimDays = (await sellerStatus(env, order.seller_id)).is_new ? NEW_SELLER_HOLD_DAYS : STANDARD_HOLD_DAYS;
              if (now >= deliveredAt + claimDays * 86400) return json({ error: `The ${claimDays}-day claim window after delivery has closed` }, 409);
            }
            const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM claims WHERE order_id = ?").bind(order.id).first();
            if (count.n >= 3) return json({ error: "Too many claims were opened on this order" }, 409);
            const id = crypto.randomUUID();
            let ins;
            try {
              ins = await env.DB.prepare(`INSERT INTO claims (id, order_id, lot_id, buyer_id, seller_id, reason, description, photo_urls, status, created_at, updated_at)
                SELECT ?, o.id, o.lot_id, o.buyer_id, o.seller_id, ?, ?, ?, 'open', ?, ? FROM orders o WHERE o.id = ? AND o.status IN ('shipped', 'delivered', 'picked_up', 'confirmed') AND o.buyer_id = ?`)
                .bind(id, reason, description, JSON.stringify(photos), now, now, order.id, userId).run();
            } catch (e) {
              if (String(e.message).includes("UNIQUE")) return json({ error: "A claim is already open on this order" }, 409);
              throw e;
            }
            if (!ins.meta.changes) return json({ error: "Order changed, refresh and try again" }, 409);
            await env.DB.batch([
              addClaimMsg(id, userId, "system", "event", `Claim opened: ${reason.replace(/_/g, " ")}. Payout is on hold until it's resolved.`),
              addClaimMsg(id, userId, "buyer", "message", description),
            ]);
            await notify(env, now, {
              userId: order.seller_id, actorId: userId, type: "claim_opened",
              title: "A claim was opened", body: `A buyer opened a claim (${reason.replace(/_/g, " ")}).`,
              link: "/account/claims", entityType: "claim", entityId: id, eventKey: `claim_opened:${id}`,
            });
            const c = await env.DB.prepare(`${CLAIM_SELECT} WHERE c.id = ?`).bind(id).first();
            return json({ claim: shapeClaim(c, "buyer") }, 201);
          }

          const claim = await env.DB.prepare(`${CLAIM_SELECT} WHERE c.id = ?`).bind(claimId).first();
          if (!claim) return json({ error: "Claim not found" }, 404);
          const role = await roleIn(claim, userId);
          if (!role) return json({ error: "Not your claim" }, 403);
          const isActive = ["open", "return_offered", "return_accepted", "disputed", "escalated"].includes(claim.status);

          if (!sub) {
            if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
            const { results } = await env.DB.prepare("SELECT id, user_id, role, kind, body, created_at FROM claim_messages WHERE claim_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 500").bind(claimId).all();
            return json({ claim: shapeClaim(claim, role), messages: results.map((m) => ({ ...m, mine: m.user_id === userId && m.role !== "system" })) });
          }
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

          if (sub === "messages") {
            if (!isActive) return json({ error: "This claim is closed" }, 409);
            const body = await request.json();
            const text = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
            if (!text) return json({ error: "Message can't be empty" }, 400);
            await addClaimMsg(claimId, userId, role, "message", text).run();
            await env.DB.prepare("UPDATE claims SET updated_at = ? WHERE id = ?").bind(now, claimId).run();
            const otherId = role === "buyer" ? claim.seller_id : role === "seller" ? claim.buyer_id : null;
            if (otherId) {
              await notify(env, now, {
                userId: otherId, actorId: userId, type: "claim_updated",
                title: "A claim was updated", body: "There's a new message on a buyer-protection claim.",
                link: "/account/claims", entityType: "claim", entityId: claimId, eventKey: `claim_updated:${claimId}:msg:${now}`,
              });
            }
            return json({ status: "sent" });
          }

          const body = await request.json().catch(() => ({}));
          const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
          const withNote = (t) => (note ? `${t} Note: ${note}` : t);
          const orderRow = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(claim.order_id).first();
          const setStatus = async (to, allowedFrom, text, extra = "") => {
            const r = await env.DB.prepare(`UPDATE claims SET status = ?, updated_at = ?${extra} WHERE id = ? AND status IN (${allowedFrom.map(() => "?").join(",")})`).bind(to, now, ...(extra.includes("escalated_at") ? [now] : []), claimId, ...allowedFrom).run();
            if (!r.meta.changes) return false;
            await addClaimMsg(claimId, userId, "system", "event", withNote(text)).run();
            return true;
          };
          const conflict = () => json({ error: "The claim was updated by someone else, refresh and try again" }, 409);
          let ok;

          if (sub === "action") {
            const action = body.action;
            if (!claimActions(claim, role).includes(action)) return json({ error: `You can't do "${action}" while the claim is ${claim.status}` }, role === "admin" ? 403 : 409);
            if (action === "withdraw") {
              ok = await setStatus("withdrawn", ["open", "return_offered", "return_accepted", "disputed"], "The buyer withdrew the claim. Payout is no longer on hold.", ", resolved_at = " + now);
              if (ok) await closeLinkedReturn(claim.order_id, "declined", ", decline_reason = ?", ["The buyer withdrew the claim."]);
            }
            else if (action === "accept_return") {
              ok = await setStatus("return_accepted", ["return_offered"], "The buyer accepted the return offer. Add return tracking here, and the seller will refund once the item is back.");
              if (ok) await openReturnForClaim(claim);
            }
            else if (action === "offer_return") ok = await setStatus("return_offered", ["open", "disputed"], "The seller offered a return: send the item back and you'll be refunded.");
            else if (action === "dispute") ok = await setStatus("disputed", ["open", "return_offered"], "The seller disputed the claim.");
            else if (action === "escalate") ok = await setStatus("escalated", ["open", "return_offered", "return_accepted", "disputed"], `${role === "buyer" ? "The buyer" : "The seller"} escalated the claim to Lot-ly review.`, ", escalated_at = ?");
            else if (action === "refund") {
              const closed = await env.DB.prepare(`UPDATE claims SET status = 'resolved_refund', resolution = 'refund', resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND status IN ${ACTIVE_CLAIM}`).bind(userId, now, now, claimId).run();
              if (!closed.meta.changes) return conflict();
              const refunded = await refundBuyer(env, now, orderRow);
              if (!refunded) {
                // order is no longer refundable (e.g. already confirmed/refunded): don't leave a resolved claim claiming a refund
                await env.DB.prepare("UPDATE claims SET status = ?, resolution = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = ?").bind(claim.status, claimId).run();
                return json({ error: "Order can no longer be refunded" }, 409);
              }
              await addClaimMsg(claimId, userId, "system", "event", withNote(`The seller accepted a full refund of $${(orderRow.total / 100).toFixed(2)}.`)).run();
              await closeLinkedReturn(claim.order_id, "refunded", ", refunded_at = ?", [now]);
              ok = true;
            }
            if (!ok) return conflict();
          } else if (sub === "resolve") {
            if (role !== "admin") return json({ error: "Admins only" }, 403);
            const outcome = body.outcome;
            if (outcome !== "refund" && outcome !== "release") return json({ error: 'outcome must be "refund" or "release"' }, 400);
            if (claim.status !== "escalated") return json({ error: "Only escalated claims can be resolved by review" }, 409);
            const closed = await env.DB.prepare(`UPDATE claims SET status = ?, resolution = ?, resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND status = 'escalated'`).bind(outcome === "refund" ? "resolved_refund" : "resolved_release", outcome, userId, now, now, claimId).run();
            if (!closed.meta.changes) return conflict();
            const moved = outcome === "refund"
              ? await refundBuyer(env, now, orderRow)
              : await releaseToSeller(env, now, orderRow, ", delivered_at = COALESCE(delivered_at, ?)", [now], "");
            if (!moved) {
              await env.DB.prepare("UPDATE claims SET status = 'escalated', resolution = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = ?").bind(claimId).run();
              return json({ error: "Order can no longer be moved (already confirmed or refunded)" }, 409);
            }
            await addClaimMsg(claimId, userId, "system", "event", withNote(outcome === "refund" ? `Lot-ly review: refund issued to the buyer ($${(orderRow.total / 100).toFixed(2)}).` : "Lot-ly review: funds released to the seller.")).run();
          } else return json({ error: "Not found" }, 404);

          const actionName = sub === "resolve" ? "resolve" : (body && body.action) || "update";
          const resolved = sub === "resolve" || actionName === "refund" || actionName === "withdraw";
          const otherIds = role === "admin" ? [claim.buyer_id, claim.seller_id] : [role === "buyer" ? claim.seller_id : claim.buyer_id];
          for (const uid of otherIds) {
            await notify(env, now, {
              userId: uid, actorId: userId,
              type: resolved ? "claim_resolved" : "claim_updated",
              title: resolved ? "A claim was resolved" : "A claim was updated",
              body: resolved ? "A buyer-protection claim on your order was closed." : "There's an update on a buyer-protection claim.",
              link: "/account/claims", entityType: "claim", entityId: claimId,
              eventKey: `${resolved ? "claim_resolved" : "claim_updated"}:${claimId}:${actionName}`,
            });
          }

          const fresh = await env.DB.prepare(`${CLAIM_SELECT} WHERE c.id = ?`).bind(claimId).first();
          return json({ claim: shapeClaim(fresh, role) });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }
    {
      const lm = path.match(/^\/api\/orders\/([^/]+)\/label$/);
      if (lm && request.method === "POST") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const order = unpackOrder(await env.DB.prepare(`${ORDER_SELECT} WHERE o.id = ?`).bind(lm[1]).first());
        if (!order) return json({ error: "Order not found" }, 404);
        if (order.seller_id !== userId) return json({ error: "Only the seller can print a label" }, 403);
        if (!sellerMaySeeShipTo(order)) {
          return json({ error: "A label can be printed once the buyer has checked out and paid." }, 409);
        }
        if (shipLabelsEnabled(env)) {
          const body = await request.json().catch(() => ({}));
          const bought = await buyLabelForOrder(env, now, order.id, { deps: { notify }, manual: true, force: !!(body && body.force) });
          if (bought.ok) return json({ ok: true, label: bought.label });
          return json({ error: bought.error || "Could not make a label", label_status: bought.label_status || null }, bought.status || 400);
        }
        const provider = createLabelProvider(env);
        const result = await provider.createLabel(order);
        const status = result.disabled ? 409 : (result.error ? 400 : 200);
        return json(result, status);
      }
    }
    if (path === "/api/orders" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ orders: [] });
      const role = url.searchParams.get("role");
      const where = role === "buyer" ? "o.buyer_id = ?" : role === "seller" ? "o.seller_id = ?" : "(o.buyer_id = ? OR o.seller_id = ?)";
      const binds = role === "buyer" || role === "seller" ? [userId] : [userId, userId];
      const { results } = await env.DB.prepare(`${ORDER_SELECT} WHERE ${where} ORDER BY o.created_at DESC LIMIT 100`).bind(...binds).all();
      const withRev = await attachShipment(env, await attachOrderItems(env, await attachReviews(env, now, (results || []).map(unpackOrder), userId)));
      return json({ orders: withRev.map((o) => withRole(o, userId)) });
    }
    {
      const m = path.match(/^\/api\/orders\/([^/]+)(?:\/(ship|deliver|confirm|pickup|cancel|cancel-request|cancel-decline|cancel-unpaid|label-preview))?$/);
      if (m) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const order = unpackOrder(await env.DB.prepare(`${ORDER_SELECT} WHERE o.id = ?`).bind(m[1]).first());
          if (!order) return json({ error: "Order not found" }, 404);
          const isSeller = order.seller_id === userId;
          const isBuyer = order.buyer_id === userId;
          if (!isSeller && !isBuyer) return json({ error: "Not your order" }, 403);
          const action = m[2];
          if (!action) {
            if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
            const [one] = await attachShipment(env, await attachOrderItems(env, await attachReviews(env, now, [order], userId)));
            return json({ order: withRole(one, userId) });
          }
          if (action === "label-preview") {
            if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
            if (!isSeller) return json({ error: "Only the seller can preview the label" }, 403);
            if (order.shipping_type === "pickup") return json({ error: "This is a local pickup order, so there is nothing to ship." }, 409);
            if (!order.checkout_completed_at || !order.ship_line1) return json({ error: "The buyer hasn't checked out with a shipping address yet." }, 409);
            if (!["pending", "shipped", "delivered"].includes(order.status)) return json({ error: "The label preview is available while an order is paid and on its way." }, 409);
            const lines = await loadLabelLines(env, order.id);
            const sellerRow = await env.DB.prepare(`SELECT name, ${SHIP_FROM_SELECT} FROM users WHERE id = ?`).bind(userId).first();
            const preview = buildLabelPreview({ order, lines, shipFrom: shipFromOf(sellerRow), sellerName: sellerRow && sellerRow.name });
            return json({ preview });
          }
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          if (action === "cancel-unpaid") {
            if (!isSeller) return json({ error: "Only the seller can cancel an unpaid order" }, 403);
            if (order.status !== "awaiting_checkout") return json({ error: "This order isn't waiting on the buyer any more" }, 409);
            if (now - Number(order.created_at) < SELLER_CANCEL_AFTER_SEC) return json({ error: "Give the buyer a day to check out first. You can cancel this order after 24 hours.", can_cancel_unpaid_at: Number(order.created_at) + SELLER_CANCEL_AFTER_SEC }, 409);
            const done = await voidUnpaidOrder(env, now, order, { reason: "seller_cancelled" }, { notify, postOrderThreadEvent });
            if (!done) return json({ error: "Order was updated by someone else, refresh and try again" }, 409);
            forgetInsights(order.seller_id);
            return json({ ok: true, status: "refunded", cancel_reason: "nonpayment" });
          }
          let result;
          let cancelInfo = null;
          if (action === "ship") {
            if (!isSeller) return json({ error: "Only the seller can mark an order as shipped" }, 403);
            if (order.shipping_type === "pickup") return json({ error: "This is a local pickup order. Mark it picked up instead." }, 409);
            if (order.status === "awaiting_checkout") return json({ error: "The buyer hasn't completed checkout with a shipping address yet" }, 409);
            if (order.status !== "pending") return json({ error: `Cannot ship an order that is ${order.status}` }, 409);
            if (!order.checkout_completed_at || !order.ship_line1) return json({ error: "The buyer hasn't completed checkout with a shipping address yet" }, 409);
            const body = await request.json().catch(() => ({}));
            // A label bought through Lot-ly already has the carrier and tracking number; use them when none are typed in.
            if (order.label_status === "purchased" && order.tracking_number && !String(body.tracking_number || "").trim()) { body.tracking_number = order.tracking_number; body.carrier = order.carrier || "USPS"; }
            const resolved = resolveTracking(body.tracking_number, body.carrier);
            result = await env.DB.prepare("UPDATE orders SET status = 'shipped', carrier = ?, tracking_number = ?, shipped_at = ?, updated_at = ?, usps_next_poll_at = CASE WHEN LOWER(COALESCE(?, '')) = 'usps' THEN ? ELSE usps_next_poll_at END WHERE id = ? AND status = 'pending'").bind(resolved.carrier, resolved.tracking_number, now, now, resolved.carrier, now, order.id).run();
            // Feature 46: shipping while the seller is away banks the away time, so shipping-speed stats ignore the trip.
            if (result && result.meta && result.meta.changes) { try { await accrueShipPause(env, order.id, now); } catch (_e) { /* best-effort */ } }
          } else if (action === "pickup") {
            if (!isSeller) return json({ error: "Only the seller can mark an order as picked up" }, 403);
            if (order.shipping_type !== "pickup") return json({ error: "This order is not a local pickup" }, 409);
            if (order.status !== "pending") return json({ error: `Cannot mark picked up an order that is ${order.status}` }, 409);
            result = await env.DB.prepare("UPDATE orders SET status = 'picked_up', picked_up_at = ?, delivered_at = COALESCE(delivered_at, ?), updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, now, now, order.id).run();
          } else if (action === "cancel" || action === "cancel-request" || action === "cancel-decline") {
            const role = isSeller ? "seller" : "buyer";
            if (order.status === "refunded" && order.cancelled_at) return json({ error: "This order was already cancelled" }, 409);
            if (order.status !== "pending") return json({ error: order.status === "awaiting_checkout" || order.status === "awaiting_payment" ? "This order isn't paid yet. Ask the other person or let it expire." : `This order has already ${order.status === "refunded" ? "been refunded" : "moved on"} and can't be cancelled here. Use a return or claim instead.` }, 409);
            const cs = cancelState(clockOf(order), role, now, { claimActive: ["open", "return_offered", "return_accepted", "disputed", "escalated"].includes(order.claim_status) });
            const body = await request.json().catch(() => ({}));
            if (action === "cancel-decline") {
              if (!isSeller) return json({ error: "Only the seller can decline a cancellation request" }, 403);
              if (!order.cancel_requested_at || order.cancel_request_declined_at) return json({ error: "There's no open cancellation request" }, 409);
              result = await env.DB.prepare("UPDATE orders SET cancel_request_declined_at = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND cancel_requested_at IS NOT NULL AND cancel_request_declined_at IS NULL").bind(now, now, order.id).run();
            } else {
              const reason = String(body.reason || "");
              if (!isValidCancelReason(role, reason)) return json({ error: "Pick a reason for cancelling" }, 400);
              if (action === "cancel-request") {
                if (!isBuyer) return json({ error: "Only the buyer can request a cancellation" }, 403);
                if (cs.can_cancel) return json({ error: "You can cancel this order right away, no request needed" }, 409);
                if (!cs.can_request) return json({ error: cs.declined ? "The seller already declined your request. Message them or open a claim if the item never arrives." : cs.requested ? "You already asked the seller to cancel" : "This order can't be cancelled" }, 409);
                cancelInfo = { by: "buyer", reason, note: cleanCancelNote(body.note) };
                result = await env.DB.prepare("UPDATE orders SET cancel_requested_at = ?, cancel_request_reason = ?, cancel_request_note = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND cancel_requested_at IS NULL AND cancelled_at IS NULL").bind(now, reason, cleanCancelNote(body.note) || null, now, order.id).run();
              } else {
                if (!cs.can_cancel) return json({ error: role === "buyer" ? "The grace period for cancelling yourself has passed. Send the seller a cancellation request instead." : "This order can't be cancelled" }, 409);
                cancelInfo = { by: role, reason, note: cleanCancelNote(body.note) };
                const ok = await cancelAndRefund(env, now, order.id, cancelInfo, cancelDeps);
                result = { meta: { changes: ok ? 1 : 0 } };
              }
            }
          } else if (action === "deliver") {
            if (!isSeller && !isBuyer) return json({ error: "Not your order" }, 403);
            if (order.status !== "shipped") return json({ error: `Cannot mark delivered an order that is ${order.status}` }, 409);
            result = await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ?, updated_at = ? WHERE id = ? AND status = 'shipped'").bind(now, now, order.id).run();
          } else {
            if (!isBuyer) return json({ error: "Only the buyer can confirm receipt" }, 403);
            const acceptErr = acceptError(order, order.claim_status);
            if (acceptErr) return json({ error: acceptErr }, 409);
            // Release the held funds to the seller exactly once (atomic; blocked by an active claim even if one is opened concurrently).
            const ok = await releaseToSeller(env, now, order, "", [], `AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.order_id = orders.id AND c.status IN ${ACTIVE_CLAIM})`);
            result = { meta: { changes: ok ? 1 : 0 } };
          }
          if (!result.meta.changes) return json({ error: "Order was updated by someone else, refresh and try again" }, 409);
          if (action === "ship") {
            const updatedShip = await env.DB.prepare("SELECT carrier, tracking_number FROM orders WHERE id = ?").bind(order.id).first();
            const url = trackingUrl(updatedShip && updatedShip.carrier, updatedShip && updatedShip.tracking_number);
            const trackBit = updatedShip && updatedShip.tracking_number ? ` Tracking: ${updatedShip.tracking_number}${updatedShip.carrier ? " (" + updatedShip.carrier + ")" : ""}.` : "";
            await notify(env, now, {
              userId: order.buyer_id, actorId: userId, type: "order_shipped",
              title: "Your order has shipped", body: (order.title ? order.title + " is on its way." : "Your order is on its way.") + trackBit + (url ? " Track: " + url : ""),
              link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_shipped:${order.id}`,
            });
            await postOrderThreadEvent(env, now, { ...order, ...(updatedShip || {}) }, "shipped");
          } else if (action === "pickup") {
            await notify(env, now, {
              userId: order.buyer_id, actorId: userId, type: "order_picked_up",
              title: "Ready to confirm pickup", body: (order.title ? order.title + " was marked picked up. " : "Your order was marked picked up. ") + "Confirm when you've collected it.",
              link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_picked_up:${order.id}`,
            });
            await postOrderThreadEvent(env, now, order, "picked_up");
          } else if (action === "deliver") {
            const target = isSeller ? order.buyer_id : order.seller_id;
            await notify(env, now, {
              userId: target, actorId: userId, type: "order_delivered",
              title: "Order delivered", body: order.title ? `${order.title} was marked delivered.` : "An order was marked delivered.",
              link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_delivered:${order.id}`,
            });
            await postOrderThreadEvent(env, now, order, "delivered");
          } else if (action === "cancel") {
            await announceCancellation(env, now, order, { ...cancelInfo, actorId: userId }, cancelDeps);
          } else if (action === "cancel-request") {
            await notify(env, now, {
              userId: order.seller_id, actorId: userId, type: "order_cancel_requested",
              title: "A buyer asked to cancel an order",
              body: `${order.title || "An order"}: ${cancelReasonLabel(cancelInfo.reason)}.${cancelInfo.note ? ` Note: ${cancelInfo.note}` : ""} Approve it to refund the buyer, or decline if you're shipping.`,
              link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_cancel_requested:${order.id}`,
            });
            await postOrderThreadEvent(env, now, order, "cancel_requested");
          } else if (action === "cancel-decline") {
            await notify(env, now, {
              userId: order.buyer_id, actorId: userId, type: "order_cancel_declined",
              title: "Your cancellation request was declined",
              body: `${order.title || "Your order"} is still on its way. Message the seller if you need to talk it through.`,
              link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_cancel_declined:${order.id}`,
            });
            await postOrderThreadEvent(env, now, order, "cancel_declined");
          } else if (action === "confirm") {
            await notify(env, now, {
              userId: order.seller_id, actorId: userId, type: "order_confirmed",
              title: "The buyer says everything's OK", body: (order.title ? order.title + ": " : "") + (order.payment_method === "stripe" ? "the buyer confirmed it arrived as described. Your payout is being sent through Stripe." : "the buyer confirmed it arrived as described. Your payout was released to your balance."),
              link: "/account/sales", entityType: "order", entityId: order.id, eventKey: `order_confirmed:${order.id}`,
            });
          }
          const updated = unpackOrder(await env.DB.prepare(`${ORDER_SELECT} WHERE o.id = ?`).bind(order.id).first());
          const [one] = await attachShipment(env, await attachOrderItems(env, await attachReviews(env, now, [updated], userId)));
          return json({ order: withRole(one, userId) });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }
    if (path === "/api/stats" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const day = 86400;
      const since = now - 29 * day;
      const [ord, lotsAgg, offerAgg, daily, top, user, claimAgg] = await Promise.all([
        env.DB.prepare(`SELECT SUM(CASE WHEN status != 'refunded' THEN 1 ELSE 0 END) AS sales,
            COALESCE(SUM(CASE WHEN status != 'refunded' THEN amount END), 0) AS revenue,
            COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount END), 0) AS payout_completed,
            COALESCE(SUM(CASE WHEN status IN ('pending', 'shipped', 'delivered') THEN amount END), 0) AS payout_pending,
            COALESCE(SUM(CASE WHEN status != 'refunded' THEN fee END), 0) AS buyer_fees,
            COALESCE(SUM(CASE WHEN status != 'refunded' THEN item_count END), 0) AS items_sold,
            COALESCE(SUM(CASE WHEN status != 'refunded' THEN discount END), 0) AS bundle_discounts,
            SUM(CASE WHEN status != 'refunded' AND item_count > 1 THEN 1 ELSE 0 END) AS bundle_orders,
            SUM(CASE WHEN status = 'refunded' THEN 1 ELSE 0 END) AS refunded,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS to_ship,
            SUM(CASE WHEN status = 'shipped' THEN 1 ELSE 0 END) AS in_transit,
            SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS awaiting_confirmation,
            SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN cancelled_at IS NOT NULL AND cancelled_at >= ? AND (cancel_by = 'system' OR (cancel_by = 'seller' AND COALESCE(cancel_reason, '') != 'buyer_requested')) THEN 1 ELSE 0 END) AS seller_cancelled_90d,
            SUM(CASE WHEN cancelled_at IS NOT NULL THEN 1 ELSE 0 END) AS cancelled
          FROM orders WHERE seller_id = ?`).bind(now - 90 * day, userId).first(),
        env.DB.prepare(`SELECT
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END) AS sold,
            SUM(CASE WHEN status = 'ended' AND relisted_to IS NULL THEN 1 ELSE 0 END) AS ended,
            COALESCE(SUM(views), 0) AS views_total
          FROM lots WHERE seller_id = ?`).bind(userId).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM offers o JOIN lots l ON l.id = o.lot_id WHERE l.seller_id = ? AND o.status = 'pending'").bind(userId).first(),
        env.DB.prepare("SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS sales, SUM(amount) AS revenue FROM orders WHERE seller_id = ? AND status != 'refunded' AND created_at >= ? GROUP BY d").bind(userId, since).all(),
        env.DB.prepare(`SELECT l.id, l.title, l.image_keys, l.status, l.current_bid AS price, l.views,
            (SELECT COUNT(*) FROM bids b WHERE b.lot_id = l.id) AS bids,
            (SELECT COUNT(*) FROM offers o WHERE o.lot_id = l.id) AS offers,
            (SELECT SUM(oi.price) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = l.id AND o.status != 'refunded') AS sold_amount,
            l.quantity
          FROM lots l WHERE l.seller_id = ?
          ORDER BY (l.views + 5 * (SELECT COUNT(*) FROM offers o WHERE o.lot_id = l.id) + 5 * (SELECT COUNT(*) FROM bids b WHERE b.lot_id = l.id) + CASE WHEN l.status = 'sold' THEN 100 ELSE 0 END) DESC, l.created_at DESC
          LIMIT 5`).bind(userId).all(),
        env.DB.prepare("SELECT balance FROM users WHERE id = ?").bind(userId).first(),
        env.DB.prepare(`SELECT SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS to_respond, SUM(CASE WHEN status IN ${ACTIVE_CLAIM} THEN 1 ELSE 0 END) AS active FROM claims WHERE seller_id = ?`).bind(userId).first(),
      ]);
      // Feature 41: stock left on multi-quantity listings, and the latest sales out of stock (variant and quantity).
      let stock = { listings: [], recent: [] };
      try {
        const [stockLots, recentLines] = await Promise.all([
          env.DB.prepare(`SELECT id, title, image_keys, status, quantity, variant_dims, current_bid AS price FROM lots
            WHERE seller_id = ? AND quantity IS NOT NULL AND status IN ('active', 'sold') ORDER BY quantity ASC, created_at DESC LIMIT 8`).bind(userId).all(),
          env.DB.prepare(`SELECT oi.order_id, oi.lot_id, COALESCE(l.title, oi.title) AS title, oi.image_keys, oi.variant_label, oi.quantity, oi.price, o.status, o.created_at
            FROM orders o JOIN order_items oi ON oi.order_id = o.id LEFT JOIN lots l ON l.id = oi.lot_id
            WHERE o.seller_id = ? AND oi.stock_line = 1 AND o.status != 'refunded' ORDER BY o.created_at DESC LIMIT 6`).bind(userId).all(),
        ]);
        stock = {
          listings: (stockLots.results || []).map((l) => ({ ...l, variant_dims: parseDims(l.variant_dims), sold_out: l.status === "sold" })),
          recent: (recentLines.results || []).map((r) => ({ ...r, line_label: lineLabel(r.variant_label, r.quantity) })),
        };
      } catch (_e) { /* columns arrive with migration 0039 */ }
      // 30 daily buckets (UTC), oldest first, zero-filled
      const byDay = Object.fromEntries(daily.results.map((r) => [r.d, r]));
      const series = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date((now - i * day) * 1000).toISOString().slice(0, 10);
        series.push({ date: d, sales: byDay[d]?.sales || 0, revenue: byDay[d]?.revenue || 0 });
      }
      return json({
        sales: ord.sales || 0, revenue: ord.revenue, refunded: ord.refunded || 0, cancelled: ord.cancelled || 0, seller_cancelled_90d: ord.seller_cancelled_90d || 0,
        items_sold: ord.items_sold || 0, bundle_orders: ord.bundle_orders || 0, bundle_discounts: ord.bundle_discounts || 0,
        claims_to_respond: claimAgg.to_respond || 0, claims_active: claimAgg.active || 0,
        unanswered_questions: await countUnanswered(env, userId),
        payout_completed: ord.payout_completed, payout_pending: ord.payout_pending, buyer_fees: ord.buyer_fees,
        balance: user?.balance || 0,
        to_ship: ord.to_ship || 0, in_transit: ord.in_transit || 0, awaiting_confirmation: ord.awaiting_confirmation || 0, completed: ord.completed || 0,
        active: lotsAgg.active || 0, sold_listings: lotsAgg.sold || 0, ended: lotsAgg.ended || 0,
        pendingOffers: offerAgg.n || 0,
        views_total: lotsAgg.views_total || 0,
        daily: series, top_listings: top.results, stock,
        // legacy keys (previous /api/stats shape)
        sold: ord.sales || 0, total: ord.revenue,
      });
    }
    // The second step: the seller accepted, now the buyer presses Buy. This makes the order at the accepted price (checkout, and
    // the address, come next, exactly like any other order). One conditional UPDATE claims the offer: only that buyer, only
    // before the 24 hours end, only once.
    if (path === "/api/offers/buy" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        await expireOffers(env, now);
        const body = await request.json();
        const offer = await env.DB.prepare(
          "SELECT o.*, l.seller_id, l.title, l.current_bid AS list_price, l.min_offer_cents, l.status AS lot_status, l.listing_type FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?"
        ).bind(body.offer_id).first();
        if (!offer) return json({ error: "Offer not found" }, 404);
        if (offer.buyer_id !== userId) return json({ error: "Not your offer" }, 403);
        if (offer.status === "accepted" && Number(offer.two_step) === 1 && (offer.order_id || offer.bought_at)) return json({ error: "You already bought this item", code: "already_bought", order_id: offer.order_id || null }, 409);
        if (offer.status === "expired") return json({ error: "This offer has expired, so the item is no longer held for you", code: "expired" }, 409);
        if (offer.status !== "accepted" || Number(offer.two_step) !== 1) return json({ error: offer.status === "pending" ? "The seller hasn't accepted this offer yet" : `Offer already ${offer.status}` }, 409);
        if (!offer.expires_at || Number(offer.expires_at) <= now) { await expireOffers(env, now); return json({ error: "This offer has expired, so the item is no longer held for you", code: "expired" }, 409); }
        { const gr = await gateResponse(env, now, { actorId: userId, otherId: offer.seller_id, action: "checkout" }); if (gr) return gr; }
        const claim = await env.DB.prepare("UPDATE offers SET bought_at = ?, updated_at = ? WHERE id = ? AND status = 'accepted' AND two_step = 1 AND bought_at IS NULL AND buyer_id = ? AND expires_at > ?").bind(now, now, offer.id, userId, now).run();
        if (!claim.meta.changes) return json({ error: "This offer was just used or has expired", code: "conflict" }, 409);
        const unclaim = () => env.DB.prepare("UPDATE offers SET bought_at = NULL WHERE id = ? AND order_id IS NULL").bind(offer.id).run();
        const [offered] = await attachOfferItems(env, [offer]);
        const isBundle = !!(offered && offered.is_bundle);
        let bundleNow = null;
        if (isBundle) {
          const q = await bundleQuote(env, now, offer.buyer_id, { lot_ids: offered.items.map((i) => i.lot_id), variants: offerVariantsOf(offered) });
          if (q.error) { await unclaim(); return json({ error: q.error, conflict: true }, q.status || 409); }
          bundleNow = q;
          offer.list_price = q.quote.item_price;
        }
        const done = await sellOffer(env, now, { offer, offered, isBundle, bundleNow, actorId: userId, role: "buyer", auto: false, claimed: true });
        if (done.fail) { await unclaim(); return json(done.fail.body, done.fail.status); }
        await env.DB.prepare("UPDATE offers SET order_id = ? WHERE id = ?").bind(done.order_id, offer.id).run();
        return json({ status: "bought", order_id: done.order_id, amount: offer.amount });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/offers/respond" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        await expireOffers(env, now);
        const body = await request.json();
        const offer = await env.DB.prepare(
          "SELECT o.*, l.seller_id, l.title, l.current_bid AS list_price, l.min_offer_cents, l.auto_accept_cents, l.auto_decline_cents, l.status AS lot_status, l.listing_type FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?"
        ).bind(body.offer_id).first();
        if (!offer) return json({ error: "Offer not found" }, 404);
        const role = offerRoleOf(offer, userId);
        if (!role) return json({ error: "Not your offer" }, 403);
        const action = String(body.action || "");
        if (action === "withdraw" || action === "withdrawn") {
          // A buyer takes back their own pending offer. The seller's view then shows it as withdrawn.
          if (role !== "buyer") return json({ error: "Only the buyer can withdraw this offer" }, 403);
          const holdLive = offerHoldLive(offer, now);
          if (offer.status !== "pending" && !holdLive) return json({ error: offer.status === "accepted" && (offer.order_id || offer.bought_at) ? "You already bought this item" : `Offer already ${offer.status}` }, 409);
          if (!holdLive && offer.expires_at && offer.expires_at <= now) {
            await expireOffers(env, now);
            return json({ error: "This offer has expired" }, 409);
          }
          if (!offerCanWithdraw(offer, userId, now)) return json({ error: "You can only withdraw an offer you sent while it's waiting on the seller" }, 409);
          // Withdrawing an accepted offer before buying also lets go of the item.
          const gone = await env.DB.prepare("UPDATE offers SET status = 'withdrawn', updated_at = ? WHERE id = ? AND (status = 'pending' OR (status = 'accepted' AND two_step = 1 AND bought_at IS NULL))").bind(now, offer.id).run();
          if (!gone.meta.changes) return json({ error: "This offer was already updated" }, 409);
          if (holdLive) await env.DB.prepare("UPDATE reservations SET status = 'released', ended_at = ? WHERE offer_id = ? AND status = 'active'").bind(now, offer.id).run();
          await notify(env, now, {
            userId: offer.seller_id, actorId: userId, type: "offer_withdrawn",
            title: "Offer withdrawn",
            body: `The buyer withdrew their ${moneyText(offer.amount)} offer on ${offer.title || "a listing"}.`,
            link: "/account/offers", entityType: "offer", entityId: offer.id, eventKey: `offer_withdrawn:${offer.id}`,
          });
          await postOfferThreadMessage(env, now, {
            action: "withdrawn", offerId: offer.id, lotId: offer.lot_id, lotTitle: offer.title, amount: offer.amount,
            fromUser: userId, toUser: offer.seller_id,
          });
          return json({ status: "withdrawn" });
        }
        if (!["accepted", "declined", "countered", "counter"].includes(action)) return json({ error: "Invalid action" }, 400);
        const isCounter = action === "countered" || action === "counter";
        if (offer.status !== "pending") return json({ error: `Offer already ${offer.status}` }, 409);
        if (offer.expires_at && offer.expires_at <= now) {
          await expireOffers(env, now);
          return json({ error: "This offer has expired" }, 409);
        }
        if (!offerCanRespond(offer, userId, now)) return json({ error: "Waiting for the other person to respond" }, 403);
        const [offered] = await attachOfferItems(env, [offer]);
        const isBundle = !!(offered && offered.is_bundle);
        const bundleIds = isBundle ? offered.items.map((i) => i.lot_id) : null;
        let bundleNow = null;
        if (isBundle && (isCounter || action === "accepted")) {
          const q = await bundleQuote(env, now, offer.buyer_id, { lot_ids: bundleIds, variants: offerVariantsOf(offered) });
          if (q.error) return json({ error: q.error, conflict: q.status === 409, lot_id: q.lot_id, unavailable_ids: q.unavailable_ids }, q.status || 409);
          bundleNow = q;
          offer.list_price = q.quote.item_price;
        } else {
          const sale = await loadActiveSale(env, offer.seller_id, now);
          offer.list_price = checkoutUnitPrice({
            seller_id: offer.seller_id, status: offer.lot_status, listing_type: offer.listing_type, current_bid: offer.list_price,
          }, sale, now);
        }

        if (isCounter) {
          const amount = Math.round(parseFloat(body.amount) * 100);
          if (!Number.isFinite(amount) || amount <= 0) return json({ error: "Enter a valid counter-offer amount" }, 400);
          if (!isBundle && offer.lot_status !== "active") return json({ error: "Lot is no longer available" }, 409);
          if (role === "buyer") { const away = await awayError(env, offer.seller_id, now); if (away) return json({ error: away, seller_away: true }, 409); }
          if (amount >= (offer.list_price || 0)) return json({ error: "Counter-offer must be below the " + (isBundle ? "bundled price" : "listing price") }, 400);
          if (amount === offer.amount) return json({ error: "Counter-offer must be a different amount" }, 400);
          const round = Number(offer.round) || 1;
          if (round >= OFFER_MAX_ROUNDS) return json({ error: `This negotiation has reached the ${OFFER_MAX_ROUNDS}-round limit. You can accept or decline.` }, 409);
          const minOffer = isBundle
            ? (bundleNow ? bundleNow.lots.reduce((n, l) => n + (parseInt(l.min_offer_cents, 10) || 0), 0) : 0)
            : (parseInt(offer.min_offer_cents, 10) || 0);
          if (role === "buyer" && minOffer && amount < minOffer) {
            return json({ error: `This seller's minimum offer is ${moneyText(minOffer)}.`, min_offer_cents: minOffer }, 409);
          }
          // Feature 39: a buyer's counter is checked against the seller's private thresholds. At or above auto-accept it
          // is accepted straight away; below auto-decline it is turned away politely and the seller's counter stays open.
          let counterDecision = "review";
          if (role === "buyer") {
            const rules = isBundle
              ? bundleOfferRules(bundleNow ? bundleNow.lots : [])
              : { accept: offer.auto_accept_cents, decline: offer.auto_decline_cents };
            counterDecision = offerDecision(amount, rules);
            if (counterDecision === "decline") return json({ error: AUTO_DECLINE_MESSAGE, status: "auto_declined" }, 409);
            // Feature 46: same allowance for counters; an unverified buyer's counter waits for the seller even above auto-accept.
            const ot = await offerTrust(env, userId, amount, { checkOpen: false });
            if (ot.blocked) return json(ot.blocked.body, ot.blocked.status);
            if (!ot.verified && counterDecision === "accept") counterDecision = "review";
          }
          const moved = await env.DB.prepare("UPDATE offers SET status = 'countered', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, offer.id).run();
          if (!moved.meta.changes) return json({ error: "This offer was already updated" }, 409);
          const newId = crypto.randomUUID();
          const expires = now + OFFER_TTL;
          const chainId = offer.chain_id || offer.id;
          await env.DB.prepare(
            `INSERT INTO offers (id, lot_id, buyer_id, amount, status, created_at, chain_id, round, parent_id, from_role, expires_at, updated_at, variant_id, variant_label)
             VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(newId, offer.lot_id, offer.buyer_id, amount, now, chainId, round + 1, offer.id, role, expires, now, offer.variant_id || null, offer.variant_label || null).run();
          if (isBundle && offered.items && offered.items.length) {
            await env.DB.batch(offered.items.map((it, i) => env.DB.prepare(
              "INSERT INTO offer_items (offer_id, lot_id, price, position, title, image_keys, variant_id, variant_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            ).bind(newId, it.lot_id, it.price, it.position != null ? it.position : i, it.title || null, it.image_keys || null, it.variant_id || null, it.variant_label || null)));
          }
          if (counterDecision === "accept") {
            await postOfferThreadMessage(env, now, {
              action: "countered", offerId: newId, lotId: offer.lot_id, lotTitle: offer.title, amount,
              previousAmount: offer.amount, fromUser: userId, toUser: offer.seller_id, itemCount: isBundle ? offered.item_count : 1,
            });
            const done = await autoAcceptOffer(env, now, newId);
            if (done) return json({ status: "accepted", auto_accepted: true, order_id: done.order_id || null, reserved: !!done.reserved, buy_by: done.expires_at || null, id: newId });
          }
          const otherId = role === "seller" ? offer.buyer_id : offer.seller_id;
          const itemLabel = isBundle ? (offer.title + " + " + (offered.item_count - 1) + " more") : (offer.title || "a listing");
          await notify(env, now, {
            userId: otherId, actorId: userId, type: "offer_countered",
            title: "Counter-offer",
            body: `${role === "seller" ? "The seller" : "The buyer"} countered at ${moneyText(amount)} on ${itemLabel} (previously ${moneyText(offer.amount)}).`,
            link: "/account/offers", entityType: "offer", entityId: newId, eventKey: `offer_countered:${newId}`,
          });
          await postOfferThreadMessage(env, now, {
            action: "countered", offerId: newId, lotId: offer.lot_id, lotTitle: offer.title, amount,
            previousAmount: offer.amount, fromUser: userId, toUser: otherId, itemCount: isBundle ? offered.item_count : 1,
          });
          const fresh = await env.DB.prepare(
            "SELECT o.*, l.title, l.image_keys, l.current_bid AS list_price, l.min_offer_cents, l.seller_id, l.status AS lot_status FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?"
          ).bind(newId).first();
          const [shaped] = await attachOfferItems(env, [fresh]);
          if (bundleNow) shaped.list_price = bundleNow.quote.item_price;
          return json({ status: "countered", id: newId, offer: shapeOffer(shaped, userId, now) });
        }

        if (action === "accepted") {
          const done = await acceptOffer(env, now, { offer, offered, isBundle, bundleNow, actorId: userId, role, auto: false });
          if (done.fail) return json(done.fail.body, done.fail.status);
          return json({ status: "accepted", order_id: done.order_id || null, reserved: !!done.reserved, buy_by: done.expires_at || null });
        }

        const declined = await env.DB.prepare("UPDATE offers SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, offer.id).run();
        if (!declined.meta.changes) return json({ error: "This offer was already updated" }, 409);
        const otherId = role === "seller" ? offer.buyer_id : offer.seller_id;
        await notify(env, now, {
          userId: otherId, actorId: userId, type: "offer_declined",
          title: "Offer declined",
          body: `The ${moneyText(offer.amount)} offer on ${offer.title || "a listing"} was declined.`,
          link: "/account/offers", entityType: "offer", entityId: offer.id, eventKey: `offer_declined:${offer.id}`,
        });
        await postOfferThreadMessage(env, now, {
          action: "declined", offerId: offer.id, lotId: offer.lot_id, lotTitle: offer.title, amount: offer.amount,
          fromUser: userId, toUser: otherId,
        });
        return json({ status: "declined" });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    const runCheckout = async (userId, body) => {
      let peekType = null;
      if (body.order_id) {
        const peek = await env.DB.prepare("SELECT shipping_type FROM orders WHERE id = ?").bind(body.order_id).first();
        peekType = peek && peek.shipping_type;
      } else if (body.lot_id) {
        const peek = await env.DB.prepare("SELECT shipping_type, shipping, shipping_cents, pickup_city FROM lots WHERE id = ?").bind(body.lot_id).first();
        peekType = peek ? lotShipping(peek).type : null;
      }
      const isPickup = peekType === "pickup";
      let address = null;
      if (!isPickup) {
        const loaded = await loadAddress(env, userId, body);
        if (loaded.error) return json({ error: loaded.error, field: loaded.field, code: loaded.code, expected: loaded.expected, can_override: loaded.can_override }, 400);
        address = loaded.address;
      } else if (body.address_id || body.address || body.line1) {
        const loaded = await loadAddress(env, userId, body);
        if (!loaded.error) address = loaded.address;
      }
      if (body.order_id) {
        const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(body.order_id).first();
        if (!order) return json({ error: "Order not found" }, 404);
        if (order.buyer_id !== userId) return json({ error: "Not your order" }, 403);
        if (order.status !== "awaiting_checkout") return json({ error: order.checkout_completed_at ? "Checkout is already complete" : "This order can't be checked out" }, 409);
        { const gr = await gateResponse(env, now, { actorId: userId, otherId: order.seller_id, action: "checkout" }); if (gr) return gr; }
        const a = address || {};
        const stripeOn = stripeEnabled(env);
        const done = await env.DB.prepare(
          `UPDATE orders SET status = ?, ship_name = ?, ship_line1 = ?, ship_line2 = ?, ship_city = ?, ship_state = ?, ship_zip = ?, ship_country = ?, checkout_completed_at = ?, updated_at = ?${stripeOn ? ", payment_method = 'stripe', payment_status = 'unpaid', payment_expires_at = ?" : ""}
           WHERE id = ? AND status = 'awaiting_checkout'`
        ).bind(stripeOn ? "awaiting_payment" : "pending", a.name || null, a.line1 || null, a.line2 || null, a.city || null, a.state || null, a.zip || null, a.country || null, now, now, ...(stripeOn ? [now + ORDER_PAY_HOLD_SEC] : []), order.id).run();
        if (!done.meta.changes) return json({ error: "Checkout is already complete" }, 409);
        if (body.save_address && address) await saveAddressForUser(env, userId, address, now, !!body.default_address);
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(order.lot_id).first();
        const quote = {
          item_price: order.amount,
          subtotal: order.subtotal != null ? order.subtotal : order.amount,
          discount: order.discount || 0,
          discount_percent: order.discount_percent || 0,
          item_count: order.item_count || 1,
          fee: order.fee,
          shipping: order.shipping,
          shipping_type: order.shipping_type,
          shipping_label: order.shipping_type === "pickup" ? "Local pickup" : (order.shipping ? (Number(order.item_count) > 1 ? `Combined shipping ${moneyText(order.shipping)}` : `Shipping ${moneyText(order.shipping)}`) : (Number(order.item_count) > 1 ? "Free combined shipping" : "Free shipping")),
          total: order.total != null ? order.total : (order.amount + order.fee + order.shipping),
        };
        if (stripeOn) {
          const pay = await startOrderPayment(env, now, order.id, userId);
          return json({ status: "payment_required", order_id: order.id, ...quote, address, ...(pay.total != null ? { total: pay.total, tax: pay.tax || 0 } : {}), checkout_url: pay.url || null, payment_error: pay.error || null });
        }
        await postOrderThreadEvent(env, now, { ...order, status: "pending", item_count: order.item_count }, "paid");
        return json({ status: "checked_out", order_id: order.id, ...quote, address });
      }
      const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(body.lot_id).first();
      { const g = purchaseLotGate(lot); if (g) return json({ error: g.error, code: g.code }, g.status); }
      if (lot.seller_id === userId) return json({ error: "You can't buy your own listing" }, 400);
      { const gr = await gateResponse(env, now, { actorId: userId, otherId: lot.seller_id, action: "buy", lot }); if (gr) return gr; }
      if (await isDemoSeller(env, lot.seller_id) && !(await isDemoUser(env, userId))) return json({ error: DEMO_SALE_MSG }, 409);
      { const away = await awayError(env, lot.seller_id, now); if (away) return json({ error: away, seller_away: true }, 409); }
      // Labels through EasyPost: a "calculated" listing is charged the live label rate for this buyer's ZIP (null when off or no rate).
      const shipOverride = await liveShipOverride(env, now, lot, address);
      if (isStocked(lot)) {
        // Feature 41: buy one or more units (of one variant) out of stock.
        if (lot.listing_type !== "fixed") return json({ error: "Lot not available" }, 400);
        const pick = await pickStock(env, lot, body.variant_id, body.quantity, { buyerId: userId, now });
        if (pick.error) return json({ error: pick.error, code: pick.code, stock: pick.stock }, pick.status || 400);
        const stripeOn = stripeEnabled(env);
        // Feature 58: checkout uses the server sale price, never a client-supplied amount.
        pick.unit = checkoutUnitPrice(lot, await loadActiveSale(env, lot.seller_id, now), now, pick.unit);
        const order = await createStockOrder(env, now, { lot, variant: pick.variant, qty: pick.qty, unit: pick.unit, buyerId: userId, source: "purchase", status: stripeOn ? "awaiting_payment" : "pending", address, card: stripeOn, shipOverride });
        if (!order) return json({ error: pick.qty > 1 ? "There aren't that many left. Lower the quantity and try again." : "Sorry, that just sold out.", code: "out_of_stock" }, 409);
        const quote = { ...checkoutQuote(lot, order.amount, shipOverride), quantity: pick.qty, unit_price: pick.unit, variant_id: order.variant_id, variant_label: order.variant_label };
        if (body.save_address && address) await saveAddressForUser(env, userId, address, now, !!body.default_address);
        await afterStockSale(env, now, lot);
        if (stripeOn) {
          const pay = await startOrderPayment(env, now, order.id, userId);
          return json({ status: "payment_required", order_id: order.id, itemPrice: order.amount, ...quote, address, ...(pay.total != null ? { total: pay.total, tax: pay.tax || 0 } : {}), checkout_url: pay.url || null, payment_error: pay.error || null });
        }
        await notify(env, now, {
          userId: lot.seller_id, actorId: userId, type: "item_sold",
          title: "Your item sold", body: `${itemWithLine(lot.title || "Your listing", order.variant_label, pick.qty)} sold for ${moneyText(order.amount)}.`,
          link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `item_sold:${order.id}`,
        });
        await postOrderThreadEvent(env, now, { ...order, lot_id: lot.id, buyer_id: userId, seller_id: lot.seller_id, status: "pending" }, "paid");
        return json({ status: "purchased", order_id: order.id, itemPrice: order.amount, ...quote, address });
      }
      // Feature 58: the paid amount is the live sale price computed here. A client amount is ignored.
      const itemPrice = checkoutUnitPrice(lot, await loadActiveSale(env, lot.seller_id, now), now);
      const quote = checkoutQuote(lot, itemPrice, shipOverride);
      const sold = await env.DB.prepare(`UPDATE lots SET status = 'sold' WHERE id = ? AND status = 'active' AND ${NOT_RESERVED_BY_OTHERS_SQL}`).bind(lot.id, now, userId).run();
      if (!sold.meta.changes) {
        const held = await reservationBlock(env, lot, userId, now);
        if (held) return json({ error: held.error, code: held.code }, 409);
        return json({ error: "Lot not available" }, 400);
      }
      const stripeOn = stripeEnabled(env);
      const order = await createOrder(env, now, { lot, buyerId: userId, amount: itemPrice, source: "purchase", status: stripeOn ? "awaiting_payment" : "pending", address, card: stripeOn, shipOverride });
      if (body.save_address && address) await saveAddressForUser(env, userId, address, now, !!body.default_address);
      if (stripeOn) {
        // Card order: the seller is told and the thread event is posted when the payment succeeds (webhook).
        await declineOtherPendingOffers(env, now, lot.id, null, lot.title);
        const pay = await startOrderPayment(env, now, order.id, userId);
        return json({ status: "payment_required", order_id: order.id, itemPrice, ...quote, address, ...(pay.total != null ? { total: pay.total, tax: pay.tax || 0 } : {}), checkout_url: pay.url || null, payment_error: pay.error || null });
      }
      await notify(env, now, {
        userId: lot.seller_id, actorId: userId, type: "item_sold",
        title: "Your item sold", body: `${lot.title || "Your listing"} sold for ${moneyText(itemPrice)}.`,
        link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `item_sold:${order.id}`,
      });
      await declineOtherPendingOffers(env, now, lot.id, null, lot.title);
      await postOrderThreadEvent(env, now, { ...order, lot_id: lot.id, buyer_id: userId, seller_id: lot.seller_id, status: "pending" }, "paid");
      return json({ status: "purchased", order_id: order.id, itemPrice, ...quote, address });
    };

    if ((path === "/api/purchase" || path === "/api/checkout") && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to check out" }, 401);
        const body = await request.json();
        if (path === "/api/purchase" && !body.address_id && !body.address && !body.line1 && !body.order_id && !body.pickup) {
          /* address is required later in runCheckout unless the listing is local pickup */
        }
        return await runCheckout(userId, body);
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/checkout" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in to check out" }, 401);
      const lotId = url.searchParams.get("lot_id");
      const orderId = url.searchParams.get("order_id");
      let lot, amount, order = null, stockQuote = null;
      if (orderId) {
        order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
        if (!order) return json({ error: "Order not found" }, 404);
        if (order.buyer_id !== userId) return json({ error: "Not your order" }, 403);
        lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(order.lot_id).first();
        amount = order.amount;
      } else if (lotId) {
        lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        { const g = purchaseLotGate(lot); if (g) return json({ error: g.error, code: g.code }, g.status); }
        if (lot.seller_id === userId) return json({ error: "You can't buy your own listing" }, 400);
        { const gr = await gateResponse(env, now, { actorId: userId, otherId: lot.seller_id, action: "buy", lot }); if (gr) return gr; }
        if (await isDemoSeller(env, lot.seller_id) && !(await isDemoUser(env, userId))) return json({ error: DEMO_SALE_MSG }, 409);
        { const away = await awayError(env, lot.seller_id, now); if (away) return json({ error: away, seller_away: true }, 409); }
        amount = checkoutUnitPrice(lot, await loadActiveSale(env, lot.seller_id, now), now);
        if (!isStocked(lot)) {
          const held = await reservationBlock(env, lot, userId, now);
          if (held) return json({ error: held.error, code: held.code }, 409);
        }
        if (isStocked(lot)) {
          const pick = await pickStock(env, lot, url.searchParams.get("variant_id"), url.searchParams.get("quantity"), { buyerId: userId, now });
          if (pick.error) return json({ error: pick.error, code: pick.code, stock: pick.stock }, pick.status || 400);
          pick.unit = checkoutUnitPrice(lot, await loadActiveSale(env, lot.seller_id, now), now, pick.unit);
          amount = pick.unit * pick.qty;
          stockQuote = { quantity: pick.qty, unit_price: pick.unit, variant_id: pick.variant ? pick.variant.id : null, variant_label: pick.label, stock: pick.stock };
        }
      } else {
        return json({ error: "lot_id or order_id is required" }, 400);
      }
      const { results: addresses } = await env.DB.prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC").bind(userId).all();
      const seller = lot ? await env.DB.prepare("SELECT id, name, is_demo FROM users WHERE id = ?").bind(lot.seller_id).first() : null;
      const quote = (order && Number(order.item_count) > 1)
        ? {
            item_price: order.amount,
            subtotal: order.subtotal != null ? order.subtotal : order.amount,
            discount: order.discount || 0,
            discount_percent: order.discount_percent || 0,
            item_count: order.item_count,
            fee: order.fee,
            shipping: order.shipping,
            shipping_type: order.shipping_type,
            shipping_label: order.shipping_type === "pickup" ? "Local pickup" : (order.shipping ? `Combined shipping ${moneyText(order.shipping)}` : "Free combined shipping"),
            total: order.total != null ? order.total : (order.amount + order.fee + order.shipping),
          }
        : checkoutQuote(lot || {}, amount);
      let items = [];
      if (order && Number(order.item_count) > 1) {
        const attached = await attachOrderItems(env, [order]);
        items = (attached[0] && attached[0].items) || [];
      } else if (order) {
        const [one] = await attachOrderItems(env, [order]);
        if (one && one.variant_label != null || (one && one.quantity > 1)) stockQuote = { quantity: one.quantity, unit_price: one.unit_price, variant_label: one.variant_label };
      }
      return json({
        lot: lot && { id: lot.id, title: lot.title, image_keys: lot.image_keys, brand: lot.brand, condition: lot.condition, seller_id: lot.seller_id, seller_name: seller && seller.name, seller_is_demo: seller && seller.is_demo, shipping: lot.shipping, shipping_type: lot.shipping_type, shipping_cents: lot.shipping_cents, shipping_calc: lot.shipping_calc || null, pickup_city: lot.pickup_city, handling_days: lot.handling_days, return_policy: lot.return_policy },
        order_id: order ? order.id : null,
        status: order ? order.status : null,
        needs_checkout: !!(order && order.status === "awaiting_checkout"),
        addresses,
        items: items.length ? items : undefined,
        ...quote,
        ...(stockQuote || {}),
        ledger: { method: "ledger", payable: false, note: "No real payment is collected. Stripe can be added at this step later." },
        payment_method: stripeEnabled(env) ? "card" : "ledger",
      });
    }

    // ---- Reviews, follows, favorites ----
    if (path === "/api/reviews" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to leave a review" }, 401);
        const body = await request.json();
        const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(body.order_id).first();
        if (!order) return json({ error: "Order not found" }, 404);
        if (order.buyer_id !== userId && order.seller_id !== userId) return json({ error: "Not your order" }, 403);
        if (order.status !== "confirmed") return json({ error: "You can only review a completed order" }, 409);
        if (!order.confirmed_at || now >= order.confirmed_at + REVIEW_WINDOW) return json({ error: "The 14-day review window has closed" }, 409);
        const rating = parseInt(body.rating, 10);
        if (!(rating >= 1 && rating <= 5)) return json({ error: "Choose a rating from 1 to 5 stars" }, 400);
        const text = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
        const role = order.buyer_id === userId ? "buyer" : "seller";
        const revieweeId = role === "buyer" ? order.seller_id : order.buyer_id;
        // Feature 42: optional sub-ratings, only for a buyer rating the seller.
        const subs = parseSubRatings(body);
        if (subs.error) return json({ error: subs.error }, 400);
        if (role !== "buyer") { subs.rating_item = null; subs.rating_shipping = null; subs.rating_comms = null; }
        let photoKey = null;
        if (body.photo_key || body.image_key) {
          const k = String(body.photo_key || body.image_key || "").trim();
          if (k && (k.includes("..") || k.includes("/"))) return json({ error: "That photo could not be attached" }, 400);
          photoKey = k || null;
        }
        const id = crypto.randomUUID();
        try {
          await env.DB.prepare("INSERT INTO reviews (id, order_id, reviewer_id, reviewee_id, role, rating, body, photo_key, is_demo, created_at, rating_item, rating_shipping, rating_comms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)").bind(id, order.id, userId, revieweeId, role, rating, text, photoKey, now, subs.rating_item, subs.rating_shipping, subs.rating_comms).run();
        } catch (e) {
          if (/UNIQUE/i.test(String(e.message || e))) return json({ error: "You already reviewed this order" }, 409);
          throw e;
        }
        if (subs.rating_item || subs.rating_shipping || subs.rating_comms) await refreshSubRatings(env, revieweeId);
        const review = { id, order_id: order.id, reviewer_id: userId, reviewee_id: revieweeId, role, rating, rating_item: subs.rating_item, rating_shipping: subs.rating_shipping, rating_comms: subs.rating_comms, body: text, photo_key: photoKey, created_at: now };
        await notify(env, now, {
          userId: revieweeId, actorId: userId, type: "review_received",
          title: "You received a review", body: `${rating} star${rating === 1 ? "" : "s"}${text ? ": " + text : "."}`,
          link: "/account/orders", entityType: "review", entityId: id, eventKey: `review_received:${id}`,
        });
        return json({ review }, 201);
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/reviews" && request.method === "GET") {
      const userId = url.searchParams.get("user_id") || url.searchParams.get("seller_id");
      if (!userId) return json({ error: "user_id is required" }, 400);
      const role = (url.searchParams.get("role") || "all").toLowerCase();
      const roleSql = role === "buyer" || role === "seller" ? "AND r.role = ?" : "";
      const binds = roleSql ? [userId, role] : [userId];
      const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") || "30", 10) || 30));
      const { results } = await env.DB.prepare(`
        SELECT r.id, r.order_id, r.reviewer_id, r.reviewee_id, r.role, r.rating, r.rating_item, r.rating_shipping, r.rating_comms, r.body, r.photo_key, r.reply, r.reply_at, r.reply_edited_at, r.reply_removed_at, r.is_demo, r.created_at, u.name AS reviewer_name,
               l.id AS lot_id, l.title AS lot_title, l.image_keys AS lot_image_keys
        FROM reviews r LEFT JOIN users u ON u.id = r.reviewer_id
        LEFT JOIN orders o ON o.id = r.order_id
        LEFT JOIN lots l ON l.id = o.lot_id
        WHERE r.reviewee_id = ? AND r.hidden_at IS NULL ${roleSql} ${showDemo(env) ? "" : "AND COALESCE(r.is_demo, 0) = 0"}
        ORDER BY r.created_at DESC LIMIT ?
      `).bind(...binds, limit).all();
      const summary = await ratingSummary(env, userId);
      const shaped = shapeReviewReplies(results);
      return json({ reviews: shaped, ...summary });
    }
    {
      const rm = path.match(/^\/api\/reviews\/([^/]+)\/(reply|hide|unhide)$/);
      if (rm && request.method === "POST") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const reviewId = decodeURIComponent(rm[1]);
        const action = rm[2];
        const review = await env.DB.prepare("SELECT * FROM reviews WHERE id = ?").bind(reviewId).first();
        if (!review) return json({ error: "Review not found" }, 404);
        if (action === "reply") {
          if (review.reviewee_id !== userId) return json({ error: "Only the seller can reply to this review" }, 403);
          if (review.role !== "buyer") return json({ error: "You can reply to reviews buyers leave about your shop" }, 400);
          if (review.hidden_at) return json({ error: "This review is hidden, so it can't be replied to" }, 409);
          if (review.reply_removed_at) return json({ error: "A moderator removed the reply to this review, so it can't be replaced" }, 403);
          if (review.reply) return json({ error: canEditReply(review, now) ? "You already replied to this review. You can edit your reply for 7 days." : "You already replied to this review", can_edit: canEditReply(review, now) }, 409);
          if (!(await rateAllow(env, `reviewreply:user:${userId}`, 20, 3600, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          const checked = checkReplyText(typeof body.reply === "string" ? body.reply : body.body);
          if (checked.error) return json({ error: checked.error, code: checked.code }, 400);
          const upd = await env.DB.prepare("UPDATE reviews SET reply = ?, reply_at = ?, reply_edited_at = NULL WHERE id = ? AND reply IS NULL AND reply_removed_at IS NULL").bind(checked.text, now, review.id).run();
          if (!(upd.meta && upd.meta.changes)) return json({ error: "You already replied to this review" }, 409);
          const fresh = await env.DB.prepare("SELECT * FROM reviews WHERE id = ?").bind(review.id).first();
          try {
            const me = await env.DB.prepare("SELECT id, name, username FROM users WHERE id = ?").bind(userId).first();
            const handle = me && me.username ? "@" + me.username : (me && me.name) || "The seller";
            await notify(env, now, {
              userId: review.reviewer_id, actorId: userId, type: "review_reply",
              title: `${handle} replied to your review`, body: checked.text.length > 200 ? checked.text.slice(0, 197) + "..." : checked.text,
              link: shopPath({ id: userId, username: me && me.username }) + "?tab=reviews", entityType: "review", entityId: review.id, eventKey: `review_reply:${review.id}`,
            });
          } catch (_e) { /* the notice is best-effort */ }
          return json({ review: { ...fresh, ...replyPublic(fresh), can_edit: canEditReply(fresh, now) } });
        }
        if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
        if (action === "hide") {
          await env.DB.prepare("UPDATE reviews SET hidden_at = ?, hidden_by = ? WHERE id = ?").bind(now, userId, review.id).run();
          await refreshSubRatings(env, review.reviewee_id);
          return json({ ok: true, hidden: true, id: review.id });
        }
        await env.DB.prepare("UPDATE reviews SET hidden_at = NULL, hidden_by = NULL WHERE id = ?").bind(review.id).run();
        await refreshSubRatings(env, review.reviewee_id);
        return json({ ok: true, hidden: false, id: review.id });
      }
    }
    {
      const re = path.match(/^\/api\/reviews\/([^/]+)\/(reply|remove-reply|restore-reply)$/);
      if (re && (request.method === "PUT" || request.method === "PATCH" || ((re[2] === "remove-reply" || re[2] === "restore-reply") && request.method === "POST"))) {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const review = await env.DB.prepare("SELECT * FROM reviews WHERE id = ?").bind(decodeURIComponent(re[1])).first();
        if (!review) return json({ error: "Review not found" }, 404);
        if (re[2] === "restore-reply") {
          if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
          const back = await restoreReply(env, now, review);
          if (!back) return json({ error: "This reply can't be restored" }, 409);
          try { await writeAudit(env, now, { adminId: userId, action: "restore_review_reply", targetType: "review", targetId: review.id, note: null }); } catch (_e) { /* audit is best-effort */ }
          return json({ ok: true, restored: true, id: review.id });
        }
        if (re[2] === "remove-reply") {
          if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
          if (!review.reply) return json({ error: "There is no reply to remove" }, 409);
          const body = await request.json().catch(() => ({}));
          const gone = await removeReply(env, now, review, userId, body && body.note);
          if (!gone) return json({ error: "There is no reply to remove" }, 409);
          try { await writeAudit(env, now, { adminId: userId, action: "remove_review_reply", targetType: "review", targetId: review.id, note: body && body.note }); } catch (_e) { /* audit is best-effort */ }
          try {
            const why = cleanModNote(body && body.note, 300);
            await notify(env, now, {
              userId: review.reviewee_id, actorId: userId, type: "safety_warning",
              title: "A reply you wrote was removed",
              body: "A moderator removed your public reply to a review because it broke Lot-ly's community rules." + (why ? " Note from the moderator: " + why : "") + " Replies must stay about the order, with no contact details, links or insults.",
              link: "/help/account-safety/reviews-follows-and-safety", entityType: "review", entityId: review.id, eventKey: `reply_removed:${review.id}:${now}`,
            });
          } catch (_e) { /* the removal stands even if the notice fails */ }
          return json({ ok: true, removed: true, id: review.id });
        }
        if (review.reviewee_id !== userId) return json({ error: "Only the seller can edit this reply" }, 403);
        if (!review.reply || review.reply_removed_at) return json({ error: "There is no reply to edit" }, 409);
        if (!canEditReply(review, now)) return json({ error: "Replies can be edited for 7 days after they are posted, and that time has passed.", code: "edit_window_closed" }, 409);
        if (!(await rateAllow(env, `reviewreply:user:${userId}`, 20, 3600, now))) return tooMany();
        const body = await request.json().catch(() => ({}));
        const checked = checkReplyText(typeof body.reply === "string" ? body.reply : body.body);
        if (checked.error) return json({ error: checked.error, code: checked.code }, 400);
        if (checked.text !== review.reply) await env.DB.prepare("UPDATE reviews SET reply = ?, reply_edited_at = ? WHERE id = ? AND reply IS NOT NULL AND reply_removed_at IS NULL").bind(checked.text, now, review.id).run();
        const fresh = await env.DB.prepare("SELECT * FROM reviews WHERE id = ?").bind(review.id).first();
        return json({ review: { ...fresh, ...replyPublic(fresh), can_edit: canEditReply(fresh, now) } });
      }
    }
    if (path === "/api/follows" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in to follow a seller" }, 401);
      const body = await request.json();
      const sellerId = body.seller_id;
      if (!sellerId) return json({ error: "seller_id is required" }, 400);
      if (sellerId === userId) return json({ error: "You can't follow yourself" }, 400);
      const seller = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(sellerId).first();
      if (!seller) return json({ error: "Seller not found" }, 404);
      const followed = await env.DB.prepare("INSERT OR IGNORE INTO follows (follower_id, seller_id, created_at) VALUES (?, ?, ?)").bind(userId, sellerId, now).run();
      if (followed.meta.changes) {
        await notify(env, now, {
          userId: sellerId, actorId: userId, type: "new_follower",
          title: "New follower", body: "Someone started following you.",
          link: "/seller/" + encodeURIComponent(userId), entityType: "user", entityId: userId, eventKey: `new_follower:${sellerId}:${userId}`,
        });
      }
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM follows WHERE seller_id = ?").bind(sellerId).first();
      return json({ following: true, follower_count: n?.n || 0 });
    }
    if (path === "/api/follows" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ sellers: [] });
      const { results } = await env.DB.prepare(`
        SELECT u.id, u.name, u.username, u.is_demo, u.avatar_key, u.shop_city, u.seller_rating_avg, u.seller_rating_count, f.created_at
        FROM follows f JOIN users u ON u.id = f.seller_id
        WHERE f.follower_id = ? ORDER BY f.created_at DESC LIMIT 200
      `).bind(userId).all();
      return json({
        sellers: (results || []).map((u) => ({
          ...u,
          city: u.shop_city || null,
          path: shopPath(u),
        })),
      });
    }
    {
      const fm = path.match(/^\/api\/follows\/([^/]+)$/);
      if (fm && request.method === "DELETE") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const sellerId = decodeURIComponent(fm[1]);
        await env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND seller_id = ?").bind(userId, sellerId).run();
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM follows WHERE seller_id = ?").bind(sellerId).first();
        return json({ following: false, follower_count: n?.n || 0 });
      }
    }
    if (path === "/api/favorites" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const demoSql = showDemo(env) ? "" : "AND COALESCE(u.is_demo, 0) = 0";
      const { results } = await env.DB.prepare(`
        SELECT ${LOT_LIST_SELECT}, 1 AS favorited
        FROM favorites f JOIN lots l ON l.id = f.lot_id
        LEFT JOIN users u ON u.id = l.seller_id
        WHERE f.user_id = ? ${demoSql}
        ORDER BY f.created_at DESC LIMIT 200
      `).bind(userId).all();
      try { await hydrateSales(env, results, now); } catch (_e) { /* sale tags are optional */ }
      return json({ lots: publicizeLots(results, userId), total: results.length });
    }
    if (path === "/api/favorites" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in to save a favorite" }, 401);
      const body = await request.json();
      const lotId = body.lot_id;
      if (!lotId) return json({ error: "lot_id is required" }, 400);
      const lot = await env.DB.prepare("SELECT id FROM lots WHERE id = ?").bind(lotId).first();
      if (!lot) return json({ error: "Listing not found" }, 404);
      await env.DB.prepare("INSERT OR IGNORE INTO favorites (user_id, lot_id, created_at) VALUES (?, ?, ?)").bind(userId, lotId, now).run();
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM favorites WHERE lot_id = ?").bind(lotId).first();
      return json({ favorited: true, favorite_count: n?.n || 0 });
    }
    if (path === "/api/favorites/migrate" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const body = await request.json().catch(() => ({}));
      const ids = Array.isArray(body.lot_ids) ? body.lot_ids.filter((x) => typeof x === "string" && x).slice(0, 200) : [];
      for (const lotId of ids) {
        const lot = await env.DB.prepare("SELECT id FROM lots WHERE id = ?").bind(lotId).first();
        if (lot) await env.DB.prepare("INSERT OR IGNORE INTO favorites (user_id, lot_id, created_at) VALUES (?, ?, ?)").bind(userId, lotId, now).run();
      }
      const { results } = await env.DB.prepare(`
        SELECT ${LOT_LIST_SELECT}, 1 AS favorited
        FROM favorites f JOIN lots l ON l.id = f.lot_id
        LEFT JOIN users u ON u.id = l.seller_id
        WHERE f.user_id = ?
        ORDER BY f.created_at DESC LIMIT 200
      `).bind(userId).all();
      return json({ lots: results, total: results.length, migrated: ids.length });
    }
    {
      const fm = path.match(/^\/api\/favorites\/([^/]+)$/);
      if (fm && request.method === "DELETE") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const lotId = decodeURIComponent(fm[1]);
        await env.DB.prepare("DELETE FROM favorites WHERE user_id = ? AND lot_id = ?").bind(userId, lotId).run();
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM favorites WHERE lot_id = ?").bind(lotId).first();
        return json({ favorited: false, favorite_count: n?.n || 0 });
      }
    }


    // ---- Addresses (Feature 44: validated, labelled, capped, one default) ----
    if (path === "/api/addresses" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const { results } = await env.DB.prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC").bind(userId).all();
      return json({ addresses: results, max: MAX_SAVED_ADDRESSES });
    }
    if (path === "/api/addresses" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const body = await request.json().catch(() => ({}));
      const parsed = parseAddress({ ...(body.address || body) });
      if (parsed.error) return json({ error: parsed.error, field: parsed.field, code: parsed.code, expected: parsed.expected, can_override: parsed.can_override }, 400);
      const id = await saveAddressForUser(env, userId, parsed.address, now, !!body.is_default);
      if (!id) return json({ error: `You can save up to ${MAX_SAVED_ADDRESSES} addresses. Delete one to add another.`, code: "address_limit" }, 409);
      const row = await env.DB.prepare("SELECT * FROM addresses WHERE id = ?").bind(id).first();
      return json({ address: row }, 201);
    }
    {
      const am = path.match(/^\/api\/addresses\/([^/]+)(?:\/(default))?$/);
      if (am) {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const addr = await env.DB.prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?").bind(am[1], userId).first();
        if (!addr) return json({ error: "Address not found" }, 404);
        if (am[2] === "default" && request.method === "POST") {
          await env.DB.batch([
            env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").bind(userId),
            env.DB.prepare("UPDATE addresses SET is_default = 1, updated_at = ? WHERE id = ?").bind(now, addr.id),
          ]);
          return json({ status: "default" });
        }
        if (request.method === "PUT" || request.method === "PATCH") {
          const body = await request.json().catch(() => ({}));
          const parsed = parseAddress({ ...addr, ...body, ...(body.address || {}) });
          if (parsed.error) return json({ error: parsed.error, field: parsed.field, code: parsed.code, expected: parsed.expected, can_override: parsed.can_override }, 400);
          const a = parsed.address;
          const stmts = [env.DB.prepare("UPDATE addresses SET name = ?, line1 = ?, line2 = ?, city = ?, state = ?, zip = ?, country = ?, label = ?, updated_at = ? WHERE id = ?").bind(a.name, a.line1, a.line2 || "", a.city, a.state, a.zip, a.country, a.label || null, now, addr.id)];
          if (body.is_default) {
            stmts.unshift(env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").bind(userId));
            stmts.push(env.DB.prepare("UPDATE addresses SET is_default = 1 WHERE id = ?").bind(addr.id));
          }
          await env.DB.batch(stmts);
          const row = await env.DB.prepare("SELECT * FROM addresses WHERE id = ?").bind(addr.id).first();
          return json({ address: row });
        }
        if (request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM addresses WHERE id = ? AND user_id = ?").bind(addr.id, userId).run();
          // Deleting the default hands the role to the newest remaining address, so checkout always has one to pre-fill.
          let promoted = null;
          if (Number(addr.is_default) === 1) {
            const next = await env.DB.prepare("SELECT id FROM addresses WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(userId).first();
            if (next) { await env.DB.prepare("UPDATE addresses SET is_default = 1, updated_at = ? WHERE id = ?").bind(now, next.id).run(); promoted = next.id; }
          }
          return json({ status: "deleted", default_id: promoted });
        }
      }
    }

    // ---- Feature 44: seller shipping presets ----
    {
      const pm = path.match(/^\/api\/shipping-presets(?:\/([^/]+)(?:\/(apply))?)?$/);
      if (pm) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const presetId = pm[1] ? decodeURIComponent(pm[1]) : null;
          if (!presetId) {
            if (request.method === "GET") {
              const { results } = await env.DB.prepare(
                "SELECT p.*, (SELECT COUNT(*) FROM lots l WHERE l.shipping_preset_id = p.id AND l.status IN ('active', 'draft', 'scheduled')) AS listings FROM shipping_presets p WHERE p.user_id = ? ORDER BY p.created_at, p.rowid"
              ).bind(userId).all();
              return json({
                presets: (results || []).map((r) => presetPublic(r, Number(r.listings) || 0)),
                size_classes: SIZE_CLASSES.map((k) => ({ ...PACKAGE_PRESETS[k], placeholder_cents: PLACEHOLDER_CENTS[k] })),
                max: MAX_PRESETS,
              });
            }
            if (request.method === "POST") {
              const body = await request.json().catch(() => ({}));
              const parsed = parsePresetBody(body);
              if (parsed.error) return json({ error: parsed.error }, 400);
              const have = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipping_presets WHERE user_id = ?").bind(userId).first();
              if (have && Number(have.n) >= MAX_PRESETS) return json({ error: `You can have up to ${MAX_PRESETS} shipping presets. Delete one to add another.` }, 409);
              const p = parsed.preset;
              const id = crypto.randomUUID();
              try {
                await env.DB.prepare("INSERT INTO shipping_presets (id, user_id, name, size_class, length_in, width_in, height_in, weight_oz, handling_days, ship_from_zip, price_mode, price_cents, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                  .bind(id, userId, p.name, p.size_class, p.length_in, p.width_in, p.height_in, p.weight_oz, p.handling_days, p.ship_from_zip, p.price_mode, p.price_cents, now, now).run();
              } catch (e) {
                if (/UNIQUE|constraint/i.test(String(e.message))) return json({ error: "You already have a preset with that name" }, 409);
                throw e;
              }
              const row = await loadOwnPreset(env, userId, id);
              return json({ preset: presetPublic(row, 0) }, 201);
            }
            return json({ error: "Method not allowed" }, 405);
          }
          const row = await loadOwnPreset(env, userId, presetId);
          if (!row) return json({ error: "Shipping preset not found" }, 404);
          if (pm[2] === "apply") {
            if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
            const body = await request.json().catch(() => ({}));
            const ids = Array.isArray(body.lot_ids) ? [...new Set(body.lot_ids.map((x) => String(x || "").trim()).filter(Boolean))] : [];
            if (!ids.length) return json({ error: "Select at least one listing" }, 400);
            if (ids.length > BULK_LIMIT) return json({ error: `You can update at most ${BULK_LIMIT} listings at a time` }, 400);
            const { results } = await env.DB.prepare(`SELECT * FROM lots WHERE seller_id = ? AND status != 'deleted' AND id IN (${ids.map(() => "?").join(",")})`).bind(userId, ...ids).all();
            const found = new Set((results || []).map((l) => l.id));
            const res = await applyPresetToLots(env, row, results || [], userId);
            for (const id of ids) if (!found.has(id)) res.errors.push({ id, error: "Listing not found" });
            return json({ ok: res.errors.length === 0, ...res });
          }
          if (request.method === "GET") return json({ preset: presetPublic(row) });
          if (request.method === "PUT" || request.method === "PATCH") {
            const body = await request.json().catch(() => ({}));
            const parsed = parsePresetBody(body, row);
            if (parsed.error) return json({ error: parsed.error }, 400);
            const p = parsed.preset;
            try {
              await env.DB.prepare("UPDATE shipping_presets SET name = ?, size_class = ?, length_in = ?, width_in = ?, height_in = ?, weight_oz = ?, handling_days = ?, ship_from_zip = ?, price_mode = ?, price_cents = ?, updated_at = ? WHERE id = ? AND user_id = ?")
                .bind(p.name, p.size_class, p.length_in, p.width_in, p.height_in, p.weight_oz, p.handling_days, p.ship_from_zip, p.price_mode, p.price_cents, now, row.id, userId).run();
            } catch (e) {
              if (/UNIQUE|constraint/i.test(String(e.message))) return json({ error: "You already have a preset with that name" }, 409);
              throw e;
            }
            const fresh = await loadOwnPreset(env, userId, row.id);
            let applied = null;
            if (body.apply_to_linked) {
              const { results } = await env.DB.prepare("SELECT * FROM lots WHERE seller_id = ? AND shipping_preset_id = ? AND status IN ('active', 'draft', 'scheduled') LIMIT ?").bind(userId, row.id, BULK_LIMIT * 4).all();
              applied = await applyPresetToLots(env, fresh, results || [], userId);
            }
            return json({ preset: presetPublic(fresh), ...(applied ? { updated: applied.updated, errors: applied.errors } : {}) });
          }
          if (request.method === "DELETE") {
            // Listings keep the values they copied; they just stop being linked.
            const r = await env.DB.prepare("UPDATE lots SET shipping_preset_id = NULL WHERE shipping_preset_id = ? AND seller_id = ?").bind(row.id, userId).run();
            await env.DB.prepare("DELETE FROM shipping_presets WHERE id = ? AND user_id = ?").bind(row.id, userId).run();
            return json({ status: "deleted", unlinked: (r.meta && r.meta.changes) || 0 });
          }
          return json({ error: "Method not allowed" }, 405);
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }

    // ---- Feature 44: gentle heads-up on an auction when the seller's verified-email / purchase rule would stop this viewer ----
    {
      const bn = path.match(/^\/api\/lots\/([^/]+)\/bid-notice$/);
      if (bn && request.method === "GET") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ notice: null });
        const lot = await env.DB.prepare("SELECT id, seller_id, listing_type, status FROM lots WHERE id = ?").bind(decodeURIComponent(bn[1])).first();
        if (!lot) return json({ notice: null });
        return json({ notice: await bidNotice(env, now, { viewerId: userId, lot }) });
      }
    }

    // ---- Feature 43: second-chance offers ----
    {
      const sc = path.match(/^\/api\/lots\/([^/]+)\/second-chance$/);
      if (sc && (request.method === "GET" || request.method === "POST")) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(decodeURIComponent(sc[1])).first();
          if (!lot) return json({ error: "Listing not found" }, 404);
          if (request.method === "GET") {
            const offers = await offersForViewer(env, now, lot.id, userId);
            if (lot.seller_id !== userId) return json({ offers }, 200, { "Cache-Control": "private, no-store" });
            const el = await secondChanceEligibility(env, now, lot);
            return json({ offers, eligible: el.eligible, code: el.code || null, reason: el.reason || null, kind: el.kind, candidates: el.candidates, hours: 48 }, 200, { "Cache-Control": "private, no-store" });
          }
          if (lot.seller_id !== userId) return json({ error: "Only the seller can send a second-chance offer" }, 403);
          if (!(await rateAllow(env, `secondchance:user:${userId}`, 20, 3600, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          const r = await createSecondChance(env, now, { lot, sellerId: userId, buyerId: String(body.buyer_id || "") }, { notify, postThreadEvent, unarchiveThread });
          if (r.error) return json({ error: r.error, code: r.code }, r.status || 400);
          forgetInsights(userId);
          return json({ ok: true, offer: r.offer });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
      const sa = path.match(/^\/api\/second-chance\/([^/]+)\/(accept|decline|withdraw)$/);
      if (sa && request.method === "POST") {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const offer = await env.DB.prepare("SELECT * FROM second_chance_offers WHERE id = ?").bind(decodeURIComponent(sa[1])).first();
          if (!offer || (offer.buyer_id !== userId && offer.seller_id !== userId)) return json({ error: "Offer not found" }, 404);
          if (sa[2] === "accept") {
            const r = await acceptSecondChance(env, now, offer, userId, { createOrder, notify, postOrderThreadEvent });
            if (r.error) return json({ error: r.error, code: r.code }, r.status || 400);
            forgetInsights(offer.seller_id);
            return json({ ok: true, order_id: r.order_id });
          }
          if ((sa[2] === "decline" && offer.buyer_id !== userId) || (sa[2] === "withdraw" && offer.seller_id !== userId)) return json({ error: "Offer not found" }, 404);
          const r = await closeSecondChance(env, now, offer, userId, { notify });
          if (r.error) return json({ error: r.error }, r.status || 400);
          return json({ ok: true, status: r.status });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }

    // ---- Feature 43: seller sales CSV ----
    if (path === "/api/sales.csv" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (!(await rateAllow(env, `salescsv:user:${userId}`, 20, 3600, now))) return tooMany();
      const range = parseSalesRange(Object.fromEntries(url.searchParams), now);
      if (range.error) return json({ error: range.error }, 400);
      return new Response(salesCsvStream(env, userId, range), {
        status: 200,
        headers: { ...cors, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="lot-ly-sales-${range.label}.csv"`, "Cache-Control": "private, no-store" },
      });
    }

    // ---- Blocks ----
    if (path === "/api/blocks" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ users: [] });
      const { results } = await env.DB.prepare(`
        SELECT b.blocked_id AS id, b.created_at, u.name, u.username
        FROM blocks b LEFT JOIN users u ON u.id = b.blocked_id
        WHERE b.blocker_id = ? ORDER BY b.created_at DESC LIMIT 200
      `).bind(userId).all();
      return json({ users: results });
    }
    if (path === "/api/blocks" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in to block someone" }, 401);
      const body = await request.json();
      const blockedId = body.user_id || body.blocked_id;
      if (!blockedId) return json({ error: "user_id is required" }, 400);
      if (blockedId === userId) return json({ error: "You can't block yourself" }, 400);
      const u = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(blockedId).first();
      if (!u) return json({ error: "User not found" }, 404);
      await env.DB.prepare("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").bind(userId, blockedId, now).run();
      return json({ blocked: true });
    }
    {
      const bm = path.match(/^\/api\/blocks\/([^/]+)$/);
      if (bm && request.method === "DELETE") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        await env.DB.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(userId, decodeURIComponent(bm[1])).run();
        return json({ blocked: false });
      }
    }

    // ---- Reports ----
    const REPORT_REASONS = ["spam", "prohibited", "counterfeit", "harassment", "inappropriate", "scam", "other"];
    if (path === "/api/reports" && request.method === "POST") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in to file a report" }, 401);
      if (!(await rateAllow(env, `reports:user:${userId}`, 8, 3600, now))) return tooMany();
      const body = await request.json();
      const subjectType = body.subject_type || body.type || (body.lot_id ? "listing" : (body.user_id ? "user" : ""));
      const subjectId = body.subject_id || body.lot_id || body.user_id;
      if (subjectType === "review_reply") {
        const rid = String(body.subject_id || body.review_id || "");
        const rev = rid ? await env.DB.prepare("SELECT id, reviewee_id, reply, reply_removed_at FROM reviews WHERE id = ?").bind(rid).first() : null;
        const chk = checkReplyReport(rev, userId, body.reason);
        if (!chk.ok) return json({ error: chk.error, code: chk.code }, chk.status);
        const filed = await fileReplyReport(env, now, { reviewId: rid, reporterId: userId, reason: body.reason, note: body.note });
        if (filed.duplicate) return json({ error: "You already reported this reply. A moderator will take a look.", code: "duplicate" }, 409);
        return json({ report: { id: filed.id, subject_type: "review_reply", subject_id: rid, status: "open" } }, 201);
      }
      if (subjectType === "listing_question" || subjectType === "question") {
        const qid = String(body.subject_id || body.question_id || subjectId || "");
        const qrow = qid ? await env.DB.prepare("SELECT id, asker_id, seller_id, deleted_at, hidden_at FROM listing_questions WHERE id = ?").bind(qid).first() : null;
        const chk = checkQuestionReport(qrow, userId);
        if (!chk.ok) return json({ error: chk.error }, chk.status);
        const reasonQ = (body.reason || "").toLowerCase();
        if (!REPORT_REASONS.includes(reasonQ)) return json({ error: "Choose a reason: " + REPORT_REASONS.join(", ") }, 400);
        const noteQ = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
        const exists = await env.DB.prepare("SELECT id FROM reports WHERE subject_type = 'listing_question' AND subject_id = ? AND reporter_id = ? AND status = 'open'").bind(qid, userId).first();
        if (exists) return json({ error: "You already reported this question. A moderator will take a look.", code: "duplicate" }, 409);
        const idQ = crypto.randomUUID();
        await env.DB.prepare(
          "INSERT INTO reports (id, reporter_id, subject_type, subject_id, reason, note, status, created_at) VALUES (?, ?, 'listing_question', ?, ?, ?, 'open', ?)"
        ).bind(idQ, userId, qid, reasonQ, noteQ, now).run();
        try {
          await insertFlag(env, now, {
            kind: "report",
            subjectType: "listing_question",
            subjectId: qid,
            userId: qrow.asker_id,
            signal: "report",
            note: reasonQ + (noteQ ? ": " + noteQ : ""),
            source: "report",
            reportId: idQ,
          });
        } catch (_e) { /* queue is best-effort so a report still records */ }
        return json({ report: { id: idQ, subject_type: "listing_question", subject_id: qid, status: "open" } }, 201);
      }
      if (subjectType !== "listing" && subjectType !== "user") return json({ error: "Report a listing or a user" }, 400);
      if (!subjectId) return json({ error: "What are you reporting?" }, 400);
      const reason = (body.reason || "").toLowerCase();
      if (!REPORT_REASONS.includes(reason)) return json({ error: "Choose a reason: " + REPORT_REASONS.join(", ") }, 400);
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
      if (subjectType === "listing") {
        const lot = await env.DB.prepare("SELECT id FROM lots WHERE id = ?").bind(subjectId).first();
        if (!lot) return json({ error: "Listing not found" }, 404);
      } else {
        const u = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(subjectId).first();
        if (!u) return json({ error: "User not found" }, 404);
        if (subjectId === userId) return json({ error: "You can't report yourself" }, 400);
      }
      const id = crypto.randomUUID();
      await env.DB.prepare(
        "INSERT INTO reports (id, reporter_id, subject_type, subject_id, reason, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)"
      ).bind(id, userId, subjectType, subjectId, reason, note, now).run();
      let reportedUser = subjectType === "user" ? subjectId : null;
      if (subjectType === "listing") {
        const reportedLot = await env.DB.prepare("SELECT seller_id FROM lots WHERE id = ?").bind(subjectId).first();
        reportedUser = reportedLot && reportedLot.seller_id;
      }
      try {
        await insertFlag(env, now, {
          kind: "report",
          subjectType: subjectType === "listing" ? "lot" : "user",
          subjectId,
          userId: reportedUser,
          signal: "report",
          note: reason + (note ? ": " + note : ""),
          source: "report",
          reportId: id,
        });
      } catch (_e) { /* queue is best-effort so a report still records */ }
      if (subjectType === "listing") await afterListingReport(env, now, subjectId);
      return json({ report: { id, subject_type: subjectType, subject_id: subjectId, reason, note, status: "open" } }, 201);
    }
    {
      const reviewRes = await reviewRoutes({ env, request, url, path, now, userId: userIdFromRequest, isAdmin, json });
      if (reviewRes) return reviewRes;
    }
    if (path === "/api/admin/moderation" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const status = (url.searchParams.get("status") || "open").toLowerCase();
      const rows = await listModerationFlags(env, { status, limit: url.searchParams.get("limit") });
      const flags = [];
      for (const row of rows) flags.push(await enrichFlag(env, row));
      return json({ flags, labels: SIGNAL_LABEL });
    }
    if (path === "/api/admin/moderation/audit" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const { results } = await env.DB.prepare(
        `SELECT a.*, u.name AS admin_name FROM moderation_audit a
         LEFT JOIN users u ON u.id = a.admin_id
         ORDER BY a.created_at DESC LIMIT 100`
      ).all();
      return json({ audit: results || [] });
    }
    {
      const tm = path.match(/^\/api\/admin\/users\/([^/]+)\/trust$/);
      if (tm && request.method === "GET") {
        const adminId = await userIdFromRequest();
        if (!adminId) return json({ error: "Sign in" }, 401);
        if (!(await isAdmin(adminId))) return json({ error: "Admin only" }, 403);
        const trust = await loadTrustSignals(env, decodeURIComponent(tm[1]), now);
        if (!trust) return json({ error: "User not found" }, 404);
        return json({ trust });
      }
    }
    {
      const mm = path.match(/^\/api\/admin\/moderation\/([^/]+)\/(approve|hide|warn|suspend|dismiss)$/);
      if (mm && request.method === "POST") {
        const adminId = await userIdFromRequest();
        if (!adminId) return json({ error: "Sign in" }, 401);
        if (!(await isAdmin(adminId))) return json({ error: "Admin only" }, 403);
        const flagId = decodeURIComponent(mm[1]);
        const action = mm[2];
        const flag = await env.DB.prepare("SELECT * FROM moderation_flags WHERE id = ?").bind(flagId).first();
        if (!flag) return json({ error: "Flag not found" }, 404);
        const body = await request.json().catch(() => ({}));
        const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
        const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : (note || "");
        const close = async (status) => {
          await env.DB.prepare("UPDATE moderation_flags SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?")
            .bind(status, now, adminId, note || reason || null, flag.id).run();
        };
        if (action === "approve") {
          await close("approved");
        } else if (action === "dismiss") {
          await close("dismissed");
        } else if (action === "hide") {
          let lotId = flag.subject_type === "lot" ? flag.subject_id : null;
          if (!lotId && flag.subject_type === "message") {
            const m = await env.DB.prepare("SELECT lot_id FROM messages WHERE id = ?").bind(flag.subject_id).first();
            lotId = m && m.lot_id;
          }
          if (!lotId && body.lot_id) lotId = body.lot_id;
          if (!lotId) return json({ error: "No listing to hide" }, 400);
          await env.DB.prepare("UPDATE lots SET status = 'hidden' WHERE id = ? AND status != 'deleted'").bind(lotId).run();
          await close("hidden");
        } else if (action === "warn") {
          const target = flag.user_id;
          if (!target) return json({ error: "No user to warn" }, 400);
          await notify(env, now, {
            userId: target, actorId: adminId, type: "safety_warning",
            title: "A note from Lot-ly",
            body: note || "Please follow Lot-ly's community rules and keep payments and contact on the platform.",
            link: "/help/account-safety/reviews-follows-and-safety",
            entityType: "user", entityId: target, eventKey: `safety_warning:${flag.id}`,
          });
          await close("warned");
        } else if (action === "suspend") {
          if (!reason) return json({ error: "A reason is required to suspend" }, 400);
          const target = flag.user_id;
          if (!target) return json({ error: "No user to suspend" }, 400);
          const u = await env.DB.prepare("SELECT id, is_admin FROM users WHERE id = ?").bind(target).first();
          if (!u) return json({ error: "User not found" }, 404);
          if (u.is_admin) return json({ error: "Admins cannot be suspended from the console" }, 403);
          await env.DB.prepare("UPDATE users SET suspended_at = ?, suspend_reason = ?, suspended_by = ? WHERE id = ?")
            .bind(now, reason, adminId, target).run();
          await close("suspended");
        }
        await writeAudit(env, now, { flagId: flag.id, adminId, action, targetType: flag.subject_type, targetId: flag.subject_id, note: note || reason });
        const fresh = await env.DB.prepare("SELECT * FROM moderation_flags WHERE id = ?").bind(flag.id).first();
        return json({ flag: await enrichFlag(env, fresh), action });
      }
    }
    if (path === "/api/admin/review-replies" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const filter = QUEUE_FILTERS.includes(url.searchParams.get("filter")) ? url.searchParams.get("filter") : "reported";
      return json({ filter, replies: await listReplyQueue(env, filter, now) });
    }
    {
      const km = path.match(/^\/api\/admin\/review-replies\/([^/]+)\/keep$/);
      if (km && request.method === "POST") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
        const n = await closeReplyReports(env, now, decodeURIComponent(km[1]), userId, "dismissed", "Reply kept");
        return json({ ok: true, closed: n });
      }
    }
    if (path === "/api/admin/reports" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const status = (url.searchParams.get("status") || "open").toLowerCase();
      const sqlStatus = status === "all" ? "WHERE r.subject_type != 'review_reply'" : "WHERE r.subject_type != 'review_reply' AND r.status = ?";
      const binds = status === "all" ? [] : [status];
      const { results } = await env.DB.prepare(`
        SELECT r.*, u.name AS reporter_name,
          CASE r.subject_type WHEN 'listing' THEN (SELECT title FROM lots WHERE id = r.subject_id) WHEN 'listing_question' THEN (SELECT question FROM listing_questions WHERE id = r.subject_id) ELSE (SELECT name FROM users WHERE id = r.subject_id) END AS subject_label
        FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
        ${sqlStatus}
        ORDER BY r.created_at DESC LIMIT 200
      `).bind(...binds).all();
      return json({ reports: results });
    }
    {
      const rm = path.match(/^\/api\/admin\/reports\/([^/]+)$/);
      if (rm && request.method === "POST") {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
        const body = await request.json().catch(() => ({}));
        const st = (body.status || "reviewed").toLowerCase();
        if (!["open", "reviewed", "dismissed"].includes(st)) return json({ error: "status must be open, reviewed, or dismissed" }, 400);
        const note = typeof body.admin_note === "string" ? body.admin_note.trim().slice(0, 2000) : null;
        const updated = await env.DB.prepare(
          "UPDATE reports SET status = ?, admin_note = COALESCE(?, admin_note), reviewed_by = ?, reviewed_at = ? WHERE id = ?"
        ).bind(st, note, userId, now, rm[1]).run();
        if (!updated.meta.changes) return json({ error: "Report not found" }, 404);
        const row = await env.DB.prepare("SELECT * FROM reports WHERE id = ?").bind(rm[1]).first();
        return json({ report: row });
      }
    }





    // ---- Feature 18: returns ----
    const returnNotify = async (env, now, rec) => notify(env, now, rec);
    const loadReturn = async (id) => env.DB.prepare(
      `SELECT r.*, o.status AS order_status, o.payout_status, o.amount, o.fee, o.shipping, o.total, o.delivered_at, o.picked_up_at, o.confirmed_at,
              l.title AS title, l.image_keys
       FROM returns r JOIN orders o ON o.id = r.order_id LEFT JOIN lots l ON l.id = r.lot_id WHERE r.id = ?`
    ).bind(id).first();
    const shapeReturn = (r, userId) => {
      if (!r) return r;
      const role = r.seller_id === userId ? "seller" : (r.buyer_id === userId ? "buyer" : "admin");
      return { ...r, role, tracking_url: trackingUrl(r.carrier, r.tracking_number) };
    };

    if (path === "/api/returns" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const { results } = await env.DB.prepare(
        `SELECT r.*, o.status AS order_status, o.total, l.title AS title, l.image_keys
         FROM returns r JOIN orders o ON o.id = r.order_id LEFT JOIN lots l ON l.id = r.lot_id
         WHERE r.buyer_id = ? OR r.seller_id = ?
         ORDER BY r.requested_at DESC LIMIT 100`
      ).bind(userId, userId).all();
      return json({ returns: (results || []).map((r) => shapeReturn(r, userId)) });
    }
    if (path === "/api/returns" && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const body = await request.json().catch(() => ({}));
        const order = await env.DB.prepare("SELECT o.*, l.return_policy, l.title FROM orders o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?").bind(body.order_id).first();
        if (!order) return json({ error: "Order not found" }, 404);
        if (order.buyer_id !== userId) return json({ error: "Only the buyer can request a return" }, 403);
        if (order.status === "refunded") return json({ error: "This order was already refunded" }, 409);
        if (!["delivered", "picked_up", "confirmed"].includes(order.status)) return json({ error: "You can request a return after the order is delivered or picked up" }, 409);
        const policy = parseReturnPolicy(order.return_policy);
        if (policy === "none") return json({ error: "This listing doesn't accept returns" }, 409);
        const days = parseInt(policy, 10);
        const start = order.delivered_at || order.picked_up_at;
        if (!start || now > start + days * 86400) return json({ error: "The return window has closed" }, 409);
        const reason = String(body.reason || "");
        if (!RETURN_REASONS.includes(reason)) return json({ error: "Choose a return reason: " + RETURN_REASONS.join(", ") }, 400);
        const existing = await env.DB.prepare("SELECT id, status FROM returns WHERE order_id = ?").bind(order.id).first();
        if (existing) return json({ error: "A return was already requested on this order" }, 409);
        const id = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO returns (id, order_id, lot_id, buyer_id, seller_id, status, reason, policy_days, requested_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?)`
        ).bind(id, order.id, order.lot_id, order.buyer_id, order.seller_id, reason, days, now, now).run();
        await postOrderThreadEvent(env, now, order, "return_requested");
        await returnNotify(env, now, {
          userId: order.seller_id, actorId: userId, type: "return_requested",
          title: "A buyer requested a return", body: `${order.title || "An item"}: the buyer asked to return it (${reason.replace(/_/g, " ")}).`,
          link: "/account/returns", entityType: "return", entityId: id, eventKey: `return_requested:${id}`,
        });
        return json({ return: shapeReturn(await loadReturn(id), userId) }, 201);
      } catch (e) {
        if (isUniqueError(e)) return json({ error: "A return was already requested on this order" }, 409);
        return json({ error: e.message }, 400);
      }
    }
    {
      const rm = path.match(/^\/api\/returns\/([^/]+)(?:\/(action))?$/);
      if (rm) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const ret = await loadReturn(rm[1]);
          if (!ret) return json({ error: "Return not found" }, 404);
          const isBuyer = ret.buyer_id === userId;
          const isSeller = ret.seller_id === userId;
          const admin = await isAdmin(userId);
          if (!isBuyer && !isSeller && !admin) return json({ error: "Not your return" }, 403);
          if (request.method === "GET" && !rm[2]) return json({ return: shapeReturn(ret, userId) });
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          const body = await request.json().catch(() => ({}));
          const action = body.action || rm[2];
          const bump = async (sets, binds) => {
            const r = await env.DB.prepare(`UPDATE returns SET ${sets}, updated_at = ? WHERE id = ?`).bind(...binds, now, ret.id).run();
            return r.meta.changes > 0;
          };
          if (action === "accept") {
            if (!isSeller) return json({ error: "Only the seller can accept a return" }, 403);
            if (ret.status !== "requested") return json({ error: "Only a requested return can be accepted" }, 409);
            if (!await bump("status = 'accepted', accepted_at = ?", [now])) return json({ error: "Could not update" }, 409);
            await returnNotify(env, now, { userId: ret.buyer_id, actorId: userId, type: "return_accepted", title: "Your return was accepted", body: "Ship the item back and add return tracking on the order.", link: "/account/returns", entityType: "return", entityId: ret.id, eventKey: `return_accepted:${ret.id}` });
            await postOrderThreadEvent(env, now, { id: ret.order_id, lot_id: ret.lot_id, buyer_id: ret.buyer_id, seller_id: ret.seller_id }, "return_accepted");
          } else if (action === "decline") {
            if (!isSeller) return json({ error: "Only the seller can decline a return" }, 403);
            if (ret.status !== "requested") return json({ error: "Only a requested return can be declined" }, 409);
            const why = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
            if (!await bump("status = 'declined', declined_at = ?, decline_reason = ?", [now, why || null])) return json({ error: "Could not update" }, 409);
            await returnNotify(env, now, { userId: ret.buyer_id, actorId: userId, type: "return_declined", title: "Your return was declined", body: why ? ("The seller declined: " + why) : "The seller declined this return. You can escalate it to a claim.", link: "/account/returns", entityType: "return", entityId: ret.id, eventKey: `return_declined:${ret.id}` });
            await postOrderThreadEvent(env, now, { id: ret.order_id, lot_id: ret.lot_id, buyer_id: ret.buyer_id, seller_id: ret.seller_id }, "return_declined");
          } else if (action === "ship") {
            if (!isBuyer) return json({ error: "Only the buyer can add return tracking" }, 403);
            if (ret.status !== "accepted") return json({ error: "Wait until the seller accepts the return" }, 409);
            const resolved = resolveTracking(body.tracking_number, body.carrier);
            if (!resolved.tracking_number) return json({ error: "Enter a return tracking number" }, 400);
            if (!await bump("status = 'shipped', shipped_at = ?, carrier = ?, tracking_number = ?", [now, resolved.carrier, resolved.tracking_number])) return json({ error: "Could not update" }, 409);
            const url = resolved.tracking_url ? " Track: " + resolved.tracking_url : "";
            await returnNotify(env, now, { userId: ret.seller_id, actorId: userId, type: "return_shipped", title: "The return is on the way", body: `Tracking ${resolved.tracking_number}${resolved.carrier ? " (" + resolved.carrier + ")" : ""}.` + url, link: "/account/returns", entityType: "return", entityId: ret.id, eventKey: `return_shipped:${ret.id}` });
            await postOrderThreadEvent(env, now, { id: ret.order_id, lot_id: ret.lot_id, buyer_id: ret.buyer_id, seller_id: ret.seller_id, carrier: resolved.carrier, tracking_number: resolved.tracking_number }, "return_shipped");
            if (ret.claim_id) {
              await env.DB.prepare("INSERT INTO claim_messages (id, claim_id, user_id, role, kind, body, created_at) VALUES (?, ?, ?, 'system', 'event', ?, ?)").bind(crypto.randomUUID(), ret.claim_id, userId, `The buyer shipped the return. Tracking ${resolved.tracking_number}${resolved.carrier ? " (" + resolved.carrier + ")" : ""}.`, now).run();
              await env.DB.prepare("UPDATE claims SET updated_at = ? WHERE id = ?").bind(now, ret.claim_id).run();
            }
          } else if (action === "receive") {
            if (!isSeller) return json({ error: "Only the seller can confirm return receipt" }, 403);
            if (ret.status !== "shipped" && ret.status !== "accepted") return json({ error: "This return isn't waiting to be received" }, 409);
            if (!await bump("status = 'received', received_at = ?", [now])) return json({ error: "Could not update" }, 409);
            const orderRow = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(ret.order_id).first();
            const refunded = await refundBuyer(env, now, orderRow);
            if (!refunded) {
              await env.DB.prepare("UPDATE returns SET status = 'shipped', received_at = NULL, updated_at = ? WHERE id = ?").bind(now, ret.id).run();
              return json({ error: "The order could not be refunded" }, 409);
            }
            await env.DB.prepare("UPDATE returns SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE id = ?").bind(now, now, ret.id).run();
            await returnNotify(env, now, { userId: ret.buyer_id, actorId: userId, type: "return_refunded", title: "Your return was refunded", body: `A refund of ${moneyText(orderRow.total)} was ${orderRow.payment_method === "stripe" ? "sent back to your card." : "added to your Lot-ly balance."}`, link: "/account/orders", entityType: "return", entityId: ret.id, eventKey: `return_refunded:${ret.id}` });
            await returnNotify(env, now, { userId: ret.seller_id, actorId: userId, type: "return_received", title: "Return received and refunded", body: "You confirmed the returned item. The order was refunded to the buyer.", link: "/account/orders", entityType: "return", entityId: ret.id, eventKey: `return_received:${ret.id}` });
            await postOrderThreadEvent(env, now, orderRow, "return_refunded");
            if (ret.claim_id) {
              const closedClaim = await env.DB.prepare(`UPDATE claims SET status = 'resolved_refund', resolution = 'refund', resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND status IN ${ACTIVE_CLAIM}`).bind(userId, now, now, ret.claim_id).run();
              if (closedClaim.meta.changes) {
                await env.DB.prepare("INSERT INTO claim_messages (id, claim_id, user_id, role, kind, body, created_at) VALUES (?, ?, ?, 'system', 'event', ?, ?)").bind(crypto.randomUUID(), ret.claim_id, userId, `The seller confirmed the return arrived. The buyer was refunded $${(orderRow.total / 100).toFixed(2)}.`, now).run();
                await notify(env, now, {
                  userId: ret.buyer_id, actorId: userId, type: "claim_resolved",
                  title: "A claim was resolved", body: "A buyer-protection claim on your order was closed.",
                  link: "/account/claims", entityType: "claim", entityId: ret.claim_id,
                  eventKey: `claim_resolved:${ret.claim_id}:confirm_return`,
                });
              }
            }
          } else if (action === "escalate") {
            if (!isBuyer) return json({ error: "Only the buyer can escalate a declined return" }, 403);
            if (ret.status !== "declined") return json({ error: "You can escalate after the seller declines the return" }, 409);
            const claimId = crypto.randomUUID();
            const desc = (ret.decline_reason ? "Seller declined the return: " + ret.decline_reason + ". " : "") + "Buyer requested a return (" + (ret.reason || "other").replace(/_/g, " ") + ").";
            await env.DB.prepare(
              `INSERT INTO claims (id, order_id, lot_id, buyer_id, seller_id, reason, description, photo_urls, status, created_at, updated_at, escalated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'escalated', ?, ?, ?)`
            ).bind(claimId, ret.order_id, ret.lot_id, ret.buyer_id, ret.seller_id, ret.reason === "damaged" || ret.reason === "not_as_described" ? ret.reason : "other", desc.slice(0, 2000), now, now, now).run();
            await bump("status = 'escalated', escalated_at = ?, claim_id = ?", [now, claimId]);
            await returnNotify(env, now, { userId: ret.seller_id, actorId: userId, type: "return_escalated", title: "A return was escalated", body: "The buyer escalated a declined return to a claim for review.", link: "/account/claims", entityType: "claim", entityId: claimId, eventKey: `return_escalated:${ret.id}` });
            await notify(env, now, { userId: ret.buyer_id, actorId: userId, type: "claim_opened", title: "Your return was escalated to a claim", body: "Lot-ly will review the declined return.", link: "/account/claims", entityType: "claim", entityId: claimId, eventKey: `claim_opened:${claimId}` });
          } else return json({ error: "Unknown action" }, 400);
          return json({ return: shapeReturn(await loadReturn(ret.id), userId) });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }

    // ---- Feature 18: admin console ----
    // Feature 46: what needs an admin right now. Counts only (a handful of indexed COUNTs); ?detail=1 adds the stuck-order and flagged-user rows for their queues.
    if (path === "/api/admin/attention" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const detail = url.searchParams.get("detail") === "1";
      const stuckWhere = `(
          (o.status = 'pending' AND o.cancelled_at IS NULL AND COALESCE(o.shipping_type, '') != 'pickup' AND o.checkout_completed_at IS NOT NULL AND o.checkout_completed_at <= ?1
            AND NOT EXISTS (SELECT 1 FROM users sv WHERE sv.id = o.seller_id AND sv.vacation_mode = 1))
          OR (o.status = 'shipped' AND o.shipped_at IS NOT NULL AND o.shipped_at <= ?2)
          OR o.admin_flag IS NOT NULL
        ) AND NOT ${excludedUserSql("bu", false)} AND NOT ${excludedUserSql("su", false)}`;
      const stuckBinds = [now - STUCK_UNSHIPPED_DAYS * 86400, now - STUCK_UNDELIVERED_DAYS * 86400];
      const flaggedUsersSql = `SELECT u.id, u.name, u.email, u.username, u.created_at,
          (SELECT COUNT(*) FROM moderation_flags f WHERE f.user_id = u.id AND f.status = 'open') AS open_flags,
          (SELECT COUNT(*) FROM reports r WHERE r.subject_type = 'user' AND r.subject_id = u.id AND r.status = 'open') AS open_reports
        FROM users u
        WHERE u.suspended_at IS NULL AND NOT ${excludedUserSql("u", false)}
          AND (EXISTS (SELECT 1 FROM moderation_flags f WHERE f.user_id = u.id AND f.status = 'open')
            OR EXISTS (SELECT 1 FROM reports r WHERE r.subject_type = 'user' AND r.subject_id = u.id AND r.status = 'open'))`;
      const [claimsRow, reportsRow, flagsRow, returnsRow, ticketsRow, stuckRow, flaggedRow, payRow] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM claims WHERE status = 'escalated'").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE status = 'open' AND subject_type != 'review_reply'").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM moderation_flags WHERE status = 'open'").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM returns WHERE status = 'escalated'").first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM support_tickets t JOIN users tu ON tu.id = t.user_id WHERE t.status IN ('open', 'awaiting_user', 'awaiting_staff') AND NOT ${excludedUserSql("tu", false)}`).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM orders o JOIN users bu ON bu.id = o.buyer_id JOIN users su ON su.id = o.seller_id WHERE ${stuckWhere}`).bind(...stuckBinds).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM (${flaggedUsersSql})`).first(),
        stripeConfigured(env) ? env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE admin_flag IS NOT NULL").first() : Promise.resolve(null),
      ]);
      let replyReports = 0;
      try { replyReports = await countReplyReports(env); } catch (_e) { /* column or table not there yet during a rollout */ }
      const out = {
        reply_reports: replyReports,
        claims: (claimsRow && claimsRow.n) || 0, reports: (reportsRow && reportsRow.n) || 0, moderation: (flagsRow && flagsRow.n) || 0,
        returns: (returnsRow && returnsRow.n) || 0, tickets: (ticketsRow && ticketsRow.n) || 0,
        stuck_orders: (stuckRow && stuckRow.n) || 0, flagged_users: (flaggedRow && flaggedRow.n) || 0,
        payments_flagged: (payRow && payRow.n) || 0,
        thresholds: { unshipped_days: STUCK_UNSHIPPED_DAYS, undelivered_days: STUCK_UNDELIVERED_DAYS },
      };
      if (detail) {
        const [stuck, flaggedList] = await Promise.all([
          env.DB.prepare(`SELECT o.id, o.status, o.amount, o.total, o.admin_flag, o.checkout_completed_at, o.shipped_at, l.title,
              bu.name AS buyer_name, su.name AS seller_name
            FROM orders o JOIN users bu ON bu.id = o.buyer_id JOIN users su ON su.id = o.seller_id LEFT JOIN lots l ON l.id = o.lot_id
            WHERE ${stuckWhere} ORDER BY COALESCE(o.shipped_at, o.checkout_completed_at, o.created_at) ASC LIMIT 25`).bind(...stuckBinds).all(),
          env.DB.prepare(`${flaggedUsersSql} ORDER BY (open_flags + open_reports) DESC, u.created_at DESC LIMIT 25`).all(),
        ]);
        out.stuck_list = (stuck.results || []).map((o) => {
          const since = o.status === "shipped" ? o.shipped_at : o.checkout_completed_at;
          const why = o.admin_flag ? "Payment flag: " + String(o.admin_flag).replace(/_/g, " ")
            : o.status === "shipped" ? "Shipped " + Math.floor((now - (o.shipped_at || now)) / 86400) + " days ago, never delivered"
            : "Paid " + Math.floor((now - (o.checkout_completed_at || now)) / 86400) + " days ago, still unshipped";
          return { id: o.id, title: o.title || "Order", status: o.status, total: o.total || o.amount || 0, buyer_name: o.buyer_name, seller_name: o.seller_name, since, why };
        });
        out.flagged_list = (flaggedList.results || []).map((u) => ({ id: u.id, name: u.name, email: u.email, username: u.username, open_flags: u.open_flags || 0, open_reports: u.open_reports || 0 }));
      }
      return json(out);
    }
    if (path === "/api/admin/stats" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const [users, lots, orders, gmv, byStatus, returnsAgg, claimsAgg, reportsAgg, flagsAgg] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN suspended_at IS NOT NULL THEN 1 ELSE 0 END) AS suspended, SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) AS demo FROM users").first(),
        env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END) AS sold, SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts, SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END) AS hidden FROM lots").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first(),
        env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS gmv, COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount END), 0) AS completed, COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount END), 0) AS refunded FROM orders WHERE status NOT IN ('awaiting_checkout', 'awaiting_payment')").first(),
        env.DB.prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amount FROM orders GROUP BY status").all(),
        env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'escalated' THEN 1 ELSE 0 END) AS escalated FROM returns").first(),
        env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'escalated' THEN 1 ELSE 0 END) AS escalated, SUM(CASE WHEN status IN ('open','disputed','return_offered','return_accepted') THEN 1 ELSE 0 END) AS open FROM claims").first(),
        env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open FROM reports").first(),
        env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open FROM moderation_flags").first(),
      ]);
      const flaggedRow = stripeConfigured(env) ? await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE admin_flag IS NOT NULL").first() : null;
      const orders_by_status = {};
      for (const r of byStatus.results || []) orders_by_status[r.status] = { count: r.n, amount: r.amount };
      return json({
        users: users.n || 0, users_suspended: users.suspended || 0, users_demo: users.demo || 0,
        listings: lots.n || 0, listings_active: lots.active || 0, listings_sold: lots.sold || 0, listings_drafts: lots.drafts || 0, listings_hidden: lots.hidden || 0,
        orders: orders.n || 0, gmv: gmv.gmv || 0, gmv_completed: gmv.completed || 0, gmv_refunded: gmv.refunded || 0,
        orders_by_status,
        returns: returnsAgg.n || 0, returns_escalated: returnsAgg.escalated || 0,
        claims: claimsAgg.n || 0, claims_escalated: claimsAgg.escalated || 0, claims_open: claimsAgg.open || 0,
        reports_open: reportsAgg.open || 0,
        flags_open: (flagsAgg && flagsAgg.open) || 0,
        payments_flagged: (flaggedRow && flaggedRow.n) || 0,
      });
    }
    if (path === "/api/admin/users" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
      if (q.length < 2 && !url.searchParams.get("id")) return json({ users: [] });
      const id = (url.searchParams.get("id") || "").trim();
      let rows;
      if (id) {
        rows = await env.DB.prepare("SELECT id, email, name, username, is_admin, is_demo, balance, created_at, suspended_at, suspend_reason, COALESCE(seller_limits_lifted, 0) AS seller_limits_lifted FROM users WHERE id = ?").bind(id).all();
      } else {
        const like = "%" + escapeLike(q) + "%";
        rows = await env.DB.prepare(
          `SELECT id, email, name, username, is_admin, is_demo, balance, created_at, suspended_at, suspend_reason, COALESCE(seller_limits_lifted, 0) AS seller_limits_lifted
           FROM users WHERE LOWER(email) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(name,'')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(username,'')) LIKE LOWER(?) ESCAPE '\\' OR id = ?
           ORDER BY created_at DESC LIMIT 50`
        ).bind(like, like, like, q).all();
      }
      const found = rows.results || [];
      try {
        const st = await sellerStatuses(env, found.map((u) => u.id));
        for (const u of found) { const x = st.get(u.id); u.seller_is_new = !!(x && x.is_new); u.completed_sales = x ? x.completed : 0; }
      } catch (_e) { /* status is a nicety */ }
      return json({ users: found });
    }
    if (path === "/api/admin/reviews" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
      const includeHidden = url.searchParams.get("hidden") === "1" || url.searchParams.get("all") === "1";
      const like = q ? "%" + escapeLike(q) + "%" : "%";
      const { results } = await env.DB.prepare(
        `SELECT r.id, r.order_id, r.rating, r.body, r.photo_key, r.reply, r.hidden_at, r.created_at, r.role,
                bu.name AS reviewer_name, su.name AS seller_name, su.username AS seller_username, l.title AS lot_title
           FROM reviews r
           LEFT JOIN users bu ON bu.id = r.reviewer_id
           LEFT JOIN users su ON su.id = r.reviewee_id
           LEFT JOIN orders o ON o.id = r.order_id
           LEFT JOIN lots l ON l.id = o.lot_id
          WHERE (LOWER(COALESCE(r.body,'')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(bu.name,'')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(su.name,'')) LIKE LOWER(?) ESCAPE '\\' OR r.id = ? OR ? = '%')
            AND (? = 1 OR r.hidden_at IS NULL)
          ORDER BY r.created_at DESC LIMIT 50`
      ).bind(like, like, like, q || "", like, includeHidden ? 1 : 0).all();
      return json({ reviews: results || [] });
    }
    if (path === "/api/admin/listings" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
      if (q.length < 2 && !url.searchParams.get("id")) return json({ listings: [] });
      const id = (url.searchParams.get("id") || "").trim();
      let rows;
      if (id) {
        rows = await env.DB.prepare(`SELECT l.id, l.title, l.status, l.seller_id, l.current_bid, l.brand, l.category, l.created_at, u.name AS seller_name, u.email AS seller_email FROM lots l LEFT JOIN users u ON u.id = l.seller_id WHERE l.id = ?`).bind(id).all();
      } else {
        const like = "%" + escapeLike(q) + "%";
        rows = await env.DB.prepare(
          `SELECT l.id, l.title, l.status, l.seller_id, l.current_bid, l.brand, l.category, l.created_at, u.name AS seller_name, u.email AS seller_email
           FROM lots l LEFT JOIN users u ON u.id = l.seller_id
           WHERE LOWER(l.title) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(l.brand,'')) LIKE LOWER(?) ESCAPE '\\' OR l.id = ?
           ORDER BY l.created_at DESC LIMIT 50`
        ).bind(like, like, q).all();
      }
      return json({ listings: rows.results || [] });
    }
    if (path === "/api/admin/returns" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
      const st = (url.searchParams.get("status") || "escalated").toLowerCase();
      const sqlStatus = st === "all" ? "" : "WHERE r.status = ?";
      const binds = st === "all" ? [] : [st];
      const { results } = await env.DB.prepare(
        `SELECT r.*, o.status AS order_status, o.total, o.amount, l.title AS title, l.image_keys,
                bu.name AS buyer_name, su.name AS seller_name
         FROM returns r JOIN orders o ON o.id = r.order_id LEFT JOIN lots l ON l.id = r.lot_id
         LEFT JOIN users bu ON bu.id = r.buyer_id LEFT JOIN users su ON su.id = r.seller_id
         ${sqlStatus} ORDER BY COALESCE(r.escalated_at, r.requested_at) ASC LIMIT 100`
      ).bind(...binds).all();
      return json({ returns: results || [] });
    }
    {
      // Feature 67: lift (or restore) the new-seller price cap and payout hold for one seller.
      const sl = path.match(/^\/api\/admin\/users\/([^/]+)\/seller-limits$/);
      if (sl && request.method === "POST") {
        const adminId = await userIdFromRequest();
        if (!adminId || !(await isAdmin(adminId))) return json({ error: "Admin only" }, 403);
        const body = await request.json().catch(() => ({}));
        if (typeof body.lifted !== "boolean") return json({ error: "Say whether to lift the limits (lifted: true or false)" }, 400);
        const id = decodeURIComponent(sl[1]);
        const target = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(id).first();
        if (!target) return json({ error: "User not found" }, 404);
        await env.DB.prepare("UPDATE users SET seller_limits_lifted = ? WHERE id = ?").bind(body.lifted ? 1 : 0, id).run();
        try { await writeAudit(env, now, { adminId, action: body.lifted ? "lift_seller_limits" : "restore_seller_limits", targetType: "user", targetId: id, note: null }); } catch (_e) { /* audit is best-effort */ }
        const st = await sellerStatus(env, id);
        return json({ user_id: id, seller_limits_lifted: body.lifted ? 1 : 0, seller_is_new: st.is_new, completed_sales: st.completed });
      }
    }
    {
      const am = path.match(/^\/api\/admin\/(users|listings|returns)\/([^/]+)(?:\/(suspend|unsuspend|hide|refund|dismiss))?$/);
      if (am && request.method === "POST") {
        const adminId = await userIdFromRequest();
        if (!adminId || !(await isAdmin(adminId))) return json({ error: "Admin only" }, 403);
        const [, kind, id, sub] = am;
        const body = await request.json().catch(() => ({}));
        const action = body.action || sub;
        if (kind === "users") {
          const target = await env.DB.prepare("SELECT id, email, name, is_admin, suspended_at FROM users WHERE id = ?").bind(id).first();
          if (!target) return json({ error: "User not found" }, 404);
          if (target.is_admin) return json({ error: "Admin accounts can't be suspended from the console" }, 403);
          if (action === "unsuspend") {
            await env.DB.prepare("UPDATE users SET suspended_at = NULL, suspend_reason = NULL, suspended_by = NULL WHERE id = ?").bind(id).run();
            const u = await env.DB.prepare("SELECT id, email, name, username, is_admin, is_demo, balance, created_at, suspended_at, suspend_reason FROM users WHERE id = ?").bind(id).first();
            return json({ user: u });
          }
          const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
          if (!reason) return json({ error: "A reason is required to suspend an account" }, 400);
          await env.DB.prepare("UPDATE users SET suspended_at = ?, suspend_reason = ?, suspended_by = ? WHERE id = ?").bind(now, reason, adminId, id).run();
          try { await revokeAllSessions(env, id); } catch (_e) {}
          const u = await env.DB.prepare("SELECT id, email, name, username, is_admin, is_demo, balance, created_at, suspended_at, suspend_reason FROM users WHERE id = ?").bind(id).first();
          return json({ user: u, suspended: true });
        }
        if (kind === "listings") {
          const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(id).first();
          if (!lot) return json({ error: "Listing not found" }, 404);
          await env.DB.prepare("UPDATE lots SET status = 'hidden' WHERE id = ? AND status != 'deleted'").bind(id).run();
          const fresh = await env.DB.prepare("SELECT id, title, status, seller_id FROM lots WHERE id = ?").bind(id).first();
          return json({ listing: fresh, hidden: true });
        }
        if (kind === "returns") {
          const ret = await env.DB.prepare("SELECT * FROM returns WHERE id = ?").bind(id).first();
          if (!ret) return json({ error: "Return not found" }, 404);
          if (action === "dismiss") {
            if (ret.status !== "escalated") return json({ error: "Only an escalated return can be dismissed" }, 409);
            await env.DB.prepare("UPDATE returns SET status = 'declined', decline_reason = COALESCE(decline_reason, 'Dismissed by review'), updated_at = ? WHERE id = ? AND status = 'escalated'").bind(now, id).run();
            if (ret.claim_id) {
              await env.DB.prepare("UPDATE claims SET status = 'resolved_release', resolution = 'release', resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND status = 'escalated'").bind(adminId, now, now, ret.claim_id).run().catch(() => {});
            }
            return json({ return: await env.DB.prepare("SELECT * FROM returns WHERE id = ?").bind(id).first(), dismissed: true });
          }
          if (action === "refund") {
            const orderRow = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(ret.order_id).first();
            const refunded = await refundBuyer(env, now, orderRow);
            if (!refunded && orderRow && orderRow.status !== "refunded") return json({ error: "The order could not be refunded" }, 409);
            await env.DB.prepare("UPDATE returns SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE id = ?").bind(now, now, id).run();
            if (ret.claim_id) {
              await env.DB.prepare("UPDATE claims SET status = 'resolved_refund', resolution = 'refund', resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ?").bind(adminId, now, now, ret.claim_id).run().catch(() => {});
            }
            await notify(env, now, { userId: ret.buyer_id, actorId: adminId, type: "return_refunded", title: "Your return was refunded", body: orderRow && orderRow.payment_method === "stripe" ? "A reviewer issued a refund to your card." : "A reviewer issued a refund to your Lot-ly balance.", link: "/account/orders", entityType: "return", entityId: id, eventKey: `return_refunded:admin:${id}` });
            return json({ return: await env.DB.prepare("SELECT * FROM returns WHERE id = ?").bind(id).first(), refunded: true });
          }
          return json({ error: "Unknown action" }, 400);
        }
        return json({ error: "Not found" }, 404);
      }
    }

    // ---- Seller settings: bundle discounts + vacation mode ----
    if (path === "/api/seller-settings" && (request.method === "GET" || request.method === "PUT" || request.method === "PATCH")) {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const shopCols = "avatar_key, shop_city, shop_bio, shop_policies, shop_shipping, shop_returns, req_unpaid_block, req_verified_email, req_prior_purchase, req_bid_threshold_cents";
      const shape = (u) => ({
        bundle_tiers: bundleTiersOf(u),
        bundle_shipping_cents: u.bundle_shipping_cents != null ? u.bundle_shipping_cents : null,
        vacation_mode: Number(u.vacation_mode) === 1,
        vacation_active: isAwayRow(u, now),
        vacation_until: u.vacation_until || null,
        vacation_message: u.vacation_message || "",
        vacation_hide: Number(u.vacation_hide) === 1,
        vacation_reply: u.vacation_reply || "",
        vacation_reply_on: Number(u.vacation_reply_off) !== 1,
        combined_ship: rulesOf(u.combined_ship),
        ship_from: shipFromOf(u),
        max_bundle_items: BUNDLE_MAX_ITEMS,
        avatar_key: u.avatar_key || null,
        shop_city: u.shop_city || "",
        shop_bio: u.shop_bio || "",
        shop_policies: u.shop_policies || "",
        shop_shipping: u.shop_shipping || "",
        shop_returns: u.shop_returns || "",
        requirements: requirementsOf(u),
      });
      if (request.method === "GET") {
        const u = await env.DB.prepare(`SELECT bundle_tiers, bundle_shipping_cents, vacation_mode, vacation_until, vacation_message, vacation_hide, vacation_reply, vacation_reply_off, combined_ship, ${SHIP_FROM_SELECT}, avatar_key, shop_city, shop_bio, shop_policies, shop_shipping, shop_returns, req_unpaid_block, req_verified_email, req_prior_purchase, req_bid_threshold_cents FROM users WHERE id = ?`).bind(userId).first();
        if (!u) return json({ error: "User not found" }, 404);
        const live = await liveAuctionsOf(env, userId, now);
        return json({ settings: shape(u), live_auctions: live });
      }
      try {
        const body = await request.json().catch(() => ({}));
        const sets = [];
        const binds = [];
        const cur = await env.DB.prepare(`SELECT name, vacation_mode, vacation_until, vacation_started_at, ${SHIP_FROM_SELECT} FROM users WHERE id = ?`).bind(userId).first() || {};
        if (Object.prototype.hasOwnProperty.call(body, "bundle_tiers")) {
          const r = parseBundleTiers(body.bundle_tiers);
          if (r.error) return json({ error: r.error }, 400);
          sets.push("bundle_tiers = ?"); binds.push(r.tiers.length ? JSON.stringify(r.tiers) : null);
        }
        if (Object.prototype.hasOwnProperty.call(body, "bundle_shipping_cents") || Object.prototype.hasOwnProperty.call(body, "bundle_shipping")) {
          const raw = Object.prototype.hasOwnProperty.call(body, "bundle_shipping_cents") ? body.bundle_shipping_cents : (body.bundle_shipping === "" || body.bundle_shipping == null ? null : Math.round(parseFloat(body.bundle_shipping) * 100));
          if (raw == null || raw === "") { sets.push("bundle_shipping_cents = ?"); binds.push(null); }
          else {
            const n = parseInt(raw, 10);
            if (!Number.isFinite(n) || n < 0 || n > 100000) return json({ error: "Enter a valid bundle shipping amount" }, 400);
            sets.push("bundle_shipping_cents = ?"); binds.push(n);
          }
        }
        if (Object.prototype.hasOwnProperty.call(body, "vacation_mode")) {
          const turningOn = !!body.vacation_mode;
          if (turningOn) {
            const alreadyAway = isAwayRow(cur, now);
            if (!alreadyAway && !body.confirm_live_auctions) {
              const live = await liveAuctionsOf(env, userId, now);
              if (live.count > 0) {
                return json({
                  error: `You have ${live.count} live auction${live.count === 1 ? "" : "s"}. They will keep running, but buyers can't bid, buy, or offer while you're away.`,
                  needs_confirm: true,
                  live_auctions: live,
                }, 409);
              }
            }
          }
          sets.push("vacation_mode = ?"); binds.push(turningOn ? 1 : 0);
          if (!Object.prototype.hasOwnProperty.call(body, "vacation_until")) {
            // turning off clears the return date; turning on drops a stale (past) one
            if (!turningOn) { sets.push("vacation_until = ?"); binds.push(null); }
            else { sets.push("vacation_until = CASE WHEN vacation_until > ? THEN vacation_until ELSE NULL END"); binds.push(now); }
          }
        }
        if (Object.prototype.hasOwnProperty.call(body, "vacation_until")) {
          if (body.vacation_until == null || body.vacation_until === "") { sets.push("vacation_until = ?"); binds.push(null); }
          else {
            const n = parseInt(body.vacation_until, 10);
            if (!Number.isFinite(n) || n <= now) return json({ error: "The return date must be in the future" }, 400);
            if (n > now + 366 * 86400) return json({ error: "The return date can be at most a year away" }, 400);
            sets.push("vacation_until = ?"); binds.push(n);
          }
        }
        if (Object.prototype.hasOwnProperty.call(body, "vacation_reply")) {
          const r = cleanReplyTemplate(body.vacation_reply);
          if (r.error) return json({ error: r.error, code: r.code, field: "vacation_reply" }, 400);
          sets.push("vacation_reply = ?"); binds.push(r.value);
        }
        if (Object.prototype.hasOwnProperty.call(body, "vacation_reply_on")) { sets.push("vacation_reply_off = ?"); binds.push(body.vacation_reply_on ? 0 : 1); }
        if (Object.prototype.hasOwnProperty.call(body, "combined_ship")) {
          const r = parseCombinedShip(body.combined_ship);
          if (r.error) return json({ error: r.error, field: r.field }, 400);
          sets.push("combined_ship = ?"); binds.push(r.rules ? JSON.stringify(r.rules) : null);
        }
        if (Object.prototype.hasOwnProperty.call(body, "vacation_message")) {
          sets.push("vacation_message = ?"); binds.push(String(body.vacation_message || "").trim().slice(0, 500) || null);
        }
        for (const [col, val] of vacationTransition(cur, body, now)) { sets.push(col + " = ?"); binds.push(val); }
        if (Object.prototype.hasOwnProperty.call(body, "ship_from")) {
          const sf = parseShipFrom(body.ship_from, cur, cur.name);
          if (sf.error) return json({ error: sf.error, field: sf.field, code: sf.code, expected: sf.expected, can_override: sf.can_override }, 400);
          for (const [col, val] of sf.sets) { sets.push(col + " = ?"); binds.push(val); }
        }
        { const rq = parseRequirements(body); if (rq.error) return json({ error: rq.error }, 400); for (const [col, val] of rq.sets) { sets.push(col + " = ?"); binds.push(val); } }
        const shop = sanitizeShopFields(body);
        if (shop.error) return json({ error: shop.error }, 400);
        for (const [col, val] of Object.entries(shop)) {
          sets.push(col + " = ?"); binds.push(val);
        }
        if (!sets.length) return json({ error: "No changes" }, 400);
        await env.DB.prepare("UPDATE users SET " + sets.join(", ") + " WHERE id = ?").bind(...binds, userId).run();
        // Feature 46: coming back by hand banks the away time on the seller's unshipped orders (the cron does the same on the return date).
        if (Object.prototype.hasOwnProperty.call(body, "vacation_mode") && !body.vacation_mode && Number(cur.vacation_mode) === 1) {
          try { await accrueAwayPause(env, userId, cur.vacation_started_at, now); } catch (_e) { /* best-effort */ }
        }
        const u = await env.DB.prepare(`SELECT bundle_tiers, bundle_shipping_cents, vacation_mode, vacation_until, vacation_message, vacation_hide, vacation_reply, vacation_reply_off, combined_ship, ${SHIP_FROM_SELECT}, avatar_key, shop_city, shop_bio, shop_policies, shop_shipping, shop_returns, req_unpaid_block, req_verified_email, req_prior_purchase, req_bid_threshold_cents FROM users WHERE id = ?`).bind(userId).first();
        const live = await liveAuctionsOf(env, userId, now);
        return json({ settings: shape(u), live_auctions: live });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }

    // ---- Cart (Feature 60) ----
    if (path === "/api/cart" || path.startsWith("/api/cart/")) {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to use your cart" }, 401);
        const quoteFor = (uid) => (sellerId, ids, variants, quantities) => bundleQuote(env, now, uid, { lot_ids: ids, seller_id: sellerId, variants, quantities }, { minItems: 1 });
        const shapeGroup = (g, names) => {
          const name = (g.seller && g.seller.name) || names[g.seller_id] || "Seller";
          if (g.error) {
            return {
              seller_id: g.seller_id, seller_name: name, error: g.error, code: g.code || null,
              items: g.members.map((m) => ({ id: m.lot_id, title: m.lot.title, image_keys: m.lot.image_keys, variant_id: m.variant_id || null, qty: Math.max(1, Number(m.qty) || 1) })),
              item_count: g.members.reduce((n, m) => n + Math.max(1, Number(m.qty) || 1), 0),
            };
          }
          const q = g.quote;
          return {
            seller_id: g.seller_id, seller_name: name, items: q.items, item_count: q.item_count, subtotal: q.subtotal,
            discount_percent: q.discount_percent, discount: q.discount, item_price: q.item_price, fee: q.fee,
            shipping: q.shipping, shipping_type: q.shipping_type, shipping_label: q.shipping_label, shipping_saved: q.shipping_saved || 0,
            total: q.total, tiers: q.tiers,
          };
        };
        const cartLinesPayload = (lines) => {
          const active = (lines || []).filter((l) => !isSaved(l));
          return { items: active.map(shapeLine), count: countUnits(active), saved_count: (lines || []).filter(isSaved).length, max: CART_MAX };
        };
        const cartView = async (cart) => {
          const missing = [
            ...cart.groups.filter((g) => g.error).map((g) => g.seller_id),
            ...(cart.saved || []).map((s) => s.seller_id),
          ].filter(Boolean);
          const names = {};
          const uniq = [...new Set(missing)];
          if (uniq.length) {
            const { results } = await env.DB.prepare(`SELECT id, name FROM users WHERE id IN (${uniq.map(() => "?").join(",")})`).bind(...uniq).all();
            for (const r of results || []) names[r.id] = r.name;
          }
          const saved = (cart.saved || []).map((s) => ({ ...s, seller_name: names[s.seller_id] || "Seller" }));
          return { groups: cart.groups.map((g) => shapeGroup(g, names)), saved, removed: cart.removed, totals: cart.totals, count: cart.count, max: CART_MAX };
        };
        const cartChanged = (cart) => (cart.removed || []).some((r) => r.scope !== "saved");

        if (path === "/api/cart" && request.method === "GET") {
          // Cheap read for the header: active cart rows only, no pricing.
          const lines = await listCartLines(env, userId);
          return json(cartLinesPayload(lines));
        }
        if (path === "/api/cart/quote" && request.method === "GET") {
          const cart = await buildCart(env, userId, { quoteGroup: quoteFor(userId) });
          const { results: addresses } = await env.DB.prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC").bind(userId).all();
          return json({ ...(await cartView(cart)), addresses, payment_method: stripeEnabled(env) ? "card" : "ledger", ledger: { method: "ledger", payable: false, note: "No real payment is collected. Stripe can be added at this step later." } });
        }
        if (path === "/api/cart/items" && request.method === "POST") {
          if (!(await rateAllow(env, `cart:user:${userId}`, 150, 3600, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          const lotId = typeof body.lot_id === "string" ? body.lot_id : "";
          if (!lotId) return json({ error: "Pick an item to add" }, 400);
          const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
          if (!lot) return json({ error: "That listing no longer exists", code: "gone" }, 404);
          if (lot.seller_id === userId) return json({ error: "You can't buy your own listing" }, 400);
          if (lot.listing_type !== "fixed") return json({ error: "Auctions can't go in the cart. Place a bid instead.", code: "auction" }, 400);
          if (lot.status !== "active") return json({ error: lot.status === "sold" ? "Sorry, that item just sold." : "That item isn't available any more.", code: "unavailable" }, 409);
          if (await isDemoSeller(env, lot.seller_id) && !(await isDemoUser(env, userId))) return json({ error: DEMO_SALE_MSG }, 409);
          let variantId = null;
          let addQty;
          if (isStocked(lot)) {
            const pick = await pickStock(env, lot, body.variant_id, body.qty != null ? body.qty : 1, { buyerId: userId, now });
            if (pick.error) return json({ error: pick.error, code: pick.code }, pick.status || 400);
            variantId = pick.variant ? pick.variant.id : null;
            if (body.qty != null) addQty = pick.qty;
          } else if (body.qty != null && Number(body.qty) !== 1) {
            return json({ error: "This listing is sold one at a time", code: "qty" }, 400);
          }
          const added = await addCartLine(env, now, userId, lotId, variantId, addQty);
          if (added.full) return json({ error: CART_FULL_MSG, code: "cart_full" }, 409);
          return json({ ok: true, ...cartLinesPayload(await listCartLines(env, userId)) });
        }
        {
          const m = path.match(/^\/api\/cart\/items\/([^/]+)$/);
          if (m && request.method === "DELETE") {
            if (!(await rateAllow(env, `cart:user:${userId}`, 150, 3600, now))) return tooMany();
            await removeCartLines(env, userId, [decodeURIComponent(m[1])]);
            return json({ ok: true, ...cartLinesPayload(await listCartLines(env, userId)) });
          }
        }
        {
          const m = path.match(/^\/api\/cart\/items\/([^/]+)\/(save|unsave)$/);
          if (m && request.method === "POST") {
            if (!(await rateAllow(env, `cart:user:${userId}`, 150, 3600, now))) return tooMany();
            const lotId = decodeURIComponent(m[1]);
            const r = await setCartSaved(env, now, userId, lotId, m[2] === "save");
            if (r.missing) return json({ error: "That item isn't in your cart", code: "missing" }, 404);
            if (r.full) return json({ error: CART_FULL_MSG, code: "cart_full" }, 409);
            if (r.saved_full) return json({ error: SAVED_FULL_MSG, code: "saved_full" }, 409);
            return json({ ok: true, ...cartLinesPayload(await listCartLines(env, userId)) });
          }
        }
        {
          const m = path.match(/^\/api\/cart\/items\/([^/]+)\/qty$/);
          if (m && request.method === "POST") {
            if (!(await rateAllow(env, `cart:user:${userId}`, 150, 3600, now))) return tooMany();
            const lotId = decodeURIComponent(m[1]);
            const body = await request.json().catch(() => ({}));
            const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
            if (!lot) return json({ error: "That listing no longer exists", code: "gone" }, 404);
            if (!isStocked(lot)) return json({ error: "This listing is sold one at a time", code: "qty" }, 400);
            const line = await env.DB.prepare("SELECT variant_id FROM cart_items WHERE user_id = ? AND lot_id = ?").bind(userId, lotId).first();
            if (!line) return json({ error: "That item isn't in your cart", code: "missing" }, 404);
            const pick = await pickStock(env, lot, line.variant_id, body.qty, { buyerId: userId, now });
            if (pick.error) return json({ error: pick.error, code: pick.code }, pick.status || 400);
            const r = await setCartQty(env, userId, lotId, pick.qty, pick.stock);
            if (r.error) return json({ error: r.error, code: r.code }, 409);
            if (r.missing) return json({ error: "That item isn't in your cart", code: "missing" }, 404);
            return json({ ok: true, ...cartLinesPayload(await listCartLines(env, userId)) });
          }
        }
        if (path === "/api/cart/merge" && request.method === "POST") {
          if (!(await rateAllow(env, `cartmerge:user:${userId}`, 20, 3600, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          const r = await mergeCartLines(env, now, userId, body.items);
          return json({ ok: true, ...r, ...cartLinesPayload(await listCartLines(env, userId)) });
        }
        if (path === "/api/cart/checkout" && request.method === "POST") {
          if (!(await rateAllow(env, `cartco:user:${userId}`, 15, 900, now))) return tooMany();
          const body = await request.json().catch(() => ({}));
          if (stripeEnabled(env)) return json({ error: "Card checkout for a cart isn't ready yet. Check out one seller at a time for now." }, 409);
          // Price everything again. Anything that sold or changed is dealt with before any money moves.
          const cart = await buildCart(env, userId, { quoteGroup: quoteFor(userId) });
          const ready = cart.groups.filter((g) => !g.error);
          const changed = (extra) => cartView(cart).then((v) => json({ error: "Your cart changed. Please review it and check out again.", changed: true, ...v, ...extra }, 409));
          if (!ready.length) {
            const v = await cartView(cart);
            return json({ error: cartChanged(cart) ? "Those items are no longer available." : "Nothing in your cart can be checked out right now.", changed: true, ...v }, 409);
          }
          if (cartChanged(cart)) return changed({});
          if (body.expected_total_cents != null && Number(body.expected_total_cents) !== cart.totals.total) return changed({ price_changed: true });
          const needsAddress = ready.some((g) => g.quote.shipping_type !== "pickup");
          let address = null;
          if (needsAddress) {
            const loaded = await loadAddress(env, userId, body);
            if (loaded.error) return json({ error: loaded.error, field: loaded.field, code: loaded.code, expected: loaded.expected, can_override: loaded.can_override }, 400);
            address = loaded.address;
          } else if (body.address_id || body.address || body.line1) {
            const loaded = await loadAddress(env, userId, body);
            if (!loaded.error) address = loaded.address;
          }
          const built = ready.map((g) => ({ g, ...bundleOrderStatements(env, now, { lots: g.lots, seller: g.seller, buyerId: userId, quote: g.quote, address, source: "cart" }) }));
          // One batch for every seller: if any item sold in the meantime, no order is created for anyone.
          const ran = await runOrderBatch(env, built.flatMap((b) => b.stmts));
          if (ran.conflict) {
            const fresh = await buildCart(env, userId, { quoteGroup: quoteFor(userId) });
            const v = await cartView(fresh);
            return json({ error: "One or more items just sold or changed price. Nothing was ordered. Review your cart and try again.", conflict: true, changed: true, ...v }, 409);
          }
          if (body.save_address && address) await saveAddressForUser(env, userId, address, now, !!body.default_address);
          const orders = [];
          for (const b of built) {
            const g = b.g;
            const n = g.quote.item_count || g.lots.length;
            await bundleOrderAfter(env, now, { lots: g.lots, seller: g.seller, buyerId: userId });
            await notify(env, now, {
              userId: g.seller.id, actorId: userId, type: "item_sold",
              title: n > 1 ? "Your bundle sold" : "Your item sold",
              body: n > 1
                ? `${n} items sold together for ${moneyText(g.quote.item_price)}${g.quote.discount ? ` (after a ${g.quote.discount_percent}% bundle discount)` : ""}. Ship them together.`
                : `${g.lots[0].title || "Your listing"} sold for ${moneyText(g.quote.item_price)}.`,
              link: "/account/orders", entityType: "order", entityId: b.orderId, eventKey: `item_sold:${b.orderId}`,
            });
            await afterBundleSale(env, now, g.lots, null);
            try { await postOrderThreadEvent(env, now, { id: b.orderId, lot_id: g.lots[0].id, buyer_id: userId, seller_id: g.seller.id, status: "pending", item_count: n }, "placed"); } catch (_e) { /* the order stands without the thread note */ }
            orders.push({ order_id: b.orderId, seller_id: g.seller.id, seller_name: g.seller.name, item_count: n, items: g.quote.items.map((i) => ({ id: i.id, title: i.title, image_keys: i.image_keys, price: i.price, qty: i.qty, unit_price: i.unit_price })), item_price: g.quote.item_price, shipping: g.quote.shipping, fee: g.quote.fee, total: g.quote.total });
          }
          await removeCartLines(env, userId, built.flatMap((b) => b.g.lots.map((l) => l.id)));
          return json({ status: "purchased", orders, totals: cart.totals, address });
        }

        return json({ error: "Not found" }, 404);
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }

    // ---- Bundles ----
    if ((path === "/api/bundles/quote" || path === "/api/bundles/checkout") && request.method === "POST") {
      try {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in to shop a bundle" }, 401);
        const body = await request.json().catch(() => ({}));
        const q = await bundleQuote(env, now, userId, body);
        if (q.error) return json({ error: q.error, code: q.code, conflict: q.status === 409, lot_id: q.lot_id, unavailable_ids: q.unavailable_ids }, q.status || 400);
        if (path === "/api/bundles/quote") {
          const { results: addresses } = await env.DB.prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC").bind(userId).all();
          return json({ ...q.quote, seller_id: q.seller.id, seller_name: q.seller.name, addresses, ledger: { method: "ledger", payable: false, note: "No real payment is collected. Stripe can be added at this step later." }, payment_method: stripeEnabled(env) ? "card" : "ledger" });
        }
        let address = null;
        if (q.quote && q.quote.shipping_type === "pickup") {
          if (body.address_id || body.address || body.line1) {
            const loaded = await loadAddress(env, userId, body);
            if (!loaded.error) address = loaded.address;
          }
        } else {
          const loaded = await loadAddress(env, userId, body);
          if (loaded.error) return json({ error: loaded.error, field: loaded.field, code: loaded.code, expected: loaded.expected, can_override: loaded.can_override }, 400);
          address = loaded.address;
        }
        const stripeOn = stripeEnabled(env);
        const made = await createBundleOrder(env, now, { lots: q.lots, seller: q.seller, buyerId: userId, quote: q.quote, address, status: stripeOn ? "awaiting_payment" : undefined, card: stripeOn });
        if (made.conflict) return json({ error: "One or more items just sold or changed price. Review your bundle and try again.", conflict: true }, 409);
        if (body.save_address && address) await saveAddressForUser(env, userId, address, now, !!body.default_address);
        if (stripeOn) {
          await afterBundleSale(env, now, q.lots, null);
          const pay = await startOrderPayment(env, now, made.id, userId);
          return json({ status: "payment_required", order_id: made.id, ...q.quote, address, ...(pay.total != null ? { total: pay.total, tax: pay.tax || 0 } : {}), checkout_url: pay.url || null, payment_error: pay.error || null });
        }
        const n = q.lots.length;
        await notify(env, now, {
          userId: q.seller.id, actorId: userId, type: "item_sold",
          title: "Your bundle sold", body: `${n} items sold as a bundle for ${moneyText(q.quote.item_price)}${q.quote.discount ? ` (after a ${q.quote.discount_percent}% bundle discount)` : ""}. Ship them together.`,
          link: "/account/orders", entityType: "order", entityId: made.id, eventKey: `item_sold:${made.id}`,
        });
        await afterBundleSale(env, now, q.lots, null);
        return json({ status: "purchased", order_id: made.id, ...q.quote, address });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }

    // ---- Notifications ----
    {
      const prefsPath = path === "/api/notifications/prefs";
      const readAllPath = path === "/api/notifications/read-all";
      const oneRead = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (prefsPath || readAllPath || oneRead || (path === "/api/notifications")) {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);

        if (prefsPath) {
          if (request.method === "GET") {
            const row = await env.DB.prepare("SELECT prefs, updated_at FROM notification_prefs WHERE user_id = ?").bind(userId).first();
            const parsed = parseStoredPrefs(row && row.prefs);
            const legacy = {};
            for (const typ of NOTIFY_TYPES) legacy[typ] = channelEnabled(parsed, typ, "in_app");
            return json({
              prefs: legacy,
              matrix: parsed.matrix,
              quiet_hours: parsed.quiet_hours,
              categories: NOTIFY_CATEGORIES,
              channels: CHANNELS,
              types: NOTIFY_TYPES,
              updated_at: row && row.updated_at,
            });
          }
          if (request.method === "PUT" || request.method === "POST") {
            const body = await request.json().catch(() => ({}));
            const row = await env.DB.prepare("SELECT prefs FROM notification_prefs WHERE user_id = ?").bind(userId).first();
            const incoming = (body && (body.prefs || body)) || {};
            let patch = {};
            if (body && (body.matrix || body.quiet_hours)) {
              patch = { matrix: body.matrix, quiet_hours: body.quiet_hours };
            } else {
              // Legacy: { prefs: { offer_received: false } } turns that category's in-app (and email) off when every type is false.
              const cur = parseStoredPrefs(row && row.prefs);
              const byCat = {};
              for (const typ of NOTIFY_TYPES) {
                if (!Object.prototype.hasOwnProperty.call(incoming, typ)) continue;
                const cat = NOTIFY_CATEGORIES.find((c) => c.types.includes(typ));
                if (!cat) continue;
                (byCat[cat.id] ||= { types: [], flags: [] });
                byCat[cat.id].types.push(typ);
                byCat[cat.id].flags.push(incoming[typ] !== false);
              }
              const matrix = {};
              for (const [cid, rec] of Object.entries(byCat)) {
                const on = rec.flags.some(Boolean);
                matrix[cid] = { in_app: on, email_digest: on && cur.matrix[cid].email_digest, email_instant: on && cur.matrix[cid].email_instant };
              }
              patch = { matrix };
            }
            const next = applyPrefPatch(row && row.prefs, patch);
            await env.DB.prepare(
              "INSERT INTO notification_prefs (user_id, prefs, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at"
            ).bind(userId, JSON.stringify(next), now).run();
            try { await syncEmailPrefsFromMatrix(env, userId, now, next); } catch (_e) { /* email prefs follow when possible */ }
            const legacy = {};
            for (const typ of NOTIFY_TYPES) legacy[typ] = channelEnabled(next, typ, "in_app");
            return json({ prefs: legacy, matrix: next.matrix, quiet_hours: next.quiet_hours });
          }
          return json({ error: "Method not allowed" }, 405);
        }

        if (readAllPath) {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          const r = await env.DB.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(now, userId).run();
          return json({ marked: r.meta.changes || 0 });
        }

        if (oneRead) {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          const id = decodeURIComponent(oneRead[1]);
          const r = await env.DB.prepare("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL").bind(now, id, userId).run();
          if (!r.meta.changes) {
            const exists = await env.DB.prepare("SELECT id, read_at FROM notifications WHERE id = ? AND user_id = ?").bind(id, userId).first();
            if (!exists) return json({ error: "Notification not found" }, 404);
          }
          return json({ marked: r.meta.changes || 0 });
        }

        if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
        const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") || "20", 10) || 20));
        const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
        const unreadOnly = url.searchParams.get("unread") === "1" || url.searchParams.get("unread") === "true";
        const where = unreadOnly ? "user_id = ? AND read_at IS NULL" : "user_id = ?";
        const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${where}`).bind(userId).first();
        const unreadRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(userId).first();
        const total = (totalRow && totalRow.n) || 0;
        const { results } = await env.DB.prepare(
          `SELECT id, type, title, body, link, entity_type, entity_id, event_key, read_at, created_at
           FROM notifications WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
        ).bind(userId, limit, (page - 1) * limit).all();
        const has_more = page * limit < total;
        // Feature 48: the seller's paid-and-not-shipped count for the nav badge, answered from idx_orders_seller_pending (no row reads).
        let toShip = 0;
        let offersPending = 0;
        let unansweredQuestions = 0;
        if (page === 1 && !unreadOnly) {
          const sr = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND status = 'pending'").bind(userId).first();
          toShip = (sr && sr.n) || 0;
          try { unansweredQuestions = await countUnanswered(env, userId); } catch (_e) { unansweredQuestions = 0; }
          // Feature 50: offers waiting on this member (buyer offers on their listings, seller counters on their offers) for the Inbox badge.
          const [so, bo] = await Promise.all([
            env.DB.prepare("SELECT COUNT(*) AS n FROM lots l JOIN offers o ON o.lot_id = l.id WHERE l.seller_id = ? AND l.status = 'active' AND o.status = 'pending' AND o.from_role = 'buyer'").bind(userId).first(),
            env.DB.prepare("SELECT COUNT(*) AS n FROM offers WHERE buyer_id = ? AND status = 'pending' AND from_role = 'seller'").bind(userId).first(),
          ]);
          offersPending = ((so && so.n) || 0) + ((bo && bo.n) || 0);
        }
        return json({
          notifications: results || [],
          unread_count: (unreadRow && unreadRow.n) || 0,
          ...(page === 1 && !unreadOnly ? { to_ship: toShip, offers_pending: offersPending, unanswered_questions: unansweredQuestions } : {}),
          total, limit, page, has_more, next_page: has_more ? page + 1 : null,
        });
      }
    }


    // ---- Saved searches ----
    {
      const sm = path.match(/^\/api\/saved-searches(?:\/([^/]+))?$/);
      if (sm) {
        const userId = await userIdFromRequest();
        if (!userId) return json({ error: "Sign in" }, 401);
        const searchId = sm[1] ? decodeURIComponent(sm[1]) : null;
        const cleanFilters = (raw) => {
          const src = raw && typeof raw === "object" ? (raw.filters || raw) : {};
          const out = {};
          for (const k of ["q", "category", "min_price", "max_price", "condition", "size", "brand", "color", "material", "type", "sort"]) {
            if (src[k] != null && String(src[k]).trim() !== "" && !(k === "sort" && src[k] === "newest") && !(k === "category" && (src[k] === "All" || src[k] === ""))) {
              out[k] = String(src[k]).trim().slice(0, 80);
            }
          }
          return out;
        };
        if (!searchId && request.method === "GET") {
          const { results } = await env.DB.prepare("SELECT id, name, filters, alerts, email_digest, last_match_at, new_matches, created_at, updated_at FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(userId).all();
          const searches = (results || []).map((r) => {
            let filters = {};
            try { filters = JSON.parse(r.filters || "{}"); } catch { filters = {}; }
            return { ...r, filters, alerts: !!r.alerts, email_digest: !!r.email_digest };
          });
          return json({ searches });
        }
        if (!searchId && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const name = String(body.name || "").trim().slice(0, 80) || "Saved search";
          const filters = cleanFilters(body);
          const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM saved_searches WHERE user_id = ?").bind(userId).first();
          if (n && n.n >= SAVED_SEARCH_LIMIT) return json({ error: `You can save up to ${SAVED_SEARCH_LIMIT} searches` }, 409);
          const id = crypto.randomUUID();
          const alerts = body.alerts === false ? 0 : 1;
          const emailDigest = body.email_digest === true && alerts ? 1 : 0;
          await env.DB.prepare("INSERT INTO saved_searches (id, user_id, name, filters, category, alerts, email_digest, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, userId, name, JSON.stringify(filters), String(filters.category || ""), alerts, emailDigest, now, now).run();
          return json({ search: { id, name, filters, alerts: !!alerts, email_digest: !!emailDigest, created_at: now } }, 201);
        }
        if (searchId && (request.method === "PUT" || request.method === "PATCH")) {
          const row = await env.DB.prepare("SELECT * FROM saved_searches WHERE id = ? AND user_id = ?").bind(searchId, userId).first();
          if (!row) return json({ error: "Saved search not found" }, 404);
          const body = await request.json().catch(() => ({}));
          // Feature 49: the member opened this search, so its "new matches" count starts again from zero.
          if (body.seen === true) {
            if (row.new_matches) await env.DB.prepare("UPDATE saved_searches SET new_matches = 0 WHERE id = ? AND user_id = ?").bind(searchId, userId).run();
            return json({ search: { id: searchId, new_matches: 0 } });
          }
          let name = row.name;
          let filters;
          try { filters = JSON.parse(row.filters || "{}"); } catch { filters = {}; }
          if (body.name != null) name = String(body.name).trim().slice(0, 80) || name;
          if (body.filters != null || body.q != null || body.category != null) filters = { ...filters, ...cleanFilters(body) };
          let alerts = row.alerts ? 1 : 0;
          let emailDigest = row.email_digest ? 1 : 0;
          if (typeof body.alerts === "boolean") alerts = body.alerts ? 1 : 0;
          if (typeof body.email_digest === "boolean") emailDigest = body.email_digest ? 1 : 0;
          if (!alerts) emailDigest = 0; // the digest is built from alerts, so it can't outlive them
          await env.DB.prepare("UPDATE saved_searches SET name = ?, filters = ?, category = ?, alerts = ?, email_digest = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(name, JSON.stringify(filters), String(filters.category || ""), alerts, emailDigest, now, searchId, userId).run();
          if (!emailDigest) await env.DB.prepare("DELETE FROM saved_search_hits WHERE search_id = ? AND emailed_at IS NULL").bind(searchId).run();
          return json({ search: { id: searchId, name, filters, alerts: !!alerts, email_digest: !!emailDigest, updated_at: now } });
        }
        if (searchId && request.method === "DELETE") {
          const r = await env.DB.prepare("DELETE FROM saved_searches WHERE id = ? AND user_id = ?").bind(searchId, userId).run();
          if (!r.meta.changes) return json({ error: "Saved search not found" }, 404);
          await env.DB.prepare("DELETE FROM saved_search_hits WHERE search_id = ?").bind(searchId).run();
          return json({ deleted: true });
        }
        return json({ error: "Method not allowed" }, 405);
      }
    }

    // Security sweep: unknown API paths were a 200 "Lot-ly API", which hid typos and made scanners think routes existed.
    if (path.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return new Response("Lot-ly API", { headers: cors });
  }
};
