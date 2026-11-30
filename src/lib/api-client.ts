// 공개 환경 변수로 Spring Boot API 주소를 설정하며, 끝의 슬래시는 제거합니다.
export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080"
).replace(/\/$/, "");

// 서버 오류 응답에서 화면에 표시할 메시지를 읽을 때 사용하는 형식입니다.
export type ApiErrorBody = {
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  data?: { code?: unknown } | null;
};

// HTTP 상태 코드와 서버 메시지를 함께 보관하는 API 오류입니다.
export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly fieldErrors?: Record<string, string>,
    public readonly code?: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

// 재발급을 시도하지 않는 경로 목록입니다.
// 로그인 상태 확인(/api/auth/me)이나 장바구니 조회(/api/cart)에서 발생한 401은
// 로그인하지 않은 일반 방문자이므로 무의미한 재발급 네트워크 요청을 차단하여 속도를 높입니다.
const NO_REFRESH_PATHS = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/refresh",
  "/api/auth/me",
  // 인증번호 발송·검증과 공개 회원가입은 재발급 후 중복 실행하지 않습니다.
  "/api/auth/email/send",
  "/api/auth/email/verify",
  "/api/users/signup",
];

// 백엔드/RDS 일시 지연으로 화면 스켈레톤이 무한 정지하지 않도록 기본 요청 타임아웃을 제한합니다.
const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;

// 진행 중인 재발급 요청입니다. 여러 요청이 동시에 401을 받아도 재발급은 한 번만 보냅니다.
let refreshPromise: Promise<boolean> | null = null;

// Refresh Token 쿠키로 새 Access Token을 발급받습니다. 성공하면 true를 반환합니다.
function refreshAccessToken(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

// 브라우저에서 보낸 요청이고 재발급 제외 경로가 아닐 때만 재발급을 시도합니다.
// Next.js 서버에서 보낸 요청에는 브라우저 쿠키가 없어 재발급할 수 없습니다.
function canRefresh(path: string, method?: string): boolean {
  if (typeof window === "undefined") return false;
  if (path === "/api/cart" && (!method || method.toUpperCase() === "GET")) return false;
  return !NO_REFRESH_PATHS.some((p) => path.startsWith(p));
}

// Retry-After는 대기 초 또는 HTTP 날짜로 올 수 있습니다. 읽을 수 없으면 호출 화면에서 대기값을 정합니다.
function readRetryAfter(headers: Headers): number | undefined {
  const value = headers.get("Retry-After")?.trim();
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) ? Math.max(0, seconds) : undefined;
}

// 모든 API 요청에 JSON 헤더와 세션 쿠키를 공통 적용합니다.
export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  expectedStatus?: number,
): Promise<T> {
  // 같은 요청을 재발급 후 한 번 더 보낼 수 있도록 요청 부분을 함수로 분리합니다.
  const send = async () => {
    const controller = init.signal ? null : new AbortController();
    const timeoutId = controller
      ? setTimeout(() => {
          controller.abort(new Error("Request timeout"));
        }, DEFAULT_REQUEST_TIMEOUT_MS)
      : null;

    try {
      return await fetch(`${API_BASE_URL}${path}`, {
        cache: "no-store",
        ...init,
        signal: init.signal ?? controller?.signal,
        credentials: "include",
        headers: {
          Accept: "application/json",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...init.headers,
        },
      });
    } catch (error) {
      if (controller?.signal.aborted) {
        throw new ApiRequestError("서버 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.", 504);
      }
      throw error;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
  };

  let response = await send();

  // 본문이 없거나 문자열일 때만 다시 보낼 수 있습니다. (스트림 등은 첫 전송에서 소진됨)
  const canResend = init.body == null || typeof init.body === "string";

  // Access Token 만료로 401이면 재발급 후 원래 요청을 한 번만 다시 보냅니다.
  // 재발급에 실패하면 다시 보내지 않고, 아래에서 기존과 같이 401 오류를 던집니다.
  if (response.status === 401 && canRefresh(path, init.method) && canResend) {
    const refreshed = await refreshAccessToken();
    if (refreshed) response = await send();
  }

  if (!response.ok) {
    let detail = "";
    let fieldErrors: Record<string, string> | undefined;
    let code: string | undefined;
    try {
      const body = (await response.json()) as ApiErrorBody;
      detail = body.message || body.error || "";
      // 이메일 인증 오류의 분류값은 공통 응답 data 안에 들어 있습니다.
      if (typeof body.data?.code === "string") code = body.data.code;
      // 가입 폼이 입력란별 오류를 표시할 수 있도록 문자열 메시지만 전달합니다.
      if (
        body.fieldErrors &&
        typeof body.fieldErrors === "object" &&
        !Array.isArray(body.fieldErrors)
      ) {
        fieldErrors = Object.fromEntries(
          Object.entries(body.fieldErrors).filter(
            ([, message]) => typeof message === "string",
          ),
        );
      }
    } catch {
      // 서버가 비어 있거나 JSON이 아닌 오류 응답을 보낼 수 있습니다.
    }
    throw new ApiRequestError(
      detail || `API request failed (${response.status})`,
      response.status,
      fieldErrors,
      code,
      readRetryAfter(response.headers),
    );
  }

  // 가입은 약속된 201 응답을 받은 경우에만 완료하며, 상태를 지정하지 않은 기존 호출은 그대로 처리합니다.
  if (expectedStatus !== undefined && response.status !== expectedStatus) {
    throw new ApiRequestError(
      "서버 응답을 확인하지 못했습니다. 다시 시도해 주세요.",
      response.status,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
