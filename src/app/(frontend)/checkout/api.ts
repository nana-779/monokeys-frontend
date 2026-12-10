import { ApiRequestError, apiRequest } from '@/lib/api-client'

export type ApiResponse<T> = {
  success: boolean
  message: string | null
  data: T
}

export type OrderItemInput = {
  cartItemId?: number
  productId?: number
  manualBuildId?: number
  autoBuildId?: number
  customDesignData?: string
  quantity: number
}

export type OrderCreateInput = {
  ordererEmail: string
  ordererName?: string
  ordererPhone?: string
  recipientName?: string
  recipientPhone?: string
  postalCode?: string
  roadAddress?: string
  detailAddress?: string
  deliveryMemo?: string
  items: OrderItemInput[]
}

export type OrderResponseData = {
  orderId: number
  orderNumber: string
  orderStatus: string
  ordererName: string
  ordererPhone: string
  ordererEmail: string
  totalProductAmount: number
  deliveryFee: number
  finalPayAmount: number
  orderedAt?: string
  createdAt?: string
  items?: Array<{
    orderItemId: number
    productId: number
    productName: string
    unitPrice: number
    quantity: number
    totalPrice: number
  }>
}

export async function submitOrderApi(input: OrderCreateInput): Promise<OrderResponseData> {
  const res = await apiRequest<ApiResponse<OrderResponseData>>('/api/orders', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return res.data
}

export async function getOrderApi(orderId: number): Promise<OrderResponseData> {
  const res = await apiRequest<ApiResponse<OrderResponseData>>(`/api/orders/${orderId}`, {
    method: 'GET',
  })
  return res.data
}

export type PaymentConfirmInput = {
  paymentKey: string
  orderId: string
  amount: number
}

export async function confirmPaymentApi(input: PaymentConfirmInput): Promise<OrderResponseData> {
  const res = await apiRequest<ApiResponse<OrderResponseData>>('/api/payments/complete', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return res.data
}

export async function recoverPaymentApi(input: PaymentConfirmInput): Promise<OrderResponseData> {
  const res = await apiRequest<ApiResponse<OrderResponseData>>('/api/payments/complete/recover', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return res.data
}

export function isApprovalUnconfirmed(error: unknown) {
  return !(error instanceof ApiRequestError)
    || [401, 408, 409, 429].includes(error.status)
    || error.status >= 500
}

export function canRetryPaymentApproval(error: unknown) {
  return error instanceof ApiRequestError && error.status === 409 && error.code === 'PAYMENT_APPROVAL_RETRYABLE'
}

const unconfirmedFailureCodes = new Set([
  'CONFIRM_FAILED', 'NETWORK_ERROR', 'TIMEOUT', 'PROVIDER_STATUS_UNHEALTHY',
  'FAILED_INTERNAL_SYSTEM_PROCESSING', 'FAILED_PAYMENT_INTERNAL_SYSTEM_PROCESSING', 'UNKNOWN',
])

export function isProviderFailureUnconfirmed(code: string | null) {
  return !code || unconfirmedFailureCodes.has(code.toUpperCase())
}

export const APPROVAL_PENDING_ORDER_KEY = 'monokeys.checkout.pending-approval'
export const PAYMENT_HANDOFF_ORDER_KEY = 'monokeys.checkout.handoff-order'

function notifyPaymentFailure(orderId: string, message: string, code?: string, options?: RequestInit) {
  const params = new URLSearchParams({ orderId, message })
  if (code) params.set('code', code)
  return apiRequest<ApiResponse<string>>(
    `/api/payments/fail?${params.toString()}`,
    { ...options, method: 'POST' },
  )
}

export async function cancelPendingOrderApi(
  orderId: string, message: string, keepalive = false, code = 'USER_CANCEL',
): Promise<void> {
  const result = await notifyPaymentFailure(orderId, message, code, { keepalive, signal: AbortSignal.timeout(15_000) })
  if (result?.success !== true) throw new Error('주문 취소 응답을 확인하지 못했습니다.')
}

export async function failPaymentApi(orderId: string, message?: string, code?: string): Promise<boolean> {
  try {
    const result = await notifyPaymentFailure(orderId, message || '결제 실패', code)
    return result?.success === true
  } catch (error) {
    // 400·403·404 같은 비일시적 상태는 재시도해도 바뀌지 않으므로 완료된 것으로 취급합니다.
    if (error instanceof ApiRequestError && [400, 403, 404].includes(error.status)) {
      return true
    }
    return false
  }
}
