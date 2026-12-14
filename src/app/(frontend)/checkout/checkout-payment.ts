type CreatedOrder = { orderNumber?: unknown; finalPayAmount?: unknown }

type PaymentAttempt = {
  previousAmount: number
  checkPaymentMethod: () => Promise<string | undefined>
  createOrder: () => Promise<CreatedOrder | null | undefined>
  setAmount: (amount: number) => Promise<unknown>
  requestPayment: (orderNumber: string) => Promise<unknown>
}

export type CheckoutPaymentState =
  | { phase: 'idle' | 'unknownPayment'; message?: string; previousAmount?: undefined }
  | { phase: 'unknownOrder'; message: string; startedAt?: number; previousAmount?: undefined }
  | { phase: 'cleanupFailed'; message: string; previousAmount?: number }
  | { phase: 'cancelling'; previousAmount?: number }
  | { phase: 'creating' | 'settingAmount' | 'handedOff'; previousAmount: number }
  | { phase: 'review'; previousAmount: number; finalAmount: number }

const unknownOrderMessage =
  '주문 생성 여부를 확인하지 못했습니다. 주문 내역을 확인하고, 확인이 어려우면 고객센터에 문의해 주세요.'
const offlineMessage = '인터넷 연결을 확인한 뒤 다시 결제해 주세요.'
const cleanupFailedMessage =
  '결제 대기 주문의 취소를 확인하지 못했습니다. 취소를 다시 시도하거나 주문 내역을 확인해 주세요.'
const invalidAmountMessage = '서버에서 확정한 결제 금액을 확인하지 못했습니다.'
const unknownPaymentMessage = '결제 결과를 확인하지 못했습니다. 다시 결제하기 전에 주문 내역을 확인해 주세요.'
const approvalPending = 'APPROVAL_PENDING'

const definitivePaymentErrors = new Set([
  'USER_CANCEL', 'PAY_PROCESS_CANCELED', 'WIDGET_NOT_READY', 'PAY_PROCESS_ABORTED',
  'REJECT_CARD_PAYMENT', 'EXCEED_MAX_DAILY_PAYMENT_COUNT', 'EXCEED_MAX_PAYMENT_AMOUNT',
])

type AmountWidget = { setAmount: (amount: { currency: 'KRW'; value: number }) => Promise<unknown> }
const widgetAmounts = new WeakMap<AmountWidget, Promise<unknown>>()

// 화면을 다시 열어도 공유 SDK에 남아 있는 이전 금액 설정과 새 설정이 겹치지 않게 합니다.
export async function setCheckoutWidgetAmount(widget: AmountWidget, amount: number, isCurrent: () => boolean) {
  const previous = widgetAmounts.get(widget) ?? Promise.resolve()
  const update = previous.catch(() => {}).then(async () => {
    if (isCurrent()) await widget.setAmount({ currency: 'KRW', value: amount })
  })
  widgetAmounts.set(widget, update)
  try {
    await update
  } finally {
    if (widgetAmounts.get(widget) === update) widgetAmounts.delete(widget)
  }
}

