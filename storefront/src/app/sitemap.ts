import type { MetadataRoute } from "next"
import { listCategories } from "@/lib/data/categories"
import { listProducts } from "@/lib/data/products"

export const revalidate = 3600

// Only Egypt is live today. When more regions launch, derive this from
// listRegions() countries instead of hardcoding.
const LOCALE = "eg"

const baseUrl = (
  process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000"
).replace(/\/$/, "")

const buildTime = new Date()

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/${LOCALE}`,
      lastModified: buildTime,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/${LOCALE}/categories`,
      lastModified: buildTime,
      changeFrequency: "daily",
      priority: 0.9,
    },
  ]

  // A backend outage must not turn the sitemap into a 500. Categories and
  // products are attempted independently so one failure keeps the other.
  try {
    const { categories, parentCategories } = await listCategories({
      includeChildren: true,
    })
    const seen = new Set<string>()

    for (const category of [...parentCategories, ...categories]) {
      if (!category?.handle || seen.has(category.handle)) continue
      seen.add(category.handle)
      entries.push({
        url: `${baseUrl}/${LOCALE}/categories/${category.handle}`,
        lastModified: buildTime,
        changeFrequency: "daily",
        priority: 0.8,
      })
    }
  } catch {
    // Keep the static entries.
  }

  try {
    let pageParam = 1

    while (true) {
      const { response, nextPage } = await listProducts({
        pageParam,
        countryCode: LOCALE,
        queryParams: { limit: 100 },
        forceCache: true,
      })

      for (const product of response.products) {
        if (!product.handle) continue
        entries.push({
          url: `${baseUrl}/${LOCALE}/products/${product.handle}`,
          lastModified: product.updated_at || buildTime,
          changeFrequency: "daily",
          priority: 0.7,
        })
      }

      if (nextPage === null || nextPage <= pageParam) break
      pageParam = nextPage
    }
  } catch {
    // Keep the static entries.
  }

  return entries
}
