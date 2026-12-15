"use client"

import { HttpTypes } from "@medusajs/types"

import { Chip } from "@/components/atoms"
import useUpdateSearchParams from "@/hooks/useUpdateSearchParams"
import { Hit } from "instantsearch.js"

const isDefaultOptionPlaceholder = (opt: HttpTypes.StoreProductOption) => {
  const title = opt.title?.trim().toLowerCase()
  const values = opt.values || []
  if (
    title === "default option" &&
    values.every(
      (v) => v.value?.trim().toLowerCase() === "default option value"
    )
  ) {
    return true
  }
  return false
}

export const ProductVariants = ({
  product,
  selectedVariant,
}: {
  product: HttpTypes.StoreProduct
  selectedVariant: Record<string, string>
}) => {
  const updateSearchParams = useUpdateSearchParams()

  const setOptionValue = (optionId: string, value: string) => {
    if (value) updateSearchParams(optionId, value)
  }

  const isSingleVariant = (product.variants?.length ?? 0) <= 1
  const visibleOptions = (product.options || []).filter((opt) => {
    if (isDefaultOptionPlaceholder(opt)) return false
    const values = opt.values || []
    if (isSingleVariant && values.length <= 1) return false
    return values.length > 0
  })

  if (!visibleOptions.length) {
    return null
  }

  return (
    <div className="my-4 space-y-2">
      {visibleOptions.map(
        ({ id, title, values }: HttpTypes.StoreProductOption) => (
          <div key={id}>
            <span className="label-md text-secondary">{title}: </span>
            <span className="label-md text-primary">
              {selectedVariant[title.toLowerCase()]}
            </span>
            <div className="flex gap-2 mt-2">
              {(values || []).map(
                ({
                  id,
                  value,
                }: Partial<Hit<HttpTypes.StoreProductOptionValue>>) => (
                  <Chip
                    key={id}
                    selected={selectedVariant[title.toLowerCase()] === value}
                    color={title === "Color"}
                    value={value}
                    onSelect={() =>
                      setOptionValue(title.toLowerCase(), value || "")
                    }
                  />
                )
              )}
            </div>
          </div>
        )
      )}
    </div>
  )
}
