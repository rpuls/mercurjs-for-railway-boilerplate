import type { ExecArgs } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"

import { createSalesChannel } from "./seed/seed-functions"

const DEFAULT_SALES_CHANNEL_NAME = "Default Sales Channel"

export default async function ensurePublishableKey({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const apiKeyService = container.resolve(Modules.API_KEY)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  let [key] = await apiKeyService.listApiKeys({ type: "publishable" })

  if (!key) {
    const salesChannel = await createSalesChannel(container)
    const {
      result: [createdKey],
    } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title: "Default publishable key",
            type: "publishable",
            created_by: "",
          },
        ],
      },
    })
    key = createdKey

    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: {
        id: key.id,
        add: [salesChannel.id],
      },
    })

    logger.info(
      `Created publishable API key and linked it to ${DEFAULT_SALES_CHANNEL_NAME}: ${key.id}`
    )
    return
  }

  const {
    data: [keyWithChannels],
  } = await query.graph({
    entity: "api_key",
    fields: ["id", "sales_channels.id", "sales_channels.name"],
    filters: { id: key.id },
  })
  const linkedChannels = (keyWithChannels?.sales_channels ?? []).flatMap(
    (channel) => (channel ? [channel] : [])
  )
  const defaultSalesChannel = linkedChannels.find(
    (channel) => channel.name === DEFAULT_SALES_CHANNEL_NAME
  )

  if (defaultSalesChannel && linkedChannels.length > 1) {
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: {
        id: key.id,
        remove: [defaultSalesChannel.id],
      },
    })
    logger.info(
      `Unlinked ${DEFAULT_SALES_CHANNEL_NAME} from existing publishable API key: ${key.id}`
    )
  }

  logger.info(`Publishable API key is ready: ${key.id}`)
}
