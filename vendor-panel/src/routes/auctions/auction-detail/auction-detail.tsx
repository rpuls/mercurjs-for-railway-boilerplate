import {
  Alert,
  Badge,
  Button,
  Container,
  Heading,
  Table,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"

import { SectionRow } from "../../../components/common/section"
import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { Thumbnail } from "../../../components/common/thumbnail"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useAuction,
  useCancelAuction,
  useConfirmAuctionReceipt,
  useMarkAuctionShipped,
  useProduct,
} from "../../../hooks/api"
import { useDate } from "../../../hooks/use-date"
import { AuctionCountdown } from "../components/auction-countdown"
import { AuctionStatusBadge } from "../components/auction-status-badge"
import { useNow } from "../hooks/use-now"
import { formatEgp, getAuctionErrorKey } from "../utils"

const WIDGETS = { before: [], after: [] }

const READ_ONLY_OUTCOME_STATUSES = [
  "draft",
  "ended",
  "winner_confirmed",
  "shipped",
  "completed",
  "no_sale",
  "reserve_not_met",
  "cancelled",
]

export const AuctionDetail = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const prompt = usePrompt()
  const { getFullDate } = useDate()
  const now = useNow(1000)

  const { auction, isLoading, isError, error } = useAuction(id!)
  const { product } = useProduct(
    auction?.product_id ?? "",
    { fields: "+thumbnail,+status" },
    { enabled: Boolean(auction?.product_id) }
  )

  const { mutateAsync: cancelAuction, isPending: isCancelling } =
    useCancelAuction(id!)
  const { mutateAsync: confirmReceipt, isPending: isConfirming } =
    useConfirmAuctionReceipt(id!)
  const { mutateAsync: markShipped, isPending: isMarkingShipped } =
    useMarkAuctionShipped(id!)

  if (isLoading) {
    return (
      <SingleColumnPage widgets={WIDGETS}>
        <SingleColumnPageSkeleton sections={3} />
      </SingleColumnPage>
    )
  }

  if (isError || !auction) {
    return (
      <SingleColumnPage widgets={WIDGETS}>
        <Container className="p-6">
          <Text size="small" className="text-ui-fg-subtle">
            {t(getAuctionErrorKey(error) as any)}
          </Text>
        </Container>
      </SingleColumnPage>
    )
  }

  const endsMs = new Date(auction.ends_at).getTime()
  const originalEndsMs = auction.original_ends_at
    ? new Date(auction.original_ends_at).getTime()
    : endsMs
  const extensionMs = Math.max(0, endsMs - originalEndsMs)
  const isExtended =
    extensionMs > 1000 || Number(auction.extension_seconds_used ?? 0) > 0
  const extensionMinutes = Math.max(1, Math.round(extensionMs / 60000))

  const livePastEnd = auction.status === "live" && now >= endsMs
  const canCancel =
    auction.status === "scheduled" ||
    (auction.status === "live" && !livePastEnd)

  const bids = auction.bids ?? []
  const winnerContact = auction.winner_contact

  const handleCancel = async () => {
    const confirmed = await prompt({
      title: t("auctions.detail.cancelConfirmTitle"),
      description: t("auctions.detail.cancelConfirmDescription"),
      confirmText: t("auctions.detail.cancelAuction"),
      cancelText: t("actions.cancel"),
    })

    if (!confirmed) {
      return
    }

    await cancelAuction(undefined, {
      onSuccess: () => {
        toast.success(t("auctions.detail.cancelSuccess"))
      },
      onError: (cancelError) => {
        toast.error(t(getAuctionErrorKey(cancelError) as any))
      },
    })
  }

  const handleConfirmReceipt = async () => {
    await confirmReceipt(undefined, {
      onSuccess: () => {
        toast.success(t("auctions.detail.winner.confirmSuccess"))
      },
      onError: (confirmError) => {
        toast.error(t(getAuctionErrorKey(confirmError) as any))
      },
    })
  }

  const handleMarkShipped = async () => {
    await markShipped(undefined, {
      onSuccess: () => {
        toast.success(t("auctions.detail.winner.markShippedSuccess"))
      },
      onError: (shippedError) => {
        toast.error(t(getAuctionErrorKey(shippedError) as any))
      },
    })
  }

  const incrementAmount = auction.increment ?? auction.custom_increment ?? 0

  return (
    <SingleColumnPage widgets={WIDGETS}>
      <div className="flex flex-col gap-y-3">
        {livePastEnd ? (
          <Alert variant="warning">{t("auctions.detail.awaitingCloseNotice")}</Alert>
        ) : null}
        {isExtended ? (
          <Alert variant="info">
            {t("auctions.detail.extensionNotice", {
              minutes: extensionMinutes,
              date: getFullDate({
                date: auction.original_ends_at ?? auction.ends_at,
                includeTime: true,
              }),
            })}
          </Alert>
        ) : null}

        <Container className="divide-y p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
            <div className="flex items-center gap-x-4">
              <Thumbnail
                src={(product as any)?.thumbnail}
                alt={(product as any)?.title ?? auction.product_id}
                size="large"
              />
              <div className="flex flex-col gap-y-2">
                <Heading level="h2">
                  {(product as any)?.title ?? auction.product_id}
                </Heading>
                <div className="flex flex-wrap items-center gap-2">
                  <AuctionStatusBadge status={auction.status} />
                  {auction.tier ? (
                    <Badge color="purple" size="xsmall">
                      {t("auctions.tierBadge")}
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-x-2">
              <Button size="small" variant="secondary" asChild>
                <Link to={`/auctions/tiers?auction_id=${auction.id}`}>
                  {t("auctions.detail.promote")}
                </Link>
              </Button>
              <Button size="small" variant="secondary" asChild>
                <Link to="/auctions">{t("auctions.detail.backToList")}</Link>
              </Button>
            </div>
          </div>

          <SectionRow
            title={t("auctions.detail.fields.status")}
            value={t(`auctions.status.${auction.status}`)}
          />
          <SectionRow
            title={t("auctions.detail.fields.startingPrice")}
            value={formatEgp(auction.starting_price)}
          />
          <SectionRow
            title={t("auctions.detail.fields.currentPrice")}
            value={formatEgp(auction.current_price)}
          />
          <SectionRow
            title={t("auctions.detail.reservePrivate")}
            value={
              auction.reserve_price === null ||
              auction.reserve_price === undefined
                ? t("auctions.detail.notSet")
                : formatEgp(auction.reserve_price)
            }
          />
          <SectionRow
            title={t("auctions.detail.fields.buyNow")}
            value={
              auction.buy_now_price === null ||
              auction.buy_now_price === undefined
                ? t("auctions.detail.notSet")
                : `${formatEgp(auction.buy_now_price)}${
                    auction.bid_count > 0
                      ? ` (${t("auctions.detail.buyNowUnavailable")})`
                      : ""
                  }`
            }
          />
          <SectionRow
            title={t("auctions.detail.fields.entryFee")}
            value={`${formatEgp(auction.entry_fee)} · ${t(
              "auctions.detail.vatIncluded"
            )}`}
          />
          <SectionRow
            title={t("auctions.detail.fields.increment")}
            value={t("auctions.detail.incrementValue", {
              mode: t(`auctions.create.incrementMode.${auction.increment_mode}`),
              amount: formatEgp(incrementAmount),
            })}
          />
          <SectionRow
            title={t("auctions.detail.fields.paymentArrangement")}
            value={t(
              `auctions.create.paymentArrangement.${auction.payment_arrangement}`
            )}
          />
          <SectionRow
            title={t("auctions.detail.fields.shippingFee")}
            value={
              auction.shipping_fee === null ||
              auction.shipping_fee === undefined
                ? t("auctions.detail.notSet")
                : `${formatEgp(auction.shipping_fee)} · ${t(
                    "auctions.detail.shippingBuyerPays"
                  )}`
            }
          />
          <SectionRow
            title={t("auctions.detail.fields.startsAt")}
            value={
              <div className="flex flex-col gap-y-1">
                <span>
                  {getFullDate({ date: auction.starts_at, includeTime: true })}
                </span>
                {auction.status === "scheduled" ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    <AuctionCountdown
                      status={auction.status}
                      startsAt={auction.starts_at}
                      endsAt={auction.ends_at}
                      variant="full"
                    />
                  </Text>
                ) : null}
              </div>
            }
          />
          <SectionRow
            title={t("auctions.detail.fields.endsAt")}
            value={
              <div className="flex flex-col gap-y-1">
                <span>
                  {getFullDate({ date: auction.ends_at, includeTime: true })}
                </span>
                {auction.status === "live" ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    <AuctionCountdown
                      status={auction.status}
                      startsAt={auction.starts_at}
                      endsAt={auction.ends_at}
                      variant="full"
                    />
                  </Text>
                ) : null}
              </div>
            }
          />
          {auction.shipped_at ? (
            <SectionRow
              title={t("auctions.detail.fields.shippedAt")}
              value={getFullDate({
                date: auction.shipped_at,
                includeTime: true,
              })}
            />
          ) : null}
          <SectionRow
            title={t("auctions.detail.fields.antiSniping")}
            value={
              auction.anti_sniping_enabled
                ? t("auctions.detail.antiSnipingOn")
                : t("auctions.detail.antiSnipingOff")
            }
          />
        </Container>

        {canCancel ? (
          <Container className="p-0">
            <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-4">
              <div className="flex max-w-xl flex-col gap-y-1">
                <Heading level="h2">
                  {t("auctions.detail.actionsTitle")}
                </Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t("auctions.detail.cancelDescription")}
                </Text>
              </div>
              <Button
                size="small"
                variant="danger"
                onClick={handleCancel}
                isLoading={isCancelling}
              >
                {t("auctions.detail.cancelAuction")}
              </Button>
            </div>
          </Container>
        ) : null}

        {auction.status === "winner_pending" ? (
          <Container className="divide-y p-0">
            <div className="flex flex-col gap-y-1 px-6 py-4">
              <Heading level="h2">{t("auctions.detail.winner.title")}</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {t("auctions.detail.winner.confirmReceiptHint")}
              </Text>
            </div>
            {winnerContact ? (
              <div className="grid grid-cols-1 gap-4 px-6 py-4 md:grid-cols-3">
                <div className="flex flex-col gap-y-1">
                  <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">
                    {t("auctions.detail.winner.name")}
                  </Text>
                  <Text size="small">
                    {winnerContact.name ?? t("auctions.detail.winner.unnamed")}
                  </Text>
                </div>
                <div className="flex flex-col gap-y-1">
                  <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">
                    {t("auctions.detail.winner.email")}
                  </Text>
                  <Text size="small">{winnerContact.email ?? "-"}</Text>
                </div>
                <div className="flex flex-col gap-y-1">
                  <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">
                    {t("auctions.detail.winner.phone")}
                  </Text>
                  <Text size="small">{winnerContact.phone ?? "-"}</Text>
                </div>
              </div>
            ) : (
              <div className="px-6 py-4">
                <Text size="small" className="text-ui-fg-subtle">
                  {t("auctions.detail.winner.noContact")}
                </Text>
              </div>
            )}
            <div className="flex items-center justify-end px-6 py-4">
              <Button
                size="small"
                variant="primary"
                onClick={handleConfirmReceipt}
                isLoading={isConfirming}
              >
                {t("auctions.detail.winner.confirmReceipt")}
              </Button>
            </div>
          </Container>
        ) : null}

        {auction.status === "winner_confirmed" ? (
          <Container className="p-0">
            <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-4">
              <div className="flex max-w-xl flex-col gap-y-1">
                <Heading level="h2">
                  {t("auctions.detail.winner.title")}
                </Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t("auctions.detail.winner.markShippedHint")}
                </Text>
              </div>
              <Button
                size="small"
                variant="primary"
                onClick={handleMarkShipped}
                isLoading={isMarkingShipped}
              >
                {t("auctions.detail.winner.markShipped")}
              </Button>
            </div>
          </Container>
        ) : null}

        {READ_ONLY_OUTCOME_STATUSES.includes(auction.status) ? (
          <Container className="p-0">
            <div className="flex flex-col gap-y-1 px-6 py-4">
              <Heading level="h2">{t("auctions.detail.outcome.title")}</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {t(`auctions.detail.outcome.${auction.status}` as any)}
              </Text>
            </div>
          </Container>
        ) : null}

        <Container className="divide-y p-0">
          <div className="flex items-center justify-between px-6 py-4">
            <Heading level="h2">{t("auctions.detail.bidsTitle")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {t("auctions.detail.bidCount", { total: auction.bid_count })}
            </Text>
          </div>
          {bids.length === 0 ? (
            <div className="px-6 py-8 text-center">
              <Text size="small" className="text-ui-fg-subtle">
                {t("auctions.detail.noBids")}
              </Text>
            </div>
          ) : (
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>
                    {t("auctions.detail.bidColumns.bidder")}
                  </Table.HeaderCell>
                  <Table.HeaderCell>
                    {t("auctions.detail.bidColumns.amount")}
                  </Table.HeaderCell>
                  <Table.HeaderCell>
                    {t("auctions.detail.bidColumns.time")}
                  </Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {bids.map((bid) => (
                  <Table.Row key={bid.id}>
                    <Table.Cell>
                      <Text size="small" leading="compact">
                        {bid.bidder_label}
                      </Text>
                    </Table.Cell>
                    <Table.Cell>
                      <Text size="small" leading="compact">
                        {formatEgp(bid.amount)}
                      </Text>
                    </Table.Cell>
                    <Table.Cell>
                      <Text size="small" leading="compact">
                        {getFullDate({ date: bid.created_at, includeTime: true })}
                      </Text>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          )}
        </Container>
      </div>
    </SingleColumnPage>
  )
}
