import { ApiRequestError, apiRequest } from '@/lib/api-client'
import { toApiUser, type ApiUser, type ServerUser } from '@/features/auth/api'

export type CustomerSignupRequest = {
  email: string
  password: string
  name: string
  phone: string
  postalCode: string
  address: string
  detailAddress: string
  termsConsent: { serviceTerms: boolean; privacyPolicy: boolean }
  verificationToken: string
}

type MemberApiResponse<T> = { success?: unknown; message?: unknown; data?: T }

// 팀 백엔드의 공통 응답은 회원 API에서만 풀어 다른 기능의 공용 요청 동작을 유지합니다.
async function memberRequest<T>(path: string, init: RequestInit, status: number): Promise<T | undefined> {
  const result = await apiRequest<MemberApiResponse<T> | null>(path, init, status)
  if (result?.success !== true) {
    const message = typeof result?.message === 'string' && result.message
      ? result.message : '서버 응답을 확인하지 못했습니다. 다시 시도해 주세요.'
    throw new ApiRequestError(message, status)
  }
  return result.data
}
/** 현재 입력의 이메일 사용 가능 여부를 조회합니다. 가입 시에는 서버와 DB가 중복 여부를 다시 판단합니다. */
export async function checkSignupEmail(email: string, signal: AbortSignal): Promise<boolean> {
  const query = new URLSearchParams({ email })
  const result = await memberRequest<{ available?: unknown } | null>(
    `/api/auth/check-email?${query}`, { signal, cache: 'no-store' }, 200,
  )
  if (typeof result?.available !== 'boolean') {
    throw new Error('중복 확인 결과를 확인하지 못했습니다.')
  }
  return result.available
}

// 서버가 발급한 ID와 시간은 응답 형식을 확인한 뒤 타이머와 가입에 사용합니다.
function validSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export async function sendSignupEmailCode(email: string, signal: AbortSignal) {
  const result = await memberRequest<{
    challengeId?: unknown
    expiresInSeconds?: unknown
    resendAfterSeconds?: unknown
  }>('/api/auth/email/send', { method: 'POST', signal, body: JSON.stringify({ email }) }, 200)
  if (typeof result?.challengeId !== 'string' || !result.challengeId
      || !validSeconds(result.expiresInSeconds) || !validSeconds(result.resendAfterSeconds)) {
    throw new Error('인증번호 발송 결과를 확인하지 못했습니다.')
  }
  return { challengeId: result.challengeId, expiresInSeconds: result.expiresInSeconds, resendAfterSeconds: result.resendAfterSeconds }
}

export async function verifySignupEmailCode(email: string, challengeId: string, code: string, signal: AbortSignal) {
  // 인증번호를 숫자로 변환하지 않아 앞자리 0도 서버까지 전달합니다.
  const result = await memberRequest<{ verificationToken?: unknown; expiresInSeconds?: unknown }>(
    '/api/auth/email/verify', { method: 'POST', signal, body: JSON.stringify({ email, challengeId, code }) }, 200,
  )
  if (typeof result?.verificationToken !== 'string' || !result.verificationToken || !validSeconds(result.expiresInSeconds)) {
    throw new Error('이메일 인증 결과를 확인하지 못했습니다.')
  }
  return { verificationToken: result.verificationToken, expiresInSeconds: result.expiresInSeconds }
}

/** 팀 화면의 평면 요청과 이메일 인증 토큰을 전송합니다. 201 응답을 받은 경우에만 가입 완료로 처리합니다. */
export async function signUpCustomer(input: CustomerSignupRequest, signal: AbortSignal): Promise<void> {
  await memberRequest('/api/users/signup', { method: 'POST', signal, body: JSON.stringify(input) }, 201)
}

async function requestWithdrawal<T>(
  path: string, method: 'POST' | 'DELETE', body: Record<string, unknown>, status: number, signal: AbortSignal,
): Promise<T | undefined> {
  try {
    return await memberRequest<T>(path, {
      method,
      signal,
      body: JSON.stringify(body),
    }, status)
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      throw new ApiRequestError('로그인 정보를 다시 확인해 주세요.', error.status)
    }
    if (error instanceof ApiRequestError && error.status === 403
      && error.message === 'API request failed (403)') {
      throw new ApiRequestError('요청 권한 또는 보안 인증을 확인하지 못했습니다. 다시 로그인 후 시도해 주세요.', error.status)
    }
    throw error
  }
}

/** 비밀번호 재확인 결과입니다. 횟수 정보를 보내지 않는 백엔드에서는 횟수 값이 null입니다. */
export type WithdrawalPasswordCheck = {
  verified: boolean
  failedCount: number | null
  remainingAttempts: number | null
  maxAttempts: number | null
}

// 0 이상의 정수일 때만 횟수로 인정하고, 없거나 형식이 다르면 null로 둡니다.
function attemptCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

