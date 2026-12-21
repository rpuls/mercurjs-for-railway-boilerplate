import {
  Alert,
  Button,
  Container,
  Heading,
  Input,
  RadioGroup,
  Select,
  StatusBadge,
  Table,
  Text,
  toast,
} from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"

import { Form } from "../../../components/common/form"
import { SectionRow } from "../../../components/common/section"
import { TableSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useAuctions,
  useProducts,
  useRequestTierPurchase,
  useTierPurchases,
} from "../../../hooks/api"
import type {
  RequestTierPurchaseResponse,
  TierDurationKind,
  TierValue,
} from "../../../hooks/api/auctions"
import { useDate } from "../../../hooks/use-date"
import {
  formatEgp,
  getAuctionErrorCode,
  getAuctionErrorKey,
  tierPurchaseStatusColor,
} from "../utils"

const WIDGETS = { before: [], after: [] }

type TierFormValues = {
  auction_id: string
  tier: "1" | "2" | "3"
  duration_kind: TierDurationKind
  transfer_reference: string
}

const TIER_VALUES: ("1" | "2" | "3")[] = ["1", "2", "3"]
const DURATION_VALUES: TierDurationKind[] = ["per_auction", "24h", "72h", "7d"]

export const TierPurchasePage = () => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const [searchParams] = useSearchParams()
  const fixedAuctionId = searchParams.get("auction_id") || ""
  const fixedProductId = searchParams.get("product_id") || ""
  const hasFixedTarget = Boolean(fixedAuctionId || fixedProductId)

  const [result, setResult] = useState<RequestTierPurchaseResponse | null>(null)

  const { auctions } = useAuctions({ limit: 100 })
  const { products } = useProducts({
    limit: 100,
    fields: "+thumbnail,*categories,+status",
  })
  const {
    tier_purchases,
    isLoading: isPurchasesLoading,
    isError: isPurchasesError,
    error: purchasesError,
  } = useTierPurchases({ limit: 100 })
  const { mutateAsync, isPending } = useRequestTierPurchase()

  const productMap = useMemo(() => {
    const map = new Map<string, any>()
    ;(products ?? []).forEach((product: any) => map.set(product.id, product))
    return map
  }, [products])

  const auctionMap = useMemo(() => {
    const map = new Map<string, any>()
    auctions.forEach((auction) => map.set(auction.id, auction))
    return map
  }, [auctions])

  const form = useForm<TierFormValues>({
    defaultValues: {
      auction_id: fixedAuctionId,
      tier: "1",
      duration_kind: "per_auction",
      transfer_reference: "",
    },
  })

  const getProductTitle = (productId: string | null | undefined) => {
    if (!productId) return null
    const product = productMap.get(productId)
    return product?.title ?? productId
  }

  const fixedTargetTitle = fixedAuctionId
    ? getProductTitle(auctionMap.get(fixedAuctionId)?.product_id) ??
      fixedAuctionId
    : getProductTitle(fixedProductId) ?? fixedProductId

  const handleSubmit = form.handleSubmit(async (values) => {
    form.clearErrors()
    let hasError = false

    if (!hasFixedTarget && !values.auction_id) {
      form.setError("auction_id", {
        type: "manual",
        message: t("auctions.errors.product_or_auction_required"),
      })
      hasError = true
    }

    if (!values.transfer_reference.trim()) {
      form.setError("transfer_reference", {
        type: "manual",
        message: t("auctions.errors.transfer_reference_required"),
      })
      hasError = true
    }

    if (!TIER_VALUES.includes(values.tier)) {
      form.setError("tier", {
        type: "manual",
        message: t("auctions.errors.invalid_tier"),
      })
      hasError = true
    }

    if (!DURATION_VALUES.includes(values.duration_kind)) {
      form.setError("duration_kind", {
        type: "manual",
        message: t("auctions.errors.invalid_duration_kind"),
      })
      hasError = true
    }

    if (hasError) {
      return
    }

    const payload = {
      ...(fixedAuctionId
        ? { auction_id: fixedAuctionId }
        : fixedProductId
        ? { product_id: fixedProductId }
        : { auction_id: values.auction_id }),
      tier: Number(values.tier) as TierValue,
      duration_kind: values.duration_kind,
      transfer_reference: values.transfer_reference.trim(),
    }

    await mutateAsync(payload, {
      onSuccess: (response) => {
        setResult(response)
        form.setValue("transfer_reference", "")
        toast.success(t("auctions.tiers.requestSuccess"))
      },
      onError: (error) => {
        const code = getAuctionErrorCode(error)
        const messageKey = getAuctionErrorKey(error)

        switch (code) {
          case "transfer_reference_required":
            form.setError("transfer_reference", {
              type: "manual",
              message: t(messageKey as any),
            })
            break
          case "invalid_tier":
            form.setError("tier", {
              type: "manual",
              message: t(messageKey as any),
            })
            break
          case "invalid_duration_kind":
            form.setError("duration_kind", {
              type: "manual",
              message: t(messageKey as any),
            })
            break
          case "auction_not_found":
          case "product_not_found":
          case "product_auction_mismatch":
          case "product_or_auction_required":
            if (!hasFixedTarget) {
              form.setError("auction_id", {
                type: "manual",
                message: t(messageKey as any),
              })
            } else {
              form.setError("root.serverError", {
                type: "manual",
                message: t(messageKey as any),
              })
            }
            break
          default:
            form.setError("root.serverError", {
              type: "manual",
              message: t(messageKey as any),
            })
        }
      },
    })
  })

  const rootError = form.formState.errors.root?.serverError?.message

  const getPurchaseTarget = (purchase: (typeof tier_purchases)[number]) => {
    const productId =
      purchase.product_id ??
      (purchase.auction_id
        ? auctionMap.get(purchase.auction_id)?.product_id
        : null)
    return getProductTitle(productId) ?? "-"
  }

  return (
    <SingleColumnPage widgets={WIDGETS}>
      <div className="flex flex-col gap-y-3">
        <Form {...form}>
          <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-y-3">
            <Container className="divide-y p-0">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div className="flex flex-col gap-y-1">
                  <Heading level="h2">{t("auctions.tiers.title")}</Heading>
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("auctions.tiers.description")}
                  </Text>
                </div>
                <Button size="small" variant="secondary" asChild>
                  <Link to="/auctions">{t("auctions.detail.backToList")}</Link>
                </Button>
              </div>

              <div className="flex flex-col gap-y-4 px-6 py-4">
                <Alert variant="info">
                  {t("auctions.tiers.priceUnavailableNotice")}
                </Alert>

                {hasFixedTarget ? (
                  <div className="flex flex-col gap-y-1">
                    <Text size="small" weight="plus" leading="compact">
                      {t("auctions.tiers.fields.target")}
                    </Text>
                    <Text size="small" className="text-ui-fg-subtle">
                      {fixedTargetTitle}
                    </Text>
                  </div>
                ) : (
                  <Form.Field
                    control={form.control}
                    name="auction_id"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label>
                          {t("auctions.tiers.fields.target")}
                        </Form.Label>
                        <Form.Control>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <Select.Trigger ref={field.ref}>
                              <Select.Value
                                placeholder={t(
                                  "auctions.tiers.fields.targetPlaceholder"
                                )}
                              />
                            </Select.Trigger>
                            <Select.Content>
                              {auctions.map((auction) => (
                                <Select.Item key={auction.id} value={auction.id}>
                                  {getProductTitle(auction.product_id) ??
                                    auction.id}
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select>
                        </Form.Control>
                        {auctions.length === 0 ? (
                          <Form.Hint>
                            {t("auctions.tiers.noAuctions")}
                          </Form.Hint>
                        ) : null}
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                )}

                <Form.Field
                  control={form.control}
                  name="tier"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.tiers.fields.tier")}
                      </Form.Label>
                      <Form.Control>
                        <RadioGroup
                          className="flex flex-col gap-y-3"
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <RadioGroup.ChoiceBox
                            value="1"
                            label={t("auctions.tiers.tierNames.tier1")}
                            description={t("auctions.tiers.tierDescriptions.tier1")}
                          />
                          <RadioGroup.ChoiceBox
                            value="2"
                            label={t("auctions.tiers.tierNames.tier2")}
                            description={t("auctions.tiers.tierDescriptions.tier2")}
                          />
                          <RadioGroup.ChoiceBox
                            value="3"
                            label={t("auctions.tiers.tierNames.tier3")}
                            description={t("auctions.tiers.tierDescriptions.tier3")}
                          />
                        </RadioGroup>
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="duration_kind"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.tiers.fields.duration")}
                      </Form.Label>
                      <Form.Control>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <Select.Trigger ref={field.ref}>
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Content>
                            {DURATION_VALUES.map((duration) => (
                              <Select.Item key={duration} value={duration}>
                                {t(`auctions.tiers.durations.${duration}`)}
                              </Select.Item>
                            ))}
                          </Select.Content>
                        </Select>
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <div className="flex flex-col gap-y-2">
                  <Text size="small" weight="plus" leading="compact">
                    {t("auctions.tiers.paymentInstructionsTitle")}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("auctions.tiers.paymentInstructions")}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("auctions.tiers.paymentDestinationPlaceholder")}
                  </Text>
                </div>

                <Form.Field
                  control={form.control}
                  name="transfer_reference"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.tiers.fields.transferReference")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          placeholder={t(
                            "auctions.tiers.fields.transferReferencePlaceholder"
                          )}
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.tiers.fields.transferReferenceHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                {rootError ? (
                  <Alert variant="error" dismissible>
                    {rootError}
                  </Alert>
                ) : null}

                <div className="flex justify-end">
                  <Button
                    size="small"
                    variant="primary"
                    type="submit"
                    isLoading={isPending}
                  >
                    {t("auctions.tiers.submit")}
                  </Button>
                </div>
              </div>
            </Container>
          </form>
        </Form>

        {result ? (
          <Container className="divide-y p-0">
            <div className="flex flex-col gap-y-1 px-6 py-4">
              <Heading level="h2">
                {t("auctions.tiers.result.title")}
              </Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {t("auctions.tiers.result.description")}
              </Text>
            </div>
            <SectionRow
              title={t("auctions.tiers.result.price")}
              value={formatEgp(result.tier_purchase.price)}
            />
            <SectionRow
              title={t("auctions.tiers.result.status")}
              value={
                <StatusBadge
                  color={tierPurchaseStatusColor(result.tier_purchase.status)}
                >
                  {t(`auctions.tiers.statuses.${result.tier_purchase.status}` as any)}
                </StatusBadge>
              }
            />
            <SectionRow
              title={t("auctions.tiers.result.slotOccupancy")}
              value={`${result.slot_occupancy} / ${result.slot_cap}`}
            />
            <SectionRow
              title={t("auctions.tiers.result.queueLength")}
              value={String(result.queue_length)}
            />
            <SectionRow
              title={t("auctions.tiers.result.reference")}
              value={result.tier_purchase.transfer_reference ?? "-"}
            />
          </Container>
        ) : null}

        <Container className="divide-y p-0">
          <div className="flex items-center justify-between px-6 py-4">
            <Heading level="h2">{t("auctions.tiers.myPurchases")}</Heading>
          </div>
          {isPurchasesLoading ? (
            <TableSkeleton
              rowCount={4}
              search={false}
              filters={false}
              orderBy={false}
              pagination={false}
              layout="fit"
            />
          ) : isPurchasesError ? (
            <div className="px-6 py-6">
              <Text size="small" className="text-ui-fg-subtle">
                {t(getAuctionErrorKey(purchasesError) as any)}
              </Text>
            </div>
          ) : tier_purchases.length === 0 ? (
            <div className="px-6 py-8 text-center">
              <Text size="small" className="text-ui-fg-subtle">
                {t("auctions.tiers.empty")}
              </Text>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.target")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.tier")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.duration")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.price")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.status")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.reference")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("auctions.tiers.columns.createdAt")}
                    </Table.HeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {tier_purchases.map((purchase) => (
                    <Table.Row key={purchase.id}>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {getPurchaseTarget(purchase)}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {t(
                            `auctions.tiers.tierNames.tier${purchase.tier}`
                          )}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {t(
                            `auctions.tiers.durations.${purchase.duration_kind}`
                          )}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {formatEgp(Number(purchase.price))}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <StatusBadge
                          color={tierPurchaseStatusColor(purchase.status)}
                        >
                          {t(`auctions.tiers.statuses.${purchase.status}` as any)}
                        </StatusBadge>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {purchase.transfer_reference ?? "-"}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small" leading="compact">
                          {getFullDate({
                            date: purchase.created_at,
                            includeTime: true,
                          })}
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </div>
          )}
        </Container>
      </div>
    </SingleColumnPage>
  )
}
