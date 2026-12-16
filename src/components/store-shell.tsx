"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { CloseIcon } from "@/components/icons";
import { SiteHeader } from "@/components/common/site-header";
import {
  getCurrentUser,
  logIn,
  logOut,
  type ApiUser,
} from "@/features/auth/api";
import {
  REQUIRE_LOGIN_EVENT,
  type RequireLoginDetail,
} from "@/features/auth/login-prompt";
import {
  requestPasswordlessLogin,
  type PasswordlessLoginStart,
} from "@/features/auth/passwordless-api";
import {
  PASSWORDLESS_LOGIN_FAILED,
  PasswordlessWaiting,
} from "@/features/auth/passwordless-waiting";
import { PasswordlessSetup } from "@/features/auth/passwordless-setup";
import { useCart } from "@/features/cart/cart-provider";
import { AuthCheckingContext, WithdrawalSessionContext } from "@/features/user/withdrawal-session";
import { WishlistProvider } from "@/features/wishlist/wishlist-provider";
import { API_BASE_URL, ApiRequestError, AUTH_SESSION_STORAGE_KEY } from "@/lib/api-client";
import { ProductCartContext } from "@/features/cart/components/CartContext";

type AppUser = ApiUser;

// 이메일 형식 검사 (아이디@도메인.주소)
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// AUTH-007 카카오 로그인 실패 시 백엔드가 주소에 붙여 보내는 오류 코드(login_error)에 맞춰 보여 줄 안내 문구
// 같은 이메일 회원이 있을 때는 다시 시도해도 계속 막히므로 이메일 로그인을 분명히 안내
const KAKAO_EMAIL_EXISTS = "이미 이메일로 가입된 계정입니다. 이메일 로그인을 이용해 주세요.";
// 그 밖의 실패(카카오 통신 실패, 동의 취소, 서버 설정 문제, 알 수 없는 코드)는 원인을 구분하지 않고 같은 문구로 안내
const KAKAO_LOGIN_FAILED =
  "일시적인 오류로 카카오 로그인을 이용할 수 없습니다. 잠시 후 다시 시도하거나 이메일로 로그인해 주세요.";

