/**
 * Auction Stage A3 verification harness.
 *
 * Exercises the A3 jobs, notifications, tier queueing and API-gap surface
 * against a running local Medusa stack (built backend + local Postgres).
 *
 * Usage (from backend/):
 *   node scripts/auction-a3-verify.mjs
 *
 * Env:
 *   BASE_URL          default http://localhost:9000
 *   DATABASE_URL      default postgresql://postgres:postgres@localhost:5433/mercur
 *   JWT_SECRET        default supersecret
 *   PUBLISHABLE_KEY   default demo publishable key
 *
 * Test fixtures (customers, auctions, fees, tier purchases, disputes,
 * notifications, ledger rows) are created with a `cus_a3test_` / tracked-id
 * footprint and removed at the end, leaving demo products/sellers/settings
 * untouched. The tier-1 slot cap is temporarily lowered and always restored.
 */
import crypto from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { spawn } from "node:child_process"
import { Pool } from "pg"

const BASE = process.env.BASE_URL || "http://localhost:9000"
const DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5433/mercur"
const JWT_SECRET = process.env.JWT_SECRET || "supersecret"
const PUBLISHABLE_KEY =
  process.env.PUBLISHABLE_KEY ||
  "pk_4885479afff8b7a6f134a4771df9a551231a52048f23862c54d5ed5dd924bef3"
const BACKEND_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
)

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
      auth_identity_id: `authid_a3test_${actorId}`,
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

