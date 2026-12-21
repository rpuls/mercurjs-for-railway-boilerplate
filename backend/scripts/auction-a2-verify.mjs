/**
 * Auction Stage A2 verification harness.
 *
 * Exercises the A2 HTTP surface against a running local Medusa stack
 * (built backend + local Postgres) and prints each required scenario.
 *
 * Usage (from backend/):
 *   node scripts/auction-a2-verify.mjs
 *
 * Env:
 *   BASE_URL          default http://localhost:9000
 *   DATABASE_URL      default postgresql://postgres:postgres@localhost:5433/mercur
 *   JWT_SECRET        default supersecret
 *   PUBLISHABLE_KEY   default demo publishable key
 *
 * Test fixtures (customers, auctions, fees, tier purchases, disputes) are
 * created with a `cus_a2test_` / tracked-id footprint and removed at the end,
 * leaving demo products/sellers untouched.
 */
import crypto from "node:crypto"
import { Pool } from "pg"

const BASE = process.env.BASE_URL || "http://localhost:9000"
const DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5433/mercur"
const JWT_SECRET = process.env.JWT_SECRET || "supersecret"
const PUBLISHABLE_KEY =
  process.env.PUBLISHABLE_KEY ||
  "pk_4885479afff8b7a6f134a4771df9a551231a52048f23862c54d5ed5dd924bef3"

const pool = new Pool({ connectionString: DATABASE_URL })

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function b64url(value) {
  return Buffer.from(value).toString("base64url")
}

function mintToken(actorType, actorId) {
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  const payload = b64url(
    JSON.stringify({
      actor_type: actorType,
      actor_id: actorId,
      auth_identity_id: `authid_a2test_${actorId}`,
      app_metadata: {},
      iat: now,
      exp: now + 60 * 60,
    })
  )
  const signature = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64url")
  return `${header}.${payload}.${signature}`
}

async function q(text, params = []) {
  const result = await pool.query(text, params)
  return result.rows
}

