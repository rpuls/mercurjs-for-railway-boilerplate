import { ProductDetailsPage } from "@/components/sections"
import { listProducts } from "@/lib/data/products"
import { generateProductMetadata, getProductUrl } from "@/lib/helpers/seo"
import { HttpTypes } from "@medusajs/types"
import type { Metadata } from "next"
import { cache } from "react"

// Shared by generateMetadata and the page so the product is fetched once.
const getProduct = cache(async (handle: string, locale: string) =>
  listProducts({
    countryCode: locale,
    queryParams: { handle: [handle], limit: 1 },
    forceCache: true,
  }).then(({ response }) => response.products[0])
)

const buildProductJsonLd = (
  product: HttpTypes.StoreProduct,
  url: string
) => {
  const calculatedPrice = product.variants?.[0]?.calculated_price
  const inStock = (product.variants || []).some((variant) =>
    variant.manage_inventory === false
      ? true
      : (variant.inventory_quantity ?? 0) > 0
  )

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    image: product.thumbnail || undefined,
    description: product.description || undefined,
    ...(calculatedPrice?.calculated_amount != null
      ? {
          offers: {
            "@type": "Offer",
            price: calculatedPrice.calculated_amount,
            priceCurrency: calculatedPrice.currency_code?.toUpperCase(),
            availability: `https://schema.org/${
              inStock ? "InStock" : "OutOfStock"
            }`,
            url,
          },
        }
      : {}),
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string; locale: string }>
}): Promise<Metadata> {
  const { handle, locale } = await params

  const product = await getProduct(handle, locale)

  return generateProductMetadata(product, locale)
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ handle: string; locale: string }>
}) {
  const { handle, locale } = await params

  const product = await getProduct(handle, locale)
  const canonical = await getProductUrl(handle, locale)

  return (
    <main className="container">
      {product && (
        <script
          id="ld-product"
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(buildProductJsonLd(product, canonical)).replace(
              /</g,
              "\\u003c"
            ),
          }}
        />
      )}
      <ProductDetailsPage handle={handle} locale={locale} />
    </main>
  )
}
