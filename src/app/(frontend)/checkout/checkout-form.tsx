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

function formatPhone(digits: string) {
  const only = digits.replace(/[^0-9]/g, '').slice(0, 11)
  return [only.slice(0, 3), only.slice(3, 7), only.slice(7, 11)].filter(Boolean).join('-')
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
  const [selectedAddressTab, setSelectedAddressTab] = useState<'member' | 'custom' | number>('custom')
  const [addressMenuOpen, setAddressMenuOpen] = useState(false)
  const [postcodeMessage, setPostcodeMessage] = useState('')

  // 주문 페이지 진입 시 최신 수량/재고 동기화
  useEffect(() => {
    if (typeof refreshCart === 'function') {
      void refreshCart()
    }
  }, [refreshCart])

  const postcodeDialog = useRef<HTMLDialogElement>(null)
  const postcodeHost = useRef<HTMLDivElement>(null)
  const postcodeSession = useRef<symbol | null>(null)
  const detailAddressInputRef = useRef<HTMLInputElement>(null)
  const defaultUserInfoRef = useRef<{
    email?: string | null
    name?: string | null
    phone?: string | null
    postalCode?: string | null
    roadAddress?: string | null
    detailAddress?: string | null
  } | null>(null)

  const tossWidgetsState = useTossWidgets()
  const { widgets } = tossWidgetsState
  const [readyWidget, setReadyWidget] = useState<{
    widgets: NonNullable<typeof widgets>; amount: number; revision: number
    checkPaymentMethod: () => Promise<string | undefined>
  }>()
  const [widgetError, setWidgetError] = useState('')
  const [selectionError, setSelectionError] = useState<string | null | undefined>(null)
  const [agreedRequiredTerms, setAgreedRequiredTerms] = useState(true)
  const readyWidgetRef = useRef<typeof readyWidget>(undefined)
  const amountDialog = useRef<HTMLDialogElement>(null)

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

  const reviewingAmount = payment.phase === 'review'
  useEffect(() => {
    const dialog = amountDialog.current
    if (!dialog) return
    if (reviewingAmount && !dialog.open) dialog.showModal()
    else if (!reviewingAmount && dialog.open) dialog.close()
  }, [reviewingAmount])

  // DB에 저장된 회원 이메일과 배송지 목록을 불러옵니다. (초기 기본값은 '직접 입력' 상태를 유지합니다.)
  useEffect(() => {
    let active = true
    void Promise.allSettled([getCurrentUser(), getMyAddresses()]).then(([userResult, addressesResult]) => {
      if (!active) return
      const user = userResult.status === 'fulfilled' ? userResult.value.user : null
      const addresses = addressesResult.status === 'fulfilled' ? addressesResult.value : []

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

      setSavedAddresses(addresses)
    })
    return () => {
      active = false
    }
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
    } catch {
      // ignore
    }
    return defaultUserInfoRef.current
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

  /** 선택한 배송지·회원정보·직접 입력에 따라 수령인 및 주소 5개 필드를 일괄 반영합니다. */
  const applyDeliveryFields = (fields: {
    name?: string | null
    phone?: string | null
    postalCode?: string | null
    roadAddress?: string | null
    detailAddress?: string | null
  }) => {
    setMessage('')
    setRecipientName(fields.name ?? '')
    setPhone((fields.phone ?? '').replace(/[^0-9]/g, '').slice(0, 11))
    setPostalCode(fields.postalCode ?? '')
    setRoadAddress(fields.roadAddress ?? '')
    setDetailAddress(fields.detailAddress ?? '')
  }

  const handleSelectSavedAddress = (addr: SavedAddress) => {
    setSelectedAddressTab(addr.addressId)
    setAddressMenuOpen(false)
    // 기본 배송지는 수령인·연락처까지 모두 채우고, 일반 배송지는 주소 정보만 채웁니다.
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
    setAddressMenuOpen(false)
    if (info) {
      applyDeliveryFields(info)
    }
  }

  const handleSelectCustomInput = () => {
    setSelectedAddressTab('custom')
    setAddressMenuOpen(false)
    applyDeliveryFields({})
  }

  const selectedAddressObj =
    typeof selectedAddressTab === 'number'
      ? savedAddresses.find((a) => a.addressId === selectedAddressTab)
      : undefined

  // 배송 요청사항(deliveryMemo)을 제외한 필수 배송 정보 검증 및 하단 안내 문구 계산
  const trimmedEmail = userEmail.trim()
  const isValidEmail = EMAIL_REGEX.test(trimmedEmail)
  const cleanPhoneDigits = phone.replace(/[^0-9]/g, '').slice(0, 11)
  const isValidMobilePhone = cleanPhoneDigits.startsWith('010') && cleanPhoneDigits.length >= 10
  const getValidationHint = () => {
    if (!trimmedEmail) return '주문자 이메일을 입력해 주세요.'
    if (!isValidEmail) return '올바른 이메일 형식으로 입력해 주세요.'
    if (!recipientName.trim()) return '수령인 이름을 입력해 주세요.'
    if (!cleanPhoneDigits) return '수령인 전화번호를 입력해 주세요.'
    if (!isValidMobilePhone) return '수령인 전화번호는 010으로 시작하는 10~11자리 숫자로 입력해 주세요.'
    if (!postalCode.trim() || !roadAddress.trim()) return '배송지 주소를 검색하여 입력해 주세요.'
    if (!detailAddress.trim()) return '상세 주소를 입력해 주세요.'
    if (!agreedRequiredTerms) return '필수 약관에 동의해 주세요.'
    return ''
  }

  const validationHint = getValidationHint()
  const isDeliveryFormComplete = Boolean(
    isValidEmail &&
    recipientName.trim() &&
    isValidMobilePhone &&
    postalCode.trim() &&
    roadAddress.trim() &&
    detailAddress.trim(),
  )

  const subtotal = selectedItems.reduce((total, item) => total + item.unitPrice * item.quantity, 0)
  const shipping = selectedItems.reduce((total, item) => total + item.shippingFee, 0)
  const totalAmount = subtotal + shipping
  // 주문을 처리하는 동안 장바구니 갱신이 결제 위젯의 금액을 다시 쓰지 않도록 고정합니다.
  const previewAmount = payment.previousAmount ?? totalAmount
  const widgetReady = readyWidget?.widgets === widgets && readyWidget.amount === previewAmount &&
    readyWidget.revision === previewRevision
  const canPay = widgetReady && selectionError === undefined && agreedRequiredTerms && isDeliveryFormComplete
  const flowMessage = 'message' in payment ? payment.message : undefined
  const checkoutMessage = message || validationHint || (
    widgetReady && !widgetError && flowMessage === selectionError ? undefined : flowMessage
  )

  useEffect(() => {
    if (reviewingAmount && widgetReady && selectionError) {
      void paymentFlow.cancelReview(selectionError)
    }
  }, [paymentFlow, reviewingAmount, selectionError, widgetReady])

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
      if (handleAgreementStatus) {
        agreementWidget?.off?.('agreementStatusChange', handleAgreementStatus)
      }
      if (readyWidgetRef.current === prepared) readyWidgetRef.current = undefined
      selection?.dispose()
      void rendering?.dispose().catch(() => {})
    }
  }, [widgets, previewAmount, previewRevision])

  // 우편번호 및 도로명 주소 검색 모달 열기/닫기
  const closeAddressSearch = () => {
    postcodeSession.current = null
    const dialog = postcodeDialog.current
    if (dialog?.open) dialog.close()
    if (postcodeHost.current) postcodeHost.current.innerHTML = ''
    setPostcodeMessage('')
  }

  const openAddressSearch = async () => {
    const dialog = postcodeDialog.current
    const host = postcodeHost.current
    if (!dialog || !host) return

    const session = Symbol('postcode')
    postcodeSession.current = session
    host.innerHTML = ''

    const isCurrent = () => dialog.isConnected && dialog.open && postcodeSession.current === session
    dialog.showModal()
    setPostcodeMessage('주소 검색을 불러오는 중입니다.')

    try {
      const Postcode = await loadPostcode()
      if (!isCurrent()) return
      setPostcodeMessage('')
      new Postcode({
        width: '100%',
        height: '100%',
        minWidth: 240,
        oncomplete({ zonecode, roadAddress: selectedRoadAddress }) {
          if (!isCurrent()) return
          if (!zonecode || !selectedRoadAddress) {
            setPostcodeMessage('도로명 주소를 선택해 주세요.')
            return
          }
          setSelectedAddressTab('custom')
          setPostalCode(zonecode)
          setRoadAddress(selectedRoadAddress)
          setDetailAddress('')
          setMessage('')
          closeAddressSearch()
          setTimeout(() => {
            detailAddressInputRef.current?.focus()
          }, 50)
        },
      }).embed(host, { autoClose: false })
    } catch {
      if (isCurrent()) setPostcodeMessage(postcodeError)
    }
  }

  const submitOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedItems.length || payment.phase !== 'idle' || !widgets || !canPay ||
        !readyWidget || readyWidgetRef.current !== readyWidget) return

    setMessage('')

    if (!agreedRequiredTerms) {
      setMessage('필수 약관에 동의해 주세요.')
      return
    }

    const cleanRecipientName = recipientName.trim()
    const cleanPhone = phone.replace(/[^0-9]/g, '').slice(0, 11)
    const cleanEmail = userEmail.trim()
    const cleanPostalCode = postalCode.trim()
    const cleanRoadAddress = roadAddress.trim()
    const cleanDetailAddress = detailAddress.trim()

    if (!EMAIL_REGEX.test(cleanEmail) || !cleanRecipientName || !cleanPhone.startsWith('010') || cleanPhone.length < 10 || !cleanPostalCode || !cleanRoadAddress || !cleanDetailAddress) {
      setMessage(validationHint || '필수 배송 정보를 모두 입력해 주세요.')
      if (!cleanDetailAddress && cleanRoadAddress) {
        detailAddressInputRef.current?.focus()
      }
      return
    }

    const items = selectedItems.map((item) => ({
      cartItemId: item.cartItemId,
      productId: item.productId && !item.manualBuildId && !item.autoBuildId ? Number(item.productId) : undefined,
      manualBuildId: item.manualBuildId,
      autoBuildId: item.autoBuildId,
      customDesignData: item.customDesignData,
      quantity: item.quantity,
    }))
    const firstItemName = selectedItems[0]?.name || '주문 상품'
    const orderName = selectedItems.length > 1
      ? `${firstItemName} 외 ${selectedItems.length - 1}건`
      : firstItemName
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
        ordererEmail: cleanEmail,
        ordererName: cleanRecipientName,
        ordererPhone: cleanPhone,
        recipientName: cleanRecipientName,
        recipientPhone: cleanPhone,
        postalCode: cleanPostalCode,
        roadAddress: cleanRoadAddress,
        detailAddress: cleanDetailAddress,
        deliveryMemo: deliveryMemo.trim(),
        items,
      }),
      setAmount: async (amount) => {
        ensureWidgetIsCurrent()
        if (amount !== prepared.amount) needsPreviewReset.current = true
        await setCheckoutWidgetAmount(widgets, amount, () => readyWidgetRef.current === prepared)
        ensureWidgetIsCurrent()
      },
      requestPayment: async (orderId) => {
        try {
          sessionStorage.setItem(PAYMENT_HANDOFF_ORDER_KEY, orderId)
        } catch { /* 저장소를 사용할 수 없음 */ }
        try {
          return await widgets.requestPayment({
            orderId,
            orderName,
            customerEmail: cleanEmail,
            customerName: cleanRecipientName,
            successUrl: `${window.location.origin}/checkout/success`,
            failUrl: `${window.location.origin}/checkout/fail`,
          })
        } catch (error) {
          try {
            if (sessionStorage.getItem(PAYMENT_HANDOFF_ORDER_KEY) === orderId) {
              sessionStorage.removeItem(PAYMENT_HANDOFF_ORDER_KEY)
            }
          } catch { /* 저장소를 사용할 수 없음 */ }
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
    );
  }

  return (
    <>
      <form onSubmit={submitOrder} className="grid grid-cols-[1fr_.75fr] gap-16 max-lg:grid-cols-1">
        <div>
          <p className="mb-4 text-xs font-semibold tracking-[0.2em] text-zinc-500">CHECKOUT</p>
          <h1 className="mb-12 text-5xl font-medium tracking-[-0.06em]">
            배송 정보를 입력해 주세요
          </h1>

          {/* 배송 정보 선택 드롭다운 (저장된 배송지 / 회원 기본 정보 / 직접 입력) */}
          <div className="relative mb-7 space-y-2">
            <label className="block text-sm font-medium text-zinc-800">배송지 선택</label>
            <button
              type="button"
              aria-expanded={addressMenuOpen}
              onClick={() => setAddressMenuOpen((prev) => !prev)}
              className="flex min-h-14 w-full items-center justify-between gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-left text-sm transition hover:border-zinc-950"
            >
              {selectedAddressObj ? (
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-zinc-950">{selectedAddressObj.addressAlias}</span>
                  {selectedAddressObj.isDefault && (
                    <span className="rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      기본
                    </span>
                  )}
                  <span className="text-xs text-zinc-500">
                    수령인: {selectedAddressObj.recipientName} · {formatPhone(selectedAddressObj.recipientPhone)}
                  </span>
                </div>
              ) : (
                <span className="truncate font-medium text-zinc-900">
                  {selectedAddressTab === 'custom' ? '직접 입력 (새로운 배송지)' : '회원 기본 정보'}
                </span>
              )}
              <span className="ml-3 shrink-0 text-xs text-zinc-500">{addressMenuOpen ? '▴' : '▾'}</span>
            </button>

            {addressMenuOpen && (
              <div
                className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-lg"
                role="listbox"
                aria-label="배송 정보 목록"
              >
                <div className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">
                  {savedAddresses.map((addr) => {
                    const active = selectedAddressTab === addr.addressId
                    return (
                      <button
                        key={addr.addressId}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => handleSelectSavedAddress(addr)}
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
                          수령인: {addr.recipientName} · 연락처: {formatPhone(addr.recipientPhone)}
                        </span>
                        <span className="text-xs text-zinc-600">
                          ({addr.postalCode}) {addr.roadAddress}
                        </span>
                        <span className="text-xs text-zinc-500">
                          {addr.detailAddress}
                        </span>
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedAddressTab === 'member'}
                    onClick={() => void handleSelectMemberInfo()}
                    className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm transition hover:bg-zinc-50 ${
                      selectedAddressTab === 'member' ? 'bg-zinc-50 font-semibold' : 'font-medium'
                    }`}
                  >
                    <span>회원 기본 정보 불러오기</span>
                    <span className="text-xs text-zinc-500">가입/회원정보 기준</span>
                  </button>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedAddressTab === 'custom'}
                    onClick={handleSelectCustomInput}
                    className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm transition hover:bg-zinc-50 ${
                      selectedAddressTab === 'custom' ? 'bg-zinc-50 font-semibold' : 'font-medium'
                    }`}
                  >
                    <span>직접 입력</span>
                    <span className="text-xs text-zinc-500">다른 수령인·주소 입력</span>
                  </button>
                </div>
              </div>
            )}
          </div>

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
                  onChange={(e) => {
                    if (message) setMessage('')
                    setUserEmail(e.target.value)
                  }}
                  name="email"
                  placeholder="User@Example.com"
                  required
                  type="email"
                />
                {userEmail && (
                  <ClearInputButton
                    label="이메일 지우기"
                    onClick={() => setUserEmail('')}
                  />
                )}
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
                  name="recipientName"
                  value={recipientName}
                  onChange={(e) => {
                    if (message) setMessage('')
                    setSelectedAddressTab('custom')
                    setRecipientName(e.target.value)
                  }}
                  placeholder="Name"
                  required
                />
                {recipientName && (
                  <ClearInputButton
                    label="수령인 지우기"
                    onClick={() => {
                      setSelectedAddressTab('custom')
                      setRecipientName('')
                    }}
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
                  value={formatPhone(phone)}
                  onChange={(event) => {
                    if (message) setMessage('')
                    setSelectedAddressTab('custom')
                    setPhone(event.target.value.replace(/[^0-9]/g, '').slice(0, 11))
                  }}
                />
                {phone && (
                  <ClearInputButton
                    label="연락처 지우기"
                    onClick={() => {
                      setSelectedAddressTab('custom')
                      setPhone('')
                    }}
                  />
                )}
              </div>
            </div>

            {/* 배송지 주소 영역 (우편번호 검색 + 기본 주소 + 상세 주소 + 배송 메모) */}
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
                  onClick={openAddressSearch}
                />
                <button
                  type="button"
                  onClick={openAddressSearch}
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
                onClick={openAddressSearch}
              />

              <div className="relative">
                <input
                  ref={detailAddressInputRef}
                  className="h-14 w-full rounded-md border border-zinc-300 bg-white px-4 pr-11 text-sm outline-none transition focus:border-black"
                  name="detailAddress"
                  placeholder="상세 주소를 입력해 주세요 (동·호수 등)"
                  value={detailAddress}
                  onChange={(e) => {
                    if (message) setMessage('')
                    setSelectedAddressTab('custom')
                    setDetailAddress(e.target.value)
                  }}
                  required
                />
                {detailAddress && (
                  <ClearInputButton
                    label="상세 주소 지우기"
                    onClick={() => {
                      setSelectedAddressTab('custom')
                      setDetailAddress('')
                    }}
                  />
                )}
              </div>

              <div className="relative">
                <input
                  className="h-14 w-full rounded-md border border-zinc-300 bg-white px-4 pr-11 text-sm outline-none transition focus:border-black"
                  name="deliveryMemo"
                  placeholder="배송 요청사항을 입력해 주세요 (선택)"
                  value={deliveryMemo}
                  onChange={(e) => setDeliveryMemo(e.target.value)}
                />
                {deliveryMemo && (
                  <ClearInputButton
                    label="배송 요청사항 지우기"
                    onClick={() => setDeliveryMemo('')}
                  />
                )}
              </div>
            </div>
          </div>

          {/* 토스페이먼츠 결제 위젯 영역 */}
          <div className="mt-10 rounded-xl border border-zinc-200 p-6">
            <h2 className="mb-4 text-lg font-medium">결제 수단 선택</h2>
            {tossWidgetsState.status === 'error' && (
              <p className="mb-4 text-sm text-red-600">{tossWidgetsState.message}</p>
            )}
            {(widgetError || (widgetReady && selectionError)) && (
              <div className="mb-4 text-sm" role="alert">
                <p className="text-red-600">{widgetError || selectionError}</p>
                {(widgetError || selectionError === paymentSelectionError) && (
                  <button type="button" className="mt-2 underline" disabled={payment.phase !== 'idle'}
                    onClick={() => setPreviewRevision((revision) => revision + 1)}>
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
          <div className="my-6 divide-y divide-zinc-200 border-y border-zinc-200">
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
                  <CheckoutOrderItem
                    key={item.cartItemId ?? `${item.productId}-${index}`}
                    item={item}
                  />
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
            <button type="button" className="mt-3 text-sm underline" onClick={() => void paymentFlow.retryCancellation()}>
              주문 취소 다시 시도
            </button>
          )}
          {(payment.phase === 'cleanupFailed' || payment.phase === 'unknownOrder'
            || payment.phase === 'unknownPayment' || payment.phase === 'handedOff') && (
            <Link href="/mypage/orders" className="mt-3 block text-sm underline">주문 내역 확인</Link>
          )}
          <button
            className="mt-7 h-14 w-full rounded-md bg-black text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-30"
            disabled={!selectedItems.length || payment.phase !== 'idle' || !canPay}
            type="submit"
          >
            {payment.phase === 'creating' || payment.phase === 'settingAmount' || payment.phase === 'handedOff'
              ? '결제 준비 중...'
              : payment.phase === 'cancelling' ? '주문 취소 확인 중…' : `${formatPrice(totalAmount)} 결제하기`}
          </button>
        </aside>
      </form>

      <dialog
        ref={amountDialog}
        aria-labelledby="checkout-amount-title"
        aria-describedby="checkout-amount-description"
        className="m-auto w-[min(92%,440px)] rounded-xl border border-neutral-200 bg-white p-5 text-neutral-900 shadow-xl backdrop:bg-black/50 sm:p-7"
        onCancel={(event) => {
          event.preventDefault()
          void paymentFlow.cancelReview()
        }}
        onClose={() => void paymentFlow.cancelReview()}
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
          <button type="button" onClick={() => void paymentFlow.cancelReview()} disabled={!reviewingAmount}
            className="rounded-md border border-neutral-300 px-3 py-3 font-semibold disabled:opacity-50">
            결제 취소
          </button>
          <button type="button" onClick={() => void paymentFlow.proceed()} disabled={!reviewingAmount || !canPay}
            className="rounded-md bg-neutral-900 px-3 py-3 font-semibold text-white disabled:opacity-50">
            결제 진행
          </button>
        </div>
      </dialog>

      {/* 카카오 다음 우편번호 검색 팝업 다이얼로그 */}
      <dialog
        ref={postcodeDialog}
        onCancel={closeAddressSearch}
        className="m-auto w-[min(92%,500px)] rounded-xl border border-zinc-200 bg-white p-6 shadow-2xl backdrop:bg-black/50"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">우편번호 및 도로명 주소 검색</h2>
          <button
            type="button"
            onClick={closeAddressSearch}
            className="text-2xl leading-none text-zinc-400 hover:text-black"
            aria-label="닫기"
          >
            &times;
          </button>
        </div>
        {postcodeMessage && <p className="mb-3 text-sm text-zinc-500">{postcodeMessage}</p>}
        <div ref={postcodeHost} className="h-[420px] w-full" />
      </dialog>
    </>
  )
}

function CheckoutOrderItem({ item }: { item: (typeof useCart extends () => { selectedItems: (infer T)[] } ? T : any) }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const isBuild = Boolean(item.manualBuildId || item.autoBuildId || item.buildType);
  const isCustomKeycap = Boolean(!isBuild && item.customDesignData);
  const isAutoBuild = item.buildType === 'AUTO' || Boolean(item.autoBuildId);
  const partDetails = item.partDetails ?? [];
  return (
    <div className="py-4 text-sm">
      <div className="flex items-start gap-4">
        {/* 1. 상품 썸네일 이미지 */}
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
        {/* 2. 상품 정보 및 배지 */}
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
          {item.optionLabel && (
            <p className="truncate text-xs text-zinc-400">{item.optionLabel}</p>
          )}
          {/* ⭐️ 장바구니와 동일한 구성품 보기 토글 버튼 */}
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
        {/* 3. 가격 */}
        <strong className="shrink-0 text-sm font-semibold tabular-nums">
          {formatPrice(item.unitPrice * item.quantity)}
        </strong>
      </div>
      {/* ⭐️ [장바구니와 동일한 부품 상세 아코디언 박스] */}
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
  );
}