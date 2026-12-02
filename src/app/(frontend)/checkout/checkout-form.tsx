'use client'

import { useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { useCart } from '@/features/cart/cart-provider'
import { getCurrentUser } from '@/features/auth/api'
import { getMyAddresses, type SavedAddress } from '@/features/user/api'
import { formatPrice } from '@/lib/store-shared'
import { failPaymentApi, submitOrderApi } from './api'
import { useTossWidgets } from '@/features/payments/use-toss-widgets'
import { renderPaymentWidgets } from '@/features/payments/order-widget-rendering'
import { paymentErrorMessage } from '@/features/payments/payment-request'
import { loadPostcode, postcodeError } from '@/features/user/postcode'
import { ProductCartContext } from '@/features/cart/components/CartContext'
import { ClearInputButton } from '@/components/common/clear-input-button'
import { Skeleton } from '@/components/common/skeleton'
import { CustomBuildThumbnail } from '@/components/common/custom-build-thumbnail'
import { BUILD_PART_TYPE_LABELS } from '@/lib/build-parts'
import Link from 'next/link'

const PART_TYPE_LABELS = BUILD_PART_TYPE_LABELS

function formatPhone(digits: string) {
  const only = digits.replace(/[^0-9]/g, '').slice(0, 11)
  return [only.slice(0, 3), only.slice(3, 7), only.slice(7, 11)].filter(Boolean).join('-')
}

export function CheckoutForm() {
  const { selectedItems, cartLoading, openCart } = useCart()
  const { refreshCart } = useContext(ProductCartContext)

  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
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
  const [widgetReady, setWidgetReady] = useState(false)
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
      alert('등록된 기본 이메일이 없습니다.')
      return
    }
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

  const subtotal = selectedItems.reduce((total, item) => total + item.unitPrice * item.quantity, 0)
  const shipping = selectedItems.reduce((total, item) => total + item.shippingFee, 0)
  const totalAmount = subtotal + shipping

  useEffect(() => {
    if (!widgets || totalAmount <= 0) return
    let active = true

    // 위젯에 결제 금액 설정
    void widgets.setAmount({ currency: 'KRW', value: totalAmount })

    const rendering = renderPaymentWidgets(widgets, {
      payment: '#toss-payment-method',
      agreement: '#toss-agreement',
    })

    rendering.ready.then(
      () => {
        if (active) setWidgetReady(true)
      },
      () => {
        if (active) setWidgetReady(false)
      },
    )

    return () => {
      active = false
      void rendering.dispose().catch(() => {})
    }
  }, [widgets, totalAmount])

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
            setPostcodeMessage('도로명 주소가 포함된 검색 결과를 선택해 주세요.')
            return
          }
          setSelectedAddressTab('custom')
          setPostalCode(zonecode)
          setRoadAddress(selectedRoadAddress)
          setDetailAddress('')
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
    if (!selectedItems.length || isSubmitting) return

    setIsSubmitting(true)
    setMessage('')

    const cleanRecipientName = recipientName.trim()
    const cleanPhone = phone.replace(/[^0-9]/g, '')
    const cleanEmail = userEmail.trim()
    const cleanRoadAddress = roadAddress.trim()
    const cleanDetailAddress = detailAddress.trim()

    if (!cleanEmail) {
      setMessage('주문자 이메일을 입력해 주세요.')
      setIsSubmitting(false)
      return
    }

    if (!cleanRecipientName) {
      setMessage('받는 분 이름을 입력해 주세요.')
      setIsSubmitting(false)
      return
    }

    if (cleanPhone.length < 10) {
      setMessage('올바른 전화번호를 입력해 주세요. (10~11자리 숫자)')
      setIsSubmitting(false)
      return
    }

    if (!cleanRoadAddress) {
      setMessage('배송지 주소를 검색하여 입력해 주세요.')
      setIsSubmitting(false)
      return
    }

    if (!cleanDetailAddress) {
      setMessage('상세 주소를 입력해 주세요.')
      setIsSubmitting(false)
      detailAddressInputRef.current?.focus()
      return
    }

    let createdOrderNumber: string | null = null
    try {
      const items = selectedItems.map((item) => ({
        cartItemId: item.cartItemId,
        productId: item.productId && !item.manualBuildId && !item.autoBuildId ? Number(item.productId) : undefined,
        manualBuildId: item.manualBuildId,
        autoBuildId: item.autoBuildId,
        customDesignData: item.customDesignData,
        quantity: item.quantity,
      }))

      // 1. 백엔드에 PENDING(결제 대기) 상태로 주문서 생성 (배송지 정보 포함)
      const result = await submitOrderApi({
        ordererEmail: cleanEmail,
        ordererName: cleanRecipientName,
        ordererPhone: cleanPhone,
        recipientName: cleanRecipientName,
        recipientPhone: cleanPhone,
        postalCode: postalCode.trim(),
        roadAddress: cleanRoadAddress,
        detailAddress: cleanDetailAddress,
        deliveryMemo: deliveryMemo.trim(),
        items,
      })
      createdOrderNumber = result.orderNumber

      if (!widgets || !widgetReady) {
        setMessage('결제 위젯이 아직 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.')
        if (createdOrderNumber) {
          void failPaymentApi(createdOrderNumber, '결제 위젯 미준비', 'WIDGET_NOT_READY')
        }
        setIsSubmitting(false)
        return
      }

      // 2. 토스페이먼츠 결제 요청 (결제 완료 시 successUrl, 실패/취소 시 failUrl로 이동)
      const firstItemName = selectedItems[0]?.name || '주문 상품'
      const orderName =
        selectedItems.length > 1
          ? `${firstItemName} 외 ${selectedItems.length - 1}건`
          : firstItemName

      await widgets.requestPayment({
        orderId: result.orderNumber,
        orderName,
        customerEmail: cleanEmail,
        customerName: cleanRecipientName,
        successUrl: `${window.location.origin}/checkout/success`,
        failUrl: `${window.location.origin}/checkout/fail`,
      })
    } catch (err) {
      if (createdOrderNumber) {
        const errorCode = typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown}).code ?? '')
          : undefined
        void failPaymentApi(createdOrderNumber, paymentErrorMessage(err), errorCode)
      }
      setMessage(paymentErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (selectedItems.length === 0) {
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
              className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-left text-sm transition hover:border-zinc-950"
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
                        className={`flex w-full cursor-pointer flex-col items-start gap-1 px-4 py-3 text-left transition hover:bg-zinc-50 ${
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
                    className={`flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm transition hover:bg-zinc-50 ${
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
                    className={`flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm transition hover:bg-zinc-50 ${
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
                  className="cursor-pointer rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:border-zinc-950 hover:bg-white hover:text-zinc-950"
                >
                  기본 이메일 불러오기
                </button>
              </div>
              <div className="relative">
                <input
                  id="ordererEmail"
                  className="h-14 w-full rounded-md border border-zinc-300 px-4 pr-11 outline-none transition focus:border-black"
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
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
                  className="h-14 w-36 rounded-md border border-zinc-300 bg-zinc-50 px-4 text-sm outline-none transition focus:border-black"
                  name="postalCode"
                  placeholder="우편번호"
                  readOnly
                  value={postalCode}
                  required
                />
                <button
                  type="button"
                  onClick={openAddressSearch}
                  className="cursor-pointer h-14 shrink-0 rounded-md border border-zinc-300 bg-white px-5 text-sm font-medium transition hover:border-black hover:bg-zinc-50"
                >
                  우편번호 검색
                </button>
              </div>

              <input
                className="h-14 w-full cursor-pointer rounded-md border border-zinc-300 bg-zinc-50 px-4 text-sm outline-none transition focus:border-black"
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
            {tossWidgetsState.status !== 'error' && !widgetReady && (cartLoading || totalAmount > 0) && (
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
                className="cursor-pointer text-xs font-medium text-zinc-500 underline underline-offset-4 transition hover:text-zinc-950"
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
              <dd>{formatPrice(subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">배송비</dt>
              <dd>{formatPrice(shipping)}</dd>
            </div>
            <div className="flex justify-between border-t border-zinc-300 pt-4 text-lg">
              <dt>총 결제 금액</dt>
              <dd className="font-semibold">{formatPrice(totalAmount)}</dd>
            </div>
          </dl>
          {message && (
            <p className="mt-5 text-sm text-red-600" role="alert">
              {message}
            </p>
          )}
          <button
            className="cursor-pointer mt-7 h-14 w-full rounded-md bg-black text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-30"
            disabled={!selectedItems.length || isSubmitting || !widgetReady}
            type="submit"
          >
            {payment.phase === 'creating' || payment.phase === 'settingAmount' || payment.phase === 'handedOff'
              ? '결제 준비 중...'
              : payment.phase === 'cancelling' ? '주문 취소 확인 중…' : `${formatPrice(totalAmount)} 결제하기`}
          </button>
        </aside>
      </form>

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
            className="cursor-pointer text-2xl leading-none text-zinc-400 hover:text-black"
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
          <p className="text-xs text-zinc-500">수량: {item.quantity}개</p>
          {item.optionLabel && (
            <p className="truncate text-xs text-zinc-400">{item.optionLabel}</p>
          )}
          {/* ⭐️ 장바구니와 동일한 구성품 보기 토글 버튼 */}
          {isBuild && (
            <div className="pt-1">
              <button
                type="button"
                className="cursor-pointer inline-flex items-center gap-1 text-xs font-medium text-zinc-600 transition hover:text-zinc-950"
                onClick={() => setDetailsOpen((prev) => !prev)}
              >
                <span>{detailsOpen ? '구성품 접기' : `구성품 보기 (${partDetails.length || 4}종)`}</span>
                <span className="text-[10px]">{detailsOpen ? '▴' : '▾'}</span>
              </button>
            </div>
          )}
        </div>
        {/* 3. 가격 */}
        <strong className="shrink-0 text-sm font-semibold">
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
                <span className="shrink-0 font-medium text-zinc-600">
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