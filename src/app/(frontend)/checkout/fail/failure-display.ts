import { PAYMENT_HANDOFF_ORDER_KEY, isProviderFailureUnconfirmed } from '../api'

export type CheckoutFailureDisplay = {
  pending: boolean
  code: string
  message: string
}

export type VerifiedFailureNotification = {
  orderId: string
  code: string
  message: string
}

type SearchParamReader = Pick<URLSearchParams, 'getAll'>
type HandoffStorage = Pick<Storage, 'getItem' | 'removeItem'>

const DEFAULT_FAILURE_CODE = 'PAYMENT_FAILED'
const DEFAULT_FAILURE_MESSAGE = '결제 처리에 실패했습니다. 결제 수단을 확인한 뒤 다시 시도해 주세요.'
const PENDING_CONFIRMATION_MESSAGE = '결제 결과를 확인하지 못했습니다. 주문 내역에서 기존 결제 상태를 확인해 주세요.'

const CANCELLED_MESSAGE = '결제가 취소되었습니다. 다시 시도할 수 있습니다.'
const WIDGET_NOT_READY_MESSAGE = '결제창 준비 중 문제가 발생했습니다. 다시 시도해 주세요.'
const TERMS_REQUIRED_MESSAGE = '필수 결제 약관에 동의한 뒤 다시 시도해 주세요.'
const ABORTED_MESSAGE = '결제 진행이 중단되거나 만료되었습니다. 다시 시도해 주세요.'
const CARD_REJECTED_MESSAGE = '카드사에서 결제를 거절했습니다. 다른 결제 수단으로 다시 시도해 주세요.'
const CARD_INFO_MESSAGE = '카드 정보를 확인한 뒤 다시 시도해 주세요.'
const ACCOUNT_REJECTED_MESSAGE = '계좌 결제 처리에 실패했습니다. 계좌 상태를 확인한 뒤 다시 시도해 주세요.'
const LIMIT_EXCEEDED_MESSAGE = '결제 한도 또는 금액 조건을 확인한 뒤 다시 시도해 주세요.'
const PLAN_NOT_SUPPORTED_MESSAGE = '선택한 할부 또는 포인트 조건으로 결제할 수 없습니다. 다른 조건으로 다시 시도해 주세요.'
const AUTH_FAILED_MESSAGE = '결제 인증에 실패했습니다. 인증 정보를 확인한 뒤 다시 시도해 주세요.'

const KNOWN_FAILURE_MESSAGES = new Map<string, string>([
  ['USER_CANCEL', CANCELLED_MESSAGE],
  ['PAY_PROCESS_CANCELED', CANCELLED_MESSAGE],
  ['WIDGET_NOT_READY', WIDGET_NOT_READY_MESSAGE],
  ['NOT_AGREED_REQUIRED_TERMS', TERMS_REQUIRED_MESSAGE],
  ['PAY_PROCESS_ABORTED', ABORTED_MESSAGE],
  ['EXPIRED_PAYMENT', ABORTED_MESSAGE],
  ['REJECT_CARD_PAYMENT', CARD_REJECTED_MESSAGE],
  ['REJECT_CARD_COMPANY', CARD_REJECTED_MESSAGE],
  ['INVALID_REJECT_CARD', CARD_REJECTED_MESSAGE],
  ['INVALID_CARD_EXPIRATION', CARD_INFO_MESSAGE],
  ['INVALID_STOPPED_CARD', CARD_INFO_MESSAGE],
  ['INVALID_CARD_LOST_OR_STOLEN', CARD_INFO_MESSAGE],
  ['INVALID_CARD_NUMBER', CARD_INFO_MESSAGE],
  ['REJECT_ACCOUNT_PAYMENT', ACCOUNT_REJECTED_MESSAGE],
  ['REJECT_TOSSPAY_INVALID_ACCOUNT', ACCOUNT_REJECTED_MESSAGE],
  ['RESTRICTED_TRANSFER_ACCOUNT', ACCOUNT_REJECTED_MESSAGE],
  ['INVALID_ACCOUNT_INFO_RE_REGISTER', ACCOUNT_REJECTED_MESSAGE],
  ['EXCEED_MAX_DAILY_PAYMENT_COUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_PAYMENT_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_ONE_DAY_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_ONE_DAY_WITHDRAW_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_ONE_TIME_WITHDRAW_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_MONTHLY_PAYMENT_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['EXCEED_MAX_CARD_INSTALLMENT_PLAN', LIMIT_EXCEEDED_MESSAGE],
  ['BELOW_MINIMUM_AMOUNT', LIMIT_EXCEEDED_MESSAGE],
  ['INVALID_CARD_INSTALLMENT_PLAN', PLAN_NOT_SUPPORTED_MESSAGE],
  ['NOT_SUPPORTED_INSTALLMENT_PLAN_CARD_OR_MERCHANT', PLAN_NOT_SUPPORTED_MESSAGE],
  ['NOT_SUPPORTED_MONTHLY_INSTALLMENT_PLAN', PLAN_NOT_SUPPORTED_MESSAGE],
  ['NOT_ALLOWED_POINT_USE', PLAN_NOT_SUPPORTED_MESSAGE],
  ['EXCEED_MAX_AUTH_COUNT', AUTH_FAILED_MESSAGE],
  ['INVALID_PASSWORD', AUTH_FAILED_MESSAGE],
  ['INVALID_REQUEST', DEFAULT_FAILURE_MESSAGE],
  ['INVALID_PAYMENT_KEY', DEFAULT_FAILURE_MESSAGE],
  ['INVALID_ORDER_ID', DEFAULT_FAILURE_MESSAGE],
  ['INVALID_AMOUNT', DEFAULT_FAILURE_MESSAGE],
  ['PROVIDER_ERROR', DEFAULT_FAILURE_MESSAGE],
])

function readSingleOrderId(searchParams: SearchParamReader): string | null {
  const values = searchParams.getAll('orderId')
  if (values.length !== 1) return null

  const trimmed = values[0]?.trim() ?? ''
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(trimmed)) return null
  return trimmed
}

