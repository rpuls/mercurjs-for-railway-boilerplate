import { ProductPageAccordion } from "@/components/molecules"

export const ProductDetailsShipping = () => {
  return (
    <ProductPageAccordion heading="Delivery & Returns" defaultOpen={false}>
      <div className="product-details">
        <ul>
          <li>
            Delivery across Egypt is arranged by the seller after order
            confirmation. Shipping fees and estimated delivery timelines vary by
            governorate and courier.
          </li>
          <li>
            Returns and buyer protection follow BidRoom platform policy. Items
            must match the listed condition, battery health, and included
            accessories described by the seller.
          </li>
        </ul>
      </div>
    </ProductPageAccordion>
  )
}
