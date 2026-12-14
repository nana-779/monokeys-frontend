"use client";

// AUTH-009 패스워드리스 승인 대기 화면 (로그인 패널 안)
// 인증번호와 남은 시간을 보여 주고, 2초마다 승인 결과를 확인한다.
import { useEffect, useRef, useState } from "react";
import { ApiRequestError } from "@/lib/api-client";
import type { ApiUser } from "./api";
import {
  cancelPasswordlessLogin,
  checkPasswordlessLogin,
  type PasswordlessLoginStart,
} from "./passwordless-api";

const POLL_INTERVAL_MS = 2000;
// 쓸 수 없는 회원은 일반 로그인 실패와 같은 문구 (백엔드와 같음)
export const PASSWORDLESS_LOGIN_FAILED = "이메일 또는 비밀번호가 올바르지 않습니다.";
const REJECTED_MESSAGE = "로그인이 거절되었습니다.";
const EXPIRED_MESSAGE = "승인 시간이 지났습니다. 다시 시도해 주세요.";
// 앱에서 거절하면 인증서버가 요청을 바로 끝내서, 서빙 API는 "거절(C)" 대신 "시간 초과"로 답할 때가 있음
// 대기 시간이 남았는데 시간 초과로 오면 거절했을 가능성이 커서 두 경우를 함께 안내
const ENDED_EARLY_MESSAGE = "로그인이 거절되었거나 요청이 만료되었습니다. 다시 시도해 주세요.";

type Props = {
  email: string;
  start: PasswordlessLoginStart;
  // 승인되면 로그인한 사용자 정보와 함께 호출
  onApproved: (user: ApiUser) => void;
  // 거절·시간 초과·취소로 끝나면 로그인 폼에 보여 줄 문구와 함께 호출 (취소는 빈 문구)
  onFinish: (message: string) => void;
};

function formatRemaining(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function PasswordlessWaiting({ email, start, onApproved, onFinish }: Props) {
  const [deadline] = useState(() => Date.now() + start.expiresIn * 1000);
  const [remaining, setRemaining] = useState(start.expiresIn);
  const [cancelling, setCancelling] = useState(false);
  // 승인·거절·취소 중 하나로 끝났는지 (끝난 뒤에 도착한 응답은 무시)
  const doneRef = useRef(false);
  // 부모 화면이 다시 그려져도 확인 반복을 다시 시작하지 않도록 최신 콜백만 따로 보관
  const callbacks = useRef({ onApproved, onFinish });
  useEffect(() => {
    callbacks.current = { onApproved, onFinish };
  });

  // 남은 시간 카운트다운
  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  // 2초마다 승인 결과 확인 (응답이 온 뒤에 다음 확인을 예약해서 요청이 겹치지 않게 함)
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const finish = (action: () => void) => {
      if (doneRef.current) return;
      doneRef.current = true;
      controller.abort();
      action();
    };

    const poll = async () => {
      if (Date.now() >= deadline) {
        // 서버 대기도 곧 사라지지만, 서빙 API 쪽 대기도 정리되도록 취소를 한 번 보냄
        void cancelPasswordlessLogin(start.pendingToken).catch(() => {});
        finish(() => callbacks.current.onFinish(EXPIRED_MESSAGE));
        return;
      }
      try {
        const result = await checkPasswordlessLogin(start.pendingToken, controller.signal);
        if (result.status === "APPROVED" && result.user) {
          const user = result.user;
          finish(() => callbacks.current.onApproved(user));
          return;
        }
        if (result.status === "REJECTED") {
          finish(() => callbacks.current.onFinish(REJECTED_MESSAGE));
          return;
        }
        if (result.status === "EXPIRED") {
          const endedEarly = Date.now() < deadline - 2000;
          finish(() => callbacks.current.onFinish(endedEarly ? ENDED_EARLY_MESSAGE : EXPIRED_MESSAGE));
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // 기다리는 사이 탈퇴한 회원 등은 401
        if (error instanceof ApiRequestError && error.status === 401) {
          finish(() => callbacks.current.onFinish(PASSWORDLESS_LOGIN_FAILED));
          return;
        }
        // 서버·서빙 API 일시 오류(502·503·504)는 다음 확인 때 다시 시도
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    };

    timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [deadline, start.pendingToken]);

  const cancel = async () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setCancelling(true);
    try {
      await cancelPasswordlessLogin(start.pendingToken);
    } catch {
      // 취소 요청이 실패해도 화면은 로그인 폼으로 돌아감 (대기는 시간이 지나면 서버에서 사라짐)
    }
    callbacks.current.onFinish("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto overscroll-contain py-7 pr-1">
        <p className="break-all text-sm font-medium text-zinc-500">{email}</p>
        <p className="mt-3 text-sm leading-6 text-zinc-700">
          휴대폰의 Passwordless X1280 앱에서 로그인을 승인해 주세요.
        </p>
        <div className="mt-8 rounded-lg border border-zinc-200 px-6 py-7 text-center">
          <p className="text-xs font-semibold tracking-[0.12em] text-zinc-500">인증번호</p>
          <p className="mt-3 text-4xl font-semibold tracking-[0.3em] tabular-nums">
            {start.servicePassword}
          </p>
          <p className="mt-4 text-xs leading-5 text-zinc-500">
            앱에 표시된 번호와 같은지 확인한 뒤 승인해 주세요.
          </p>
        </div>
        <p className="mt-6 text-center text-sm text-zinc-700" role="timer" aria-live="off">
          남은 시간 <strong className="tabular-nums">{formatRemaining(remaining)}</strong>
        </p>
        <p className="mt-6 text-xs leading-5 text-zinc-500">
          알림이 오지 않으면 앱을 열고 새로고침해 주세요.
        </p>
        {/* 로그인 폼으로 돌아가기: 기다리던 로그인 요청은 취소함 */}
        <button
          className="mt-8 flex h-12 w-full items-center justify-center rounded-md border border-zinc-300 text-sm font-semibold text-zinc-800 transition hover:border-zinc-950 hover:bg-zinc-50 disabled:opacity-40"
          disabled={cancelling}
          onClick={cancel}
          type="button"
        >
          {cancelling ? "취소 중…" : "← 로그인 화면으로"}
        </button>
      </div>
    </div>
  );
}
