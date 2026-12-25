import { defineMiddlewares } from "@medusajs/framework/http"
import type {
  MedusaErrorHandlerFunction,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { authenticate } from "@medusajs/framework"
import { AuctionApiError } from "../modules/auction/helpers"
import { getAuthActor } from "./utils"

/**
 * Auction API error handler. AuctionApiError carries an explicit HTTP status
 * and a machine-readable `code`; everything else falls back to Medusa's stock
 * error handler so core/plugin behavior stays untouched.
 */
const auctionErrorHandler: MedusaErrorHandlerFunction = (err, req, res, next) => {
  const isAuctionApiError =
    err instanceof AuctionApiError ||
    (err as any)?.__auctionApiError === true ||
    (err as any)?.name === "AuctionApiError"

  if (!isAuctionApiError) {
    return next(err)
  }

  const auctionError = err as AuctionApiError
  try {
    const logger = req.scope
      ? req.scope.resolve(ContainerRegistrationKeys.LOGGER)
      : console
    if (auctionError.statusCode >= 500) {
      logger.error(auctionError)
    } else {
      logger.info(
        `auction api error ${auctionError.statusCode} ${auctionError.code}: ${auctionError.message}`
      )
    }
  } catch {
    // never fail because of logging
  }

  res.status(auctionError.statusCode).json({
    code: auctionError.code,
    type: auctionError.type,
    message: auctionError.message,
  })
}

/**
 * Guard for store routes that must run as an authenticated customer. The
 * global `/store` middleware authenticates optionally, so this turns missing
 * customer auth into 401 { code: "unauthorized" }.
 */
function requireCustomerAuth(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const actor = getAuthActor(req)
  if (!actor || actor.actor_type !== "customer") {
    return next(new AuctionApiError(401, "unauthorized", "Unauthorized", "unauthorized"))
  }
  next()
}

/**
 * Guard for store routes where either the customer (winner) or the owning
 * seller may act (winner contact reveal, disputes). Uses Medusa's stock
 * authenticate middleware with both actor types.
 */
const allowCustomerOrSeller = authenticate(["customer", "seller"], ["bearer", "session"], {
  allowUnauthenticated: true,
})

function requireCustomerOrSellerAuth(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const actor = getAuthActor(req)
  if (!actor || (actor.actor_type !== "customer" && actor.actor_type !== "seller")) {
    return next(new AuctionApiError(401, "unauthorized", "Unauthorized", "unauthorized"))
  }
  next()
}

export default defineMiddlewares({
  errorHandler: auctionErrorHandler,
  routes: [
    // Store — customer-only actions
    {
      matcher: "/store/auctions/:id/entry-fee",
      method: "POST",
      middlewares: [requireCustomerAuth],
    },
    {
      matcher: "/store/auctions/:id/bids",
      method: "POST",
      middlewares: [requireCustomerAuth],
    },
    {
      matcher: "/store/auctions/:id/buy-now",
      method: "POST",
      middlewares: [requireCustomerAuth],
    },
    {
      matcher: "/store/customers/me/bids",
      method: "GET",
      middlewares: [requireCustomerAuth],
    },
    {
      matcher: "/store/customers/me/entry-fees",
      method: "GET",
      middlewares: [requireCustomerAuth],
    },
    {
      matcher: "/store/auctions/:id/confirm-receipt",
      method: "POST",
      middlewares: [requireCustomerAuth],
    },
    {
      matcher: "/store/customers/me/disputes",
      method: "GET",
      middlewares: [requireCustomerAuth],
    },
    // Store — winner/seller actions (accept both actor types)
    {
      matcher: "/store/auctions/:id/winner-contact",
      method: "GET",
      middlewares: [allowCustomerOrSeller, requireCustomerOrSellerAuth],
    },
    {
      matcher: "/store/auctions/:id/disputes",
      method: "POST",
      middlewares: [allowCustomerOrSeller, requireCustomerOrSellerAuth],
    },
  ],
})
