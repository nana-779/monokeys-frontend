'use client'

import { useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { useCart } from '@/features/cart/cart-provider'
import { getCurrentUser } from '@/features/auth/api'
import { getMyAddresses, type SavedAddress } from '@/features/user/api'
import { formatPrice } from '@/lib/store-shared'
import { ApiRequestError } from '@/lib/api-client'
import {
  APPROVAL_PENDING_ORDER_KEY, PAYMENT_HANDOFF_ORDER_KEY, cancelPendingOrderApi, submitOrderApi,
} from './api'
import { createCheckoutPaymentFlow, setCheckoutWidgetAmount, type CheckoutPaymentState } from './checkout-payment'
import { useTossWidgets } from '@/features/payments/use-toss-widgets'
import {
  paymentSelectionError, renderPaymentWidgets, trackPaymentSelection,
} from '@/features/payments/order-widget-rendering'
import { paymentErrorMessage } from '@/features/payments/payment-request'
import { loadPostcode, postcodeError } from '@/features/user/postcode'
import { ProductCartContext } from '@/features/cart/components/CartContext'
import { ClearInputButton } from '@/components/common/clear-input-button'
import { Skeleton } from '@/components/common/skeleton'
import { CustomBuildThumbnail } from '@/components/common/custom-build-thumbnail'
import { BUILD_PART_TYPE_LABELS } from '@/lib/build-parts'
import Link from 'next/link'

const PART_TYPE_LABELS = BUILD_PART_TYPE_LABELS
const PENDING_ORDER_KEY = 'monokeys.checkout.pending-order'
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
const RECIPIENT_NAME_MAX_LENGTH = 50
const DETAIL_ADDRESS_MAX_LENGTH = 255
const DELIVERY_MEMO_MAX_LENGTH = 255

type AddressTab = 'member' | 'custom' | number
type CartSelectedItem = ReturnType<typeof useCart>['selectedItems'][number]
type DeliveryFields = {
  name?: string | null
  phone?: string | null
  postalCode?: string | null
  roadAddress?: string | null
  detailAddress?: string | null
}

/** 전화번호 포맷 및 배송 입력값 검증 책임 캡슐화 */
class DeliveryValidator {
  static sanitizeRecipientName(raw: string) {
    return raw.slice(0, RECIPIENT_NAME_MAX_LENGTH)
  }

  static sanitizeDetailAddress(raw: string) {
    return raw.slice(0, DETAIL_ADDRESS_MAX_LENGTH)
  }

  static sanitizePhone(raw: string) {
    return raw.replace(/[^0-9]/g, '').slice(0, 11)
  }

  static formatPhone(digits: string) {
    const only = this.sanitizePhone(digits)
    return [only.slice(0, 3), only.slice(3, 7), only.slice(7, 11)].filter(Boolean).join('-')
  }

  static validate(fields: {
    email: string
    recipientName: string
    phone: string
    postalCode: string
    roadAddress: string
    detailAddress: string
    agreedRequiredTerms: boolean
  }) {
    const email = fields.email.trim()
    const recipientName = this.sanitizeRecipientName(fields.recipientName).trim()
    const phone = this.sanitizePhone(fields.phone)
    const postalCode = fields.postalCode.trim()
    const roadAddress = fields.roadAddress.trim()
    const detailAddress = this.sanitizeDetailAddress(fields.detailAddress).trim()
    const isValidPhone = phone.startsWith('010') && phone.length === 11

    let hint = ''
    if (!email) hint = '주문자 이메일을 입력해 주세요.'
    else if (!EMAIL_REGEX.test(email)) hint = '올바른 이메일 형식으로 입력해 주세요.'
    else if (!recipientName) hint = '수령인 이름을 입력해 주세요.'
    else if (!phone) hint = '수령인 전화번호를 입력해 주세요.'
    else if (!isValidPhone) hint = '수령인 전화번호는 010으로 시작하는 11자리 숫자로 입력해 주세요.'
    else if (!postalCode || !roadAddress) hint = '배송지 주소를 검색하여 입력해 주세요.'
    else if (!detailAddress) hint = '상세 주소를 입력해 주세요.'
    else if (!fields.agreedRequiredTerms) hint = '필수 약관에 동의해 주세요.'

    return {
      hint,
      isComplete: hint === '',
      cleaned: { email, recipientName, phone, postalCode, roadAddress, detailAddress },
    }
  }
}

export function CheckoutForm() {
  const { selectedItems, cartLoading, openCart } = useCart()
  const { refreshCart } = useContext(ProductCartContext)

  const [message, setMessage] = useState('')
  const [payment, setPayment] = useState<CheckoutPaymentState>({ phase: 'idle' })
  const [previewRevision, setPreviewRevision] = useState(0)
  const needsPreviewReset = useRef(false)

  const [paymentFlow] = useState(() => createCheckoutPaymentFlow({
    onChange(state) {
      if (state.phase === 'idle' && needsPreviewReset.current) {
        needsPreviewReset.current = false
        setPreviewRevision((revision) => revision + 1)
      }
      setPayment(state)
    },
    cancelOrder: cancelPendingOrderApi,
    isOffline: () => navigator.onLine === false,
    creationWasRejected: (error) =>
      error instanceof ApiRequestError && [400, 401, 403, 409, 422].includes(error.status),
    errorMessage: paymentErrorMessage,
    remember(pending) {
      try {
        if (pending === null) sessionStorage.removeItem(PENDING_ORDER_KEY)
        else sessionStorage.setItem(PENDING_ORDER_KEY, pending)
      } catch {
        // 저장소를 사용할 수 없어도 현재 화면의 중복 요청은 차단합니다.
      }
    },
  }))

  const [userEmail, setUserEmail] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [phone, setPhone] = useState('')
  const [postalCode, setPostalCode] = useState('')
  const [roadAddress, setRoadAddress] = useState('')
  const [detailAddress, setDetailAddress] = useState('')
  const [deliveryMemo, setDeliveryMemo] = useState('')

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([])
  const [selectedAddressTab, setSelectedAddressTab] = useState<AddressTab>('custom')
  const [postcodeOpen, setPostcodeOpen] = useState(false)

  const detailAddressInputRef = useRef<HTMLInputElement>(null)
  const defaultUserInfoRef = useRef<(DeliveryFields & { email?: string | null }) | null>(null)

  const tossWidgetsState = useTossWidgets()
  const { widgets } = tossWidgetsState
  const [readyWidget, setReadyWidget] = useState<{
    widgets: NonNullable<typeof widgets>
    amount: number
    revision: number
    checkPaymentMethod: () => Promise<string | undefined>
  }>()
  const [widgetError, setWidgetError] = useState('')
  const [selectionError, setSelectionError] = useState<string | null | undefined>(null)
  const [agreedRequiredTerms, setAgreedRequiredTerms] = useState(true)
  const readyWidgetRef = useRef<typeof readyWidget>(undefined)

  useEffect(() => {
    if (typeof refreshCart === 'function') void refreshCart()
  }, [refreshCart])

  useEffect(() => {
    try {
      sessionStorage.removeItem(PAYMENT_HANDOFF_ORDER_KEY)
      paymentFlow.restore(
        sessionStorage.getItem(PENDING_ORDER_KEY),
        Boolean(sessionStorage.getItem(APPROVAL_PENDING_ORDER_KEY)),
      )
    } catch { /* 저장소를 사용할 수 없음 */ }
    const leave = () => { void paymentFlow.leave() }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [paymentFlow])

  useEffect(() => {
    const handleOnline = () => {
      if (payment.phase === 'cleanupFailed') {
        void paymentFlow.retryCancellation()
      }
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [payment.phase, paymentFlow])

  useEffect(() => {
    let active = true
    void Promise.allSettled([getCurrentUser(), getMyAddresses()]).then(([userRes, addrRes]) => {
      if (!active) return
      const user = userRes.status === 'fulfilled' ? userRes.value.user : null
      if (user) {
        defaultUserInfoRef.current = {
          email: user.email || null,
          name: user.name || null,
          phone: user.phone || null,
          postalCode: user.postalCode || null,
          roadAddress: user.roadAddress || null,
          detailAddress: user.detailAddress || null,
        }
        if (user.email) setUserEmail(user.email)
      }
      if (addrRes.status === 'fulfilled') setSavedAddresses(addrRes.value)
    })
    return () => { active = false }
  }, [])

  const ensureUserInfo = async () => {
    if (defaultUserInfoRef.current) return defaultUserInfoRef.current
    try {
      const { user } = await getCurrentUser()
      if (user) {
        defaultUserInfoRef.current = {
          email: user.email || null,
          name: user.name || null,
          phone: user.phone || null,
          postalCode: user.postalCode || null,
          roadAddress: user.roadAddress || null,
          detailAddress: user.detailAddress || null,
        }
      }
    } catch { /* ignore */ }
    return defaultUserInfoRef.current
  }

  const clearErrorMessage = () => { if (message) setMessage('') }

  const applyDeliveryFields = (fields: DeliveryFields) => {
    setMessage('')
    setRecipientName(DeliveryValidator.sanitizeRecipientName(fields.name ?? ''))
    setPhone(DeliveryValidator.sanitizePhone(fields.phone ?? ''))
    setPostalCode(fields.postalCode ?? '')
    setRoadAddress(fields.roadAddress ?? '')
    setDetailAddress(DeliveryValidator.sanitizeDetailAddress(fields.detailAddress ?? ''))
  }

  const handleApplyDefaultEmail = async () => {
    const info = await ensureUserInfo()
    if (!info?.email) {
      setMessage('등록된 기본 이메일이 없습니다.')
      return
    }
    setMessage('')
    setUserEmail(info.email)
  }

  const handleSelectSavedAddress = (addr: SavedAddress) => {
    setSelectedAddressTab(addr.addressId)
    applyDeliveryFields({
      name: addr.isDefault ? addr.recipientName : '',
      phone: addr.isDefault ? addr.recipientPhone : '',
      postalCode: addr.postalCode,
      roadAddress: addr.roadAddress,
      detailAddress: addr.detailAddress,
    })
  }

  const handleSelectMemberInfo = async () => {
    const info = await ensureUserInfo()
    setSelectedAddressTab('member')
    if (info) applyDeliveryFields(info)
  }

  const handleSelectCustomInput = () => {
    setSelectedAddressTab('custom')
    applyDeliveryFields({})
  }

  const handleResetPaymentState = () => {
    try {
      sessionStorage.removeItem(PENDING_ORDER_KEY)
      sessionStorage.removeItem(PAYMENT_HANDOFF_ORDER_KEY)
    } catch { /* ignore */ }
    setMessage('')
    paymentFlow.reset()
    setPreviewRevision((revision) => revision + 1)
  }

  const validation = DeliveryValidator.validate({
    email: userEmail,
    recipientName,
    phone,
    postalCode,
    roadAddress,
    detailAddress,
    agreedRequiredTerms,
  })

  const subtotal = selectedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  const shipping = selectedItems.reduce((sum, item) => sum + item.shippingFee, 0)
  const totalAmount = subtotal + shipping
  const previewAmount = payment.previousAmount ?? totalAmount
  const widgetReady = readyWidget?.widgets === widgets &&
    readyWidget.amount === previewAmount &&
    readyWidget.revision === previewRevision
  const canPay = widgetReady && selectionError === undefined && validation.isComplete
  const flowMessage = 'message' in payment ? payment.message : undefined
  const checkoutMessage = message || validation.hint || (
    widgetReady && !widgetError && flowMessage === selectionError ? undefined : flowMessage
  )

  useEffect(() => {
    if (payment.phase === 'review' && widgetReady && selectionError) {
      void paymentFlow.cancelReview(selectionError)
    }
  }, [paymentFlow, payment.phase, selectionError, widgetReady])

  useEffect(() => {
    if (!widgets || previewAmount <= 0) return
    let active = true
    let rendering: ReturnType<typeof renderPaymentWidgets> | undefined
    let selection: ReturnType<typeof trackPaymentSelection> | undefined
    let agreementWidget: {
      on?: (event: string, listener: (status: { agreedRequiredTerms?: boolean }) => void) => void
      off?: (event: string, listener: (status: { agreedRequiredTerms?: boolean }) => void) => void
    } | undefined
    let handleAgreementStatus: ((status: { agreedRequiredTerms?: boolean }) => void) | undefined
    let prepared: typeof readyWidget

    setWidgetError('')
    setSelectionError(null)
    setAgreedRequiredTerms(true)
    void setCheckoutWidgetAmount(widgets, previewAmount, () => active).then(async () => {
      if (!active) return
      const mounted = renderPaymentWidgets(widgets, {
        payment: '#toss-payment-method',
        agreement: '#toss-agreement',
      })
      rendering = mounted
      await mounted.ready
      if (!active) return
      const paymentWidget = mounted.getPaymentWidget()
      if (!paymentWidget) throw new Error(paymentSelectionError)

      agreementWidget = (mounted as { getAgreementWidget?: () => typeof agreementWidget }).getAgreementWidget?.()
      handleAgreementStatus = (status) => {
        if (active) setAgreedRequiredTerms(Boolean(status?.agreedRequiredTerms))
      }
      agreementWidget?.on?.('agreementStatusChange', handleAgreementStatus)

      selection = trackPaymentSelection(paymentWidget, (error) => {
        if (active) setSelectionError(error)
      })
      prepared = { widgets, amount: previewAmount, revision: previewRevision, checkPaymentMethod: selection.check }
      readyWidgetRef.current = prepared
      setReadyWidget(prepared)
      void selection.check()
    }).catch(() => {
      if (!active) return
      setReadyWidget(undefined)
      setAgreedRequiredTerms(false)
      setWidgetError('결제수단을 불러오지 못했습니다.')
      void rendering?.dispose().catch(() => {})
    })

    return () => {
      active = false
      if (handleAgreementStatus) agreementWidget?.off?.('agreementStatusChange', handleAgreementStatus)
      if (readyWidgetRef.current === prepared) readyWidgetRef.current = undefined
      selection?.dispose()
      void rendering?.dispose().catch(() => {})
    }
  }, [widgets, previewAmount, previewRevision])

  const submitOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedItems.length || payment.phase !== 'idle' || !widgets || !canPay ||
        !readyWidget || readyWidgetRef.current !== readyWidget) return

    setMessage('')
    if (!validation.isComplete) {
      setMessage(validation.hint)
      if (!validation.cleaned.detailAddress && validation.cleaned.roadAddress) {
        detailAddressInputRef.current?.focus()
      }
      return
    }

    const { email, recipientName: name, phone: cleanPhone, postalCode: zip, roadAddress: road, detailAddress: detail } = validation.cleaned
    const items = selectedItems.map((item) => ({
      cartItemId: item.cartItemId,
      productId: item.productId && !item.manualBuildId && !item.autoBuildId ? Number(item.productId) : undefined,
      manualBuildId: item.manualBuildId,
      autoBuildId: item.autoBuildId,
      customDesignData: item.customDesignData,
      quantity: item.quantity,
    }))
    const MAX_ORDER_NAME_LENGTH = 25 // 결제창 한 줄에 안전하게 들어가는 전체 최대 길이

    const trimmedFirstName = (selectedItems[0]?.name ?? '').trim()
    const rawFirstName = trimmedFirstName || '주문 상품'
    const suffix = selectedItems.length > 1 ? ` 외 ${selectedItems.length - 1}건` : ''
    const availableNameLength = Math.max(4, MAX_ORDER_NAME_LENGTH - suffix.length)

    const shortFirstName =
      rawFirstName.length > availableNameLength
        ? `${rawFirstName.slice(0, Math.max(1, availableNameLength - 3)).trimEnd()}...`
        : rawFirstName

    const orderName = `${shortFirstName}${suffix}`
    const prepared = readyWidget
    const ensureWidgetIsCurrent = () => {
      if (readyWidgetRef.current !== prepared) throw new Error('결제 위젯이 변경되었습니다.')
    }

    await paymentFlow.begin({
      previousAmount: totalAmount,
      checkPaymentMethod: async () => {
        if (readyWidgetRef.current !== prepared) return paymentSelectionError
        const error = await prepared.checkPaymentMethod()
        return readyWidgetRef.current === prepared ? error : paymentSelectionError
      },
      createOrder: () => submitOrderApi({
        ordererEmail: email,
        ordererName: name,
        ordererPhone: cleanPhone,
        recipientName: name,
        recipientPhone: cleanPhone,
        postalCode: zip,
        roadAddress: road,
        detailAddress: detail,
        deliveryMemo: deliveryMemo.trim().slice(0, DELIVERY_MEMO_MAX_LENGTH),
        items,
      }),
      setAmount: async (amount) => {
        ensureWidgetIsCurrent()
        if (amount !== prepared.amount) needsPreviewReset.current = true
        await setCheckoutWidgetAmount(widgets, amount, () => readyWidgetRef.current === prepared)
        ensureWidgetIsCurrent()
      },
      requestPayment: async (orderId) => {
        try { sessionStorage.setItem(PAYMENT_HANDOFF_ORDER_KEY, orderId) } catch { /* ignore */ }
        try {
          return await widgets.requestPayment({
            orderId,
            orderName,
            customerEmail: email,
            customerName: name,
            successUrl: `${window.location.origin}/checkout/success`,
            failUrl: `${window.location.origin}/checkout/fail`,
          })
        } catch (error) {
          try {
            if (sessionStorage.getItem(PAYMENT_HANDOFF_ORDER_KEY) === orderId) {
              sessionStorage.removeItem(PAYMENT_HANDOFF_ORDER_KEY)
            }
          } catch { /* ignore */ }
          throw error
        }
      },
    })
  }

  if (selectedItems.length === 0 && payment.phase === 'idle') {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-zinc-200 bg-white p-10 text-center shadow-sm my-12">
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
          <svg className="size-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-zinc-900">주문할 상품이 없습니다</h2>
        <p className="mt-2 text-sm text-zinc-500">
          장바구니에서 주문할 상품을 먼저 선택해 주세요.
        </p>
        <div className="mt-7 flex justify-center gap-3">
          <Link
            href="/"
            className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800"
          >
            쇼핑 계속하기
          </Link>
        </div>
      </div>
    )
  }

  return (
    <>
      <form onSubmit={submitOrder} className="grid grid-cols-[1fr_.75fr] gap-16 max-lg:grid-cols-1">
        <div>
          <p className="mb-4 text-xs font-semibold tracking-[0.2em] text-zinc-500">CHECKOUT</p>
          <h1 className="mb-12 text-5xl font-medium tracking-[-0.06em]">
            배송 정보를 입력해 주세요
          </h1>

          <AddressSelector
            savedAddresses={savedAddresses}
            selectedTab={selectedAddressTab}
            onSelectSaved={handleSelectSavedAddress}
            onSelectMember={handleSelectMemberInfo}
            onSelectCustom={handleSelectCustomInput}
          />

          <div className="space-y-6">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="ordererEmail" className="text-sm font-medium">
                  주문자 이메일
                </label>
                <button
                  type="button"
                  onClick={() => void handleApplyDefaultEmail()}
                  className="rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:border-zinc-950 hover:bg-white hover:text-zinc-950"
                >
                  기본 이메일 불러오기
                </button>
              </div>
              <div className="relative">
                <input
                  id="ordererEmail"
                  className="h-14 w-full rounded-md border border-zinc-300 px-4 pr-11 outline-none transition focus:border-black"
                  value={userEmail}
                  onChange={(e) => { clearErrorMessage(); setUserEmail(e.target.value) }}
                  name="email"
                  placeholder="User@Example.com"
                  required
                  type="email"
                />
                {userEmail && <ClearInputButton label="이메일 지우기" onClick={() => setUserEmail('')} />}
              </div>
            </div>

            <div>
              <label htmlFor="recipientName" className="mb-2 block text-sm font-medium">
                수령인 이름
              </label>
              <div className="relative">
                <input
                  id="recipientName"
                  className="h-14 w-full rounded-md border border-zinc-300 px-4 pr-11 outline-none transition focus:border-black"
                  maxLength={RECIPIENT_NAME_MAX_LENGTH}
                  name="recipientName"
                  value={recipientName}
                  onChange={(e) => {
                    clearErrorMessage()
                    setSelectedAddressTab('custom')
                    setRecipientName(DeliveryValidator.sanitizeRecipientName(e.target.value))
                  }}
                  placeholder="Name"
                  required
                />
                {recipientName && (
                  <ClearInputButton
                    label="수령인 지우기"
                    onClick={() => { setSelectedAddressTab('custom'); setRecipientName('') }}
                  />
                )}
              </div>
            </div>

            <div>
              <label htmlFor="phone" className="mb-2 block text-sm font-medium">
                수령인 전화번호
              </label>
              <div className="relative">
                <input
                  id="phone"
                  className="h-14 w-full rounded-md border border-zinc-300 px-4 pr-11 outline-none transition focus:border-black"
                  inputMode="tel"
                  name="phone"
                  required
                  placeholder="010-0000-0000"
                  value={DeliveryValidator.formatPhone(phone)}
                  onChange={(e) => {
                    clearErrorMessage()
                    setSelectedAddressTab('custom')
                    setPhone(DeliveryValidator.sanitizePhone(e.target.value))
                  }}
                />
                {phone && (
                  <ClearInputButton
                    label="연락처 지우기"
                    onClick={() => { setSelectedAddressTab('custom'); setPhone('') }}
                  />
                )}
              </div>
            </div>

            <div className="space-y-3">
              <span className="block text-sm font-medium">배송지 주소</span>
              <div className="flex gap-3">
                <input
                  className="cursor-pointer h-14 w-36 rounded-md border border-zinc-300 bg-zinc-50 px-4 text-sm outline-none transition focus:border-black"
                  name="postalCode"
                  placeholder="우편번호"
                  readOnly
                  value={postalCode}
                  required
                  onClick={() => setPostcodeOpen(true)}
                />
                <button
                  type="button"
                  onClick={() => setPostcodeOpen(true)}
                  className="h-14 shrink-0 rounded-md border border-zinc-300 bg-white px-5 text-sm font-medium transition hover:border-black hover:bg-zinc-50"
                >
                  우편번호 검색
                </button>
              </div>

              <input
                className="cursor-pointer h-14 w-full rounded-md border border-zinc-300 bg-zinc-50 px-4 text-sm outline-none transition focus:border-black"
                name="roadAddress"
                placeholder="기본 주소 (도로명 주소)"
                readOnly
                value={roadAddress}
                required
                onClick={() => setPostcodeOpen(true)}
              />

              <div className="relative">
                <input
                  ref={detailAddressInputRef}
                  className="h-14 w-full rounded-md border border-zinc-300 bg-white px-4 pr-11 text-sm outline-none transition focus:border-black"
                  maxLength={DETAIL_ADDRESS_MAX_LENGTH}
                  name="detailAddress"
                  placeholder="상세 주소를 입력해 주세요 (동·호수 등)"
                  value={detailAddress}
                  onChange={(e) => {
                    clearErrorMessage()
                    setSelectedAddressTab('custom')
                    setDetailAddress(DeliveryValidator.sanitizeDetailAddress(e.target.value))
                  }}
                  required
                />
                {detailAddress && (
                  <ClearInputButton
                    label="상세 주소 지우기"
                    onClick={() => { setSelectedAddressTab('custom'); setDetailAddress('') }}
                  />
                )}
              </div>

              <div>
                <div className="relative">
                  <input
                    className="h-14 w-full rounded-md border border-zinc-300 bg-white px-4 pr-11 text-sm outline-none transition focus:border-black"
                    maxLength={DELIVERY_MEMO_MAX_LENGTH}
                    name="deliveryMemo"
                    placeholder="배송 요청사항을 입력해 주세요 (선택)"
                    value={deliveryMemo}
                    onChange={(e) => setDeliveryMemo(e.target.value.slice(0, DELIVERY_MEMO_MAX_LENGTH))}
                  />
                  {deliveryMemo && <ClearInputButton label="배송 요청사항 지우기" onClick={() => setDeliveryMemo('')} />}
                </div>
                <p className="mt-1.5 text-right text-xs text-zinc-500 tabular-nums">
                  {deliveryMemo.length} / {DELIVERY_MEMO_MAX_LENGTH}자
                </p>
              </div>
            </div>
          </div>

          <div className="mt-10 rounded-xl border border-zinc-200 p-6">
            <h2 className="mb-4 text-lg font-medium">결제 수단 선택</h2>
            {tossWidgetsState.status === 'error' && (
              <p className="mb-4 text-sm text-red-600">{tossWidgetsState.message}</p>
            )}
            {(widgetError || (widgetReady && selectionError)) && (
              <div className="mb-4 text-sm" role="alert">
                <p className="text-red-600">{widgetError || selectionError}</p>
                {(widgetError || selectionError === paymentSelectionError) && (
                  <button
                    type="button"
                    className="mt-2 underline"
                    disabled={payment.phase !== 'idle'}
                    onClick={() => setPreviewRevision((revision) => revision + 1)}
                  >
                    결제수단 다시 불러오기
                  </button>
                )}
              </div>
            )}
            {tossWidgetsState.status !== 'error' && !widgetError && !widgetReady && (cartLoading || totalAmount > 0) && (
              <div aria-busy="true" aria-label="결제 수단을 불러오는 중입니다" className="mb-4 space-y-4 py-1" role="status">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[0, 1, 2, 3].map((idx) => (
                    <Skeleton className="h-12 w-full rounded-lg" key={idx} />
                  ))}
                </div>
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-9 w-2/3 rounded-md" />
              </div>
            )}
            <div id="toss-payment-method" />
            <div id="toss-agreement" />
          </div>
        </div>

        <OrderSummarySidebar
          selectedItems={selectedItems}
          cartLoading={cartLoading}
          openCart={openCart}
          subtotal={subtotal}
          shipping={shipping}
          totalAmount={totalAmount}
          checkoutMessage={checkoutMessage}
          payment={payment}
          canPay={canPay}
          onRetryCancellation={() => void paymentFlow.retryCancellation()}
          onResetPayment={handleResetPaymentState}
        />
      </form>

      <AmountChangeDialog
        payment={payment}
        canPay={canPay}
        onCancel={() => void paymentFlow.cancelReview()}
        onProceed={() => void paymentFlow.proceed()}
      />

      <PostcodeModal
        open={postcodeOpen}
        onClose={() => setPostcodeOpen(false)}
        onComplete={(zonecode, selectedRoadAddress) => {
          setSelectedAddressTab('custom')
          setPostalCode(zonecode)
          setRoadAddress(selectedRoadAddress)
          setDetailAddress('')
          setMessage('')
          setPostcodeOpen(false)
          setTimeout(() => detailAddressInputRef.current?.focus(), 50)
        }}
      />
    </>
  )
}