// POST는 비밀번호 일치 여부와 실패 횟수 정보를 받고, 실제 계정 처리는 아래 DELETE에서 수행합니다.
export async function verifyWithdrawalPassword(password: string, signal: AbortSignal): Promise<WithdrawalPasswordCheck> {
  const result = await requestWithdrawal<{
    verified?: unknown
    failedCount?: unknown
    remainingAttempts?: unknown
    maxAttempts?: unknown
  } | null>(
    '/api/users/me/verify-password', 'POST', { password }, 200, signal,
  )
  if (typeof result?.verified !== 'boolean') {
    throw new Error('비밀번호 확인 결과를 확인하지 못했습니다.')
  }
  return {
    verified: result.verified,
    failedCount: attemptCount(result.failedCount),
    remainingAttempts: attemptCount(result.remainingAttempts),
    maxAttempts: attemptCount(result.maxAttempts),
  }
}

// 최종 탈퇴는 팀 백엔드의 200과 success: true 응답을 확인합니다.
export async function deleteCustomerAccount(password: string, signal: AbortSignal): Promise<void> {
  await requestWithdrawal('/api/users/me', 'DELETE', { password }, 200, signal)
}

// 카카오 회원 탈퇴: 비밀번호 대신 탈퇴 안내 동의를 보냅니다. 서버가 카카오 연결 끊기까지 처리합니다. (AUTH-007)
export async function deleteSocialAccount(signal: AbortSignal): Promise<void> {
  await requestWithdrawal('/api/users/me/social', 'DELETE', { agreed: true }, 200, signal)
}

/** 회원정보 수정 요청입니다. 이메일·회원 ID는 보내지 않고, 전화번호는 하이픈 없이 숫자만 보냅니다. */
export type ProfileUpdateRequest = {
  name: string
  phoneNumber: string
  postalCode: string
  address: string
  detailAddress: string
}

/** 이름·전화번호·기본 배송지를 수정하고, 서버가 돌려준 최신 회원정보를 화면 형식으로 반환합니다. */
export async function updateMyProfile(input: ProfileUpdateRequest): Promise<ApiUser> {
  const user = await memberRequest<ServerUser>('/api/users/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  }, 200)
  if (!user) {
    throw new Error('수정된 회원 정보를 확인하지 못했습니다.')
  }
  return toApiUser(user)
}

/** 현재 비밀번호를 확인한 뒤 새 비밀번호로 바꿉니다. 성공하면 서버가 인증 쿠키를 만료시키므로 다시 로그인해야 합니다. */
export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<void> {
  await memberRequest('/api/users/me/password', {
    method: 'PATCH',
    body: JSON.stringify({ currentPassword, newPassword }),
  }, 200)
}

export type SavedAddress = {
  addressId: number
  addressAlias: string
  recipientName: string
  recipientPhone: string
  postalCode: string
  roadAddress: string
  detailAddress: string
  isDefault: boolean
}

export type AddressSaveInput = {
  addressAlias: string
  recipientName: string
  recipientPhone: string
  postalCode: string
  roadAddress: string
  detailAddress: string
  isDefault?: boolean
}

/** 로그인 회원의 저장된 배송지 목록을 조회합니다. */
export async function getMyAddresses(): Promise<SavedAddress[]> {
  const data = await memberRequest<SavedAddress[]>('/api/users/me/addresses', {
    cache: 'no-store',
  }, 200)
  return Array.isArray(data) ? data : []
}

/** 새 배송지를 추가합니다. */
export async function createMyAddress(input: AddressSaveInput): Promise<SavedAddress> {
  const created = await memberRequest<SavedAddress>('/api/users/me/addresses', {
    method: 'POST',
    body: JSON.stringify(input),
  }, 201)
  if (!created) {
    throw new Error('등록된 배송지 정보를 확인하지 못했습니다.')
  }
  return created
}

/** 기존 배송지를 수정합니다. */
export async function updateMyAddress(addressId: number, input: AddressSaveInput): Promise<SavedAddress> {
  const updated = await memberRequest<SavedAddress>(`/api/users/me/addresses/${addressId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  }, 200)
  if (!updated) {
    throw new Error('수정된 배송지 정보를 확인하지 못했습니다.')
  }
  return updated
}

/** 특정 배송지를 기본 배송지로 설정합니다. */
export async function setDefaultMyAddress(addressId: number): Promise<SavedAddress> {
  const updated = await memberRequest<SavedAddress>(`/api/users/me/addresses/${addressId}/default`, {
    method: 'PATCH',
  }, 200)
  if (!updated) {
    throw new Error('기본 배송지 변경 결과를 확인하지 못했습니다.')
  }
  return updated
}

/** 배송지를 삭제합니다. (최소 1개는 유지되어야 합니다.) */
export async function deleteMyAddress(addressId: number): Promise<void> {
  await memberRequest(`/api/users/me/addresses/${addressId}`, {
    method: 'DELETE',
  }, 200)
}