async function api(method, pathname, { token, body, extraHeaders } = {}) {
  const headers = {
    "x-publishable-api-key": PUBLISHABLE_KEY,
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(extraHeaders || {}),
  }
  const response = await fetch(`${BASE}${pathname}`, {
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

function assertIncludes(array, item, label) {
  assert(
    Array.isArray(array) && array.includes(item),
    `${label}: expected array to include ${JSON.stringify(item)}, got ${JSON.stringify(array)}`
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(fn, { timeoutMs = 10000, intervalMs = 200, label = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const value = await fn()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await sleep(intervalMs)
  }
  throw new Error(
    `${label} timed out after ${timeoutMs}ms${lastError ? `: ${lastError.message}` : ""}`
  )
}

const state = {
  auctions: new Set(),
  customers: new Set(),
  tierPurchases: new Set(),
  disputes: new Set(),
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
      (select count(*)::int from auction where deleted_at is null) as auctions,
      (select count(*)::int from notification where deleted_at is null) as notifications,
      (select count(*)::int from ledger_entry where deleted_at is null) as ledger_entries,
      (select count(*)::int from tier_purchase where deleted_at is null) as tier_purchases,
      (select count(*)::int from dispute where deleted_at is null) as disputes,
      (select count(*)::int from bid where deleted_at is null) as bids,
      (select count(*)::int from entry_fee_payment where deleted_at is null) as entry_fee_payments,
      (select count(*)::int from platform_setting where deleted_at is null) as platform_settings
  `)
  return row
}

async function runJobs() {
  return await new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      DATABASE_URL,
      JWT_SECRET,
      COOKIE_SECRET: process.env.COOKIE_SECRET || "supersecret",
      NODE_ENV: "development",
      PORT: process.env.PORT || "9000",
    }
    delete env.RESEND_API_KEY
    delete env.RESEND_FROM_EMAIL

    const child = spawn(
      "npx medusa exec ./src/scripts/auction-a3-run-jobs.ts",
      {
        cwd: BACKEND_DIR,
        env,
        shell: true,
      }
    )
    let output = ""
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error("job runner timed out after 120s"))
    }, 120000)
    child.stdout.on("data", (chunk) => {
      output += chunk.toString()
    })
    child.stderr.on("data", (chunk) => {
      output += chunk.toString()
    })
    child.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      jobTracker.outputs.push(output)
      if (output.includes("auction email notifications disabled")) {
        jobTracker.sawEmailNoop = true
      }
      const match = output.match(/A3_JOB_RESULT (\{.*\})/)
      if (!match) {
        reject(
          new Error(
            `job runner did not print A3_JOB_RESULT (exit ${code}): ${output.slice(-1200)}`
          )
        )
        return
      }
      try {
        resolve(JSON.parse(match[1]))
      } catch (error) {
        reject(new Error(`invalid A3_JOB_RESULT JSON: ${error.message}`))
      }
    })
  })
}

const jobTracker = {
  outputs: [],
  sawEmailNoop: false,
}

// ---------------------------------------------------------------------------
// notification helpers
// ---------------------------------------------------------------------------

async function notificationRows(scopeId, type, userId) {
  return await q(
    `select * from notification
      where resource_id = $1 and trigger_type = $2 and receiver_id = $3
        and deleted_at is null
      order by created_at asc, id asc`,
    [scopeId, type, userId]
  )
}

async function waitSingleNotification(scopeId, type, userId, { channel } = {}) {
  await waitFor(
    async () => {
      const rows = await notificationRows(scopeId, type, userId)
      return rows.length > 0 ? rows : null
    },
    { label: `notification ${type} scope=${scopeId} user=${userId}` }
  )
  // Allow any racing duplicate attempt (event vs job / second instance) to settle.
  await sleep(250)
  const rows = await notificationRows(scopeId, type, userId)
  assertEqual(rows.length, 1, `exactly one ${type} notification for ${userId}`)
  const row = rows[0]
  if (channel) {
    assertEqual(row.channel, channel, `${type} notification channel`)
  }
  assertEqual(row.status, "success", `${type} notification status`)
  assertEqual(row.to, userId, `${type} notification to`)
  assertEqual(
    row.idempotency_key,
    `${type}:${scopeId}:${userId}`,
    `${type} notification idempotency key`
  )
  return row
}

// ---------------------------------------------------------------------------
// cleanup
// ---------------------------------------------------------------------------

async function cleanup() {
  const auctionIds = [...state.auctions]
  const paymentIds = [...state.paymentIds]
  const tierIds = [...state.tierPurchases]
  const scopeIds = [...auctionIds, ...tierIds]
  const customerIds = [...state.customers]

  // Always restore the temporary tier-1 slot cap.
  await q(
    `update platform_setting
        set value = '5'::jsonb, updated_at = now()
      where key = 'tier.slot_cap.1' and deleted_at is null`
  )

  if (scopeIds.length) {
    await q(
      `delete from notification
        where resource_id = any($1::text[])
           or exists (
             select 1 from unnest($1::text[]) as scope(id)
              where notification.idempotency_key like '%:' || scope.id || ':%'
           )`,
      [scopeIds]
    )
  }
  if (customerIds.length) {
    await q(
      `delete from notification
        where receiver_id = any($1::text[]) or "to" = any($1::text[])`,
      [customerIds]
    )
  }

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

  // Ledger is append-only in production; fixture rows are removed here.
  if (paymentIds.length) {
    await q(`delete from ledger_entry where source_id = any($1::text[])`, [
      paymentIds,
    ])
  }
  if (tierIds.length) {
    await q(`delete from ledger_entry where source_id = any($1::text[])`, [
      tierIds,
    ])
  }
  if (auctionIds.length) {
    await q(
      `delete from ledger_entry
        where source_id in (select id from bid where auction_id = any($1::text[]))`,
      [auctionIds]
    )
  }
  await q(`delete from ledger_entry where actor_id like 'cus_a3test_%'`)

  if (state.disputes.size) {
    await q(`delete from dispute where id = any($1::text[])`, [
      [...state.disputes],
    ])
  }
  if (auctionIds.length) {
    await q(`delete from dispute where auction_id = any($1::text[])`, [
      auctionIds,
    ])
    await q(
      `delete from seller_seller_auction_auction where auction_id = any($1::text[])`,
      [auctionIds]
    )
    await q(
      `delete from product_product_auction_auction where auction_id = any($1::text[])`,
      [auctionIds]
    )
    await q(`delete from bid where auction_id = any($1::text[])`, [
      auctionIds,
    ])
    await q(
      `delete from entry_fee_payment where auction_id = any($1::text[])`,
      [auctionIds]
    )
  }
  if (paymentIds.length) {
    await q(`delete from entry_fee_payment where id = any($1::text[])`, [
      paymentIds,
    ])
  }
  if (tierIds.length) {
    await q(`delete from tier_purchase where id = any($1::text[])`, [tierIds])
  }
  if (auctionIds.length) {
    await q(`delete from auction where id = any($1::text[])`, [auctionIds])
  }
  await q(`delete from customer where id like 'cus_a3test_%'`)
}

// ---------------------------------------------------------------------------
// test bootstrap
// ---------------------------------------------------------------------------

const startedAt = Date.now()
const checks = { passed: 0, failed: 0, failures: [] }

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

async function main() {
  // Remove any stale fixture notifications/customers from an aborted run.
  await q(`delete from notification where receiver_id like 'cus_a3test_%'`)
  await q(`update platform_setting set value = '5'::jsonb, updated_at = now() where key = 'tier.slot_cap.1' and deleted_at is null`)

  const startCounts = await getCounts()
  console.log("Auction A3 verification")
  console.log(`base_url=${BASE}`)
  console.log(`start_counts=${JSON.stringify(startCounts)}`)

  assertEqual(startCounts.products, 10, "seed products")
  assertEqual(startCounts.sellers, 3, "seed sellers")
  assertEqual(startCounts.auctions, 0, "pre-existing auctions (expected clean DB)")
  assertEqual(startCounts.tier_purchases, 0, "pre-existing tier purchases")
  assertEqual(startCounts.notifications, 42, "pre-existing notifications")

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
  const sellerC = sellers[2]
  assert(
    sellerA?.seller_id && sellerB?.seller_id && sellerC?.seller_id,
    "seed sellers present"
  )

  const productLinks = await q(`
    select seller_id, product_id
      from seller_seller_product_product
     where deleted_at is null
     order by product_id asc
  `)
  const productsFor = (sellerId) =>
    productLinks
      .filter((row) => row.seller_id === sellerId)
      .map((row) => row.product_id)
  const productsA = productsFor(sellerA.seller_id)
  const productsB = productsFor(sellerB.seller_id)
  const productsC = productsFor(sellerC.seller_id)
  assert(productsA.length >= 4, "seller A has >=4 products")
  assert(productsB.length >= 3, "seller B has >=3 products")
  assert(productsC.length >= 3, "seller C has >=3 products")

  const customerSpecs = [
    ["cus_a3test_c1", "a3test-c1@example.test"],
    ["cus_a3test_c2", "a3test-c2@example.test"],
    ["cus_a3test_c3", "a3test-c3@example.test"],
    ["cus_a3test_c4", "a3test-c4@example.test"],
    ["cus_a3test_c5", "a3test-c5@example.test"],
    ["cus_a3test_c6", "a3test-c6@example.test"],
  ]
  for (const [id, email] of customerSpecs) {
    state.customers.add(id)
    await q(
      `insert into customer (id, email, first_name, last_name, has_account, metadata)
       values ($1, $2, 'A3', 'Tester', true, '{}'::jsonb)`,
      [id, email]
    )
  }

  const token = {
    admin: mintToken("user", "user_a3test_admin"),
    sellerA: mintToken("seller", sellerA.member_id),
    sellerB: mintToken("seller", sellerB.member_id),
    sellerC: mintToken("seller", sellerC.member_id),
    c1: mintToken("customer", "cus_a3test_c1"),
    c2: mintToken("customer", "cus_a3test_c2"),
    c3: mintToken("customer", "cus_a3test_c3"),
    c4: mintToken("customer", "cus_a3test_c4"),
    c5: mintToken("customer", "cus_a3test_c5"),
    c6: mintToken("customer", "cus_a3test_c6"),
  }
  const customerId = {
    c1: "cus_a3test_c1",
    c2: "cus_a3test_c2",
    c3: "cus_a3test_c3",
    c4: "cus_a3test_c4",
    c5: "cus_a3test_c5",
    c6: "cus_a3test_c6",
  }

  async function createAuction({
    token: sellerToken,
    productId,
    starting,
    reserve,
    buyNow,
    incrementMode = "tiered",
    customIncrement,
    durationDays = 2,
    startsAt,
    antiSniping = false,
  }) {
    const body = {
      product_id: productId,
      starting_price: starting,
      ...(reserve !== undefined ? { reserve_price: reserve } : {}),
      ...(buyNow !== undefined ? { buy_now_price: buyNow } : {}),
      increment_mode: incrementMode,
      ...(customIncrement !== undefined ? { custom_increment: customIncrement } : {}),
      entry_fee: 50,
      duration_days: durationDays,
      anti_sniping_enabled: antiSniping,
      payment_arrangement: "cod",
      shipping_fee: 25,
      ...(startsAt ? { starts_at: startsAt } : {}),
    }
    const response = await api("POST", "/vendor/auctions", {
      token: sellerToken,
      body,
    })
    assertEqual(
      response.status,
      201,
      `create auction status (${response.data?.code || response.data?.message || "unknown"})`
    )
    const auction = response.data?.auction
    trackAuction(auction)
    return auction
  }

  async function requestFee(auctionId, customerToken) {
    const response = await api("POST", `/store/auctions/${auctionId}/entry-fee`, {
      token: customerToken,
      body: {
        transfer_reference: `TR-A3-${auctionId}-${Date.now()}-${Math.random()}`,
      },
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
    assert(
      [200, 201].includes(requested.status),
      `entry fee request status ${requested.status}`
    )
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

  async function tierRow(id) {
    const [row] = await q(`select * from tier_purchase where id = $1`, [id])
    return row
  }

  async function requestTierPurchase({
    token: sellerToken,
    auctionId,
    productId,
    tier,
    durationKind,
    ref,
  }) {
    const response = await api("POST", "/vendor/tier-purchases", {
      token: sellerToken,
      body: {
        ...(auctionId ? { auction_id: auctionId } : {}),
        ...(productId ? { product_id: productId } : {}),
        tier,
        duration_kind: durationKind,
        transfer_reference: ref,
      },
    })
    assertEqual(
      response.status,
      201,
      `tier purchase request status (${response.data?.code || response.data?.message || "unknown"})`
    )
    const purchase = response.data.tier_purchase
    state.tierPurchases.add(purchase.id)
    return { purchase, response: response.data }
  }

  async function confirmTierPayment(purchaseId) {
    const response = await api(
      "POST",
      `/admin/tier-purchases/${purchaseId}/confirm-payment`,
      { token: token.admin, body: {} }
    )
    assertEqual(response.status, 200, "tier payment confirm status")
    return response.data
  }

  let wishlistDiagnosis
  try {
    let auctionA1
    let auctionA4b
    let auctionLive
    let auctionReserve
    let paymentA2C1
    let paymentA1C1

    // =====================================================================
    // 1. Auction closes with bids >= reserve -> winner_pending + 48h deadline
    // =====================================================================
    await runTest(
      1,
      "Ends with bids >= reserve -> winner_pending, winner set, 48h deadline; re-run is idempotent",
      async () => {
        auctionA1 = await createAuction({
          token: token.sellerA,
          productId: productsA[0],
          starting: 1000,
          reserve: 1200,
          incrementMode: "custom",
          customIncrement: 10,
        })
        assertEqual(auctionA1.status, "live", "auction live")

        paymentA1C1 = await ensureFee(auctionA1.id, token.c1)
        await ensureFee(auctionA1.id, token.c2)

        const bid1 = await bid(auctionA1.id, token.c1, 1000, `a3-a1-c1-${Date.now()}`)
        assertEqual(bid1.status, 201, "c1 bid status")
        const bid2 = await bid(auctionA1.id, token.c2, 1200, `a3-a1-c2-${Date.now()}`)
        assertEqual(bid2.status, 201, "c2 bid status")

        await q(
          `update auction
              set ends_at = now() - interval '1 minute',
                  original_ends_at = now() - interval '1 minute'
            where id = $1`,
          [auctionA1.id]
        )

        const summary = await runJobs()
        console.log(`  job_run_1=${JSON.stringify({
          closed: summary.closed,
          winner_pending: summary.winner_pending,
          notifications_attempted: summary.notifications_attempted,
        })}`)

        const row = await auctionRow(auctionA1.id)
        assertEqual(row.status, "winner_pending", "A1 status after job")
        assertEqual(row.winner_customer_id, customerId.c2, "A1 winner is highest bidder")
        assertEqual(row.winner_bid_id, bid2.data.bid.id, "A1 winner bid id")
        assert(row.winner_deadline_at, "A1 winner_deadline_at set")
        const deadlineMs = new Date(row.winner_deadline_at).getTime()
        const expectedMs = Date.now() + 48 * 60 * 60 * 1000
        assert(
          Math.abs(deadlineMs - expectedMs) <= 5 * 60 * 1000,
          `A1 winner deadline is ~48h from now (got ${row.winner_deadline_at})`
        )

        const updatedAtBefore = row.updated_at
        const notificationsBefore = await notificationRows(auctionA1.id, "won", customerId.c2)

        const rerun = await runJobs()
        console.log(`  job_rerun=${JSON.stringify({
          closed: rerun.closed,
          winner_pending: rerun.winner_pending,
        })}`)
        assertEqual(rerun.winner_pending.length, 0, "re-run does not re-close A1")
        assertEqual(rerun.closed.length, 0, "re-run closes nothing due")

        const rowAfter = await auctionRow(auctionA1.id)
        assertEqual(rowAfter.status, "winner_pending", "A1 status unchanged on re-run")
        assertEqual(rowAfter.winner_customer_id, customerId.c2, "A1 winner unchanged")
        assertEqual(
          new Date(rowAfter.updated_at).getTime(),
          new Date(updatedAtBefore).getTime(),
          "A1 updated_at unchanged on re-run"
        )
        const notificationsAfter = await notificationRows(auctionA1.id, "won", customerId.c2)
        assertEqual(
          notificationsAfter.length,
          notificationsBefore.length,
          "A1 won notification count unchanged on re-run"
        )
      }
    )

    // =====================================================================
    // 2. Below reserve -> reserve_not_met (fees stay confirmed); no bids -> no_sale
    // =====================================================================
    await runTest(
      2,
      "Below reserve -> reserve_not_met with fees confirmed; no bids -> no_sale",
      async () => {
        const auctionA2 = await createAuction({
          token: token.sellerA,
          productId: productsA[1],
          starting: 2000,
          reserve: 5000,
          incrementMode: "custom",
          customIncrement: 10,
        })
        paymentA2C1 = await ensureFee(auctionA2.id, token.c1)
        const below = await bid(auctionA2.id, token.c1, 2000, `a3-a2-${Date.now()}`)
        assertEqual(below.status, 201, "below-reserve bid status")

        await q(
          `update auction
              set ends_at = now() - interval '1 minute',
                  original_ends_at = now() - interval '1 minute'
            where id = $1`,
          [auctionA2.id]
        )
        await runJobs()

        const row = await auctionRow(auctionA2.id)
        assertEqual(row.status, "reserve_not_met", "A2 reserve_not_met status")
        assertEqual(row.winner_customer_id, null, "A2 has no winner")
        const fees = await feeRows(auctionA2.id)
        assertEqual(fees.length, 1, "A2 one fee row")
        assertEqual(fees[0].status, "confirmed", "A2 entry fee stays confirmed")
        const ledger = await ledgerRows(paymentA2C1.id)
        assertEqual(ledger.length, 2, "A2 fee ledger still pending+confirmed only")
        assertEqual(
          ledger.some((entry) => entry.type === "refund"),
          false,
          "A2 fee not refunded"
        )
        const noSaleNotification = await waitSingleNotification(
          auctionA2.id,
          "reserve_not_met",
          sellerA.seller_id,
          { channel: "seller_feed" }
        )
        assertEqual(noSaleNotification.receiver_id, sellerA.seller_id, "reserve_not_met goes to seller")

        const auctionA3 = await createAuction({
          token: token.sellerA,
          productId: productsA[2],
          starting: 3000,
          incrementMode: "custom",
          customIncrement: 10,
        })
        await q(
          `update auction
              set ends_at = now() - interval '1 minute',
                  original_ends_at = now() - interval '1 minute'
            where id = $1`,
          [auctionA3.id]
        )
        await runJobs()
        const rowNoBids = await auctionRow(auctionA3.id)
        assertEqual(rowNoBids.status, "no_sale", "A3 no_sale status")
        assertEqual(rowNoBids.winner_customer_id, null, "A3 no winner")
        await waitSingleNotification(
          auctionA3.id,
          "no_sale",
          sellerA.seller_id,
          { channel: "seller_feed" }
        )
        const beforeRerun = await notificationRows(auctionA3.id, "no_sale", sellerA.seller_id)
        await runJobs()
        const afterRerun = await notificationRows(auctionA3.id, "no_sale", sellerA.seller_id)
        assertEqual(beforeRerun.length, 1, "A3 no_sale notification once")
        assertEqual(afterRerun.length, 1, "A3 no_sale notification still once after re-run")
      }
    )

    // =====================================================================
    // 3. Scheduled -> live promotion at starts_at
    // =====================================================================
    await runTest(3, "Scheduled auction promotes to live at starts_at", async () => {
      auctionLive = await createAuction({
        token: token.sellerA,
        productId: productsA[3],
        starting: 2000,
        incrementMode: "custom",
        customIncrement: 10,
        durationDays: 2,
        startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      })
      assertEqual(auctionLive.status, "scheduled", "initial status scheduled")

      await q(
        `update auction
            set starts_at = now() - interval '1 minute',
                ends_at = now() + interval '2 days',
                original_ends_at = now() + interval '2 days'
          where id = $1`,
        [auctionLive.id]
      )
      await runJobs()
      const row = await auctionRow(auctionLive.id)
      assertEqual(row.status, "live", "scheduled promoted to live")
      assert(new Date(row.starts_at).getTime() <= Date.now(), "starts_at now in past")

      const rerun = await runJobs()
      assertEqual(rerun.started.length, 0, "re-run does not re-emit start")
      assertEqual((await auctionRow(auctionLive.id)).status, "live", "stays live")
    })

    // =====================================================================
    // 4. Winner expiry -> second chance, second expiry -> no_sale,
    //    non-payer recorded, suspended bidder blocked
    // =====================================================================
    await runTest(
      4,
      "Winner expiry -> second chance to runner-up; second expiry -> no_sale; non-payer recorded; bidder_suspended",
      async () => {
        const auctionA4 = await createAuction({
          token: token.sellerB,
          productId: productsB[0],
          starting: 1000,
          reserve: 1000,
          incrementMode: "custom",
          customIncrement: 10,
        })
        await ensureFee(auctionA4.id, token.c1)
        await ensureFee(auctionA4.id, token.c2)
        assertEqual((await bid(auctionA4.id, token.c1, 1000, `a3-a4-c1a-${Date.now()}`)).status, 201, "A4 c1 bid1")
        assertEqual((await bid(auctionA4.id, token.c2, 1010, `a3-a4-c2-${Date.now()}`)).status, 201, "A4 c2 bid")
        assertEqual((await bid(auctionA4.id, token.c1, 1050, `a3-a4-c1b-${Date.now()}`)).status, 201, "A4 c1 bid2")

        await q(
          `update auction
              set ends_at = now() - interval '1 minute',
                  original_ends_at = now() - interval '1 minute'
            where id = $1`,
          [auctionA4.id]
        )
        await runJobs()
        let row = await auctionRow(auctionA4.id)
        assertEqual(row.status, "winner_pending", "A4 winner_pending")
        assertEqual(row.winner_customer_id, customerId.c1, "A4 winner c1")

        await q(
          `update auction set winner_deadline_at = now() - interval '1 minute' where id = $1`,
          [auctionA4.id]
        )
        await runJobs()
        row = await auctionRow(auctionA4.id)
        assertEqual(row.status, "winner_pending", "A4 stays winner_pending for second chance")
        assertEqual(row.winner_customer_id, customerId.c1, "A4 original winner retained during second chance")
        assertEqual(row.second_chance_customer_id, customerId.c2, "A4 second chance offered to runner-up c2")
        assert(row.second_chance_expires_at, "A4 second_chance_expires_at set")
        const secondDeadlineMs = new Date(row.second_chance_expires_at).getTime()
        assert(
          Math.abs(secondDeadlineMs - (Date.now() + 48 * 60 * 60 * 1000)) <= 5 * 60 * 1000,
          "A4 second chance deadline ~48h"
        )
        assertEqual(row.non_payer_customer_id, customerId.c1, "A4 non-payer c1 recorded")
        assert(row.non_payer_at, "A4 non_payer_at recorded")

        const scCustomer = await waitSingleNotification(
          auctionA4.id,
          "second_chance",
          customerId.c2,
          { channel: "feed" }
        )
        assertEqual(Number(scCustomer.data.amount), 1010, "second chance amount is runner-up bid")
        await waitSingleNotification(
          auctionA4.id,
          "second_chance",
          sellerB.seller_id,
          { channel: "seller_feed" }
        )
        await runJobs()
        assertEqual(
          (await notificationRows(auctionA4.id, "second_chance", customerId.c2)).length,
          1,
          "second_chance notification once after re-run"
        )

        await q(
          `update auction set second_chance_expires_at = now() - interval '1 minute' where id = $1`,
          [auctionA4.id]
        )
        await runJobs()
        row = await auctionRow(auctionA4.id)
        assertEqual(row.status, "no_sale", "A4 second chance expiry -> no_sale")
        assertEqual(row.winner_customer_id, null, "A4 winner cleared")
        assertEqual(row.second_chance_customer_id, null, "A4 second chance cleared")
        assertEqual(row.non_payer_customer_id, customerId.c1, "A4 non-payer retained")
        await waitSingleNotification(
          auctionA4.id,
          "no_sale",
          sellerB.seller_id,
          { channel: "seller_feed" }
        )
        await waitSingleNotification(
          auctionA4.id,
          "no_sale",
          customerId.c2,
          { channel: "feed" }
        )

        // Second auction: runner-up accepts second chance via vendor confirm.
        auctionA4b = await createAuction({
          token: token.sellerB,
          productId: productsB[1],
          starting: 1000,
          reserve: 1000,
          incrementMode: "custom",
          customIncrement: 10,
        })
        await ensureFee(auctionA4b.id, token.c1)
        await ensureFee(auctionA4b.id, token.c2)
        const bidC1a = await bid(auctionA4b.id, token.c1, 1000, `a3-a4b-c1a-${Date.now()}`)
        const bidC2 = await bid(auctionA4b.id, token.c2, 1010, `a3-a4b-c2-${Date.now()}`)
        const bidC1b = await bid(auctionA4b.id, token.c1, 1060, `a3-a4b-c1b-${Date.now()}`)
        assertEqual(bidC1a.status, 201, "A4b c1 bid1")
        assertEqual(bidC2.status, 201, "A4b c2 bid")
        assertEqual(bidC1b.status, 201, "A4b c1 bid2")

        await q(
          `update auction
              set ends_at = now() - interval '1 minute',
                  original_ends_at = now() - interval '1 minute'
            where id = $1`,
          [auctionA4b.id]
        )
        await runJobs()
        await q(
          `update auction set winner_deadline_at = now() - interval '1 minute' where id = $1`,
          [auctionA4b.id]
        )
        await runJobs()
        row = await auctionRow(auctionA4b.id)
        assertEqual(row.second_chance_customer_id, customerId.c2, "A4b second chance c2")
        assertEqual(row.non_payer_customer_id, customerId.c1, "A4b non-payer c1")
        await waitSingleNotification(
          auctionA4b.id,
          "second_chance",
          customerId.c2,
          { channel: "feed" }
        )

        const nonPayerCount = await q(
          `select count(*)::int as count from auction where non_payer_customer_id = $1 and deleted_at is null`,
          [customerId.c1]
        )
        assertEqual(nonPayerCount[0].count, 2, "c1 has 2 non-payments")

        const confirm = await api(
          "POST",
          `/vendor/auctions/${auctionA4b.id}/confirm-receipt`,
          { token: token.sellerB, body: {} }
        )
        assertEqual(confirm.status, 200, "A4b vendor confirm receipt status")
        assertEqual(confirm.data.auction.status, "winner_confirmed", "A4b winner_confirmed")
        row = await auctionRow(auctionA4b.id)
        assertEqual(row.winner_customer_id, customerId.c2, "A4b winner transferred to runner-up")
        assertEqual(row.winner_bid_id, bidC2.data.bid.id, "A4b winner bid transferred to runner-up bid")
        assertEqual(row.second_chance_customer_id, null, "A4b second chance cleared")
        assertEqual(row.second_chance_expires_at, null, "A4b second chance deadline cleared")

        // Suspended bidder: c1 now has 2 recorded non-payments.
        const auctionSusp = await createAuction({
          token: token.sellerA,
          productId: productsA[1],
          starting: 1000,
          buyNow: 1500,
          incrementMode: "custom",
          customIncrement: 10,
        })
        await ensureFee(auctionSusp.id, token.c1)
        const blockedBid = await bid(auctionSusp.id, token.c1, 1000, `a3-susp-${Date.now()}`)
        assertEqual(blockedBid.status, 403, "suspended bid status")
        assertEqual(blockedBid.data?.code, "bidder_suspended", "suspended bid code")
        const blockedBuyNow = await api(
          "POST",
          `/store/auctions/${auctionSusp.id}/buy-now`,
          { token: token.c1, body: {} }
        )
        assertEqual(blockedBuyNow.status, 403, "suspended buy-now status")
        assertEqual(blockedBuyNow.data?.code, "bidder_suspended", "suspended buy-now code")
        assertEqual((await auctionRow(auctionSusp.id)).status, "live", "suspended attempt left auction live")
      }
    )

    // =====================================================================
    // 5. Tier slots / queue / expiry / promotion / per_auction / ordering
    // =====================================================================
    await runTest(
      5,
      "Tier cap fills + queues; expiry promotes queue head; per_auction ends with auction; requested tier no boost",
      async () => {
        const setCap = await api("PUT", "/admin/auction-settings", {
          token: token.admin,
          body: { settings: { "tier.slot_cap.1": 1 } },
        })
        assertEqual(setCap.status, 200, "set tier1 cap status")
        assertEqual(setCap.data.settings["tier.slot_cap.1"], 1, "tier1 cap set to 1")

        const tierTarget = await createAuction({
          token: token.sellerA,
          productId: productsA[2],
          starting: 800,
          incrementMode: "custom",
          customIncrement: 10,
        })
        const perAuctionTarget = await createAuction({
          token: token.sellerB,
          productId: productsB[2],
          starting: 800,
          incrementMode: "custom",
          customIncrement: 10,
        })

        const req1 = await requestTierPurchase({
          token: token.sellerA,
          auctionId: tierTarget.id,
          tier: 1,
          durationKind: "24h",
          ref: "A3-TIER-1",
        })
        const req2 = await requestTierPurchase({
          token: token.sellerA,
          auctionId: tierTarget.id,
          tier: 1,
          durationKind: "24h",
          ref: "A3-TIER-2",
        })
        const req3 = await requestTierPurchase({
          token: token.sellerA,
          auctionId: tierTarget.id,
          tier: 1,
          durationKind: "24h",
          ref: "A3-TIER-3",
        })
        const p1 = req1.purchase
        const p2 = req2.purchase
        const p3 = req3.purchase
        for (const p of [p1, p2, p3]) {
          assertEqual(p.status, "requested", `tier purchase ${p.id} requested`)
        }

        await confirmTierPayment(p1.id)
        await sleep(30)
        await confirmTierPayment(p2.id)
        await sleep(30)
        await confirmTierPayment(p3.id)

        const summary = await runJobs()
        console.log(`  tier_job_1=${JSON.stringify({
          activated: summary.tier_activated,
          queued: summary.tier_queued,
        })}`)

        assertEqual((await tierRow(p1.id)).status, "active", "tier p1 active")
        const p2Row = await tierRow(p2.id)
        const p3Row = await tierRow(p3.id)
        assertEqual(p2Row.status, "queued", "tier p2 queued")
        assertEqual(p2Row.queue_position, 1, "tier p2 queue position 1")
        assertEqual(p3Row.status, "queued", "tier p3 queued")
        assertEqual(p3Row.queue_position, 2, "tier p3 queue position 2")

        await waitSingleNotification(p1.id, "tier_activated", sellerA.seller_id, {
          channel: "seller_feed",
        })
        await waitSingleNotification(p2.id, "tier_queued", sellerA.seller_id, {
          channel: "seller_feed",
        })
        await waitSingleNotification(p3.id, "tier_queued", sellerA.seller_id, {
          channel: "seller_feed",
        })

        const vendorList = await api("GET", "/vendor/tier-purchases?limit=100", {
          token: token.sellerA,
        })
        assertEqual(vendorList.status, 200, "vendor tier list status")
        assertEqual(Array.isArray(vendorList.data.tier_purchases), true, "vendor tier list payload")
        assertEqual(vendorList.data.count >= 3, true, "vendor tier list count")
        assertEqual(typeof vendorList.data.limit, "number", "vendor tier list limit")
        assertEqual(typeof vendorList.data.offset, "number", "vendor tier list offset")
        const tier1Slot = vendorList.data.slots_by_tier?.["1"]
        assert(tier1Slot, "slots_by_tier has tier 1")
        assertEqual(tier1Slot.slot_occupancy, 1, "tier1 occupancy 1")
        assertEqual(tier1Slot.slot_cap, 1, "tier1 cap 1")
        assertEqual(tier1Slot.queue_length, 2, "tier1 queue length 2")
        const listedP1 = vendorList.data.tier_purchases.find((row) => row.id === p1.id)
        const listedP2 = vendorList.data.tier_purchases.find((row) => row.id === p2.id)
        assert(listedP1 && listedP2, "vendor tier list includes fixture purchases")
        assertEqual(listedP1.slot_occupancy, 1, "row slot_occupancy")
        assertEqual(listedP1.slot_cap, 1, "row slot_cap")
        assertEqual(listedP1.queue_length, 2, "row queue_length")

        // Expire active p1 -> queue head p2 promotes, p3 compacts to position 1.
        await q(
          `update tier_purchase set ends_at = now() - interval '1 minute' where id = $1`,
          [p1.id]
        )
        await runJobs()
        assertEqual((await tierRow(p1.id)).status, "expired", "tier p1 expired")
        const p2Active = await tierRow(p2.id)
        assertEqual(p2Active.status, "active", "tier p2 promoted to active")
        assert(p2Active.starts_at, "p2 starts_at set")
        assert(p2Active.ends_at, "p2 ends_at set for 24h duration")
        assert(
          Math.abs(new Date(p2Active.ends_at).getTime() - (Date.now() + 24 * 60 * 60 * 1000)) <= 5 * 60 * 1000,
          "p2 24h ends_at ~now+24h"
        )
        const p3Queued = await tierRow(p3.id)
        assertEqual(p3Queued.status, "queued", "tier p3 still queued")
        assertEqual(p3Queued.queue_position, 1, "tier p3 queue position compacted to 1")
        await waitSingleNotification(p1.id, "tier_expired", sellerA.seller_id, {
          channel: "seller_feed",
        })
        await waitSingleNotification(p2.id, "tier_activated", sellerA.seller_id, {
          channel: "seller_feed",
        })

        const beforeRerunP1 = await notificationRows(p1.id, "tier_expired", sellerA.seller_id)
        await runJobs()
        assertEqual(
          (await notificationRows(p1.id, "tier_expired", sellerA.seller_id)).length,
          beforeRerunP1.length,
          "tier expired notification not duplicated on re-run"
        )

        // Revoke active p2 -> promotes queued p3.
        const revoke = await api(
          "POST",
          `/admin/tier-purchases/${p2.id}/revoke`,
          { token: token.admin, body: {} }
        )
        assertEqual(revoke.status, 200, "revoke tier status")
        assertEqual(revoke.data.tier_purchase?.status, "revoked", "p2 revoked")
        assertEqual(revoke.data.ledger_entry?.note, "tier_revoked", "revoke ledger row")
        assertEqual((await tierRow(p3.id)).status, "active", "p3 promoted on revoke")
        await waitSingleNotification(p2.id, "tier_expired", sellerA.seller_id, {
          channel: "seller_feed",
        })
        await waitSingleNotification(p3.id, "tier_activated", sellerA.seller_id, {
          channel: "seller_feed",
        })

        // Per-auction tier ends when its auction ends.
        const perReq = await requestTierPurchase({
          token: token.sellerB,
          auctionId: perAuctionTarget.id,
          tier: 2,
          durationKind: "per_auction",
          ref: "A3-TIER-PER",
        })
        const perPurchase = perReq.purchase
        await confirmTierPayment(perPurchase.id)
        await runJobs()
        const perActive = await tierRow(perPurchase.id)
        assertEqual(perActive.status, "active", "per_auction tier active")
        assert(perActive.starts_at, "per_auction starts_at set")
        assertEqual(perActive.ends_at, null, "per_auction ends_at null while auction live")
        await waitSingleNotification(perPurchase.id, "tier_activated", sellerB.seller_id, {
          channel: "seller_feed",
        })

        await q(
          `update auction
              set ends_at = now() - interval '1 minute',
                  original_ends_at = now() - interval '1 minute'
            where id = $1`,
          [perAuctionTarget.id]
        )
        const perCloseSummary = await runJobs()
        console.log(`  per_auction_close_job=${JSON.stringify({
          closed: perCloseSummary.closed,
          tier_expired: perCloseSummary.tier_expired,
        })}`)
        assertEqual((await auctionRow(perAuctionTarget.id)).status, "no_sale", "per_auction target auction closed")
        assertEqual((await tierRow(perPurchase.id)).status, "expired", "per_auction tier expired with auction")
        await waitSingleNotification(perPurchase.id, "tier_expired", sellerB.seller_id, {
          channel: "seller_feed",
        })

        // Restore tier1 cap before settings/ordering assertions.
        const restoreCap = await api("PUT", "/admin/auction-settings", {
          token: token.admin,
          body: { settings: { "tier.slot_cap.1": 5 } },
        })
        assertEqual(restoreCap.status, 200, "restore tier1 cap status")
        assertEqual(restoreCap.data.settings["tier.slot_cap.1"], 5, "tier1 cap restored to 5")

        // Requested tier must not boost store ordering.
        const plain = await createAuction({
          token: token.sellerC,
          productId: productsC[0],
          starting: 1000,
          incrementMode: "custom",
          customIncrement: 10,
          durationDays: 1,
        })
        const boostCandidate = await createAuction({
          token: token.sellerC,
          productId: productsC[1],
          starting: 1000,
          incrementMode: "custom",
          customIncrement: 10,
          durationDays: 7,
        })
        const orderReq = await requestTierPurchase({
          token: token.sellerC,
          auctionId: boostCandidate.id,
          tier: 3,
          durationKind: "7d",
          ref: "A3-ORDER-REQ",
        })
        assertEqual(orderReq.purchase.status, "requested", "ordering fixture tier request status")
        const storeList = await api("GET", "/store/auctions?limit=100")
        assertEqual(storeList.status, 200, "store list status")
        const plainItem = storeList.data.auctions.find((item) => item.id === plain.id)
        const boostItem = storeList.data.auctions.find((item) => item.id === boostCandidate.id)
        assert(plainItem && boostItem, "plain and boostCandidate in store list")
        assertEqual(plainItem.tier, null, "plain has no active tier")
        assertEqual(boostItem.tier, null, "requested tier does not set store tier")
        const plainIndex = storeList.data.auctions.findIndex((item) => item.id === plain.id)
        const boostIndex = storeList.data.auctions.findIndex((item) => item.id === boostCandidate.id)
        assert(
          plainIndex < boostIndex,
          `requested tier does not boost ordering (plain index ${plainIndex}, boost index ${boostIndex})`
        )
      }
    )

    // =====================================================================
    // 6. Notifications: outbid + won + ending-soon each once; email no-op
    // =====================================================================
    await runTest(
      6,
      "Outbid + won + ending-soon sent once; fee/dispute/tier feed rows; email no-ops without Resend",
      async () => {
        // Entry fee confirmed notifications created in test 1.
        const feeNotifC1 = await waitSingleNotification(
          auctionA1.id,
          "entry_fee_confirmed",
          customerId.c1,
          { channel: "feed" }
        )
        assertEqual(Number(feeNotifC1.data.amount), 50, "entry fee confirmed notification amount")
        await waitSingleNotification(
          auctionA1.id,
          "entry_fee_confirmed",
          customerId.c2,
          { channel: "feed" }
        )

        // Outbid on auctionLive.
        await ensureFee(auctionLive.id, token.c3)
        await ensureFee(auctionLive.id, token.c4)
        let resp = await bid(auctionLive.id, token.c3, 2000, `a3-outbid-c3a-${Date.now()}`)
        assertEqual(resp.status, 201, "outbid c3 bid1")
        resp = await bid(auctionLive.id, token.c4, 2010, `a3-outbid-c4a-${Date.now()}`)
        assertEqual(resp.status, 201, "outbid c4 bid1")
        resp = await bid(auctionLive.id, token.c3, 2020, `a3-outbid-c3b-${Date.now()}`)
        assertEqual(resp.status, 201, "outbid c3 bid2")
        resp = await bid(auctionLive.id, token.c4, 2030, `a3-outbid-c4b-${Date.now()}`)
        assertEqual(resp.status, 201, "outbid c4 bid2")

        const outbidC3 = await waitSingleNotification(
          auctionLive.id,
          "outbid",
          customerId.c3,
          { channel: "feed" }
        )
        const outbidC4 = await waitSingleNotification(
          auctionLive.id,
          "outbid",
          customerId.c4,
          { channel: "feed" }
        )
        assertEqual(outbidC3.data.role, "previous_highest", "outbid data role")
        assert(outbidC3.data.title, "outbid feed has title")
        assert(outbidC3.data.title_ar, "outbid feed has Arabic title")
        assertEqual(Number(outbidC4.data.amount), 2020, "outbid first-notification amount preserved")
        // c3 was outbid twice (at 2010 and at 2030) and must still have one row.
        assertEqual(
          (await notificationRows(auctionLive.id, "outbid", customerId.c3)).length,
          1,
          "outbid deduped for repeated outbid of same user"
        )

        // Entry fee rejected notification.
        const rejectReq = await requestFee(auctionLive.id, token.c6)
        assertEqual(rejectReq.status, 201, "reject fixture fee request")
        const rejectPayment = rejectReq.data.entry_fee_payment
        const rejectResp = await api(
          "POST",
          `/admin/entry-fee-payments/${rejectPayment.id}/reject`,
          { token: token.admin, body: { reason: "A3 synthetic rejection" } }
        )
        assertEqual(rejectResp.status, 200, "reject fee status")
        assertEqual(rejectResp.data.entry_fee_payment.status, "refunded", "rejected fee refunded")
        const rejectedNotif = await waitSingleNotification(
          auctionLive.id,
          "entry_fee_rejected",
          customerId.c6,
          { channel: "feed" }
        )
        assert(
          String(rejectedNotif.data.reason || "").includes("A3 synthetic rejection"),
          "entry_fee_rejected notification carries reason"
        )

        // Won notifications from job close (A1) and buy-now subscriber.
        const wonWinner = await waitSingleNotification(
          auctionA1.id,
          "won",
          customerId.c2,
          { channel: "feed" }
        )
        assertEqual(Number(wonWinner.data.amount), 1200, "won notification amount")
        await waitSingleNotification(
          auctionA1.id,
          "won",
          sellerA.seller_id,
          { channel: "seller_feed" }
        )

        const buyNowAuction = await createAuction({
          token: token.sellerB,
          productId: productsB[2],
          starting: 1500,
          buyNow: 2500,
          incrementMode: "custom",
          customIncrement: 10,
        })
        await ensureFee(buyNowAuction.id, token.c6)
        const buyNowResp = await api(
          "POST",
          `/store/auctions/${buyNowAuction.id}/buy-now`,
          { token: token.c6, body: {} }
        )
        assertEqual(buyNowResp.status, 201, "buy-now status")
        assertEqual(buyNowResp.data.status, "winner_pending", "buy-now status winner_pending")
        const buyWon = await waitSingleNotification(
          buyNowAuction.id,
          "won",
          customerId.c6,
          { channel: "feed" }
        )
        assertEqual(Number(buyWon.data.amount), 2500, "buy-now won amount")
        assert(buyWon.data.deadline, "buy-now won deadline present")
        await waitSingleNotification(
          buyNowAuction.id,
          "won",
          sellerB.seller_id,
          { channel: "seller_feed" }
        )

        // Ending soon: not within window, then within last hour, once only.
        await q(
          `update auction
              set ends_at = now() + interval '2 hours',
                  original_ends_at = now() + interval '2 hours',
                  extension_seconds_used = 0
            where id = $1`,
          [auctionLive.id]
        )
        await runJobs()
        assertEqual(
          (await notificationRows(auctionLive.id, "ending_soon", customerId.c3)).length,
          0,
          "no ending_soon notification outside last hour"
        )
        await q(
          `update auction
              set ends_at = now() + interval '30 minutes',
                  original_ends_at = now() + interval '30 minutes',
                  extension_seconds_used = 0
            where id = $1`,
          [auctionLive.id]
        )
        await runJobs()
        const endingC3 = await waitSingleNotification(
          auctionLive.id,
          "ending_soon",
          customerId.c3,
          { channel: "feed" }
        )
        assert(endingC3.data.deadline, "ending_soon deadline present")
        await waitSingleNotification(
          auctionLive.id,
          "ending_soon",
          customerId.c4,
          { channel: "feed" }
        )
        await runJobs()
        assertEqual(
          (await notificationRows(auctionLive.id, "ending_soon", customerId.c3)).length,
          1,
          "ending_soon once after re-run (c3)"
        )
        assertEqual(
          (await notificationRows(auctionLive.id, "ending_soon", customerId.c4)).length,
          1,
          "ending_soon once after re-run (c4)"
        )

        assertEqual(jobTracker.sawEmailNoop, true, "email no-op logged once without Resend env")
        const health = await fetch(`${BASE}/health`)
        assertEqual(health.status, 200, "backend healthy after notifications")
      }
    )

    // =====================================================================
    // 7. API gaps 1-6 + wishlist diagnosis
    // =====================================================================
    await runTest(7, "API gaps 1-6 exercised; wishlist 500 diagnosed", async () => {
      // Gap 1: vendor auction settings.
      const settingsResp = await api("GET", "/vendor/auction-settings", {
        token: token.sellerA,
      })
      assertEqual(settingsResp.status, 200, "vendor auction-settings status")
      const settings = settingsResp.data.settings
      assertEqual(settings.entry_fee.default, 50, "settings entry default")
      assertEqual(settings.entry_fee.min, 20, "settings entry min")
      assertEqual(settings.entry_fee.max, 200, "settings entry max")
      assertEqual(settings.duration.min_days, 1, "settings duration min")
      assertEqual(settings.duration.max_days, 7, "settings duration max")
      assertEqual(settings.tiers.length, 3, "settings tiers length")
      const expectedTiers = [
        { tier: 1, cap: 5, prices: { per_auction: 150, "24h": 150, "72h": 300, "7d": 600 } },
        { tier: 2, cap: 10, prices: { per_auction: 100, "24h": 100, "72h": 200, "7d": 400 } },
        { tier: 3, cap: 20, prices: { per_auction: 50, "24h": 50, "72h": 100, "7d": 200 } },
      ]
      for (const expected of expectedTiers) {
        const actual = settings.tiers.find((item) => item.tier === expected.tier)
        assert(actual, `settings has tier ${expected.tier}`)
        assertEqual(actual.slot_cap, expected.cap, `tier ${expected.tier} slot_cap`)
        for (const [kind, price] of Object.entries(expected.prices)) {
          assertEqual(actual.prices[kind], price, `tier ${expected.tier} price ${kind}`)
        }
      }
      const unauthorizedSettings = await api("GET", "/vendor/auction-settings")
      assertEqual(unauthorizedSettings.status, 401, "vendor settings requires auth")

      // Gap 2: mark shipped (+ store buyer confirm receipt).
      const wrongSellerShip = await api(
        "POST",
        `/vendor/auctions/${auctionA4b.id}/mark-shipped`,
        { token: token.sellerA, body: {} }
      )
      assertEqual(wrongSellerShip.status, 404, "foreign seller mark-shipped rejected")
      const shipped = await api(
        "POST",
        `/vendor/auctions/${auctionA4b.id}/mark-shipped`,
        { token: token.sellerB, body: {} }
      )
      assertEqual(shipped.status, 200, "mark-shipped status")
      assertEqual(shipped.data.auction.status, "shipped", "mark-shipped auction status")
      assert(shipped.data.auction.shipped_at, "mark-shipped shipped_at set")
      let a4b = await auctionRow(auctionA4b.id)
      assertEqual(a4b.status, "shipped", "DB status shipped")
      assert(a4b.shipped_at, "DB shipped_at set")

      const wrongBuyerConfirm = await api(
        "POST",
        `/store/auctions/${auctionA4b.id}/confirm-receipt`,
        { token: token.c3, body: {} }
      )
      assertEqual(wrongBuyerConfirm.status, 403, "non-winner buyer confirm rejected")
      assertEqual(wrongBuyerConfirm.data?.code, "not_winner", "non-winner code")
      const buyerConfirm = await api(
        "POST",
        `/store/auctions/${auctionA4b.id}/confirm-receipt`,
        { token: token.c2, body: {} }
      )
      assertEqual(buyerConfirm.status, 200, "buyer confirm receipt status")
      assertEqual(buyerConfirm.data.auction.status, "completed", "buyer confirm -> completed")
      const buyerConfirmAgain = await api(
        "POST",
        `/store/auctions/${auctionA4b.id}/confirm-receipt`,
        { token: token.c2, body: {} }
      )
      assertEqual(buyerConfirmAgain.status, 200, "repeat buyer confirm status")
      assertEqual(buyerConfirmAgain.data.auction.status, "completed", "repeat buyer confirm idempotent")

      // Gap 3: reserve_met boolean/null, never reserve value.
      auctionReserve = await createAuction({
        token: token.sellerC,
        productId: productsC[2],
        starting: 1000,
        reserve: 5000,
        incrementMode: "custom",
        customIncrement: 10,
      })
      const beforeDetail = await storeDetail(auctionReserve.id)
      assertEqual(beforeDetail.status, 200, "reserve detail status")
      assertEqual(beforeDetail.data.auction.reserve_met, false, "reserve_met false before reserve bid")
      assertEqual(hasReservePrice(beforeDetail.data), false, "detail has no reserve_price")
      const beforeList = await api("GET", "/store/auctions?limit=100")
      assertEqual(beforeList.status, 200, "store list status")
      assertEqual(hasReservePrice(beforeList.data), false, "store list has no reserve_price")
      const beforeItem = beforeList.data.auctions.find((item) => item.id === auctionReserve.id)
      assert(beforeItem, "reserve auction in store list")
      assertEqual(beforeItem.reserve_met, false, "list reserve_met false before reserve bid")

      const noReserveDetail = await storeDetail(auctionLive.id)
      assertEqual(noReserveDetail.status, 200, "no-reserve detail status")
      assertEqual(noReserveDetail.data.auction.reserve_met, null, "reserve_met null when no reserve")

      await ensureFee(auctionReserve.id, token.c5)
      const reserveBid = await bid(auctionReserve.id, token.c5, 5000, `a3-reserve-${Date.now()}`)
      assertEqual(reserveBid.status, 201, "reserve bid status")
      const afterDetail = await storeDetail(auctionReserve.id)
      assertEqual(afterDetail.data.auction.reserve_met, true, "reserve_met true after reserve bid")
      const afterList = await api("GET", "/store/auctions?limit=100")
      const afterItem = afterList.data.auctions.find((item) => item.id === auctionReserve.id)
      assert(afterItem, "reserve auction in store list after bid")
      assertEqual(afterItem.reserve_met, true, "list reserve_met true after reserve bid")
      assertEqual(hasReservePrice(afterList.data), false, "store list has no reserve_price after bid")

      // Gap 4: customer disputes list + dispute notifications.
      const opened = await api(
        "POST",
        `/store/auctions/${auctionA4b.id}/disputes`,
        {
          token: token.c2,
          body: {
            reason: "A3 test item not as described",
            evidence_text: "synthetic evidence",
            file_refs: ["uploads/a3-test.jpg"],
          },
        }
      )
      assertEqual(opened.status, 201, "open dispute status")
      const dispute = opened.data.dispute
      state.disputes.add(dispute.id)
      assertEqual(dispute.status, "open", "dispute open status")

      const myDisputes = await api("GET", "/store/customers/me/disputes?limit=100", {
        token: token.c2,
      })
      assertEqual(myDisputes.status, 200, "my disputes status")
      assert(Array.isArray(myDisputes.data.disputes), "my disputes payload")
      assertEqual(typeof myDisputes.data.count, "number", "my disputes count")
      assertEqual(typeof myDisputes.data.limit, "number", "my disputes limit")
      assertEqual(typeof myDisputes.data.offset, "number", "my disputes offset")
      const ownDispute = myDisputes.data.disputes.find((item) => item.id === dispute.id)
      assert(ownDispute, "my disputes includes own dispute")
      assertEqual(ownDispute.status, "open", "my dispute status open")
      const otherDisputes = await api("GET", "/store/customers/me/disputes?limit=100", {
        token: token.c3,
      })
      assertEqual(otherDisputes.status, 200, "other customer disputes status")
      assertEqual(
        otherDisputes.data.disputes.some((item) => item.id === dispute.id),
        false,
        "other customer cannot see fixture dispute"
      )
      const disputeOpenedNotif = await waitSingleNotification(
        auctionA4b.id,
        "dispute_opened",
        sellerB.seller_id,
        { channel: "seller_feed" }
      )
      assert(
        String(disputeOpenedNotif.data.reason || "").includes("A3 test"),
        "dispute_opened notification reason"
      )

      const decide = await api("POST", `/admin/disputes/${dispute.id}/decide`, {
        token: token.admin,
        body: { decision: "rejected", note: "A3 synthetic rejection" },
      })
      assertEqual(decide.status, 200, "dispute decide status")
      assertEqual(decide.data.dispute.status, "rejected", "dispute rejected")
      const myDisputesAfter = await api("GET", "/store/customers/me/disputes?limit=100", {
        token: token.c2,
      })
      const decidedOwn = myDisputesAfter.data.disputes.find((item) => item.id === dispute.id)
      assertEqual(decidedOwn?.status, "rejected", "my disputes reflects decision")
      const decidedCustomerNotif = await waitSingleNotification(
        auctionA4b.id,
        "dispute_decided",
        customerId.c2,
        { channel: "feed" }
      )
      assertEqual(decidedCustomerNotif.data.decision, "rejected", "dispute_decided customer data")
      await waitSingleNotification(
        auctionA4b.id,
        "dispute_decided",
        sellerB.seller_id,
        { channel: "seller_feed" }
      )

      // Gap 5: waived entry fee unblocks bidding and is reflected in detail.
      const waiveAuction = await createAuction({
        token: token.sellerB,
        productId: productsB[0],
        starting: 300,
        incrementMode: "custom",
        customIncrement: 10,
      })
      const waivedPaymentId = `efp_a3test_waived_${Date.now()}`
      state.paymentIds.add(waivedPaymentId)
      await q(
        `insert into entry_fee_payment
           (id, auction_id, customer_id, amount, vat_amount, status,
            transfer_reference, confirmed_by, confirmed_at)
         values ($1,$2,$3,50,6,'waived',$4,'admin_a3test',now())`,
        [waivedPaymentId, waiveAuction.id, customerId.c5, "A3-WAIVED"]
      )
      const waivedDetail = await storeDetail(waiveAuction.id, token.c5)
      assertEqual(waivedDetail.data.auction.my_entry_fee_status, "waived", "detail shows waived status")
      const waivedBid = await bid(waiveAuction.id, token.c5, 300, `a3-waived-${Date.now()}`)
      assertEqual(waivedBid.status, 201, "waived fee bid allowed")
      const noFeeBid = await bid(waiveAuction.id, token.c6, 310, `a3-nofee-${Date.now()}`)
      assertEqual(noFeeBid.status, 402, "unpaid fee still blocked")
      assertEqual(noFeeBid.data?.code, "entry_fee_required", "unpaid fee code")

      // Gap 6: tier list occupancy/cap/queue fields (again post-flow).
      const tierList = await api("GET", "/vendor/tier-purchases?limit=100", {
        token: token.sellerA,
      })
      assertEqual(tierList.status, 200, "tier list status")
      assert(tierList.data.slots_by_tier, "tier list slots_by_tier")
      assert(tierList.data.tier_purchases.length > 0, "tier list has rows")
      for (const row of tierList.data.tier_purchases) {
        assertEqual(typeof row.slot_occupancy, "number", "tier row slot_occupancy number")
        assertEqual(typeof row.slot_cap, "number", "tier row slot_cap number")
        assertEqual(typeof row.queue_length, "number", "tier row queue_length number")
      }

      // Wishlist diagnosis (upstream Mercur bug; not fixed).
      const wishlist = await api("GET", "/store/wishlist", { token: token.c3 })
      const wishlistText =
        typeof wishlist.data === "string" ? wishlist.data : JSON.stringify(wishlist.data)
      wishlistDiagnosis = {
        status: wishlist.status,
        error: "TypeError: Cannot read properties of undefined (reading 'wishlist')",
        body_contains_wishlist: wishlistText.includes("wishlist"),
        body_contains_typeerror: wishlistText.includes("TypeError"),
      }
      console.log(`  wishlist_diagnosis=${JSON.stringify(wishlistDiagnosis)}`)
      assertEqual(wishlist.status, 500, "wishlist returns 500")
      assert(wishlistText.includes("TypeError"), "wishlist 500 body contains TypeError")
      assert(
        wishlistText.includes("reading") && wishlistText.includes("wishlist"),
        "wishlist error is reading 'wishlist'"
      )
    })

    // =====================================================================
    // 8. Build/counts/cleanup are reported in finally below.
    // =====================================================================
  } finally {
    const beforeCleanupCounts = await getCounts()
    await cleanup()
    const endCounts = await getCounts()
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)

    const fixtureZero = await q(`
      select
        (select count(*)::int from customer where id like 'cus_a3test_%') as customers,
        (select count(*)::int from ledger_entry where actor_id like 'cus_a3test_%') as ledger_actor,
        (select count(*)::int from notification where receiver_id like 'cus_a3test_%' or "to" like 'cus_a3test_%') as notifications
    `)
    const fixtureRows = await q(`
      select
        (select count(*)::int from auction where id = any($1::text[])) as auctions,
        (select count(*)::int from tier_purchase where id = any($2::text[])) as tier_purchases,
        (select count(*)::int from entry_fee_payment where id = any($3::text[])) as entry_fees,
        (select count(*)::int from dispute where id = any($4::text[])) as disputes
    `, [
      [...state.auctions],
      [...state.tierPurchases],
      [...state.paymentIds],
      [...state.disputes],
    ])
    const fixturesAllZero =
      Object.values(fixtureZero[0]).every((value) => value === 0) &&
      Object.values(fixtureRows[0]).every((value) => value === 0)

    const countsOk = Object.keys(startCounts).every(
      (key) => Number(endCounts[key]) === Number(startCounts[key])
    )
    if (countsOk && fixturesAllZero) {
      checks.passed += 1
    } else {
      checks.failed += 1
      checks.failures.push("8. demo counts changed or fixtures not cleaned")
    }

    console.log(
      `\n[8] Demo counts unchanged=${countsOk}; fixtures cleaned to zero=${fixturesAllZero}; build checked separately via pnpm build`
    )
    console.log(`  start=${JSON.stringify(startCounts)}`)
    console.log(`  end=${JSON.stringify(endCounts)}`)
    console.log(`  fixture_residuals=${JSON.stringify({ ...fixtureZero[0], ...fixtureRows[0] })}`)
    console.log(`  before_cleanup=${JSON.stringify(beforeCleanupCounts)}`)
    console.log(`\n----------------------------------------`)
    console.log(
      `required tests: ${checks.passed} passed, ${checks.failed} failed (8 scenarios)`
    )
    if (checks.failures.length) {
      for (const failure of checks.failures) console.log(`  - ${failure}`)
    }
    if (wishlistDiagnosis) {
      console.log(`wishlist_diagnosis=${JSON.stringify(wishlistDiagnosis)}`)
    }
    console.log(
      `email_noop_logged_in_job_processes=${jobTracker.sawEmailNoop}`
    )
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
