import LocalizedClientLink from "@/components/molecules/LocalizedLink/LocalizedLink"

export default function ResetPasswordLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <header>
        <div className="relative w-full py-2 lg:px-8 px-4">
          <div className="flex items-center justify-center pl-4 lg:pl-0 w-full">
            <LocalizedClientLink
              href="/"
              className="text-primary text-3xl lg:text-[32px] font-extrabold tracking-tight leading-none"
            >
              BidRoom
            </LocalizedClientLink>
          </div>
        </div>
      </header>
      {children}
    </>
  )
}