function readNormalizedFailureCode(searchParams: SearchParamReader): string | null {
  const values = searchParams.getAll('code')
  if (values.length !== 1) return null

  const normalized = values[0]?.trim().toUpperCase() ?? ''
  if (!/^[A-Z0-9_]{1,100}$/.test(normalized)) return null
  return normalized
}

/**
 * URL 쿼리의 외부 message·미등록 code를 화면에 그대로 노출하지 않고,
 * 허용 목록에 있는 결제 실패 코드만 내부 고정 안내 문구로 변환합니다.
 */
export function resolveCheckoutFailureDisplay(searchParams: SearchParamReader): CheckoutFailureDisplay {
  const normalizedCode = readNormalizedFailureCode(searchParams)
  if (isProviderFailureUnconfirmed(normalizedCode)) {
    return {
      pending: true,
      code: normalizedCode ?? 'UNKNOWN',
      message: PENDING_CONFIRMATION_MESSAGE,
    }
  }

  const resolvedMessage = normalizedCode ? KNOWN_FAILURE_MESSAGES.get(normalizedCode) : undefined
  if (!resolvedMessage || !normalizedCode) {
    return {
      pending: false,
      code: DEFAULT_FAILURE_CODE,
      message: DEFAULT_FAILURE_MESSAGE,
    }
  }

  return {
    pending: false,
    code: normalizedCode,
    message: resolvedMessage,
  }
}

/**
 * 단순 링크 접속·새로고침·위조 URL로 주문이 자동 취소되지 않도록,
 * 현재 브라우저 세션에서 실제로 토스 결제창에 넘긴 주문번호와 알려진 확정 실패 코드가 일치하는지 검증합니다.
 */
export function readVerifiedFailureNotification(
  searchParams: SearchParamReader,
  storage?: Pick<Storage, 'getItem'> | null,
): VerifiedFailureNotification | null {
  const orderId = readSingleOrderId(searchParams)
  const normalizedCode = readNormalizedFailureCode(searchParams)
  if (!orderId || !normalizedCode || isProviderFailureUnconfirmed(normalizedCode)) {
    return null
  }

  const resolvedMessage = KNOWN_FAILURE_MESSAGES.get(normalizedCode)
  if (!resolvedMessage || !storage) {
    return null
  }

  if (storage.getItem(PAYMENT_HANDOFF_ORDER_KEY) !== orderId) {
    return null
  }

  return {
    orderId,
    code: normalizedCode,
    message: resolvedMessage,
  }
}

export function clearVerifiedFailureNotification(
  orderId: string,
  storage?: HandoffStorage | null,
): void {
  if (!storage) return
  if (storage.getItem(PAYMENT_HANDOFF_ORDER_KEY) === orderId) {
    storage.removeItem(PAYMENT_HANDOFF_ORDER_KEY)
  }
}

/**
 * 검증된 결제 실패 통지를 전송하고, 성공(또는 재시도 불필요 상태 확정)일 때만 세션 표식을 제거합니다.
 * 일시적 네트워크·서버 오류 시에는 표식을 남겨 재방문·재렌더에서 다시 시도할 수 있게 합니다.
 */
export async function notifyVerifiedFailureOnce(
  searchParams: SearchParamReader,
  storage: HandoffStorage | null | undefined,
  notifyFailure: (orderId: string, message: string, code: string) => Promise<boolean>,
): Promise<boolean> {
  const verified = readVerifiedFailureNotification(searchParams, storage)
  if (!verified) {
    return false
  }

  const settled = await notifyFailure(verified.orderId, verified.message, verified.code)
  if (settled) {
    clearVerifiedFailureNotification(verified.orderId, storage)
  }
  return settled
}
