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
// 로그인·로그아웃·재발급과 공개 가입/인증 경로의 401은 재발급으로 해결하지 않습니다.
// 로그인 상태 확인(/api/auth/me)은 넣지 않습니다. 새로고침 때 Access Token만 만료됐다면
// Refresh Token으로 재발급해 로그인을 이어가야 하기 때문입니다. (비로그인 방문자는 재발급 401로 바로 끝남)
const NO_REFRESH_PATHS = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/refresh",
  // 인증번호 발송·검증과 공개 회원가입은 재발급 후 중복 실행하지 않습니다.
  "/api/auth/email/send",
  "/api/auth/email/verify",
  "/api/users/signup",
  // AUTH-009 패스워드리스 로그인 요청·결과 확인·취소는 로그인 전 경로라 401을 재발급으로 해결하지 않습니다.
  "/api/auth/passwordless/",
];

// 백엔드/RDS 일시 지연으로 화면 스켈레톤이 무한 정지하지 않도록 기본 요청 타임아웃을 제한합니다.
const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;

async function fetchWithTimeout(path: string, init: RequestInit): Promise<Response> {
  const controller = init.signal ? null : new AbortController();
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort(new Error("Request timeout"));
      }, DEFAULT_REQUEST_TIMEOUT_MS)
    : null;

  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: init.signal ?? controller?.signal,
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      throw new ApiRequestError("서버 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.", 504);
    }
    throw error;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

// ===== CSRF 토큰 (ETC-005) =====
// 서버는 XSRF-TOKEN 쿠키 값과 X-XSRF-TOKEN 헤더 값이 같을 때만 POST·PUT·PATCH·DELETE를 통과시킵니다.
const CSRF_HEADER = "X-XSRF-TOKEN";
// 데이터를 바꾸지 않는 요청은 서버가 CSRF 검사를 하지 않으므로 헤더를 붙이지 않습니다.
const CSRF_SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

// 서버에서 받은 CSRF 토큰을 메모리에 보관합니다. (새로고침하면 비워지고, 다음 요청 때 다시 받습니다)
let csrfToken: string | null = null;
// 진행 중인 토큰 요청입니다. 여러 요청이 동시에 토큰을 찾아도 서버에는 한 번만 요청합니다.
let csrfPromise: Promise<string | null> | null = null;

// GET /api/auth/csrf로 토큰을 받습니다. 응답과 함께 XSRF-TOKEN 쿠키도 저장됩니다.
// 쿠키를 직접 읽지 않고 응답 본문의 토큰을 쓰는 이유: 배포 후 프론트와 백엔드 도메인이 달라도 동작하도록
export function fetchCsrfToken(): Promise<string | null> {
  if (!csrfPromise) {
    csrfPromise = fetchWithTimeout("/api/auth/csrf", {
      cache: "no-store",
      credentials: "include",
      headers: { Accept: "application/json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { data?: { token?: unknown } } | null) => {
        csrfToken = typeof body?.data?.token === "string" ? body.data.token : null;
        return csrfToken;
      })
      .catch(() => null)
      .finally(() => {
        csrfPromise = null;
      });
  }
  return csrfPromise;
}

// 상태를 바꾸는 요청에 붙일 CSRF 헤더를 만듭니다. 토큰이 아직 없으면 먼저 받아 옵니다.
// fetch를 직접 쓰는 곳에서도 headers에 펼쳐 넣어 사용할 수 있도록 내보냅니다.
// Next.js 서버에서 보낸 요청에는 브라우저 쿠키가 없어 CSRF 쿠키와 짝을 맞출 수 없으므로 붙이지 않습니다.
export async function csrfHeaders(method: string = "GET"): Promise<Record<string, string>> {
  if (typeof window === "undefined") return {};
  if (CSRF_SAFE_METHODS.includes(method.toUpperCase())) return {};
  const token = csrfToken ?? (await fetchCsrfToken());
  return token ? { [CSRF_HEADER]: token } : {};
}

// 서버가 CSRF 검사 실패 때 data.code에 담아 보내는 오류 코드입니다.
const CSRF_ERROR_CODE = "CSRF_TOKEN_INVALID";

// 403 응답이 CSRF 토큰 문제(토큰 없음·불일치)인지 확인합니다.
// 본문을 읽으면 다시 읽을 수 없으므로 복사본(clone)을 읽어, 원래 응답은 아래 오류 처리에서 그대로 쓸 수 있게 둡니다.
async function isCsrfError(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    const body = (await response.clone().json()) as ApiErrorBody;
    return body.data?.code === CSRF_ERROR_CODE;
  } catch {
    return false;
  }
}

