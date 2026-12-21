import { PlusMini } from "@medusajs/icons"
import {
  Badge,
  Button,
  Container,
  Heading,
  Table,
  Text,
} from "@medusajs/ui"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { NoRecords } from "../../../components/common/empty-table-content"
import { TableSkeleton } from "../../../components/common/skeleton"
import { Thumbnail } from "../../../components/common/thumbnail"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useAuctions, useProducts } from "../../../hooks/api"
import { useDate } from "../../../hooks/use-date"
import { AuctionCountdown } from "../components/auction-countdown"
import { AuctionStatusBadge } from "../components/auction-status-badge"
import { formatEgp, getAuctionErrorKey } from "../utils"

const WIDGETS = { before: [], after: [] }

export const AuctionList = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { getFullDate } = useDate()

  const { auctions, isLoading, isError, error } = useAuctions({ limit: 100 })
  const { products } = useProducts({
    limit: 100,
    fields: "+thumbnail,*categories,+status",
  })

  const productMap = useMemo(() => {
    const map = new Map<string, any>()
    ;(products ?? []).forEach((product: any) => map.set(product.id, product))
    return map
  }, [products])

  if (isLoading) {
    return (
      <SingleColumnPage widgets={WIDGETS}>
        <Container className="p-0">
          <TableSkeleton
            rowCount={5}
            search={false}
            filters={false}
            orderBy={false}
            pagination={false}
            layout="fit"
          />
        </Container>
      </SingleColumnPage>
    )
  }

  if (isError) {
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

  return (
    <SingleColumnPage widgets={WIDGETS}>
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <Heading level="h2">{t("auctions.domain")}</Heading>
          <div className="flex items-center gap-x-2">
            <Button size="small" variant="secondary" asChild>
              <Link to="/auctions/tiers">{t("auctions.tiers.myPurchases")}</Link>
            </Button>
            <Button size="small" variant="primary" asChild>
              <Link to="/auctions/create">
                <PlusMini />
                {t("auctions.list.create")}
              </Link>
            </Button>
          </div>
        </div>

        {auctions.length === 0 ? (
          <NoRecords
            title={t("auctions.list.emptyTitle")}
            message={t("auctions.list.emptyDescription")}
            action={{
              to: "/auctions/create",
              label: t("auctions.list.create"),
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>{t("auctions.list.columns.product")}</Table.HeaderCell>
                  <Table.HeaderCell>{t("auctions.list.columns.status")}</Table.HeaderCell>
                  <Table.HeaderCell>{t("auctions.list.columns.currentPrice")}</Table.HeaderCell>
                  <Table.HeaderCell>{t("auctions.list.columns.bidCount")}</Table.HeaderCell>
                  <Table.HeaderCell>{t("auctions.list.columns.entryFee")}</Table.HeaderCell>
                  <Table.HeaderCell>{t("auctions.list.columns.endsAt")}</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {auctions.map((auction) => {
                  const product = productMap.get(auction.product_id)
                  return (
                    <Table.Row
                      key={auction.id}
                      className="cursor-pointer hover:bg-ui-bg-base-hover"
                      onClick={() => navigate(`/auctions/${auction.id}`)}
                    >
                      <Table.Cell>
                        <div className="flex items-center gap-x-3">
                          <Thumbnail
                            src={product?.thumbnail}
                            alt={product?.title ?? auction.product_id}
                            size="base"
                          />
                          <div className="flex flex-col">
                            <Text size="small" weight="plus" leading="compact">
                              {product?.title ?? auction.product_id}
                            </Text>
                            {auction.tier ? (
                              <div className="pt-1">
                                <Badge size="2xsmall" color="purple">
                                  {t("auctions.tierBadge")}
                                </Badge>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        <AuctionStatusBadge status={auction.status} />
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {formatEgp(auction.current_price)}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {auction.bid_count}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {formatEgp(auction.entry_fee)}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex flex-col">
                          <Text size="small" leading="compact">
                            <AuctionCountdown
                              status={auction.status}
                              startsAt={auction.starts_at}
                              endsAt={auction.ends_at}
                            />
                          </Text>
                          <Text
                            size="xsmall"
                            leading="compact"
                            className="text-ui-fg-subtle"
                          >
                            {getFullDate({ date: auction.ends_at, includeTime: true })}
                          </Text>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table>
          </div>
        )}
      </Container>
    </SingleColumnPage>
  )
}