function AddressSelector({
  savedAddresses,
  selectedTab,
  onSelectSaved,
  onSelectMember,
  onSelectCustom,
}: {
  savedAddresses: SavedAddress[]
  selectedTab: AddressTab
  onSelectSaved: (addr: SavedAddress) => void
  onSelectMember: () => Promise<void>
  onSelectCustom: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const selectedObj = typeof selectedTab === 'number'
    ? savedAddresses.find((a) => a.addressId === selectedTab)
    : undefined

  return (
    <div className="relative mb-7 space-y-2">
      <label className="block text-sm font-medium text-zinc-800">배송지 선택</label>
      <button
        type="button"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((prev) => !prev)}
        className="flex min-h-14 w-full items-center justify-between gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-left text-sm transition hover:border-zinc-950"
      >
        {selectedObj ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold text-zinc-950">{selectedObj.addressAlias}</span>
            {selectedObj.isDefault && (
              <span className="rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                기본
              </span>
            )}
            <span className="text-xs text-zinc-500">
              수령인: {selectedObj.recipientName} · {DeliveryValidator.formatPhone(selectedObj.recipientPhone)}
            </span>
          </div>
        ) : (
          <span className="truncate font-medium text-zinc-900">
            {selectedTab === 'custom' ? '직접 입력 (새로운 배송지)' : '회원 기본 정보'}
          </span>
        )}
        <span className="ml-3 shrink-0 text-xs text-zinc-500">{menuOpen ? '▴' : '▾'}</span>
      </button>

      {menuOpen && (
        <div
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-lg"
          role="listbox"
          aria-label="배송 정보 목록"
        >
          <div className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">
            {savedAddresses.map((addr) => {
              const active = selectedTab === addr.addressId
              return (
                <button
                  key={addr.addressId}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => { setMenuOpen(false); onSelectSaved(addr) }}
                  className={`flex w-full flex-col items-start gap-1 px-4 py-3 text-left transition hover:bg-zinc-50 ${
                    active ? 'bg-zinc-50' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-950">{addr.addressAlias}</span>
                    {addr.isDefault && (
                      <span className="rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        기본
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-medium text-zinc-700">
                    수령인: {addr.recipientName} · 연락처: {DeliveryValidator.formatPhone(addr.recipientPhone)}
                  </span>
                  <span className="text-xs text-zinc-600">
                    ({addr.postalCode}) {addr.roadAddress}
                  </span>
                  <span className="text-xs text-zinc-500">{addr.detailAddress}</span>
                </button>
              )
            })}
            <button
              type="button"
              role="option"
              aria-selected={selectedTab === 'member'}
              onClick={() => { setMenuOpen(false); void onSelectMember() }}
              className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm transition hover:bg-zinc-50 ${
                selectedTab === 'member' ? 'bg-zinc-50 font-semibold' : 'font-medium'
              }`}
            >
              <span>회원 기본 정보 불러오기</span>
              <span className="text-xs text-zinc-500">가입/회원정보 기준</span>
            </button>
            <button
              type="button"
              role="option"
              aria-selected={selectedTab === 'custom'}
              onClick={() => { setMenuOpen(false); onSelectCustom() }}
              className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm transition hover:bg-zinc-50 ${
                selectedTab === 'custom' ? 'bg-zinc-50 font-semibold' : 'font-medium'
              }`}
            >
              <span>직접 입력</span>
              <span className="text-xs text-zinc-500">다른 수령인·주소 입력</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function OrderSummarySidebar({
  selectedItems,
  cartLoading,
  openCart,
  subtotal,
  shipping,
  totalAmount,
  checkoutMessage,
  payment,
  canPay,
  onRetryCancellation,
  onResetPayment,
}: {
  selectedItems: CartSelectedItem[]
  cartLoading: boolean
  openCart: () => void
  subtotal: number
  shipping: number
  totalAmount: number
  checkoutMessage?: string
  payment: CheckoutPaymentState
  canPay: boolean
  onRetryCancellation: () => void
  onResetPayment: () => void
}) {
  const isPreparing = payment.phase === 'creating' || payment.phase === 'settingAmount' || payment.phase === 'handedOff'
  const showOrderHistoryLink = ['cleanupFailed', 'unknownOrder', 'unknownPayment', 'handedOff'].includes(payment.phase)

  return (
    <aside className="h-fit rounded-xl bg-zinc-100 p-7 lg:sticky lg:top-28">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-medium tracking-[-0.03em]">주문 요약</h2>
        {selectedItems.length > 0 && (
          <button
            type="button"
            onClick={openCart}
            className="text-xs font-medium text-zinc-500 underline underline-offset-4 transition hover:text-zinc-950"
          >
            장바구니 수정
          </button>
        )}
      </div>
      {selectedItems.length > 0 && (
        <p className="mt-1.5 text-xs text-zinc-500">
          상품 수량 조절 및 삭제는 장바구니에서 변경할 수 있습니다.
        </p>
      )}
      <div className="my-6 max-h-[360px] divide-y divide-zinc-200 border-y border-zinc-200 overflow-y-auto border-y border-zinc-200 pr-1">
        {cartLoading && !selectedItems.length ? (
          <div aria-busy="true" aria-label="주문 상품 요약을 불러오는 중입니다" className="divide-y divide-zinc-200" role="status">
            {[0, 1].map((idx) => (
              <div className="flex items-start gap-4 py-4" key={idx}>
                <Skeleton className="size-16 shrink-0 rounded-md" tone="strong" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-16 rounded" tone="strong" />
                  <Skeleton className="h-4 w-3/4 rounded" tone="strong" />
                  <Skeleton className="h-3 w-20 rounded" tone="strong" />
                </div>
                <Skeleton className="h-4 w-16 shrink-0 rounded" tone="strong" />
              </div>
            ))}
          </div>
        ) : (
          <>
            {selectedItems.map((item, index) => (
              <CheckoutOrderItem key={item.cartItemId ?? `${item.productId}-${index}`} item={item} />
            ))}
            {!selectedItems.length && (
              <p className="py-8 text-center text-sm text-zinc-500">
                선택된 상품이 없습니다. 장바구니에서 주문할 상품을 선택해 주세요.
              </p>
            )}
          </>
        )}
      </div>
      <dl className="space-y-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-zinc-500">상품 금액</dt>
          <dd className="tabular-nums">{formatPrice(subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-zinc-500">배송비</dt>
          <dd className="tabular-nums">{formatPrice(shipping)}</dd>
        </div>
        <div className="flex justify-between border-t border-zinc-300 pt-4 text-lg">
          <dt>총 결제 금액</dt>
          <dd className="font-semibold tabular-nums">{formatPrice(totalAmount)}</dd>
        </div>
      </dl>
      {checkoutMessage && (
        <p className="mt-5 text-sm text-red-600" role="alert">
          {checkoutMessage}
        </p>
      )}
      {payment.phase === 'unknownOrder' && payment.startedAt !== undefined && (
        <p className="mt-2 text-sm text-zinc-600">
          주문 요청 시각 {new Date(payment.startedAt).toLocaleString('ko-KR')}
        </p>
      )}
      {payment.phase === 'cleanupFailed' && (
        <button type="button" className="mt-3 text-sm underline" onClick={onRetryCancellation}>
          주문 취소 다시 시도
        </button>
      )}
      {showOrderHistoryLink && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <Link href="/mypage/orders" className="underline">주문 내역 확인</Link>
          <button
            type="button"
            className="font-medium text-zinc-700 underline hover:text-black"
            onClick={onResetPayment}
          >
            결제 상태 초기화
          </button>
        </div>
      )}
      <button
        className="mt-7 h-14 w-full rounded-md bg-black text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-30"
        disabled={!selectedItems.length || payment.phase !== 'idle' || !canPay}
        type="submit"
      >
        {isPreparing
          ? '결제 준비 중...'
          : payment.phase === 'cancelling'
            ? '주문 취소 확인 중…'
            : `${formatPrice(totalAmount)} 결제하기`}
      </button>
    </aside>
  )
}

function AmountChangeDialog({
  payment,
  canPay,
  onCancel,
  onProceed,
}: {
  payment: CheckoutPaymentState
  canPay: boolean
  onCancel: () => void
  onProceed: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const reviewingAmount = payment.phase === 'review'

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (reviewingAmount && !dialog.open) dialog.showModal()
    else if (!reviewingAmount && dialog.open) dialog.close()
  }, [reviewingAmount])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="checkout-amount-title"
      aria-describedby="checkout-amount-description"
      className="m-auto w-[min(92%,440px)] rounded-xl border border-neutral-200 bg-white p-5 text-neutral-900 shadow-xl backdrop:bg-black/50 sm:p-7"
      onCancel={(event) => { event.preventDefault(); onCancel() }}
      onClose={onCancel}
    >
      <h2 id="checkout-amount-title" className="text-xl font-semibold tracking-tight">결제 금액 변경 안내</h2>
      <p id="checkout-amount-description" className="mt-3 text-sm text-neutral-600">
        주문 금액이 변경되었습니다. 변경된 금액을 확인해 주세요.
      </p>
      {payment.phase === 'review' && (
        <dl className="my-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 border-y border-neutral-200 py-4 text-sm">
          <dt className="text-neutral-600">기존 결제 금액</dt>
          <dd className="text-right tabular-nums">{formatPrice(payment.previousAmount)}</dd>
          <dt className="font-semibold">변경된 최종 결제 금액</dt>
          <dd className="text-right font-semibold tabular-nums">{formatPrice(payment.finalAmount)}</dd>
        </dl>
      )}
      <div className="mt-6 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={!reviewingAmount}
          className="rounded-md border border-neutral-300 px-3 py-3 font-semibold disabled:opacity-50"
        >
          결제 취소
        </button>
        <button
          type="button"
          onClick={onProceed}
          disabled={!reviewingAmount || !canPay}
          className="rounded-md bg-neutral-900 px-3 py-3 font-semibold text-white disabled:opacity-50"
        >
          결제 진행
        </button>
      </div>
    </dialog>
  )
}

function PostcodeModal({
  open,
  onClose,
  onComplete,
}: {
  open: boolean
  onClose: () => void
  onComplete: (zonecode: string, roadAddress: string) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [statusMessage, setStatusMessage] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    const host = hostRef.current
    if (!dialog || !host) return

    if (!open) {
      if (dialog.open) dialog.close()
      host.innerHTML = ''
      setStatusMessage('')
      return
    }

    let active = true
    host.innerHTML = ''
    if (!dialog.open) dialog.showModal()
    setStatusMessage('주소 검색을 불러오는 중입니다.')

    void loadPostcode()
      .then((Postcode) => {
        if (!active || !dialog.isConnected || !dialog.open) return
        setStatusMessage('')
        new Postcode({
          width: '100%',
          height: '100%',
          minWidth: 240,
          oncomplete({ zonecode, roadAddress }) {
            if (!active) return
            if (!zonecode || !roadAddress) {
              setStatusMessage('도로명 주소를 선택해 주세요.')
              return
            }
            onComplete(zonecode, roadAddress)
          },
        }).embed(host, { autoClose: false })
      })
      .catch(() => {
        if (active) setStatusMessage(postcodeError)
      })

    return () => {
      active = false
      host.innerHTML = ''
    }
  }, [open, onComplete])

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClose={onClose}
      className="m-auto w-[min(92%,500px)] rounded-xl border border-zinc-200 bg-white p-6 shadow-2xl backdrop:bg-black/50"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold">우편번호 및 도로명 주소 검색</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-2xl leading-none text-zinc-400 hover:text-black"
          aria-label="닫기"
        >
          &times;
        </button>
      </div>
      {statusMessage && <p className="mb-3 text-sm text-zinc-500">{statusMessage}</p>}
      <div ref={hostRef} className="h-[420px] w-full" />
    </dialog>
  )
}

function CheckoutOrderItem({ item }: { item: CartSelectedItem }) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const isBuild = Boolean(item.manualBuildId || item.autoBuildId || item.buildType)
  const isCustomKeycap = Boolean(!isBuild && item.customDesignData)
  const isAutoBuild = item.buildType === 'AUTO' || Boolean(item.autoBuildId)
  const partDetails = item.partDetails ?? []

  return (
    <div className="py-4 text-sm">
      <div className="flex items-start gap-4">
        {isBuild ? (
          <CustomBuildThumbnail
            parts={partDetails}
            fallbackUrl={item.image}
            alt={item.name}
            className="size-16 shrink-0 rounded-md border border-zinc-200"
          />
        ) : item.image ? (
          <img
            src={item.image}
            alt={item.name}
            className="size-16 shrink-0 rounded-md border border-zinc-200 object-cover"
            decoding="async"
            loading="lazy"
          />
        ) : (
          <div className="flex size-16 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-100 text-[10px] text-zinc-400">
            이미지 없음
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {isBuild ? (
              <>
                <span className="inline-flex items-center rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white">
                  커스텀 키보드
                </span>
                <span className="inline-flex items-center rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-700">
                  {isAutoBuild ? '자동 추천' : '수동 조립'}
                </span>
                <span className="text-[11px] text-zinc-500">
                  {item.includeAssembly ? '조립 대행' : '직접 조립'}
                </span>
              </>
            ) : isCustomKeycap ? (
              <span className="inline-flex items-center rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white">
                커스텀 키캡
              </span>
            ) : (
              <span className="inline-flex items-center rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                일반 상품
              </span>
            )}
          </div>
          <p className="truncate font-medium text-zinc-900">{item.name}</p>
          <p className="text-xs text-zinc-500 tabular-nums">수량: {item.quantity}개</p>
          {item.optionLabel && <p className="truncate text-xs text-zinc-400">{item.optionLabel}</p>}
          {isBuild && (
            <div className="pt-1">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 transition hover:text-zinc-950"
                onClick={() => setDetailsOpen((prev) => !prev)}
              >
                <span>{detailsOpen ? '구성품 접기' : `구성품 보기 (${partDetails.length || 4}종)`}</span>
                <span className="text-[10px]">{detailsOpen ? '▴' : '▾'}</span>
              </button>
            </div>
          )}
        </div>

        <strong className="shrink-0 text-sm font-semibold tabular-nums">
          {formatPrice(item.unitPrice * item.quantity)}
        </strong>
      </div>

      {detailsOpen && isBuild && (
        <div className="mt-3 ml-20 space-y-1.5 rounded-md border border-zinc-200 bg-white p-2.5 text-xs">
          {partDetails.length > 0 ? (
            partDetails.map((part: any) => (
              <div
                key={`${part.partType}-${part.productId}`}
                className="flex items-center justify-between gap-2"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600">
                    {PART_TYPE_LABELS[part.partType] || part.partType}
                  </span>
                  <span className="truncate text-zinc-800" title={part.name}>
                    {part.name}
                  </span>
                </div>
                <span className="shrink-0 font-medium text-zinc-600 tabular-nums">
                  {formatPrice(part.unitPrice)}
                </span>
              </div>
            ))
          ) : (
            <p className="text-zinc-500">선택 부품 4종 조합</p>
          )}
          <div className="flex items-center justify-between border-t border-dashed border-zinc-200 pt-1.5 text-[11px] text-zinc-500">
            <span>조립 공임비</span>
            <span className="font-medium text-zinc-700">
              {item.includeAssembly ? '+20,000원 (조립 대행)' : '0원 (직접 조립)'}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}