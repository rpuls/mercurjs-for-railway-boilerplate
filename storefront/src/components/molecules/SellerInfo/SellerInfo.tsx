import { StarRating } from "@/components/atoms"
import { SellerAvatar } from "@/components/cells/SellerAvatar/SellerAvatar"
import { SellerProps } from "@/types/seller"
import { SellerReview } from "../SellerReview/SellerReview"

export const SellerInfo = ({
  seller,
  header = false,
}: {
  seller: SellerProps
  header?: boolean
}) => {
  const { photo, name, reviews } = seller

  const validReviews = reviews?.filter((rev) => rev !== null) ?? []
  const reviewCount = validReviews.length

  const rating =
    reviewCount > 0
      ? validReviews.reduce((sum, r) => sum + (r?.rating || 0), 0) / reviewCount
      : 0

  return (
    <div className="flex gap-4 w-full items-center">
      <div className="relative h-12 w-12 overflow-hidden rounded-sm flex-shrink-0">
        <SellerAvatar photo={photo} size={56} alt={name} />
      </div>
      <div className="w-[90%]">
        <h3 className="heading-sm text-primary">{name}</h3>
        {reviewCount > 0 && (
          <>
            <div className="flex items-center gap-2 border-b pb-4 mt-1">
              <StarRating starSize={16} rate={rating} />
              <span className="text-md text-secondary">
                {reviewCount} {reviewCount === 1 ? "review" : "reviews"}
              </span>
            </div>
            {!header && (
              <div className="mt-4">
                {validReviews.slice(-3).map((review) => (
                  <SellerReview key={review.id} review={review} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
