import LocalizedClientLink from "@/components/molecules/LocalizedLink/LocalizedLink"
import Image from "next/image"

const CATEGORY_IMAGES: Record<string, string> = {
  phones: "/images/categories/phones.jpg",
  apple: "/images/categories/apple.jpg",
  iphone: "/images/categories/apple.jpg",
  samsung: "/images/categories/samsung.jpg",
  xiaomi: "/images/categories/xiaomi.jpg",
  google: "/images/categories/google.jpg",
  pixel: "/images/categories/google.jpg",
}

export function CategoryCard({
  category,
}: {
  category: { name: string; handle: string; href?: string }
}) {
  const imageSrc =
    CATEGORY_IMAGES[category.handle.toLowerCase()] ||
    "/images/categories/phones.jpg"

  return (
    <LocalizedClientLink
      href={category.href || `/categories/${category.handle}`}
      className="relative flex flex-col items-center justify-between border rounded-sm bg-component transition-all hover:border-primary p-3 mr-4 w-[233px] aspect-square"
    >
      <div className="flex relative aspect-square overflow-hidden w-[184px] rounded-sm">
        <Image
          loading="lazy"
          src={imageSrc}
          alt={`category - ${category.name}`}
          width={200}
          height={200}
          sizes="(min-width: 1024px) 200px, 40vw"
          className="object-cover w-full h-full"
        />
      </div>
      <h3 className="w-full text-center label-lg text-primary pt-1">
        {category.name}
      </h3>
    </LocalizedClientLink>
  )
}
