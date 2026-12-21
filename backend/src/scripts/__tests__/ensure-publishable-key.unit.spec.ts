import type { ExecArgs } from "@medusajs/framework/types"
import {
  createApiKeysWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"

import ensurePublishableKey from "../ensure-publishable-key"
import { createSalesChannel } from "../seed/seed-functions"

jest.mock("@medusajs/framework/utils", () => ({
  ContainerRegistrationKeys: {
    LOGGER: "logger",
    QUERY: "query",
  },
  Modules: {
    API_KEY: "api_key",
  },
}))

jest.mock("@medusajs/medusa/core-flows", () => ({
  createApiKeysWorkflow: jest.fn(),
  linkSalesChannelsToApiKeyWorkflow: jest.fn(),
}))

jest.mock("../seed/seed-functions", () => ({
  createSalesChannel: jest.fn(),
}))

const mockedCreateSalesChannel = jest.mocked(createSalesChannel)
const mockedCreateApiKeysWorkflow = jest.mocked(createApiKeysWorkflow)
const mockedLinkWorkflow = jest.mocked(linkSalesChannelsToApiKeyWorkflow)

function createContainer({
  keys,
  linkedChannels = [],
}: {
  keys: { id: string }[]
  linkedChannels?: { id: string; name: string }[]
}) {
  const logger = { info: jest.fn() }
  const apiKeyService = { listApiKeys: jest.fn().mockResolvedValue(keys) }
  const query = {
    graph: jest.fn().mockResolvedValue({
      data: [{ id: keys[0]?.id, sales_channels: linkedChannels }],
    }),
  }
  const container = {
    resolve: jest.fn((token: string) => {
      if (token === "logger") {
        return logger
      }
      if (token === "api_key") {
        return apiKeyService
      }
      if (token === "query") {
        return query
      }
      throw new Error(`Unexpected token: ${token}`)
    }),
  }

  return {
    container,
    logger,
    apiKeyService,
    query,
  } as unknown as {
    container: ExecArgs["container"]
    logger: { info: jest.Mock }
    apiKeyService: { listApiKeys: jest.Mock }
    query: { graph: jest.Mock }
  }
}

describe("ensurePublishableKey", () => {
  const linkRun = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    linkRun.mockResolvedValue({ result: undefined })
    mockedLinkWorkflow.mockReturnValue({ run: linkRun } as never)
    mockedCreateSalesChannel.mockResolvedValue({
      id: "sc_default",
      name: "Default Sales Channel",
    } as never)
  })

  it("creates a new key and links Default Sales Channel", async () => {
    const createKeysRun = jest.fn().mockResolvedValue({
      result: [{ id: "pk_new" }],
    })
    mockedCreateApiKeysWorkflow.mockReturnValue({ run: createKeysRun } as never)
    const { container } = createContainer({ keys: [] })

    await ensurePublishableKey({ container } as ExecArgs)

    expect(mockedCreateSalesChannel).toHaveBeenCalledWith(container)
    expect(createKeysRun).toHaveBeenCalledTimes(1)
    expect(linkRun).toHaveBeenCalledWith({
      input: { id: "pk_new", add: ["sc_default"] },
    })
  })

  it("does not add links to an existing key linked only to Bidroom Egypt", async () => {
    const { container, query } = createContainer({
      keys: [{ id: "pk_existing" }],
      linkedChannels: [{ id: "sc_egypt", name: "Bidroom Egypt" }],
    })

    await ensurePublishableKey({ container } as ExecArgs)

    expect(mockedCreateSalesChannel).not.toHaveBeenCalled()
    expect(mockedCreateApiKeysWorkflow).not.toHaveBeenCalled()
    expect(query.graph).toHaveBeenCalledWith(
      expect.objectContaining({ filters: { id: "pk_existing" } })
    )
    expect(linkRun).not.toHaveBeenCalled()
  })

  it("unlinks Default Sales Channel when the key is linked to Default plus another channel", async () => {
    const { container } = createContainer({
      keys: [{ id: "pk_existing" }],
      linkedChannels: [
        { id: "sc_default", name: "Default Sales Channel" },
        { id: "sc_egypt", name: "Bidroom Egypt" },
      ],
    })

    await ensurePublishableKey({ container } as ExecArgs)

    expect(linkRun).toHaveBeenCalledTimes(1)
    expect(linkRun).toHaveBeenCalledWith({
      input: { id: "pk_existing", remove: ["sc_default"] },
    })
  })

  it("leaves an existing key linked only to Default Sales Channel untouched", async () => {
    const { container } = createContainer({
      keys: [{ id: "pk_existing" }],
      linkedChannels: [{ id: "sc_default", name: "Default Sales Channel" }],
    })

    await ensurePublishableKey({ container } as ExecArgs)

    expect(linkRun).not.toHaveBeenCalled()
  })

  it("does not add channel links to an existing key with no links", async () => {
    const { container } = createContainer({
      keys: [{ id: "pk_existing" }],
      linkedChannels: [],
    })

    await ensurePublishableKey({ container } as ExecArgs)

    expect(linkRun).not.toHaveBeenCalled()
  })
})