async function api(method, path, { token, body, extraHeaders } = {}) {
  const headers = {
    "x-publishable-api-key": PUBLISHABLE_KEY,
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(extraHeaders || {}),
  }
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let data = null
  const text = await response.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  return { status: response.status, data }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

function assertEqual(actual, expected, label) {
  assert(
    actual === expected,
    `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}

function hasReservePrice(value) {
  if (Array.isArray(value)) return value.some(hasReservePrice)
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === "reserve_price" || key === "reservePrice") return true
      if (hasReservePrice(child)) return true
    }
  }
  return false
}

const state = {
  auctions: new Set(),
  customers: new Set(),
  tierPurchases: new Set(),
  disputes: new Set(),
  billingProfiles: new Set(),
  paymentIds: new Set(),
}

function trackAuction(auction) {
  if (auction?.id) state.auctions.add(auction.id)
}

async function getCounts() {
  const [row] = await q(`
    select
      (select count(*)::int from product where deleted_at is null) as products,
      (select count(*)::int from seller where deleted_at is null) as sellers,
      (select count(*)::int from customer where deleted_at is null) as customers,
      (select count(*)::int from auction where deleted_at is null) as auctions
  `)
  return row
}

// ---------------------------------------------------------------------------
// test bootstrap
// ---------------------------------------------------------------------------

const startedAt = Date.now()
const checks = { passed: 0, failed: 0, failures: [] }
const smoke = { passed: 0, failed: 0, failures: [] }

async function runTest(number, name, fn) {
  process.stdout.write(`\n[${number}] ${name}\n`)
  try {
    await fn()
    checks.passed += 1
    console.log(`  PASS ${number}. ${name}`)
  } catch (error) {
    checks.failed += 1
    checks.failures.push(`${number}. ${name}: ${error.message}`)
    console.log(`  FAIL ${number}. ${name}: ${error.message}`)
  }
}

async function runSmoke(name, fn) {
  try {
    await fn()
    smoke.passed += 1
    console.log(`  SMOKE PASS ${name}`)
  } catch (error) {
    smoke.failed += 1
    smoke.failures.push(`${name}: ${error.message}`)
    console.log(`  SMOKE FAIL ${name}: ${error.message}`)
  }
}

async function cleanup() {
  const auctionIds = [...state.auctions]
  const paymentIds = [...state.paymentIds]
  const tierIds = [...state.tierPurchases]

  if (auctionIds.length) {
    await q(
      `delete from customer_customer_auction_bid
        where bid_id in (select id from bid where auction_id = any($1::text[]))`,
      [auctionIds]
    )
    await q(
      `delete from customer_customer_auction_entry_fee_payment
        where entry_fee_payment_id in
          (select id from entry_fee_payment where auction_id = any($1::text[]))`,
      [auctionIds]
    )
  }
  if (tierIds.length) {
    await q(
      `delete from product_product_auction_tier_purchase
        where tier_purchase_id = any($1::text[])`,
      [tierIds]
    )
    await q(
      `delete from seller_seller_auction_tier_purchase
        where tier_purchase_id = any($1::text[])`,
      [tierIds]
    )
  }
  if (state.billingProfiles.size) {
    await q(`delete from seller_seller_auction_vendor_billing_profile where vendor_billing_profile_id = any($1::text[])`, [
      [...state.billingProfiles],
    ])
  }
  if (auctionIds.length) {
    await q(
      `delete from seller_seller_auction_auction where auction_id = any($1::text[])`,
      [auctionIds]
    )
    await q(
      `delete from product_product_auction_auction where auction_id = any($1::text[])`,
      [auctionIds]
    )
    await q(`delete from dispute where auction_id = any($1::text[])`, [
      auctionIds,
    ])
    await q(
      `delete from ledger_entry
        where actor_id like 'cus_a2test_%'
           or source_id in (select id from entry_fee_payment where auction_id = any($1::text[]))
           or source_id in (select id from bid where auction_id = any($1::text[]))`,
      [auctionIds]
    )
    await q(`delete from bid where auction_id = any($1::text[])`, [auctionIds])
    await q(`delete from entry_fee_payment where auction_id = any($1::text[])`, [
      auctionIds,
    ])
  } else if (paymentIds.length) {
    await q(`delete from ledger_entry where source_id = any($1::text[])`, [
      paymentIds,
    ])
  }
  if (tierIds.length) {
    await q(
      `delete from ledger_entry where source_id = any($1::text[])`,
      [tierIds]
    )
    await q(`delete from tier_purchase where id = any($1::text[])`, [tierIds])
  }
  if (auctionIds.length) {
    await q(`delete from auction where id = any($1::text[])`, [auctionIds])
  }
  if (state.billingProfiles.size) {
    await q(`delete from vendor_billing_profile where id = any($1::text[])`, [
      [...state.billingProfiles],
    ])
  }
  await q(`delete from ledger_entry where actor_id like 'cus_a2test_%'`)
  await q(`delete from customer where id like 'cus_a2test_%'`)
}

async function main() {
  const startCounts = await getCounts()
  console.log("Auction A2 verification")
  console.log(`base_url=${BASE}`)
  console.log(`start_counts=${JSON.stringify(startCounts)}`)

  assertEqual(startCounts.products, 10, "seed products")
  assertEqual(startCounts.sellers, 3, "seed sellers")
  assertEqual(startCounts.auctions, 0, "pre-existing auctions (expected clean DB)")

  // fixtures -----------------------------------------------------------------
  const sellers = await q(`
    select s.id as seller_id, s.email as seller_email,
           m.id as member_id, m.email as member_email
      from seller s
      join member m on m.seller_id = s.id and m.deleted_at is null
     where s.deleted_at is null
     order by s.created_at asc
  `)
  const sellerA = sellers[0]
  const sellerB = sellers[1]
  assert(sellerA?.seller_id && sellerB?.seller_id, "seed sellers present")

  const productLinks = await q(`
    select seller_id, product_id
      from seller_seller_product_product
     where deleted_at is null
     order by product_id asc
  `)
  const productsA = productLinks
    .filter((row) => row.seller_id === sellerA.seller_id)
    .map((row) => row.product_id)
  const productsB = productLinks
    .filter((row) => row.seller_id === sellerB.seller_id)
    .map((row) => row.product_id)
  assert(productsA.length >= 4, "seller A has >=4 products")
  assert(productsB.length >= 2, "seller B has >=2 products")

  const customerSpecs = [
    ["cus_a2test_c1", "a2test-c1@example.test"],
    ["cus_a2test_c2", "a2test-c2@example.test"],
    ["cus_a2test_c3", "a2test-c3@example.test"],
    ["cus_a2test_c4", sellerA.seller_email],
    ["cus_a2test_c5", "a2test-c5@example.test"],
    ["cus_a2test_c6", "a2test-c6@example.test"],
  ]
  for (const [id, email] of customerSpecs) {
    state.customers.add(id)
    await q(
      `insert into customer (id, email, first_name, last_name, has_account, metadata)
       values ($1, $2, 'A2', 'Tester', true, '{}'::jsonb)`,
      [id, email]
    )
  }

  const token = {
    admin: mintToken("user", "user_a2test_admin"),
    sellerA: mintToken("seller", sellerA.member_id),
    sellerB: mintToken("seller", sellerB.member_id),
    c1: mintToken("customer", "cus_a2test_c1"),
    c2: mintToken("customer", "cus_a2test_c2"),
    c3: mintToken("customer", "cus_a2test_c3"),
    c4: mintToken("customer", "cus_a2test_c4"),
    c5: mintToken("customer", "cus_a2test_c5"),
    c6: mintToken("customer", "cus_a2test_c6"),
  }
  const customerId = {
    c1: "cus_a2test_c1",
    c2: "cus_a2test_c2",
    c3: "cus_a2test_c3",
    c4: "cus_a2test_c4",
    c5: "cus_a2test_c5",
    c6: "cus_a2test_c6",
  }
  const tokensByCustomer = Object.fromEntries(
    Object.entries(customerId).map(([key, id]) => [id, token[key]])
  )

  async function createAuction({ token: sellerToken, productId, starting, reserve, buyNow, antiSniping = true }) {
    const response = await api("POST", "/vendor/auctions", {
      token: sellerToken,
      body: {
        product_id: productId,
        starting_price: starting,
        ...(reserve !== undefined ? { reserve_price: reserve } : {}),
        ...(buyNow !== undefined ? { buy_now_price: buyNow } : {}),
        increment_mode: "tiered",
        entry_fee: 50,
        duration_days: 2,
        anti_sniping_enabled: antiSniping,
        payment_arrangement: "cod",
        shipping_fee: 25,
      },
    })
    assertEqual(response.status, 201, "create auction status")
    const auction = response.data?.auction
    trackAuction(auction)
    return auction
  }

  async function requestFee(auctionId, customerToken) {
    const response = await api("POST", `/store/auctions/${auctionId}/entry-fee`, {
      token: customerToken,
      body: { transfer_reference: `TR-${auctionId}-${Date.now()}-${Math.random()}` },
    })
    if (response.data?.entry_fee_payment?.id) {
      state.paymentIds.add(response.data.entry_fee_payment.id)
    }
    return response
  }

  async function confirmFee(paymentId) {
    const response = await api(
      "POST",
      `/admin/entry-fee-payments/${paymentId}/confirm`,
      { token: token.admin, body: {} }
    )
    assertEqual(response.status, 200, "admin confirm entry fee status")
    return response.data.entry_fee_payment
  }

  async function ensureFee(auctionId, customerToken) {
    const requested = await requestFee(auctionId, customerToken)
    assert([200, 201].includes(requested.status), `entry fee request status ${requested.status}`)
    const payment = requested.data.entry_fee_payment
    if (payment.status === "pending_confirmation") {
      return await confirmFee(payment.id)
    }
    return payment
  }

  async function bid(auctionId, customerToken, amount, key) {
    return await api("POST", `/store/auctions/${auctionId}/bids`, {
      token: customerToken,
      body: { amount, idempotency_key: key },
    })
  }

  async function storeDetail(auctionId, customerToken) {
    return await api("GET", `/store/auctions/${auctionId}`, {
      token: customerToken,
    })
  }

  async function auctionRow(auctionId) {
    const [row] = await q(`select * from auction where id = $1`, [auctionId])
    return row
  }

  async function feeRows(auctionId) {
    return await q(
      `select * from entry_fee_payment where auction_id = $1 order by created_at asc`,
      [auctionId]
    )
  }

  async function ledgerRows(sourceId) {
    return await q(
      `select * from ledger_entry where source_id = $1 order by created_at asc, id asc`,
      [sourceId]
    )
  }

  try {
    // =====================================================================
    // 1. Bid race
    // =====================================================================
    let auctionA1
    let paymentC3
    await runTest(1, "Bid race: two concurrent bids at the same amount", async () => {
      auctionA1 = await createAuction({
        token: token.sellerA,
        productId: productsA[0],
        starting: 1000,
      })
      assertEqual(auctionA1.status, "live", "auction live")

      await ensureFee(auctionA1.id, token.c1)
      await ensureFee(auctionA1.id, token.c2)

      const keyA = `race-a-${Date.now()}`
      const keyB = `race-b-${Date.now()}`
      const [first, second] = await Promise.all([
        bid(auctionA1.id, token.c1, 1000, keyA),
        bid(auctionA1.id, token.c2, 1000, keyB),
      ])
      const statuses = [first.status, second.status].sort()
      assertEqual(statuses[0], 201, "one bid succeeds")
      assertEqual(statuses[1], 400, "one bid rejected")
      const rejected = first.status === 400 ? first : second
      assertEqual(rejected.data?.code, "bid_too_low", "race rejection code")

      const winner = first.status === 201 ? first : second
      const winnerKey = winner === first ? keyA : keyB
      const replay = await bid(
        auctionA1.id,
        tokensByCustomer[winner.data.bid.customer_id],
        1000,
        winnerKey
      )
      assertEqual(replay.status, 201, "idempotent bid replay status")
      assertEqual(replay.data.bid.id, winner.data.bid.id, "idempotent replay returns original bid")
      assertEqual(replay.data.idempotent, true, "idempotent replay flagged")

      const detail = await storeDetail(auctionA1.id, token.c1)
      assertEqual(detail.status, 200, "detail status")
      assertEqual(detail.data.auction.current_price, 1000, "current_price after race")
      assertEqual(detail.data.auction.bid_count, 1, "bid_count after race")
    })

    // =====================================================================
    // 2. Entry-fee gate + idempotent duplicate request
    // =====================================================================
    await runTest(2, "Entry-fee gate and idempotent duplicate request", async () => {
      const gated = await bid(auctionA1.id, token.c3, 1050, `gate-${Date.now()}`)
      assertEqual(gated.status, 402, "bid without confirmed fee status")
      assertEqual(gated.data?.code, "entry_fee_required", "gate error code")

      const first = await requestFee(auctionA1.id, token.c3)
      assertEqual(first.status, 201, "first entry fee request status")
      assertEqual(first.data.created, true, "first request created")
      paymentC3 = first.data.entry_fee_payment
      assertEqual(paymentC3.status, "pending_confirmation", "payment pending")
      assertEqual(paymentC3.amount, 50, "entry fee amount")
      assertEqual(paymentC3.vat_amount, 6, "entry fee VAT (round(50*14/114))")

      const duplicate = await requestFee(auctionA1.id, token.c3)
      assertEqual(duplicate.status, 200, "duplicate entry fee request status")
      assertEqual(duplicate.data.created, false, "duplicate request not created")
      assertEqual(
        duplicate.data.entry_fee_payment.id,
        paymentC3.id,
        "duplicate returns same payment id"
      )
      const rows = await feeRows(auctionA1.id)
      assertEqual(
        rows.filter((row) => row.customer_id === customerId.c3).length,
        1,
        "single entry fee row per customer/auction"
      )

      await confirmFee(paymentC3.id)
      const allowed = await bid(auctionA1.id, token.c3, 1050, `gate-ok-${Date.now()}`)
      assertEqual(allowed.status, 201, "bid after confirmation status")
      assertEqual(allowed.data.current_price, 1050, "current_price after confirmed bid")

      const authedDetail = await storeDetail(auctionA1.id, token.c3)
      assertEqual(
        authedDetail.data.auction.my_entry_fee_status,
        "confirmed",
        "authenticated detail exposes own entry-fee status"
      )
    })

    // =====================================================================
    // 3. Own-listing bid rejected
    // =====================================================================
    await runTest(3, "Own-listing bid rejected", async () => {
      const response = await bid(auctionA1.id, token.c4, 1100, `own-${Date.now()}`)
      assertEqual(response.status, 403, "own listing bid status")
      assertEqual(response.data?.code, "own_listing", "own listing error code")
      const detail = await storeDetail(auctionA1.id, token.c1)
      assertEqual(detail.data.auction.bid_count, 2, "own-listing bid not stored")
    })

    // =====================================================================
    // 4. Anti-sniping + 30-minute cap
    // =====================================================================
    let auctionA2
    await runTest(4, "Anti-sniping extension and 30-minute cap", async () => {
      auctionA2 = await createAuction({
        token: token.sellerA,
        productId: productsA[1],
        starting: 500,
        antiSniping: true,
      })
      await ensureFee(auctionA2.id, token.c1)
      await ensureFee(auctionA2.id, token.c2)

      const [before] = await q(
        `update auction
            set ends_at = now() + interval '2 minutes',
                original_ends_at = now() + interval '2 days',
                extension_seconds_used = 0
          where id = $1
          returning ends_at, original_ends_at`,
        [auctionA2.id]
      )
      const firstBid = await bid(auctionA2.id, token.c1, 500, `snip-1-${Date.now()}`)
      assertEqual(firstBid.status, 201, "anti-snipe bid status")
      assertEqual(firstBid.data.extended, true, "anti-snipe extension flagged")
      const expectedExtend = new Date(before.ends_at).getTime() + 5 * 60 * 1000
      const newEnds = new Date(firstBid.data.ends_at).getTime()
      assert(
        Math.abs(newEnds - expectedExtend) <= 3000,
        `ends_at extended by 5 minutes (expected ~${new Date(expectedExtend).toISOString()}, got ${new Date(newEnds).toISOString()})`
      )
      const rowAfterFirst = await auctionRow(auctionA2.id)
      assertEqual(rowAfterFirst.extension_seconds_used, 300, "extension_seconds_used = 300")

      const [capWindow] = await q(
        `update auction
            set ends_at = now() + interval '1 minute',
                original_ends_at = now() - interval '29 minutes',
                extension_seconds_used = 1800
          where id = $1
          returning ends_at, original_ends_at`,
        [auctionA2.id]
      )
      const cappedBid = await bid(auctionA2.id, token.c2, 550, `snip-2-${Date.now()}`)
      assertEqual(cappedBid.status, 201, "capped bid status")
      assertEqual(cappedBid.data.extended, false, "no extension once budget exhausted")
      const capMs = new Date(capWindow.original_ends_at).getTime() + 30 * 60 * 1000
      const endsAfterCap = await auctionRow(auctionA2.id)
      assert(
        new Date(endsAfterCap.ends_at).getTime() <= capMs + 1000,
        "ends_at never exceeds original_ends_at + 30 minutes"
      )
      assertEqual(
        Math.abs(new Date(endsAfterCap.ends_at).getTime() - new Date(capWindow.ends_at).getTime()) <= 2000,
        true,
        "ends_at unchanged when capped"
      )
    })

    // =====================================================================
    // 5. Buy Now before/after first bid
    // =====================================================================
    let auctionA3
    let auctionA4
    let paymentC5A3
    await runTest(5, "Buy Now works with zero bids and is unavailable after a bid", async () => {
      auctionA3 = await createAuction({
        token: token.sellerA,
        productId: productsA[2],
        starting: 2000,
        buyNow: 3000,
      })
      paymentC5A3 = await ensureFee(auctionA3.id, token.c5)

      const buyNow = await api("POST", `/store/auctions/${auctionA3.id}/buy-now`, {
        token: token.c5,
        body: {},
      })
      assertEqual(buyNow.status, 201, "buy-now status")
      assertEqual(buyNow.data.status, "winner_pending", "buy-now auction status")
      assertEqual(buyNow.data.current_price, 3000, "buy-now price")
      assertEqual(buyNow.data.bid.amount, 3000, "buy-now bid amount")

      const lateBid = await bid(auctionA3.id, token.c1, 3000, `late-${Date.now()}`)
      assertEqual(lateBid.status, 400, "bid after buy-now status")
      assertEqual(lateBid.data?.code, "auction_not_live", "bid after buy-now code")

      auctionA4 = await createAuction({
        token: token.sellerA,
        productId: productsA[3],
        starting: 2000,
        buyNow: 3000,
      })
      await ensureFee(auctionA4.id, token.c1)
      await ensureFee(auctionA4.id, token.c5)
      const firstBid = await bid(auctionA4.id, token.c1, 2000, `a4-${Date.now()}`)
      assertEqual(firstBid.status, 201, "first bid on buy-now auction")
      const afterBid = await api(
        "POST",
        `/store/auctions/${auctionA4.id}/buy-now`,
        { token: token.c5, body: {} }
      )
      assertEqual(afterBid.status, 409, "buy-now after first bid status")
      assertEqual(afterBid.data?.code, "buy_now_unavailable", "buy-now after bid code")
      const detail = await storeDetail(auctionA4.id, token.c1)
      assertEqual(detail.data.auction.buy_now_price, null, "buy_now_price hidden after bid")
    })

    // =====================================================================
    // 6. Cancel cascade
    // =====================================================================
    await runTest(6, "Cancel cascade refunds entry fees and writes ledger rows", async () => {
      const before = await feeRows(auctionA4.id)
      assertEqual(before.length, 2, "two entry fees before cancel")
      assertEqual(before.every((row) => row.status === "confirmed"), true, "fees confirmed")

      const cancel = await api(
        "POST",
        `/vendor/auctions/${auctionA4.id}/cancel`,
        { token: token.sellerA, body: {} }
      )
      assertEqual(cancel.status, 200, "vendor cancel status")
      assertEqual(cancel.data.refunded_count, 2, "refunded count")
      assertEqual(cancel.data.refunded_total, 100, "refunded total")
      assertEqual(cancel.data.auction.status, "cancelled", "auction cancelled")

      const after = await feeRows(auctionA4.id)
      assertEqual(after.every((row) => row.status === "refunded"), true, "fees refunded")
      for (const fee of after) {
        const ledger = await ledgerRows(fee.id)
        // A confirmed fee already has a pending row and a confirmed row, so
        // the cascade adds a third (refund) row rather than mutating either.
        assertEqual(ledger.length, 3, `ledger rows for refunded fee ${fee.id}`)
        assertEqual(
          ledger.filter((row) => row.type === "entry_fee").length,
          2,
          `entry_fee ledger rows retained for ${fee.id}`
        )
        assertEqual(
          ledger.filter((row) => row.type === "refund" && row.status === "refunded").length,
          1,
          "refund ledger row"
        )
      }

      const adminCancel = await api(
        "POST",
        `/admin/auctions/${auctionA2.id}/cancel`,
        { token: token.admin, body: {} }
      )
      assertEqual(adminCancel.status, 200, "admin cancel status")
      assertEqual(adminCancel.data.refunded_count, 2, "admin cancel refunded count")
      assertEqual(adminCancel.data.auction.status, "cancelled", "admin cancelled auction")
    })

    // =====================================================================
    // 7. Reserve price never in store responses
    // =====================================================================
    let auctionA5
    await runTest(7, "Reserve price never appears in store responses", async () => {
      auctionA5 = await createAuction({
        token: token.sellerB,
        productId: productsB[0],
        starting: 5000,
        reserve: 8000,
        buyNow: 9000,
      })
      assertEqual(auctionA5.reserve_price, 8000, "vendor create returns own reserve")

      const list = await api("GET", "/store/auctions?limit=100")
      assertEqual(list.status, 200, "store list status")
      const listItem = list.data.auctions.find((item) => item.id === auctionA5.id)
      assert(listItem, "reserve auction present in store list")
      assertEqual(hasReservePrice(list.data), false, "store list has no reserve_price")

      const detail = await storeDetail(auctionA5.id)
      assertEqual(detail.status, 200, "store detail status")
      assertEqual(hasReservePrice(detail.data), false, "store detail has no reserve_price")

      const vendorDetail = await api("GET", `/vendor/auctions/${auctionA5.id}`, {
        token: token.sellerB,
      })
      assertEqual(vendorDetail.status, 200, "vendor detail status")
      assertEqual(vendorDetail.data.auction.reserve_price, 8000, "vendor detail keeps reserve")
    })

    // =====================================================================
    // 8. Vendor scoping -> 404
    // =====================================================================
    await runTest(8, "Vendor scoping returns 404 for foreign auctions", async () => {
      const crossGet = await api("GET", `/vendor/auctions/${auctionA5.id}`, {
        token: token.sellerA,
      })
      assertEqual(crossGet.status, 404, "seller A reading seller B auction")
      assertEqual(crossGet.data?.code, "auction_not_found", "scoped 404 code")

      const reverseGet = await api("GET", `/vendor/auctions/${auctionA1.id}`, {
        token: token.sellerB,
      })
      assertEqual(reverseGet.status, 404, "seller B reading seller A auction")

      const crossCancel = await api(
        "POST",
        `/vendor/auctions/${auctionA1.id}/cancel`,
        { token: token.sellerB, body: {} }
      )
      assertEqual(crossCancel.status, 404, "seller B cancelling seller A auction")

      const listB = await api("GET", "/vendor/auctions?limit=100", { token: token.sellerB })
      const idsB = listB.data.auctions.map((item) => item.id)
      assert(idsB.includes(auctionA5.id), "seller B list includes own auction")
      assert(!idsB.includes(auctionA1.id), "seller B list excludes seller A auction")
      assert(!idsB.includes(auctionA3.id), "seller B list excludes seller A auction A3")
    })

    // =====================================================================
    // 9. Ledger append-only + confirm/reject new rows
    // =====================================================================
    let auctionA6
    await runTest(9, "Ledger is append-only; confirm/reject add rows", async () => {
      auctionA6 = await createAuction({
        token: token.sellerB,
        productId: productsB[1],
        starting: 700,
      })

      const rejectRequest = await requestFee(auctionA6.id, token.c1)
      const rejectPayment = rejectRequest.data.entry_fee_payment
      const pendingRows = await ledgerRows(rejectPayment.id)
      assertEqual(pendingRows.length, 1, "pending ledger row written on request")
      assertEqual(pendingRows[0].type, "entry_fee", "pending ledger type")
      assertEqual(pendingRows[0].status, "pending", "pending ledger status")
      const originalRow = { ...pendingRows[0] }

      const rejected = await api(
        "POST",
        `/admin/entry-fee-payments/${rejectPayment.id}/reject`,
        { token: token.admin, body: { reason: "transfer not found" } }
      )
      assertEqual(rejected.status, 200, "reject status")
      assertEqual(rejected.data.entry_fee_payment.status, "refunded", "rejected fee refunded")
      const rejectRows = await ledgerRows(rejectPayment.id)
      assertEqual(rejectRows.length, 2, "reject writes a new ledger row")
      const refundRow = rejectRows.find((row) => row.id !== originalRow.id)
      assertEqual(refundRow.type, "refund", "reject ledger type")
      assertEqual(refundRow.status, "refunded", "reject ledger status")
      const untouched = rejectRows.find((row) => row.id === originalRow.id)
      assertEqual(untouched.status, originalRow.status, "original ledger row unchanged")
      assertEqual(Number(untouched.amount), Number(originalRow.amount), "original ledger amount unchanged")

      const confirmRequest = await requestFee(auctionA6.id, token.c2)
      const confirmPayment = confirmRequest.data.entry_fee_payment
      await confirmFee(confirmPayment.id)
      const confirmRows = await ledgerRows(confirmPayment.id)
      assertEqual(confirmRows.length, 2, "confirm writes a new ledger row")
      assertEqual(
        confirmRows.some((row) => row.status === "pending"),
        true,
        "pending row retained"
      )
      assertEqual(
        confirmRows.some((row) => row.status === "confirmed" && row.type === "entry_fee"),
        true,
        "confirmed ledger row present"
      )

      for (const method of ["PUT", "PATCH", "DELETE"]) {
        const response = await api(method, "/admin/ledger", {
          token: token.admin,
          body: method === "DELETE" ? undefined : {},
        })
        assertEqual(response.status, 404, `${method} /admin/ledger is absent`)
      }
      const list = await api("GET", "/admin/ledger?limit=5", { token: token.admin })
      assertEqual(list.status, 200, "ledger list is readable")
      assertEqual(Array.isArray(list.data.ledger_entries), true, "ledger list payload")
    })

    // =====================================================================
    // Extra API-surface smoke tests (not part of the required ten)
    // =====================================================================
    console.log("\n[extra] API surface smoke checks")

    await runSmoke("admin settings GET/PUT + validation", async () => {
      const get = await api("GET", "/admin/auction-settings", { token: token.admin })
      assertEqual(get.status, 200, "settings GET")
      assertEqual(get.data.settings["entry_fee.default"], 50, "default entry fee")

      const put = await api("PUT", "/admin/auction-settings", {
        token: token.admin,
        body: { settings: { "entry_fee.default": 60 } },
      })
      assertEqual(put.status, 200, "settings PUT")
      assertEqual(put.data.settings["entry_fee.default"], 60, "settings updated")

      const invalid = await api("PUT", "/admin/auction-settings", {
        token: token.admin,
        body: { "entry_fee.min": 120, "entry_fee.default": 60 },
      })
      assertEqual(invalid.status, 400, "invalid settings rejected")
      assertEqual(invalid.data?.code, "entry_fee_out_of_bounds", "settings validation code")

      const restore = await api("PUT", "/admin/auction-settings", {
        token: token.admin,
        body: { "entry_fee.default": 50 },
      })
      assertEqual(restore.status, 200, "settings restored")
    })

    await runSmoke("entry-fee admin queue filters pending", async () => {
      const queue = await api(
        "GET",
        "/admin/entry-fee-payments?status=pending_confirmation",
        { token: token.admin }
      )
      assertEqual(queue.status, 200, "entry fee queue status")
      assertEqual(Array.isArray(queue.data.entry_fee_payments), true, "entry fee queue payload")
    })

    await runSmoke("my bids and my entry fees", async () => {
      const myBids = await api("GET", "/store/customers/me/bids?limit=100", {
        token: token.c3,
      })
      assertEqual(myBids.status, 200, "my bids status")
      const myAuctionBid = myBids.data.bids.find((item) => item.auction_id === auctionA1.id)
      assert(myAuctionBid, "my bids includes A1 bid")
      assertEqual(myAuctionBid.state, "winning", "my bid state is winning")
      assertEqual(myAuctionBid.amount, 1050, "my bid amount")

      const myFees = await api("GET", "/store/customers/me/entry-fees?limit=100", {
        token: token.c3,
      })
      assertEqual(myFees.status, 200, "my entry fees status")
      const myFee = myFees.data.entry_fee_payments.find(
        (item) => item.auction_id === auctionA1.id
      )
      assert(myFee, "my entry fees includes A1 payment")
      assertEqual(myFee.status, "confirmed", "my entry fee confirmed")
      assertEqual(myFee.vat_amount, 6, "my entry fee VAT")

      const anonymous = await api("GET", "/store/customers/me/bids")
      assertEqual(anonymous.status, 401, "anonymous my-bids rejected")
      // Medusa's core customer middleware owns /store/customers/me* auth and
      // returns the repo-standard { message: "Unauthorized" } shape.

      const anonymousBid = await api(
        "POST",
        `/store/auctions/${auctionA1.id}/bids`,
        { body: { amount: 999999, idempotency_key: `anon-${Date.now()}` } }
      )
      assertEqual(anonymousBid.status, 401, "anonymous auction bid rejected")
      assertEqual(
        anonymousBid.data?.code,
        "unauthorized",
        "anonymous auction bid rejection code"
      )
    })

    await runSmoke("admin ledger filters", async () => {
      const refunds = await api(
        "GET",
        "/admin/ledger?type=refund&status=refunded&limit=100",
        { token: token.admin }
      )
      assertEqual(refunds.status, 200, "ledger filter status")
      assert(
        refunds.data.ledger_entries.length > 0,
        "ledger filter returns refund rows"
      )
      assertEqual(
        refunds.data.ledger_entries.every(
          (row) => row.type === "refund" && row.status === "refunded"
        ),
        true,
        "ledger filter matches type and status"
      )
    })

    await runSmoke("tier purchase request, admin confirmation, vendor list", async () => {
      const request = await api("POST", "/vendor/tier-purchases", {
        token: token.sellerA,
        body: {
          auction_id: auctionA1.id,
          tier: 2,
          duration_kind: "24h",
          transfer_reference: "TR-TIER-A2-1",
        },
      })
      assertEqual(request.status, 201, "tier request status")
      const purchase = request.data.tier_purchase
      state.tierPurchases.add(purchase.id)
      assertEqual(purchase.status, "requested", "tier request status value")
      assertEqual(purchase.price, 100, "tier price from settings")
      assertEqual(request.data.slot_cap, 10, "tier slot cap")
      assertEqual(typeof request.data.queue_length, "number", "tier queue length")

      const queue = await api("GET", "/admin/tier-purchases?status=requested", {
        token: token.admin,
      })
      assertEqual(queue.status, 200, "tier admin queue")
      assert(queue.data.tier_purchases.some((item) => item.id === purchase.id), "tier request queued")

      const confirm = await api(
        "POST",
        `/admin/tier-purchases/${purchase.id}/confirm-payment`,
        { token: token.admin, body: {} }
      )
      assertEqual(confirm.status, 200, "tier payment confirm")
      assertEqual(confirm.data.tier_purchase.status, "paid_confirmed", "tier paid_confirmed")
      assertEqual(confirm.data.ledger_entry.status, "confirmed", "tier ledger confirmed")

      const vendorList = await api("GET", "/vendor/tier-purchases?limit=100", {
        token: token.sellerA,
      })
      assertEqual(vendorList.status, 200, "vendor tier list")
      assert(vendorList.data.tier_purchases.some((item) => item.id === purchase.id), "vendor sees own tier purchase")
    })

    await runSmoke("owner assign + revoke free tier", async () => {
      const assign = await api("POST", "/admin/tier-purchases/assign", {
        token: token.admin,
        body: { auction_id: auctionA5.id, tier: 3, duration_kind: "per_auction" },
      })
      assertEqual(assign.status, 201, "tier assign status")
      const purchase = assign.data.tier_purchase
      state.tierPurchases.add(purchase.id)
      assertEqual(purchase.price, 0, "assigned tier price 0")
      assertEqual(purchase.status, "paid_confirmed", "assigned tier paid_confirmed")
      assertEqual(purchase.assigned_by, "owner", "assigned_by owner")
      assertEqual(assign.data.ledger_entry.status, "waived", "assigned tier ledger waived")

      const revoke = await api(
        "POST",
        `/admin/tier-purchases/${purchase.id}/revoke`,
        { token: token.admin, body: {} }
      )
      assertEqual(revoke.status, 200, "tier revoke status")
      assertEqual(revoke.data.tier_purchase.status, "revoked", "tier revoked")
      assertEqual(
        revoke.data.ledger_entry.note,
        "tier_revoked",
        "revoke writes a new ledger row"
      )
      const [originalConfirmed] = await q(
        `select * from ledger_entry
          where source_id = $1 and status = 'waived'
          order by created_at asc limit 1`,
        [purchase.id]
      )
      assert(originalConfirmed, "assign ledger row remains after revoke")
    })

    await runSmoke("winner contact visibility", async () => {
      const winnerView = await api(
        "GET",
        `/store/auctions/${auctionA3.id}/winner-contact`,
        { token: token.c5 }
      )
      assertEqual(winnerView.status, 200, "winner contact status")
      assertEqual(winnerView.data.contact.email, sellerA.seller_email, "winner sees seller contact")

      const outsider = await api(
        "GET",
        `/store/auctions/${auctionA3.id}/winner-contact`,
        { token: token.c6 }
      )
      assertEqual(outsider.status, 404, "non-winner gets 404")

      const sellerView = await api(
        "GET",
        `/store/auctions/${auctionA3.id}/winner-contact`,
        { token: token.sellerA }
      )
      assertEqual(sellerView.status, 200, "seller contact status")
      assertEqual(sellerView.data.contact.email, "a2test-c5@example.test", "seller sees winner contact")

      const foreignSeller = await api(
        "GET",
        `/store/auctions/${auctionA3.id}/winner-contact`,
        { token: token.sellerB }
      )
      assertEqual(foreignSeller.status, 404, "foreign seller gets 404")
    })

    await runSmoke("dispute open (winner + vendor), admin decision, confirm receipt", async () => {
      const opened = await api(
        "POST",
        `/store/auctions/${auctionA3.id}/disputes`,
        {
          token: token.c5,
          body: {
            reason: "item not as described",
            evidence_text: "photo evidence attached",
            file_refs: ["uploads/evidence-1.jpg"],
          },
        }
      )
      assertEqual(opened.status, 201, "winner dispute open status")
      const dispute = opened.data.dispute
      state.disputes.add(dispute.id)
      assertEqual(dispute.status, "open", "dispute open status")

      const duplicate = await api(
        "POST",
        `/store/auctions/${auctionA3.id}/disputes`,
        { token: token.c5, body: { reason: "duplicate" } }
      )
      assertEqual(duplicate.status, 409, "duplicate open dispute rejected")
      assertEqual(duplicate.data?.code, "dispute_already_open", "duplicate dispute code")

      const outsider = await api(
        "POST",
        `/store/auctions/${auctionA3.id}/disputes`,
        { token: token.c6, body: { reason: "not involved" } }
      )
      assertEqual(outsider.status, 403, "non-party dispute rejected")

      const queue = await api("GET", "/admin/disputes?status=open", { token: token.admin })
      assertEqual(queue.status, 200, "dispute admin queue")
      assert(queue.data.disputes.some((item) => item.id === dispute.id), "dispute in admin queue")

      const decided = await api(
        "POST",
        `/admin/disputes/${dispute.id}/decide`,
        { token: token.admin, body: { decision: "upheld", note: "refund approved" } }
      )
      assertEqual(decided.status, 200, "dispute decision status")
      assertEqual(decided.data.dispute.status, "upheld", "dispute upheld")
      assertEqual(decided.data.refund_amount, 50, "upheld refund amount")
      assert(decided.data.dispute.refund_due_at, "refund_due_at set")
      assertEqual(decided.data.refunded_entry_fee_payment.status, "refunded", "winner entry fee refunded")
      assertEqual(decided.data.ledger_entry.type, "refund", "dispute refund ledger row")

      const again = await api(
        "POST",
        `/admin/disputes/${dispute.id}/decide`,
        { token: token.admin, body: { decision: "rejected" } }
      )
      assertEqual(again.status, 409, "decided dispute cannot be re-decided")

      const vendorDispute = await api(
        "POST",
        `/store/auctions/${auctionA5.id}/disputes`,
        { token: token.sellerB, body: { reason: "buyer unresponsive" } }
      )
      assertEqual(vendorDispute.status, 201, "vendor dispute open status")
      state.disputes.add(vendorDispute.data.dispute.id)
      const rejected = await api(
        "POST",
        `/admin/disputes/${vendorDispute.data.dispute.id}/decide`,
        { token: token.admin, body: { decision: "rejected", note: "no evidence" } }
      )
      assertEqual(rejected.status, 200, "vendor dispute rejected status")
      assertEqual(rejected.data.dispute.status, "rejected", "vendor dispute rejected")

      const receipt = await api(
        "POST",
        `/vendor/auctions/${auctionA3.id}/confirm-receipt`,
        { token: token.sellerA, body: {} }
      )
      assertEqual(receipt.status, 200, "confirm receipt status")
      assertEqual(receipt.data.auction.status, "winner_confirmed", "winner confirmed status")

      const vendorDetail = await api("GET", `/vendor/auctions/${auctionA3.id}`, {
        token: token.sellerA,
      })
      assertEqual(vendorDetail.status, 200, "vendor detail status")
      assertEqual(
        vendorDetail.data.auction.winner_contact?.email,
        "a2test-c5@example.test",
        "vendor detail reveals winner contact when ended"
      )
    })

    await runSmoke("vendor billing toggle", async () => {
      const billing = await api(
        "PUT",
        `/admin/vendors/${sellerA.seller_id}/billing`,
        { token: token.admin, body: { base_listing_free: true } }
      )
      assertEqual(billing.status, 200, "billing PUT status")
      state.billingProfiles.add(billing.data.billing_profile.id)
      assertEqual(billing.data.billing_profile.base_listing_free, true, "billing flag set")

      const [row] = await q(
        `select * from vendor_billing_profile where seller_id = $1 and deleted_at is null`,
        [sellerA.seller_id]
      )
      assertEqual(row.base_listing_free, true, "billing persisted")
    })
  } finally {
    const beforeCleanup = await getCounts()
    await cleanup()
    const endCounts = await getCounts()
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)

    // Test 10: demo data counts untouched after cleanup
    const countsOk =
      endCounts.products === startCounts.products &&
      endCounts.sellers === startCounts.sellers &&
      endCounts.customers === startCounts.customers &&
      endCounts.auctions === startCounts.auctions
    if (countsOk) {
      checks.passed += 1
    } else {
      checks.failed += 1
      checks.failures.push("10. demo data counts changed")
    }
    console.log(
      `\n[10] Build passed separately; demo data counts untouched=${countsOk}`
    )
    console.log(`  start=${JSON.stringify(startCounts)} end=${JSON.stringify(endCounts)}`)

    console.log("\n----------------------------------------")
    console.log(
      `required tests: ${checks.passed} passed, ${checks.failed} failed (10 scenarios)`
    )
    if (checks.failures.length) {
      for (const failure of checks.failures) console.log(`  - ${failure}`)
    }
    console.log(`extra smoke checks: ${smoke.passed} passed, ${smoke.failed} failed`)
    if (smoke.failures.length) {
      for (const failure of smoke.failures) console.log(`  - ${failure}`)
    }
    console.log(`counts_before_cleanup=${JSON.stringify(beforeCleanup)}`)
    console.log(`counts_after_cleanup=${JSON.stringify(endCounts)}`)
    console.log(`elapsed=${elapsed}s`)
  }

  await pool.end()
  const ok = checks.failed === 0
  console.log(`\nRESULT: ${ok ? "PASS" : "FAIL"}`)
  process.exit(ok ? 0 : 1)
}

main().catch(async (error) => {
  console.error("fatal:", error)
  try {
    await cleanup()
  } catch (cleanupError) {
    console.error("cleanup failed:", cleanupError)
  }
  await pool.end()
  process.exit(1)
})