// 결제창을 열기 전까지 생성과 취소를 한 건씩 처리합니다.
export function createCheckoutPaymentFlow(deps: {
  onChange: (state: CheckoutPaymentState) => void
  remember: (pending: string | null) => void
  isOffline?: () => boolean
  cancelOrder: (orderNumber: string, reason: string, keepalive: boolean, code?: string) => Promise<void>
  creationWasRejected: (error: unknown) => boolean
  errorMessage: (error: unknown) => string
}) {
  let phase: CheckoutPaymentState['phase'] = 'idle'
  let attempt: PaymentAttempt | undefined
  let orderNumber: string | undefined
  let amount: number | undefined
  let cleanupCode: string | undefined
  let left = false

  function change(state: CheckoutPaymentState) {
    phase = state.phase
    deps.onChange(state)
  }

  function clear(message?: string) {
    orderNumber = undefined
    amount = undefined
    cleanupCode = undefined
    attempt = undefined
    deps.remember(null)
    change({ phase: 'idle', message })
  }

  function unknownOrder(startedAt?: number) {
    change({ phase: 'unknownOrder', message: unknownOrderMessage, startedAt })
  }

  async function cancel(reason: string, message: string, keepalive = false) {
    if (!orderNumber || phase === 'cancelling') return
    const previousAmount = attempt?.previousAmount
    deps.remember(cleanupCode ? `${orderNumber}:${cleanupCode}` : orderNumber)
    change({ phase: 'cancelling', previousAmount })
    try {
      await deps.cancelOrder(orderNumber, reason, keepalive, cleanupCode)
      clear(message)
    } catch {
      change({ phase: 'cleanupFailed', message: cleanupFailedMessage, previousAmount })
    }
  }

  async function pay() {
    if (!attempt || !orderNumber || amount === undefined) return
    const current = attempt
    const currentOrder = orderNumber
    change({ phase: 'settingAmount', previousAmount: current.previousAmount })
    try {
      await current.setAmount(amount)
      if (attempt !== current || phase !== 'settingAmount') return
      const restriction = await current.checkPaymentMethod()
      if (attempt !== current || phase !== 'settingAmount') return
      if (restriction) {
        await cancel(restriction, restriction, left)
        return
      }
      // 이후 화면 이탈은 토스 리다이렉트일 수 있어 성공·실패 페이지에 맡깁니다.
      change({ phase: 'handedOff', previousAmount: current.previousAmount })
      deps.remember(null)
      await current.requestPayment(currentOrder)
    } catch (error) {
      if (attempt !== current || (phase !== 'settingAmount' && phase !== 'handedOff')) return
      if (phase === 'handedOff' && left) return
      const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : undefined
      if (phase === 'handedOff' && (!code || !definitivePaymentErrors.has(code))) {
        deps.remember(`${currentOrder}:${approvalPending}`)
        change({ phase: 'unknownPayment', message: unknownPaymentMessage })
        return
      }
      if (code) cleanupCode = code
      const message = deps.errorMessage(error)
      await cancel(message, message, left)
    }
  }

  return {
    restore(pending: string | null, hasPendingApproval = false) {
      if (phase !== 'idle') return
      const [order, code] = (pending ?? '').split(':', 2)
      if (hasPendingApproval || (order && code === approvalPending)) {
        change({ phase: 'unknownPayment', message: unknownPaymentMessage })
        return
      }
      if (pending === null) return
      if (!order) {
        // 기존 빈 값도 잠금을 복원하며 최초 시각을 새로 추정하지 않습니다.
        const startedAt = Number(code)
        unknownOrder(Number.isSafeInteger(startedAt) && startedAt > 0 ? startedAt : undefined)
        return
      }
      orderNumber = order
      cleanupCode = code && definitivePaymentErrors.has(code) ? code : undefined
      change({ phase: 'cleanupFailed', message: cleanupFailedMessage })
    },
    async begin(input: PaymentAttempt) {
      if (phase !== 'idle') return
      left = false
      attempt = input
      change({ phase: 'creating', previousAmount: input.previousAmount })

      let restriction: string | undefined
      try {
        restriction = await input.checkPaymentMethod()
      } catch (error) {
        restriction = deps.errorMessage(error)
      }
      if (restriction || left) {
        attempt = undefined
        change({ phase: 'idle', message: restriction })
        return
      }

      // 요청이 전송되지 않은 경우에만 연결 복구 후 바로 재시도할 수 있습니다.
      if (deps.isOffline?.()) {
        attempt = undefined
        change({ phase: 'idle', message: offlineMessage })
        return
      }
      // 응답을 잃어도 최초 전송 시각은 보존합니다. 만료 시각만으로 생성 결과를 판단할 수 없습니다.
      const startedAt = Date.now()
      deps.remember(`:${startedAt}`)
      let created: CreatedOrder | null | undefined
      try {
        created = await input.createOrder()
      } catch (error) {
        if (deps.creationWasRejected(error)) clear(deps.errorMessage(error))
        else unknownOrder(startedAt)
        return
      }
      if (typeof created?.orderNumber !== 'string' || !created.orderNumber.trim()) {
        unknownOrder(startedAt)
        return
      }
      orderNumber = created.orderNumber
      deps.remember(orderNumber)
      if (left) {
        await cancel('결제 요청 전 화면 이탈', '결제를 취소했습니다.', true)
        return
      }
      const finalAmount = created.finalPayAmount
      if (typeof finalAmount !== 'number' || !Number.isSafeInteger(finalAmount) || finalAmount <= 0) {
        await cancel(invalidAmountMessage, invalidAmountMessage)
        return
      }
      amount = finalAmount
      if (amount !== input.previousAmount) {
        change({ phase: 'review', previousAmount: input.previousAmount, finalAmount: amount })
        return
      }
      await pay()
    },
    async proceed() {
      if (phase === 'review') await pay()
    },
    async cancelReview(restriction?: string) {
      if (phase === 'review') {
        await cancel(restriction ?? '결제 금액 변경 확인 중 취소', restriction ?? '결제를 취소했습니다.')
      }
    },
    async retryCancellation() {
      if (phase === 'cleanupFailed') await cancel('결제 대기 주문 취소 재시도', '결제를 취소했습니다.')
    },
    reset(message?: string) {
      left = false
      clear(message)
    },
    async leave() {
      left = true
      if (phase === 'review' || phase === 'settingAmount') {
        await cancel('결제 요청 전 화면 이탈', '결제를 취소했습니다.', true)
      }
    },
  }
}