// 보관 중인 토큰을 버리고 서버에서 새로 받습니다. 새 토큰을 받았으면 true를 반환합니다.
async function renewCsrfToken(): Promise<boolean> {
  csrfToken = null;
  return (await fetchCsrfToken()) !== null;
}

// apiRequest를 쓰지 않고 fetch를 직접 써야 하는 요청(파일 업로드 등)을 위한 함수입니다.
// fetch와 같은 방식으로 쓰면 되고, CSRF 헤더를 붙여 보내며 CSRF 오류(403)면 토큰을 새로 받아 한 번만 다시 보냅니다.
// (apiRequest와 같은 재시도 방식. 응답 처리는 호출하는 쪽에서 기존처럼 합니다)
export async function csrfFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const send = async () =>
    fetch(url, {
      ...init,
      headers: { ...(await csrfHeaders(init.method)), ...(init.headers as Record<string, string> | undefined) },
    });
  let response = await send();
  if ((await isCsrfError(response)) && (await renewCsrfToken())) {
    response = await send();
  }
  return response;
}

// 진행 중인 재발급 요청입니다. 여러 요청이 동시에 401을 받아도 재발급은 한 번만 보냅니다.
const AUTH_COOKIE_LOCK = "monokeys:auth-cookies";
export const AUTH_SESSION_STORAGE_KEY = "monokeys:auth-session";
let localSessionRevision = "";
let localCookieQueue: Promise<unknown> = Promise.resolve();
let pendingRefresh: { revision: string; promise: Promise<boolean> } | null = null;

function readSessionRevision() {
  if (!window.navigator?.locks) return localSessionRevision;
  try {
    return window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY) ?? localSessionRevision;
  } catch {
    return localSessionRevision;
  }
}

function writeSessionRevision(revision: string) {
  localSessionRevision = revision;
  if (!window.navigator?.locks) return;
  try {
    // 브라우저 탭 간 순서만 공유한다. 토큰이나 회원 정보는 저장하지 않는다.
    window.localStorage.setItem(AUTH_SESSION_STORAGE_KEY, revision);
  } catch {}
}

// 쿠키 변경 경로(apiRequest의 changesCookies) 밖에서 로그인이 끝났을 때 다른 탭에 세션이 바뀌었다고 알립니다.
// 패스워드리스 결과 확인은 2초마다 보내는 요청이라 매번 쿠키 변경으로 다루지 않고, 승인됐을 때만 이 함수를 부릅니다. (AUTH-009)
export function markAuthSessionChanged() {
  if (typeof window === "undefined") return;
  const transition = `${Date.now()}-${Math.random()}`;
  writeSessionRevision(`changing:${transition}`);
  writeSessionRevision(transition);
}

function withAuthCookieLock<T>(operation: () => Promise<T>): Promise<T> {
  const locks = window.navigator?.locks;
  if (locks) return locks.request(AUTH_COOKIE_LOCK, operation);
  const next = localCookieQueue.then(operation);
  localCookieQueue = next.catch(() => {});
  return next;
}

function assertSessionRevision(revision: string | undefined) {
  if (revision !== undefined && revision !== readSessionRevision()) {
    throw new DOMException("로그인 세션이 변경되었습니다.", "AbortError");
  }
}

// Refresh Token 쿠키로 새 Access Token을 발급받고 필요하면 CSRF 토큰만 갱신해 한 번 재시도한다.
async function sendAccessTokenRefresh(): Promise<boolean> {
  const send = async () => fetchWithTimeout("/api/auth/refresh", {
    method: "POST",
    credentials: "include",
    headers: await csrfHeaders("POST"),
  });
  try {
    const response = await send();
    return (await isCsrfError(response)) && (await renewCsrfToken()) ? (await send()).ok : response.ok;
  } catch {
    return false;
  }
}

