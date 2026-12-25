import { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { fetchSellerByAuthActorId } from "@mercurjs/framework"
import { unauthorized } from "../modules/auction/helpers"
import { dispatchAuctionNotifications } from "../modules/auction/notifications"
import AuctionModuleService from "../modules/auction/service"

export function getAuctionService(req: MedusaRequest): AuctionModuleService {
  return req.scope.resolve<AuctionModuleService>("auction")
}

export async function emitAuctionEvent(
  req: MedusaRequest,
  name: string,
  data: Record<string, any>
): Promise<void> {
  const eventBus = req.scope.resolve<any>(Modules.EVENT_BUS)
  await eventBus.emit({ name, data })
}

/**
 * Awaits notification dispatch from request-scoped services (used by routes
 * whose transitions also emit events; subscribers remain the general path).
 */
export async function dispatchAuctionNotificationsForRequest(
  req: MedusaRequest,
  records: any[] | undefined | null
): Promise<void> {
  if (!records || !records.length) return
  await dispatchAuctionNotifications(req.scope as any, records)
}

export async function emitAuctionEvents(
  req: MedusaRequest,
  events: { name: string; data: Record<string, any> }[] | undefined | null
): Promise<void> {
  if (!events || !events.length) return
  for (const event of events) {
    await emitAuctionEvent(req, event.name, event.data)
  }
}

export function getAuthActor(req: MedusaRequest): {
  actor_type: string
  actor_id: string
} | null {
  const authContext = (req as any).auth_context
  if (
    authContext &&
    typeof authContext.actor_type === "string" &&
    typeof authContext.actor_id === "string" &&
    authContext.actor_id
  ) {
    return {
      actor_type: authContext.actor_type,
      actor_id: authContext.actor_id,
    }
  }
  return null
}

export function requireCustomerActor(req: MedusaRequest): { customer_id: string } {
  const actor = getAuthActor(req)
  if (!actor || actor.actor_type !== "customer") {
    throw unauthorized()
  }
  return { customer_id: actor.actor_id }
}

/**
 * Resolves the seller that owns the current vendor session. Vendor routes are
 * authenticated by Mercur's seller auth; this helper turns the auth actor into
 * the seller row and rejects unauthenticated or unregistered sessions.
 */
export async function requireVendorSeller(
  req: MedusaRequest
): Promise<{ seller_id: string; actor_id: string }> {
  const actor = getAuthActor(req)
  if (!actor) {
    throw unauthorized()
  }
  const seller = await fetchSellerByAuthActorId(actor.actor_id, req.scope, ["id"])
  if (!seller?.id) {
    throw unauthorized()
  }
  return { seller_id: seller.id, actor_id: actor.actor_id }
}
