import {
  Alert,
  Button,
  Container,
  Heading,
  Input,
  RadioGroup,
  Select,
  Text,
  toast,
} from "@medusajs/ui"
import { useMemo } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { Form } from "../../../components/common/form"
import { SwitchBox } from "../../../components/common/switch-box"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useAuctions,
  useCreateAuction,
  useProducts,
} from "../../../hooks/api"
import type {
  CreateAuctionPayload,
  IncrementMode,
  PaymentArrangement,
} from "../../../hooks/api/auctions"
import {
  getAuctionErrorCode,
  getAuctionErrorKey,
} from "../utils"

const WIDGETS = { before: [], after: [] }

type StartMode = "now" | "scheduled"

type CreateAuctionFormValues = {
  product_id: string
  starting_price: string
  reserve_price: string
  buy_now_price: string
  increment_mode: IncrementMode
  custom_increment: string
  entry_fee: string
  start_mode: StartMode
  starts_at: string
  duration_days: string
  anti_sniping_enabled: boolean
  payment_arrangement: PaymentArrangement
  shipping_fee: string
}

const DEFAULTS: CreateAuctionFormValues = {
  product_id: "",
  starting_price: "",
  reserve_price: "",
  buy_now_price: "",
  increment_mode: "tiered",
  custom_increment: "",
  entry_fee: "50",
  start_mode: "now",
  starts_at: "",
  duration_days: "3",
  anti_sniping_enabled: true,
  payment_arrangement: "either",
  shipping_fee: "",
}

const parseInteger = (value: string): number | null => {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!/^-?\d+$/.test(trimmed)) return Number.NaN
  return Number.parseInt(trimmed, 10)
}

const isBlockingAuctionStatus = (status: string): boolean => {
  return ["draft", "scheduled", "winner_pending", "winner_confirmed"].includes(
    status
  )
}