function refreshAccessToken(revision: string): Promise<boolean> {
  if (pendingRefresh?.revision === revision) return pendingRefresh.promise;
  const promise = withAuthCookieLock(async () => (
    revision === readSessionRevision() ? sendAccessTokenRefresh() : false
  )).finally(() => {
    if (pendingRefresh?.promise === promise) pendingRefresh = null;
  });
  pendingRefresh = { revision, promise };
  return promise;
}

// 브라우저에서 보낸 요청이고 재발급 제외 경로가 아닐 때만 재발급을 시도합니다.
// Next.js 서버에서 보낸 요청에는 브라우저 쿠키가 없어 재발급할 수 없습니다.
function canRefresh(path: string): boolean {
  return typeof window !== "undefined" && !NO_REFRESH_PATHS.some((p) => path.startsWith(p));
}

// Retry-After는 대기 초 또는 HTTP 날짜로 올 수 있습니다. 읽을 수 없으면 호출 화면에서 대기값을 정합니다.
function readRetryAfter(headers: Headers): number | undefined {
  const value = headers.get("Retry-After")?.trim();
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) ? Math.max(0, seconds) : undefined;
}

// 백엔드 오류 응답을 파싱해 일관된 ApiRequestError를 생성합니다.
async function parseErrorResponse(response: Response): Promise<ApiRequestError> {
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
  return new ApiRequestError(
    detail || `API request failed (${response.status})`,
    response.status,
    fieldErrors,
    code,
    readRetryAfter(response.headers),
  );
}

export type PublicRequestOptions = {
  revalidate?: number;
  tags?: string[];
  cache?: RequestCache;
  signal?: AbortSignal;
};

// 인증 쿠키·CSRF가 불필요한 공개 GET 조회용 헬퍼입니다.
// 서버에서는 Next.js Data Cache(next.revalidate/tags)를 활용하고, 브라우저에서는 최신 데이터를 조회합니다.
export async function publicRequest<T>(
  path: string,
  options: PublicRequestOptions = {},
): Promise<T> {
  const isServer = typeof window === "undefined";
  const disableCache = options.cache === "no-store" || options.revalidate === 0;
  const fetchInit: RequestInit & { next?: { revalidate?: number; tags?: string[] } } = {
    signal: options.signal,
    headers: { Accept: "application/json" },
    ...(!isServer || disableCache
      ? { cache: options.cache ?? "no-store" }
      : {
          next: {
            revalidate: options.revalidate ?? 30,
            ...(options.tags?.length ? { tags: options.tags } : {}),
          },
        }),
  };

  const response = await fetchWithTimeout(path, fetchInit);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

// 모든 API 요청에 JSON 헤더와 세션 쿠키를 공통 적용합니다.
export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  expectedStatus?: number,
): Promise<T> {
  const browser = typeof window !== "undefined";
  if (!browser) return sendApiRequest(path, init, expectedStatus);

  const pathname = path.split("?")[0];
  const method = (init.method ?? "GET").toUpperCase();
  const login = pathname === "/api/auth/login" && method === "POST";
  const changesCookies = login
    || (pathname === "/api/auth/logout" && method === "POST")
    || (pathname === "/api/users/me" && method === "DELETE")
    // 카카오 회원 탈퇴도 인증 쿠키를 만료시키므로 일반 탈퇴와 같이 처리 (AUTH-007)
    || (pathname === "/api/users/me/social" && method === "DELETE")
    || (pathname === "/api/users/me/password" && method === "PATCH");
  const revision = readSessionRevision();

  if (changesCookies) {
    return withAuthCookieLock(async () => {
      init.signal?.throwIfAborted();
      if (!login) assertSessionRevision(revision);
      // 기존 재발급의 쿠키 처리가 끝난 뒤 새 인증 응답을 받는다.
      const transition = `${Date.now()}-${Math.random()}`;
      writeSessionRevision(`changing:${transition}`);
      try {
        return await sendApiRequest(path, init, expectedStatus, undefined, true);
      } finally {
        if (readSessionRevision() === `changing:${transition}`) writeSessionRevision(transition);
      }
    });
  }

  if (pathname === "/api/auth/me" && method === "GET") {
    return withAuthCookieLock(() => {
      const current = readSessionRevision();
      // 인증 전환 중 탭이 닫혔다면 잠금을 넘겨받은 다음 남은 전환 표시를 정리한다.
      if (current.startsWith("changing:")) writeSessionRevision(current.slice("changing:".length));
      return sendApiRequest(path, init, expectedStatus, readSessionRevision(), true);
    });
  }
  const sessionBound = canRefresh(path)
    && !pathname.startsWith("/api/products")
    && !pathname.startsWith("/api/categories");
  return sendApiRequest(path, init, expectedStatus, sessionBound ? revision : undefined);
}

