// AUTH-009 패스워드리스 API
// 로그인 요청·결과 확인·취소는 로그인 전에, 등록 여부 조회·등록·해제는 로그인한 상태에서 사용한다.
// 승인되면 백엔드가 일반 로그인과 같은 인증 쿠키를 내려주므로 프론트에서는 토큰을 다루지 않는다.
import { apiRequest, markAuthSessionChanged } from '@/lib/api-client'
import { toApiUser, type ApiUser, type ServerUser } from './api'

type ServerResponse<T> = { success: boolean; message: string | null; data: T }

// 로그인 요청 결과: 대기 토큰은 결과 확인·취소에만 쓰고 화면에 보여 주지 않는다
export type PasswordlessLoginStart = {
  pendingToken: string
  servicePassword: string // 화면에 보여 주고 앱의 번호와 맞춰 보게 하는 인증번호
  expiresIn: number // 승인 대기 시간(초)
}

// PENDING: 대기 중 / APPROVED: 승인(로그인 완료) / REJECTED: 앱에서 거절 / EXPIRED: 시간 초과·취소됨
export type PasswordlessLoginStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED'

export type PasswordlessLoginResult = { status: PasswordlessLoginStatus; user: ApiUser | null }

export type PasswordlessRegistration = {
  qr: string // QR 이미지 (data:image/png;base64,...)
  expiresIn: number // QR 유효 시간(초)
  serverUrl: string // QR을 찍지 못할 때 앱의 "등록정보 직접 입력"에 넣는 서버 URL
  registerKey: string // 직접 입력용 등록 코드
}

// ===== 로그인 (로그인 전) =====

// 회원 앱으로 승인 요청을 보낸다. 같은 이메일은 30초에 한 번만 가능 (429 + retryAfterSeconds)
export async function requestPasswordlessLogin(email: string): Promise<PasswordlessLoginStart> {
  const { data } = await apiRequest<ServerResponse<PasswordlessLoginStart>>('/api/auth/passwordless/login', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
  return data
}

// 승인 결과 확인 (화면에서 2초마다 호출). 승인되면 인증 쿠키가 저장되고 사용자 정보가 함께 온다
export async function checkPasswordlessLogin(pendingToken: string, signal?: AbortSignal): Promise<PasswordlessLoginResult> {
  const { data } = await apiRequest<ServerResponse<{ status: PasswordlessLoginStatus; user: ServerUser | null }>>(
    '/api/auth/passwordless/login/result',
    { method: 'POST', body: JSON.stringify({ pendingToken }), signal },
  )
  if (data.status === 'APPROVED' && data.user) {
    markAuthSessionChanged()
    return { status: 'APPROVED', user: toApiUser(data.user) }
  }
  return { status: data.status, user: null }
}

// 승인 대기 취소 (이미 끝났거나 없는 토큰이어도 서버는 성공으로 응답)
export async function cancelPasswordlessLogin(pendingToken: string): Promise<void> {
  await apiRequest<ServerResponse<null>>('/api/auth/passwordless/login/cancel', {
    method: 'POST',
    body: JSON.stringify({ pendingToken }),
  })
}

// ===== 등록·해제 (로그인한 회원) =====

export async function getPasswordlessRegistered(signal?: AbortSignal): Promise<boolean> {
  const { data } = await apiRequest<ServerResponse<{ registered: boolean }>>('/api/users/me/passwordless', { signal })
  return data.registered
}

export async function registerPasswordless(): Promise<PasswordlessRegistration> {
  const { data } = await apiRequest<ServerResponse<PasswordlessRegistration>>('/api/users/me/passwordless', {
    method: 'POST',
  })
  return data
}

export async function unregisterPasswordless(): Promise<void> {
  await apiRequest<ServerResponse<null>>('/api/users/me/passwordless', { method: 'DELETE' })
}