export const AuctionCreate = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const { auctions } = useAuctions({ limit: 100 })
  const { products } = useProducts({
    limit: 100,
    fields: "+thumbnail,*categories,+status",
  })
  const { mutateAsync, isPending } = useCreateAuction()

  const form = useForm<CreateAuctionFormValues>({
    defaultValues: DEFAULTS,
  })

  const incrementMode = form.watch("increment_mode")
  const startMode = form.watch("start_mode")
  const productId = form.watch("product_id")

  const eligibleProducts = useMemo(() => {
    const now = Date.now()
    const blocked = new Set(
      auctions
        .filter((auction) => {
          if (isBlockingAuctionStatus(auction.status)) return true
          return (
            auction.status === "live" &&
            new Date(auction.ends_at).getTime() > now
          )
        })
        .map((auction) => auction.product_id)
    )

    return (products ?? []).filter(
      (product: any) =>
        product.status === "published" && !blocked.has(product.id)
    )
  }, [auctions, products])

  const selectedProduct = eligibleProducts.find(
    (product: any) => product.id === productId
  )

  const setFieldError = (field: keyof CreateAuctionFormValues, key: string) => {
    form.setError(field, { type: "manual", message: t(key as any) })
  }

  const validate = (values: CreateAuctionFormValues) => {
    form.clearErrors()
    let hasError = false

    if (!values.product_id) {
      setFieldError("product_id", "auctions.errors.product_id_required")
      hasError = true
    }

    const startingPrice = parseInteger(values.starting_price)
    if (startingPrice === null || Number.isNaN(startingPrice) || startingPrice < 1) {
      setFieldError("starting_price", "auctions.errors.invalid_starting_price")
      hasError = true
    }

    const reservePrice = parseInteger(values.reserve_price)
    if (values.reserve_price.trim() !== "") {
      if (
        reservePrice === null ||
        Number.isNaN(reservePrice) ||
        reservePrice < 1 ||
        (startingPrice !== null &&
          !Number.isNaN(startingPrice) &&
          reservePrice < startingPrice)
      ) {
        setFieldError("reserve_price", "auctions.errors.invalid_reserve_price")
        hasError = true
      }
    }

    const buyNowPrice = parseInteger(values.buy_now_price)
    if (values.buy_now_price.trim() !== "") {
      const belowStarting =
        startingPrice !== null &&
        !Number.isNaN(startingPrice) &&
        buyNowPrice !== null &&
        !Number.isNaN(buyNowPrice) &&
        buyNowPrice < startingPrice
      const belowReserve =
        reservePrice !== null &&
        !Number.isNaN(reservePrice) &&
        buyNowPrice !== null &&
        !Number.isNaN(buyNowPrice) &&
        buyNowPrice < reservePrice
      if (
        buyNowPrice === null ||
        Number.isNaN(buyNowPrice) ||
        buyNowPrice < 1 ||
        belowStarting ||
        belowReserve
      ) {
        setFieldError("buy_now_price", "auctions.errors.invalid_buy_now_price")
        hasError = true
      }
    }

    if (values.increment_mode === "custom") {
      const customIncrement = parseInteger(values.custom_increment)
      if (
        customIncrement === null ||
        Number.isNaN(customIncrement) ||
        customIncrement < 1
      ) {
        setFieldError(
          "custom_increment",
          "auctions.errors.invalid_custom_increment"
        )
        hasError = true
      }
    }

    const entryFee = parseInteger(values.entry_fee)
    if (
      entryFee === null ||
      Number.isNaN(entryFee) ||
      entryFee < 20 ||
      entryFee > 200
    ) {
      setFieldError("entry_fee", "auctions.errors.entry_fee_out_of_bounds")
      hasError = true
    }

    if (values.start_mode === "scheduled") {
      const startsAt = values.starts_at
        ? new Date(values.starts_at).getTime()
        : Number.NaN
      if (Number.isNaN(startsAt) || startsAt <= Date.now()) {
        setFieldError("starts_at", "auctions.errors.invalid_starts_at")
        hasError = true
      }
    }

    const durationDays = parseInteger(values.duration_days)
    if (
      durationDays === null ||
      Number.isNaN(durationDays) ||
      durationDays < 1 ||
      durationDays > 7
    ) {
      setFieldError("duration_days", "auctions.errors.duration_out_of_bounds")
      hasError = true
    }

    const shippingFee = parseInteger(values.shipping_fee)
    if (values.shipping_fee.trim() !== "") {
      if (
        shippingFee === null ||
        Number.isNaN(shippingFee) ||
        shippingFee < 0
      ) {
        setFieldError("shipping_fee", "auctions.errors.invalid_shipping_fee")
        hasError = true
      }
    }

    return !hasError
  }

  const handleSubmit = form.handleSubmit(async (values) => {
    if (!validate(values)) {
      return
    }

    const startsAtMs = values.starts_at
      ? new Date(values.starts_at).getTime()
      : Number.NaN
    const payload: CreateAuctionPayload = {
      product_id: values.product_id,
      starting_price: Number.parseInt(values.starting_price, 10),
      reserve_price:
        values.reserve_price.trim() !== ""
          ? Number.parseInt(values.reserve_price, 10)
          : undefined,
      buy_now_price:
        values.buy_now_price.trim() !== ""
          ? Number.parseInt(values.buy_now_price, 10)
          : undefined,
      increment_mode: values.increment_mode,
      custom_increment:
        values.increment_mode === "custom"
          ? Number.parseInt(values.custom_increment, 10)
          : undefined,
      entry_fee: Number.parseInt(values.entry_fee, 10),
      starts_at:
        values.start_mode === "scheduled"
          ? new Date(startsAtMs).toISOString()
          : undefined,
      duration_days: Number.parseInt(values.duration_days, 10),
      anti_sniping_enabled: values.anti_sniping_enabled,
      payment_arrangement: values.payment_arrangement,
      shipping_fee:
        values.shipping_fee.trim() !== ""
          ? Number.parseInt(values.shipping_fee, 10)
          : undefined,
    }

    await mutateAsync(payload, {
      onSuccess: ({ auction }) => {
        toast.success(t("auctions.create.successToast"))
        navigate(`/auctions/${auction.id}`)
      },
      onError: (error) => {
        const code = getAuctionErrorCode(error)
        const messageKey = getAuctionErrorKey(error)

        switch (code) {
          case "entry_fee_out_of_bounds":
            setFieldError("entry_fee", messageKey)
            break
          case "invalid_starting_price":
            setFieldError("starting_price", messageKey)
            break
          case "invalid_reserve_price":
            setFieldError("reserve_price", messageKey)
            break
          case "invalid_buy_now_price":
            setFieldError("buy_now_price", messageKey)
            break
          case "invalid_custom_increment":
          case "invalid_increment_mode":
            setFieldError("custom_increment", messageKey)
            break
          case "duration_out_of_bounds":
          case "invalid_duration":
            setFieldError("duration_days", messageKey)
            break
          case "invalid_starts_at":
          case "invalid_date":
            setFieldError("starts_at", messageKey)
            break
          case "invalid_shipping_fee":
            setFieldError("shipping_fee", messageKey)
            break
          case "invalid_payment_arrangement":
            setFieldError("payment_arrangement", messageKey)
            break
          case "product_id_required":
          case "product_not_found":
          case "auction_already_exists":
            setFieldError("product_id", messageKey)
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

  return (
    <SingleColumnPage widgets={WIDGETS}>
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-y-3">
        <Form {...form}>
          <Container className="divide-y p-0">
            <div className="flex items-center justify-between px-6 py-4">
              <div className="flex flex-col gap-y-1">
                <Heading level="h2">{t("auctions.create.title")}</Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t("auctions.create.description")}
                </Text>
              </div>
              <Button size="small" variant="secondary" asChild>
                <Link to="/auctions">{t("actions.cancel")}</Link>
              </Button>
            </div>

            <div className="flex flex-col gap-y-4 px-6 py-4">
              <Text size="small" weight="plus" leading="compact">
                {t("auctions.create.sections.product")}
              </Text>
              <Form.Field
                control={form.control}
                name="product_id"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>{t("auctions.create.fields.product")}</Form.Label>
                    <Form.Control>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <Select.Trigger ref={field.ref}>
                          <Select.Value
                            placeholder={t("auctions.create.fields.productPlaceholder")}
                          />
                        </Select.Trigger>
                        <Select.Content>
                          {eligibleProducts.map((product: any) => (
                            <Select.Item key={product.id} value={product.id}>
                              {product.title}
                            </Select.Item>
                          ))}
                        </Select.Content>
                      </Select>
                    </Form.Control>
                    {eligibleProducts.length === 0 ? (
                      <Form.Hint>{t("auctions.create.noEligibleProducts")}</Form.Hint>
                    ) : (
                      <Form.Hint>
                        {t("auctions.create.eligibleProductsHint")}
                      </Form.Hint>
                    )}
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
              {selectedProduct ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {t("auctions.create.selectedProduct", {
                    title: selectedProduct.title,
                  })}
                </Text>
              ) : null}
            </div>
          </Container>

          <Container className="divide-y p-0">
            <div className="flex flex-col gap-y-4 px-6 py-4">
              <Text size="small" weight="plus" leading="compact">
                {t("auctions.create.sections.pricing")}
              </Text>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Form.Field
                  control={form.control}
                  name="starting_price"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.create.fields.startingPrice")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          placeholder="1000"
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.startingPriceHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="reserve_price"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>
                        {t("auctions.create.fields.reservePrice")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          placeholder="5000"
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.reservePriceHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="buy_now_price"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>
                        {t("auctions.create.fields.buyNowPrice")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          placeholder="10000"
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.buyNowPriceHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="entry_fee"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.create.fields.entryFee")}
                      </Form.Label>
                      <Form.Control>
                        <Input type="number" min={20} max={200} step={1} {...field} />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.entryFeeHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </div>

              <Form.Field
                control={form.control}
                name="increment_mode"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>
                      {t("auctions.create.fields.incrementMode")}
                    </Form.Label>
                    <Form.Control>
                      <RadioGroup
                        className="flex flex-col gap-y-3"
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <RadioGroup.ChoiceBox
                          value="tiered"
                          label={t("auctions.create.incrementMode.tiered")}
                          description={t("auctions.create.tieredMenu")}
                        />
                        <RadioGroup.ChoiceBox
                          value="custom"
                          label={t("auctions.create.incrementMode.custom")}
                          description={t("auctions.create.fields.customIncrementHint")}
                        />
                      </RadioGroup>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              {incrementMode === "custom" ? (
                <Form.Field
                  control={form.control}
                  name="custom_increment"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.create.fields.customIncrement")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          placeholder="100"
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.customIncrementHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              ) : null}
            </div>
          </Container>

          <Container className="divide-y p-0">
            <div className="flex flex-col gap-y-4 px-6 py-4">
              <Text size="small" weight="plus" leading="compact">
                {t("auctions.create.sections.schedule")}
              </Text>

              <Form.Field
                control={form.control}
                name="start_mode"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>
                      {t("auctions.create.fields.startMode")}
                    </Form.Label>
                    <Form.Control>
                      <RadioGroup
                        className="flex flex-col gap-y-3"
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <RadioGroup.ChoiceBox
                          value="now"
                          label={t("auctions.create.startMode.now")}
                          description={t("auctions.create.startMode.nowHint")}
                        />
                        <RadioGroup.ChoiceBox
                          value="scheduled"
                          label={t("auctions.create.startMode.scheduled")}
                          description={t("auctions.create.startMode.scheduledHint")}
                        />
                      </RadioGroup>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              {startMode === "scheduled" ? (
                <Form.Field
                  control={form.control}
                  name="starts_at"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.create.fields.startsAt")}
                      </Form.Label>
                      <Form.Control>
                        <Input type="datetime-local" {...field} />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.startsAtHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              ) : null}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Form.Field
                  control={form.control}
                  name="duration_days"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>
                        {t("auctions.create.fields.durationDays")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          type="number"
                          min={1}
                          max={7}
                          step={1}
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.durationDaysHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="shipping_fee"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label optional>
                        {t("auctions.create.fields.shippingFee")}
                      </Form.Label>
                      <Form.Control>
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          placeholder="50"
                          {...field}
                        />
                      </Form.Control>
                      <Form.Hint>
                        {t("auctions.create.fields.shippingFeeHint")}
                      </Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </div>

              <Form.Field
                control={form.control}
                name="payment_arrangement"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>
                      {t("auctions.create.fields.paymentArrangement")}
                    </Form.Label>
                    <Form.Control>
                      <RadioGroup
                        className="flex flex-col gap-y-3"
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <RadioGroup.ChoiceBox
                          value="prepaid"
                          label={t("auctions.create.paymentArrangement.prepaid")}
                          description={t("auctions.create.paymentArrangement.prepaidHint")}
                        />
                        <RadioGroup.ChoiceBox
                          value="cod"
                          label={t("auctions.create.paymentArrangement.cod")}
                          description={t("auctions.create.paymentArrangement.codHint")}
                        />
                        <RadioGroup.ChoiceBox
                          value="either"
                          label={t("auctions.create.paymentArrangement.either")}
                          description={t("auctions.create.paymentArrangement.eitherHint")}
                        />
                      </RadioGroup>
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              <SwitchBox
                control={form.control}
                name="anti_sniping_enabled"
                label={t("auctions.create.fields.antiSniping")}
                description={t("auctions.create.fields.antiSnipingHint")}
              />
            </div>
          </Container>

          {rootError ? (
            <Alert variant="error" dismissible>
              {rootError}
            </Alert>
          ) : null}

          <div className="flex items-center justify-end gap-x-2">
            <Button size="small" variant="secondary" asChild>
              <Link to="/auctions">{t("actions.cancel")}</Link>
            </Button>
            <Button
              size="small"
              variant="primary"
              type="submit"
              isLoading={isPending}
              disabled={eligibleProducts.length === 0}
            >
              {t("auctions.create.submit")}
            </Button>
          </div>
        </Form>
      </form>
    </SingleColumnPage>
  )
}
