"use client"

import { Button } from "@/components/atoms"
import { Modal } from "@/components/molecules"
import LocalizedClientLink from "@/components/molecules/LocalizedLink/LocalizedLink"
import { getAuctionStrings } from "@/lib/auction-strings"

export const SignInModal = ({
  locale,
  returnPath,
  onClose,
}: {
  locale?: string
  returnPath: string
  onClose: () => void
}) => {
  const strings = getAuctionStrings(locale)
  const query = `?returnTo=${encodeURIComponent(returnPath)}`

  return (
    <Modal heading={strings.signIn.title} onClose={onClose}>
      <div className="px-4 pb-4 space-y-4">
        <p className="text-md text-secondary">{strings.signIn.body}</p>
        <div className="flex flex-col gap-2">
          <LocalizedClientLink href={`/user${query}`} className="w-full">
            <Button className="w-full uppercase py-3" size="large">
              {strings.signIn.signIn}
            </Button>
          </LocalizedClientLink>
          <LocalizedClientLink
            href={`/user/register${query}`}
            className="w-full"
          >
            <Button
              variant="tonal"
              className="w-full uppercase py-3"
              size="large"
            >
              {strings.signIn.register}
            </Button>
          </LocalizedClientLink>
        </div>
      </div>
    </Modal>
  )
}