async function sendApiRequest<T>(
  path: string,
  init: RequestInit,
  expectedStatus: number | undefined,
  revision?: string,
  hasCookieLock = false,
): Promise<T> {
  // 같은 요청을 재발급 후 한 번 더 보낼 수 있도록 요청 부분을 함수로 분리합니다.
  // POST·PUT·PATCH·DELETE에는 CSRF 토큰 헤더를 붙입니다.
  const send = async () => {
    init.signal?.throwIfAborted();
    const csrf = await csrfHeaders(init.method);
    // CSRF 토큰을 받는 동안 화면이나 회원 세션이 바뀌었으면 원래 요청을 보내지 않는다.
    init.signal?.throwIfAborted();
    assertSessionRevision(revision);
    if (revision?.startsWith("changing:") && !hasCookieLock) {
      throw new DOMException("로그인 세션이 변경 중입니다.", "AbortError");
    }
    return fetchWithTimeout(path, {
      cache: "no-store",
      ...init,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...csrf,
        ...init.headers,
      },
    });
  };

  let response = await send();
  assertSessionRevision(revision);

  // 본문이 없거나 문자열일 때만 다시 보낼 수 있습니다. (스트림 등은 첫 전송에서 소진됨)
  const canResend = init.body == null || typeof init.body === "string";

  // CSRF 토큰이 없거나 서버 쿠키와 달라 403(CSRF_TOKEN_INVALID)이면 토큰을 새로 받아 한 번만 다시 보냅니다.
  // (새로고침 없이 오래 머문 경우, 쿠키가 지워진 경우 등) 다시 보내도 실패하면 아래에서 기존과 같이 오류를 던집니다.
  // 401 재발급보다 먼저 확인합니다. 서버는 CSRF 검사를 로그인 검사보다 먼저 하기 때문입니다.
  if (canResend && (await isCsrfError(response))) {
    init.signal?.throwIfAborted();
    const retry = async () => {
      assertSessionRevision(revision);
      return (await renewCsrfToken()) ? send() : response;
    };
    response = revision !== undefined && !hasCookieLock ? await withAuthCookieLock(retry) : await retry();
  }

  // Access Token 만료로 401이면 재발급 후 원래 요청을 한 번만 다시 보냅니다.
  // 재발급에 실패하면 다시 보내지 않고, 아래에서 기존과 같이 401 오류를 던집니다.
  init.signal?.throwIfAborted();
  assertSessionRevision(revision);
  if (response.status === 401 && canRefresh(path) && canResend) {
    const refreshed = hasCookieLock
      ? await sendAccessTokenRefresh()
      : await refreshAccessToken(revision ?? readSessionRevision());
    if (refreshed) response = hasCookieLock ? await send() : await withAuthCookieLock(send);
  }
  assertSessionRevision(revision);

  if (!response.ok) {
    const error = await parseErrorResponse(response);
    assertSessionRevision(revision);
    throw error;
  }

  // 가입은 약속된 201 응답을 받은 경우에만 완료하며, 상태를 지정하지 않은 기존 호출은 그대로 처리합니다.
  if (expectedStatus !== undefined && response.status !== expectedStatus) {
    throw new ApiRequestError(
      "서버 응답을 확인하지 못했습니다. 다시 시도해 주세요.",
      response.status,
    );
  }
  if (response.status === 204) return undefined as T;
  const data = (await response.json()) as T;
  assertSessionRevision(revision);
  return data;
}
