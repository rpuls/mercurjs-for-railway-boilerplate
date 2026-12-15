import { liteClient as algoliasearch } from "algoliasearch/lite"

const rawAlgoliaId = process.env.NEXT_PUBLIC_ALGOLIA_ID
const rawAlgoliaSearchKey = process.env.NEXT_PUBLIC_ALGOLIA_SEARCH_KEY

export const isAlgoliaConfigured = Boolean(
  rawAlgoliaId &&
    rawAlgoliaSearchKey &&
    rawAlgoliaId !== "supersecret" &&
    rawAlgoliaSearchKey !== "supersecret"
)

const algoliaId = rawAlgoliaId || "supersecret"
const algoliaSearchKey = rawAlgoliaSearchKey || "supersecret"

export const client = algoliasearch(algoliaId, algoliaSearchKey)
