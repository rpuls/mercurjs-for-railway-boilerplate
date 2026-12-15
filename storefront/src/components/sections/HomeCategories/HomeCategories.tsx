import { Carousel } from "@/components/cells"
import { CategoryCard } from "@/components/organisms"
import { sdk } from "@/lib/config"
import { HttpTypes } from "@medusajs/types"

const LEGACY_FASHION_HANDLES = new Set([
  "sneakers",
  "sandals",
  "boots",
  "sport",
  "menswear",
  "womenswear",
  "clothing",
  "footwear",
  "bags",
  "shirts",
  "t-shirts",
  "sweatshirts",
  "pants",
  "merch",
])

type CategoryTile = {
  id: string
  name: string
  handle: string
  href?: string
}

const FALLBACK_CATEGORIES: CategoryTile[] = [
  {
    id: "phones",
    name: "Phones",
    handle: "phones",
    href: "/categories",
  },
]

async function getHomeCategories(): Promise<CategoryTile[]> {
  try {
    const { product_categories } = await sdk.client.fetch<{
      product_categories: HttpTypes.StoreProductCategory[]
    }>("/store/product-categories", {
      query: {
        fields: "id,handle,name,rank,parent_category_id,*category_children",
        limit: 50,
      },
      cache: "no-cache",
    })

    const valid = (product_categories || []).filter(
      (cat) =>
        cat.handle &&
        cat.name &&
        !LEGACY_FASHION_HANDLES.has(cat.handle.toLowerCase())
    )

    if (!valid.length) {
      return FALLBACK_CATEGORIES
    }

    const phonesRoot = valid.find(
      (cat) =>
        cat.handle.toLowerCase() === "phones" ||
        cat.name.toLowerCase() === "phones"
    )

    const ordered: CategoryTile[] = []
    const seen = new Set<string>()

    const pushTile = (cat: { id: string; name: string; handle: string }) => {
      if (
        !cat.handle ||
        seen.has(cat.handle) ||
        LEGACY_FASHION_HANDLES.has(cat.handle.toLowerCase())
      ) {
        return
      }
      seen.add(cat.handle)
      ordered.push({
        id: cat.id,
        name: cat.name,
        handle: cat.handle,
      })
    }

    if (phonesRoot) {
      pushTile(phonesRoot)
      for (const child of phonesRoot.category_children || []) {
        pushTile(child)
      }
    }

    for (const cat of valid) {
      pushTile(cat)
    }

    return ordered.length ? ordered : FALLBACK_CATEGORIES
  } catch {
    return FALLBACK_CATEGORIES
  }
}

export const HomeCategories = async ({ heading }: { heading: string }) => {
  const categories = await getHomeCategories()

  return (
    <section className="bg-primary py-8 w-full">
      <div className="mb-6">
        <h2 className="heading-lg text-primary uppercase">{heading}</h2>
      </div>
      <Carousel
        items={categories.map((category) => (
          <CategoryCard key={category.id} category={category} />
        ))}
      />
    </section>
  )
}