export function StoreShell({ children }: { children: ReactNode }) {
  const { products, cartLoading, setCartLoading, refreshCart, setProducts } = useContext(ProductCartContext);
  // 헤더 장바구니 개수: 상품 종류(줄) 수가 아니라 담긴 수량의 합계
  const cartCount = useMemo(
    () => products.reduce((sum, p) => sum + p.quantity, 0),
    [products],
  );
  const { openCart, closeCart, clearCart } = useCart();

  const pathname = usePathname();
  const router = useRouter();
  const [sessionVersion, setSessionVersion] = useState(0);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authUser, setAuthUser] = useState<AppUser | null>(null);
  // 새로고침 직후 세션 복구(/api/auth/me)가 끝나기 전까지 헤더에 LOGIN이 깜빡이지 않게 구분한다
  const [authChecking, setAuthChecking] = useState(true);
  // 요청 중에는 버튼·입력창을 잠가서 중복 클릭을 막는다
  const [authPending, setAuthPending] = useState(false);
  // AUTH-007 카카오 로그인 화면으로 이동하는 중인지 (이동이 끝날 때까지 화면 전체를 잠가 다른 곳으로 가지 못하게 함)
  const [kakaoRedirecting, setKakaoRedirecting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  // AUTH-009 로그인 방식 (비밀번호 / 패스워드리스)
  const [loginMethod, setLoginMethod] = useState<"password" | "passwordless">("password");
  // 패스워드리스 승인을 기다리는 중인 요청 (있으면 로그인 폼 대신 대기 화면을 보여 줌)
  const [passwordlessWaiting, setPasswordlessWaiting] = useState<{
    email: string;
    start: PasswordlessLoginStart;
  } | null>(null);
  // 패스워드리스 등록/해제: 본인 확인(비밀번호 로그인)을 마치면 설정 화면을 열기 위한 표시
  const [passwordlessSetupRequested, setPasswordlessSetupRequested] = useState(false);
  // 로그인한 상태에서 패널에 패스워드리스 설정 화면을 보여 주는지
  const [passwordlessSetupOpen, setPasswordlessSetupOpen] = useState(false);
  // 패스워드리스 대기 화면에서 로그인 폼으로 돌아올 때 입력했던 이메일을 다시 채워 두기 위한 값
  const [lastPasswordlessEmail, setLastPasswordlessEmail] = useState("");
  // 같은 이메일 30초 제한에 걸렸을 때 다시 요청할 수 있을 때까지 남은 초 (0이면 안내 없음)
  const [passwordlessRetryIn, setPasswordlessRetryIn] = useState(0);

  // 30초 제한 안내의 남은 시간을 1초씩 줄이고, 0이 되면 안내가 사라짐
  useEffect(() => {
    if (passwordlessRetryIn <= 0) return;
    const timer = window.setTimeout(() => setPasswordlessRetryIn(seconds => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [passwordlessRetryIn]);
  const [agreements, setAgreements] = useState({
    marketing: false,
    privacy: false,
    service: false,
  });
  const [navVisible, setNavVisible] = useState(true);

  // 현재 쿠키로 회원을 확인하고 로그인된 경우에만 장바구니를 동기화하며, 비로그인 확인 시 cartLoading을 해제한다.
  useEffect(() => {
    let revision = 0;
    const checkSession = async () => {
      const current = ++revision;
      try {
        const { user } = await getCurrentUser();
        if (current !== revision) return;
        setAuthUser(user);
        setSessionVersion(v => v + 1);
        if (user) {
          await refreshCart();
        } else {
          setProducts([]);
          setCartLoading(false);
        }
      } catch {
        if (current === revision) {
          setAuthUser(null);
          setProducts([]);
          setCartLoading(false);
        }
      } finally {
        if (current === revision) setAuthChecking(false);
      }
    };
    const onSessionChange = (event: StorageEvent) => {
      if (event.key !== AUTH_SESSION_STORAGE_KEY || !event.newValue?.startsWith("changing:")) return;
      setAuthChecking(true);
      setCartLoading(true);
      setAuthUser(null);
      setProducts([]);
      closeCart();
      void checkSession();
    };
    window.addEventListener("storage", onSessionChange);
    void checkSession();
    return () => {
      revision++;
      window.removeEventListener("storage", onSessionChange);
    };
  }, [closeCart, refreshCart, setCartLoading, setProducts]);

  useEffect(() => {
    setNavVisible(true);
    if (!pathname.startsWith("/products/")) return;
    let previous = window.scrollY;
    const onScroll = () => {
      const current = window.scrollY;
      setNavVisible(current < 80 || current < previous);
      previous = current;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);

  // 가입 완료 또는 로그인 안내에서 스토어로 이동하면 기존 계정 패널을 로그인 모드로 엽니다.
  useEffect(() => {
    if (pathname !== "/" || new URLSearchParams(window.location.search).get("login") !== "1") return;
    const frame = window.requestAnimationFrame(() => {
      closeCart();
      setAuthError("");
      setAuthNotice("");
      setAuthMode("login");
      setAuthOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, closeCart]);

  // 카카오 화면에서 뒤로 가기로 돌아오면 브라우저가 떠나기 전(잠긴) 화면을 그대로 복원할 수 있음
  // → 복원된 경우(persisted) 잠금을 풀어 카카오 버튼을 다시 누를 수 있게 함
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setKakaoRedirecting(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  // 카카오 로그인 실패로 돌아오면(/?login_error=...) 로그인 패널을 열고 이유에 맞는 안내 문구를 보여 줍니다.
  // 새로고침해도 문구가 다시 뜨지 않도록 주소에서 login_error를 지웁니다.
  useEffect(() => {
    if (pathname !== "/") return;
    const params = new URLSearchParams(window.location.search);
    const errorCode = params.get("login_error");
    if (!errorCode) return;
    const frame = window.requestAnimationFrame(() => {
      // 개발 모드에서 effect가 두 번 실행되면 첫 번째 frame은 취소되므로, 주소는 실제로 패널을 열 때 지움
      params.delete("login_error");
      const query = params.toString();
      window.history.replaceState(null, "", query ? `/?${query}` : "/");
      closeCart();
      setAuthNotice("");
      setAuthError(errorCode === "email_exists" ? KAKAO_EMAIL_EXISTS : KAKAO_LOGIN_FAILED);
      setAuthMode("login");
      setAuthOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, closeCart]);

  // 장바구니·담기 등 회원 전용 동작에서 비로그인 시 안내 문구와 함께 로그인 패널을 엽니다.
  useEffect(() => {
    const onRequireLogin = (event: Event) => {
      const detail = (event as CustomEvent<RequireLoginDetail>).detail;
      // 세션 만료로 이 이벤트가 온 경우에도 화면에 남은 로그인 정보를 비워 Login 서랍이 열리게 합니다.
      // (서버 장바구니는 지우지 않고 화면의 장바구니만 비웁니다. 로그아웃과 같은 방식)
      setAuthUser(null);
      setSessionVersion(v => v + 1);
      setProducts([]);
      setCartLoading(false);
      closeCart();
      setAuthError("");
      setAuthMode("login");
      setAuthNotice(detail?.message || "로그인이 필요한 서비스입니다.");
      setAuthOpen(true);
    };
    window.addEventListener(REQUIRE_LOGIN_EVENT, onRequireLogin);
    return () => window.removeEventListener(REQUIRE_LOGIN_EVENT, onRequireLogin);
  }, [closeCart, setCartLoading, setProducts]);

  const openAccount = () => {
    if (authChecking) return;
    closeCart();
    setAuthError("");
    setAuthNotice("");
    // 패널을 새로 열면 패스워드리스 설정 화면·등록/해제 요청은 처음 상태로
    setPasswordlessSetupOpen(false);
    setPasswordlessSetupRequested(false);
    setAuthOpen(true);
  };

  // 로그인: 입력 검증 → 로그인 API 호출 → 사용자 상태 반영
  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (authMode !== "login") return; // 회원가입은 담당 2

    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (!email) {
      setAuthError("이메일을 입력해 주세요.");
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setAuthError("올바른 이메일 형식으로 입력해 주세요.");
      return;
    }
    if (loginMethod === "passwordless") {
      await startPasswordlessLogin(email);
      return;
    }
    if (!password) {
      setAuthError("비밀번호를 입력해 주세요.");
      return;
    }

    setAuthError("");
    setAuthPending(true);
    try {
      const { user } = await logIn(email, password);
      setAuthUser(user);
      setAuthNotice("");
      // 로그인한 회원의 장바구니를 서버에서 다시 불러와 헤더 개수에 반영
      void refreshCart();
      setSessionVersion(v => v + 1);
      // 패스워드리스 등록/해제를 위한 본인 확인이었으면 패널을 닫지 않고 설정 화면으로 이동
      if (passwordlessSetupRequested) {
        setPasswordlessSetupRequested(false);
        setPasswordlessSetupOpen(true);
        return;
      }
      setAuthOpen(false);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        setAuthError("이메일 또는 비밀번호가 올바르지 않습니다.");
      } else if (error instanceof ApiRequestError && error.status === 429) {
        // 로그인 실패가 많아 잠긴 경우: 서버가 보낸 안내 문구를 그대로 보여준다
        setAuthError(error.message || "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
      } else {
        setAuthError("잠시 후 다시 시도해 주세요.");
      }
      // 실패하면 비밀번호 입력칸만 비운다
      const passwordInput = form.elements.namedItem("password");
      if (passwordInput instanceof HTMLInputElement) passwordInput.value = "";
    } finally {
      setAuthPending(false);
    }
  };

  // AUTH-009 패스워드리스 로그인 요청: 회원 앱으로 승인 요청을 보내고 대기 화면으로 바꿈
  const startPasswordlessLogin = async (email: string) => {
    setAuthError("");
    setPasswordlessRetryIn(0);
    setAuthPending(true);
    try {
      const start = await requestPasswordlessLogin(email);
      setAuthNotice("");
      setPasswordlessWaiting({ email, start });
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        setAuthError(PASSWORDLESS_LOGIN_FAILED);
      } else if (error instanceof ApiRequestError && error.status === 429) {
        // 같은 이메일 30초 제한은 남은 초(Retry-After)가 와서 카운트다운으로 안내하고,
        // 로그인 잠금은 남은 초 없이 서버 문구만 옴
        if (error.retryAfterSeconds !== undefined) {
          setPasswordlessRetryIn(Math.max(1, error.retryAfterSeconds));
        } else {
          setAuthError(error.message || "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
        }
      } else {
        setAuthError("잠시 후 다시 시도해 주세요.");
      }
    } finally {
      setAuthPending(false);
    }
  };

  // 패스워드리스 승인 완료: 일반 로그인 성공과 같게 사용자 상태 반영
  const completePasswordlessLogin = (user: AppUser) => {
    setPasswordlessWaiting(null);
    setAuthUser(user);
    setAuthError("");
    setAuthNotice("");
    void refreshCart();
    setSessionVersion(v => v + 1);
    setAuthOpen(false);
  };

  // 로그아웃: 로그아웃 API 호출 → 사용자 상태 초기화 → 메인으로 이동
  const logout = async () => {
    setAuthError("");
    setAuthPending(true);
    try {
      await logOut();
      setAuthUser(null);
      setPasswordlessSetupOpen(false);
      // 로그아웃하면 화면에 남아 있던 장바구니(헤더 개수 포함)를 비움
      setProducts([]);
      setCartLoading(false);
      setAuthOpen(false);
      router.replace("/");
    } catch {
      setAuthError("로그아웃에 실패했습니다. 다시 시도해 주세요.");
    } finally {
      setAuthPending(false);
    }
  };

  // 스크롤·폼 입력 등 StoreShell UI 상태 변경 시 하위 페이지 불필요 리렌더 방지
  const withdrawalSessionValue = useMemo(
    () =>
      authUser
        ? {
            user: authUser,
            sessionVersion,
            clearAfterWithdrawal: () => {
              setAuthUser(null);
              setSessionVersion(v => v + 1);
              setAuthOpen(false);
              setAuthError("");
              closeCart();
              clearCart();
              setCartLoading(false);
            },
            updateUser: (user: AppUser) => {
              setAuthUser(user);
            },
            signOutAfterPasswordChange: () => {
              setAuthUser(null);
              setSessionVersion(v => v + 1);
              // 로그아웃과 같이 화면의 장바구니만 비웁니다. (clearCart는 서버 장바구니까지 삭제)
              setProducts([]);
              setCartLoading(false);
              closeCart();
              setAuthError("");
              setAuthMode("login");
              setAuthOpen(true);
            },
          }
        : null,
    [authUser, sessionVersion, closeCart, clearCart, setCartLoading, setProducts],
  );

  return (
    <>
      {/* 카카오 이동 중에는 헤더·본문·로그인 패널을 inert로 잠가 클릭과 키보드(Tab·Enter) 이동을 모두 막음 */}
      <div className="contents" inert={kakaoRedirecting}>
        <SiteHeader
          authChecking={authChecking}
          cartCount={cartCount}
          cartLoading={cartLoading}
          onOpenAccount={openAccount}
          onOpenCart={() => {
            if (authChecking) return;
            if (!authUser) {
              setAuthError("");
              setAuthMode("login");
              setAuthNotice("장바구니를 이용하려면 로그인이 필요합니다.");
              setAuthOpen(true);
              return;
            }
            setAuthNotice("");
            setAuthOpen(false);
            openCart();
          }}
          user={authUser}
          visible={navVisible}
        />
      </div>
      <main className="min-h-screen pt-[123px] md:pt-[150px]" inert={kakaoRedirecting}>
        <AuthCheckingContext.Provider value={authChecking}>
          <WithdrawalSessionContext.Provider value={withdrawalSessionValue}>
            {/* 메인, 상품 화면, 마이페이지가 같은 회원 세션의 찜 상태를 공유한다. */}
            <WishlistProvider>{children}</WishlistProvider>
          </WithdrawalSessionContext.Provider>
        </AuthCheckingContext.Provider>
      </main>
      <div
        className={`fixed inset-0 z-[60] transition ${authOpen ? "pointer-events-auto" : "pointer-events-none"}`}
        aria-hidden={!authOpen}
        inert={!authOpen || kakaoRedirecting}
      >
        <button
          aria-label="Close account panel"
          className={`absolute inset-0 bg-black/50 transition-opacity ${authOpen ? "opacity-100" : "opacity-0"}`}
          onClick={() => setAuthOpen(false)}
          type="button"
        />
        <aside
          className={`absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white p-7 shadow-2xl transition-transform duration-500 ${authOpen ? "translate-x-0" : "translate-x-full"}`}
        >
          <div className="flex items-center justify-between border-b border-zinc-200 pb-5">
            <h2 className="text-2xl font-medium tracking-[-0.04em]">
              {authUser && passwordlessSetupOpen
                ? "패스워드리스 설정"
                : authUser
                ? authUser.role === "admin"
                  ? "관리자 계정"
                  : "마이 페이지"
                : authMode === "register"
                  ? "회원가입"
                  : "로그인"}
            </h2>
            <button
              aria-label="Close account panel"
              className="rounded-full border border-zinc-200 p-2 transition hover:bg-zinc-100"
              onClick={() => setAuthOpen(false)}
              type="button"
            >
              <CloseIcon />
            </button>
          </div>

          {authUser && passwordlessSetupOpen ? (
            <PasswordlessSetup onClose={() => setPasswordlessSetupOpen(false)} />
          ) : authUser ? (
            <>
              <div className="flex flex-1 flex-col justify-center">
                {authUser.role === "user" ? (
                  <>
                    <p className="break-words text-sm font-medium text-zinc-500">
                      {authUser.email}
                    </p>
                    <p className="mt-4 break-words text-2xl font-medium tracking-[-0.04em]">
                      {authUser.name?.trim() ? `${authUser.name.trim()} 회원님` : "회원님"} 안녕하세요!
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold tracking-[0.16em] text-zinc-400">
                      로그인된 계정
                    </p>
                    <p className="mt-4 break-all text-2xl font-medium tracking-[-0.04em]">
                      {authUser.email}
                    </p>
                    <div className="mt-8 flex items-center justify-between border-y border-zinc-200 py-4 text-sm">
                      <span className="text-zinc-500">권한</span>
                      <strong className="uppercase tracking-[0.1em]">
                        {authUser.role}
                      </strong>
                    </div>
                  </>
                )}
                {authUser.role === "user" && (
                  <Link
                    className="mt-5 inline-flex h-12 items-center justify-center rounded-md border border-zinc-300 text-sm font-semibold transition hover:border-zinc-950 hover:bg-zinc-50"
                    href="/mypage"
                    onClick={() => setAuthOpen(false)}
                  >
                    마이페이지
                  </Link>
                )}
                {/* AUTH-009 비밀번호 회원만 패스워드리스를 쓸 수 있음 (카카오 회원·관리자 제외) */}
                {authUser.role === "user" && authUser.hasPassword && (
                  <button
                    className="mt-3 inline-flex h-12 items-center justify-center rounded-md border border-zinc-300 text-sm font-semibold transition hover:border-zinc-950 hover:bg-zinc-50"
                    onClick={() => {
                      setAuthError("");
                      setPasswordlessSetupOpen(true);
                    }}
                    type="button"
                  >
                    패스워드리스 설정
                  </button>
                )}
                {authUser.role === "admin" && (
                  <Link
                    className="mt-5 inline-flex h-12 items-center justify-center rounded-md bg-zinc-950 text-sm font-semibold text-white transition hover:bg-zinc-800"
                    href="/admin/products"
                    onClick={() => setAuthOpen(false)}
                  >
                    상품 / 주문 관리
                  </Link>
                )}
                {authError && (
                  <p
                    className="mt-5 text-sm leading-6 text-red-700"
                    role="alert"
                  >
                    {authError}
                  </p>
                )}
              </div>
              <button
                className="flex h-14 items-center justify-center rounded-md border border-zinc-950 text-sm font-semibold transition hover:bg-zinc-100 disabled:opacity-40"
                disabled={authPending}
                onClick={logout}
                type="button"
              >
                {authPending ? "로그아웃 중…" : "로그아웃"}
              </button>
            </>
          ) : passwordlessWaiting ? (
            <PasswordlessWaiting
              email={passwordlessWaiting.email}
              key={passwordlessWaiting.start.pendingToken}
              onApproved={completePasswordlessLogin}
              onFinish={(message) => {
                // 다시 시도하기 쉽도록 입력했던 이메일을 폼에 남겨 둠
                setLastPasswordlessEmail(passwordlessWaiting.email);
                setPasswordlessWaiting(null);
                setAuthError(message);
              }}
              start={passwordlessWaiting.start}
            />
          ) : (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={submitAuth}
              noValidate
            >
              <div className="flex-1 overflow-y-auto overscroll-contain py-7 pr-1">
                {authMode === "login" ? (
                  <>
                    {authNotice && !authError && (
                      <div
                        className="mb-5 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs font-medium leading-5 text-zinc-700"
                        role="status"
                      >
                        {authNotice}
                      </div>
                    )}
                    {/* AUTH-009 로그인 방식 전환 */}
                    <div className="mb-6 grid grid-cols-2 rounded-full border border-zinc-300 p-1 text-xs font-semibold">
                      {(
                        [
                          ["password", "비밀번호"],
                          ["passwordless", "패스워드리스"],
                        ] as const
                      ).map(([method, label]) => (
                        <button
                          aria-pressed={loginMethod === method}
                          className={`h-9 rounded-full transition ${
                            loginMethod === method ? "bg-zinc-950 text-white" : "text-zinc-500 hover:text-zinc-950"
                          }`}
                          disabled={authPending}
                          key={method}
                          onClick={() => {
                            setLoginMethod(method);
                            setAuthError("");
                            // 패스워드리스로 바꾸면 자동완성 등으로 채워진 비밀번호를 비움 (막힌 칸에 값이 남아 보이지 않게)
                            const passwordInput = document.getElementById("password");
                            if (method === "passwordless" && passwordInput instanceof HTMLInputElement) {
                              passwordInput.value = "";
                            }
                            // 등록/해제를 위해 비밀번호 로그인으로 왔다가 다시 바꾸면 그 요청은 취소
                            if (passwordlessSetupRequested) {
                              setPasswordlessSetupRequested(false);
                              setAuthNotice("");
                            }
                          }}
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className="mb-7 text-sm leading-6 text-zinc-500">
                      {loginMethod === "password"
                        ? "이메일과 비밀번호를 입력해 로그인해 주세요."
                        : "이메일을 입력한 뒤 휴대폰 앱에서 로그인을 승인해 주세요."}
                    </p>
                    <label
                      className="block text-xs font-semibold tracking-[0.12em]"
                      htmlFor="email"
                    >
                      이메일
                    </label>
                    <input
                      autoComplete="email"
                      className="mt-3 h-13 w-full rounded-full border border-zinc-300 px-5 text-sm outline-none transition focus:border-zinc-950"
                      defaultValue={lastPasswordlessEmail}
                      disabled={authPending}
                      id="email"
                      name="email"
                      placeholder="example@email.com"
                      required
                      type="email"
                    />
                    {/* 패스워드리스 로그인은 비밀번호를 쓰지 않으므로 입력칸을 회색으로 막음
                        자동완성으로 채워진 값은 방식을 바꿀 때 비우고, 자동완성 배경색도 회색으로 덮음 */}
                    <label
                      className={`mt-6 block text-xs font-semibold tracking-[0.12em] ${
                        loginMethod === "passwordless" ? "text-zinc-400" : ""
                      }`}
                      htmlFor="password"
                    >
                      비밀번호
                    </label>
                    <input
                      autoComplete={loginMethod === "password" ? "current-password" : "off"}
                      className="mt-3 h-13 w-full rounded-full border border-zinc-300 px-5 text-sm outline-none transition focus:border-zinc-950 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400 disabled:shadow-[inset_0_0_0_1000px_#f4f4f5] disabled:placeholder:text-zinc-400"
                      disabled={authPending || loginMethod === "passwordless"}
                      id="password"
                      maxLength={128}
                      name="password"
                      placeholder={
                        loginMethod === "password" ? "비밀번호를 입력하세요" : "패스워드리스 로그인은 비밀번호가 필요 없습니다"
                      }
                      required
                      type="password"
                    />
                    {authError && (
                      <p
                        className="mt-5 text-sm leading-6 text-red-700"
                        role="alert"
                      >
                        {authError}
                      </p>
                    )}
                    {loginMethod === "passwordless" && passwordlessRetryIn > 0 && !authError && (
                      <p className="mt-5 text-sm leading-6 text-red-700" role="alert">
                        보안을 위해 같은 이메일은 30초에 한 번만 요청할 수 있습니다.{" "}
                        <strong className="tabular-nums">{passwordlessRetryIn}초</strong> 후 다시 시도해 주세요.
                      </p>
                    )}
                    {loginMethod === "passwordless" && (
                      <button
                        className="mt-7 block text-xs font-semibold text-zinc-600 underline underline-offset-4 hover:text-zinc-950"
                        disabled={authPending}
                        onClick={() => {
                          // 등록·해제는 로그인한 회원만 가능 → 먼저 비밀번호로 본인 확인
                          setLoginMethod("password");
                          setPasswordlessSetupRequested(true);
                          setAuthError("");
                          setAuthNotice("패스워드리스를 등록하거나 해제하려면 먼저 이메일과 비밀번호로 로그인해 주세요.");
                        }}
                        type="button"
                      >
                        패스워드리스 등록/해제
                      </button>
                    )}
                    {/* 소셜(카카오) 로그인은 비밀번호 방식에서만 표시 (카카오 회원은 패스워드리스를 쓸 수 없음) */}
                    {loginMethod === "password" && (
                      <>
                        <div className="my-6 flex items-center gap-4 text-[11px] text-zinc-400">
                          <span className="h-px flex-1 bg-zinc-200" />
                          소셜 로그인
                          <span className="h-px flex-1 bg-zinc-200" />
                        </div>
                        <div className="space-y-3">
                          {/* AUTH-007 카카오 로그인: fetch가 아니라 페이지 이동으로 백엔드에 보냄
                              (백엔드가 state 쿠키를 저장한 뒤 카카오 로그인 화면으로 다시 이동시키기 때문) */}
                          <a
                            aria-busy={kakaoRedirecting}
                            aria-disabled={authPending || kakaoRedirecting}
                            className={`flex h-13 w-full items-center justify-center gap-3 rounded-md bg-[#fee500] text-sm font-medium text-[#191919] transition hover:brightness-95 ${
                              authPending || kakaoRedirecting ? "pointer-events-none opacity-40" : ""
                            }`}
                            href={`${API_BASE_URL}/api/auth/kakao`}
                            // 일반 로그인 요청 중에는 키보드(Tab → Enter)로도 이동하지 못하게 막음
                            // 카카오 이동 중 중복 클릭도 막고, 화면을 먼저 잠근 뒤 직접 이동시킴
                            onClick={(event) => {
                              event.preventDefault();
                              if (authPending || kakaoRedirecting) return;
                              setKakaoRedirecting(true);
                              window.location.assign(event.currentTarget.href);
                            }}
                            tabIndex={authPending || kakaoRedirecting ? -1 : undefined}
                          >
                            <span className="font-bold">K</span>
                            {kakaoRedirecting ? "카카오로 이동 중…" : "카카오로 로그인"}
                          </a>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <p className="mb-7 text-right text-[11px] text-zinc-500">
                      <span className="text-red-600">*</span> 필수 입력
                    </p>
                    {[
                      {
                        autoComplete: "email",
                        id: "register-email",
                        label: "이메일",
                        name: "email",
                        placeholder: "example@email.com",
                        type: "email",
                      },
                      {
                        autoComplete: "new-password",
                        id: "register-password",
                        label: "비밀번호",
                        name: "password",
                        placeholder: "8자 이상 입력해 주세요",
                        type: "password",
                      },
                      {
                        autoComplete: "new-password",
                        id: "password-confirm",
                        label: "비밀번호 확인",
                        name: "passwordConfirm",
                        placeholder: "비밀번호를 다시 입력해 주세요",
                        type: "password",
                      },
                      {
                        autoComplete: "name",
                        id: "register-name",
                        label: "이름",
                        name: "name",
                        placeholder: "이름",
                        type: "text",
                      },
                      {
                        autoComplete: "tel",
                        id: "register-phone",
                        label: "연락처",
                        name: "phone",
                        placeholder: "010-0000-0000",
                        type: "tel",
                      },
                    ].map((field) => (
                      <div className="mb-5" key={field.id}>
                        <label
                          className="block text-xs font-medium"
                          htmlFor={field.id}
                        >
                          {field.label} <span className="text-red-600">*</span>
                        </label>
                        <input
                          autoComplete={field.autoComplete}
                          className="mt-2 h-11 w-full rounded-full border border-zinc-300 px-4 text-sm outline-none transition placeholder:text-zinc-300 focus:border-zinc-950"
                          disabled={authPending}
                          id={field.id}
                          maxLength={
                            field.type === "password" ? 128 : undefined
                          }
                          minLength={field.type === "password" ? 8 : undefined}
                          name={field.name}
                          placeholder={field.placeholder}
                          required
                          type={field.type}
                        />
                      </div>
                    ))}
                    <div className="mb-7">
                      <label
                        className="block text-xs font-medium"
                        htmlFor="shipping-address"
                      >
                        배송지 <span className="text-zinc-400">(선택)</span>
                      </label>
                      <input
                        autoComplete="street-address"
                        className="mt-2 h-11 w-full rounded-full border border-zinc-300 px-4 text-sm outline-none transition placeholder:text-zinc-300 focus:border-zinc-950"
                        disabled={authPending}
                        id="shipping-address"
                        maxLength={300}
                        name="shippingAddress"
                        placeholder="주소를 입력해 주세요"
                        type="text"
                      />
                    </div>
                    <div className="border-t border-zinc-200 pt-6">
                      <div className="mb-4 flex items-center justify-between">
                        <strong className="text-sm">약관 동의</strong>
                        <span className="text-[11px] text-zinc-500">
                          필수 / 선택
                        </span>
                      </div>
                      <label className="flex items-center gap-3 border-b border-zinc-200 pb-4 text-sm">
                        <input
                          checked={
                            agreements.service &&
                            agreements.privacy &&
                            agreements.marketing
                          }
                          className="size-4 accent-zinc-950"
                          onChange={(event) =>
                            setAgreements({
                              marketing: event.target.checked,
                              privacy: event.target.checked,
                              service: event.target.checked,
                            })
                          }
                          type="checkbox"
                        />
                        전체 동의하기
                      </label>
                      <div className="space-y-4 py-5 text-sm">
                        <label className="flex items-center gap-3">
                          <input
                            checked={agreements.service}
                            className="size-4 accent-zinc-950"
                            onChange={(event) =>
                              setAgreements((current) => ({
                                ...current,
                                service: event.target.checked,
                              }))
                            }
                            required
                            type="checkbox"
                          />
                          (필수) 서비스 이용약관 동의
                        </label>
                        <label className="flex items-center gap-3">
                          <input
                            checked={agreements.privacy}
                            className="size-4 accent-zinc-950"
                            onChange={(event) =>
                              setAgreements((current) => ({
                                ...current,
                                privacy: event.target.checked,
                              }))
                            }
                            required
                            type="checkbox"
                          />
                          (필수) 개인정보 수집·이용 동의
                        </label>
                        <label className="flex items-center gap-3">
                          <input
                            checked={agreements.marketing}
                            className="size-4 accent-zinc-950"
                            onChange={(event) =>
                              setAgreements((current) => ({
                                ...current,
                                marketing: event.target.checked,
                              }))
                            }
                            type="checkbox"
                          />
                          (선택) 이벤트 및 마케팅 정보 수신 동의
                        </label>
                      </div>
                    </div>
                    {authError && (
                      <p
                        className="mb-5 text-sm leading-6 text-red-700"
                        role="alert"
                      >
                        {authError}
                      </p>
                    )}
                    <button
                      className="text-xs font-semibold underline underline-offset-4"
                      onClick={() => {
                        setAuthError("");
                        setAuthMode("login");
                        setAgreements({
                          marketing: false,
                          privacy: false,
                          service: false,
                        });
                      }}
                      type="button"
                    >
                      로그인으로 돌아가기
                    </button>
                  </>
                )}
              </div>
              <div className="mt-4 grid shrink-0 grid-cols-2 gap-3">
                <button
                  className="flex h-14 items-center justify-center rounded-md bg-zinc-950 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40"
                  disabled={authPending}
                  type="submit"
                >
                  {authPending ? "처리 중…" : authMode === "login" ? "로그인" : "회원가입"}
                </button>
                {authMode === "login" && (
                  <Link
                    className="flex h-14 items-center justify-center rounded-md border border-zinc-300 text-sm font-semibold text-zinc-800 transition hover:border-zinc-950 hover:bg-zinc-50"
                    href="/signup"
                    onClick={() => {
                      setAuthError("");
                      setAuthOpen(false);
                    }}
                  >
                    회원가입
                  </Link>
                )}
              </div>
            </form>
          )}
        </aside>
      </div>
    </>
  );
}