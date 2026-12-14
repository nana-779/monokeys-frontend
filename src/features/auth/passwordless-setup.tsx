"use client";

// AUTH-009 패스워드리스 등록·해제 화면 (로그인한 회원, 로그인 패널 안)
// 미등록이면 바로 등록 QR을 보여 주고 2초마다 등록 완료를 확인한다. 등록돼 있으면 해제 버튼을 보여 준다.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiRequestError } from "@/lib/api-client";
import {
  getPasswordlessRegistered,
  registerPasswordless,
  unregisterPasswordless,
} from "./passwordless-api";

const POLL_INTERVAL_MS = 2000;
const DEFAULT_QR_SECONDS = 180;

type View =
  | { kind: "loading" }
  | { kind: "qr"; qr: string; deadline: number; serverUrl: string; registerKey: string }
  | { kind: "qrExpired" }
  | { kind: "registered" }
  | { kind: "message"; text: string; error: boolean };

// 서버가 보낸 안내 문구를 그대로 보여 주고, 문구가 없으면 공통 문구
function errorText(error: unknown) {
  if (error instanceof ApiRequestError && error.status !== 504 && error.message && !error.message.startsWith("API request failed")) {
    return error.message;
  }
  return "잠시 후 다시 시도해 주세요.";
}

// QR은 서빙 API가 주는 이미지 데이터(data:image/...)만 보여 줌 (다른 주소는 불러오지 않음)
function isQrImage(qr: string) {
  return qr.startsWith("data:image/");
}

function formatRemaining(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// QR을 찍지 못할 때 앱에 직접 입력할 값 한 줄 (복사 버튼 포함)
function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 복사가 막힌 브라우저에서는 값을 직접 보고 입력하면 됨
    }
  };
  return (
    <div className="flex items-center justify-between gap-3 border-b border-zinc-100 py-2 text-left text-xs last:border-b-0">
      <span className="shrink-0 font-semibold text-zinc-500">{label}</span>
      <span className="min-w-0 flex-1 break-all text-right font-medium text-zinc-800">{value}</span>
      <button
        className="shrink-0 rounded-full border border-zinc-300 px-3 py-1 font-semibold text-zinc-700 transition hover:border-zinc-950"
        onClick={copy}
        type="button"
      >
        {copied ? "복사됨" : "복사"}
      </button>
    </div>
  );
}

export function PasswordlessSetup({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<View>({ kind: "loading" });
  const [pending, setPending] = useState(false);
  const [remaining, setRemaining] = useState(0);
  // 화면이 닫힌 뒤 도착한 응답으로 상태를 바꾸지 않기 위한 표시
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  // 등록 여부를 확인하고, 미등록이면 바로 QR 발급
  const load = useCallback(async () => {
    setView({ kind: "loading" });
    try {
      const registered = await getPasswordlessRegistered();
      if (!activeRef.current) return;
      if (registered) {
        setView({ kind: "registered" });
        return;
      }
      const registration = await registerPasswordless();
      if (!activeRef.current) return;
      if (!isQrImage(registration.qr)) {
        setView({ kind: "message", text: "잠시 후 다시 시도해 주세요.", error: true });
        return;
      }
      const seconds = registration.expiresIn > 0 ? registration.expiresIn : DEFAULT_QR_SECONDS;
      setRemaining(seconds);
      setView({
        kind: "qr",
        qr: registration.qr,
        deadline: Date.now() + seconds * 1000,
        serverUrl: registration.serverUrl,
        registerKey: registration.registerKey,
      });
    } catch (error) {
      if (!activeRef.current) return;
      setView({ kind: "message", text: errorText(error), error: true });
    }
  }, []);

  // 개발 모드(Strict Mode)는 처음 열 때 이 코드를 두 번 실행하는데,
  // QR을 두 번 발급하면 앞의 QR이 무효가 되므로 처음 한 번만 발급
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [load]);

  // QR을 보여 주는 동안: 남은 시간 표시 + 2초마다 등록 완료 확인
  const deadline = view.kind === "qr" ? view.deadline : null;
  useEffect(() => {
    if (deadline === null) return;
    const controller = new AbortController();
    let pollTimer: number | undefined;
    const countdown = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) {
        controller.abort();
        setView({ kind: "qrExpired" });
      }
    }, 1000);

    const poll = async () => {
      try {
        if (await getPasswordlessRegistered(controller.signal)) {
          if (controller.signal.aborted) return;
          controller.abort();
          setView({
            kind: "message",
            text: "패스워드리스 등록이 완료되었습니다. 다음 로그인부터 패스워드리스로 로그인할 수 있습니다.",
            error: false,
          });
          return;
        }
      } catch {
        // 일시 오류는 다음 확인 때 다시 시도
      }
      if (!controller.signal.aborted) pollTimer = window.setTimeout(poll, POLL_INTERVAL_MS);
    };
    pollTimer = window.setTimeout(poll, POLL_INTERVAL_MS);

    return () => {
      controller.abort();
      window.clearInterval(countdown);
      window.clearTimeout(pollTimer);
    };
  }, [deadline]);

  const unregister = async () => {
    setPending(true);
    try {
      await unregisterPasswordless();
      if (!activeRef.current) return;
      setView({ kind: "message", text: "패스워드리스 등록을 해제했습니다.", error: false });
    } catch (error) {
      if (!activeRef.current) return;
      setView({ kind: "message", text: errorText(error), error: true });
    } finally {
      if (activeRef.current) setPending(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto overscroll-contain py-7 pr-1">
        {view.kind === "loading" && <p className="text-sm text-zinc-500">등록 상태를 확인하고 있습니다…</p>}

        {view.kind === "qr" && (
          <>
            <p className="text-sm leading-6 text-zinc-700">
              휴대폰의 Passwordless X1280 앱으로 아래 QR 코드를 찍어 등록해 주세요.
            </p>
            <div className="mt-6 rounded-lg border border-zinc-200 p-6 text-center">
              {/* 서버가 준 data URL 이미지라 next/image 대신 img 사용 */}
              <img alt="패스워드리스 등록 QR 코드" className="mx-auto size-52" src={view.qr} />
              <p className="mt-4 text-sm text-zinc-700" role="timer" aria-live="off">
                남은 시간 <strong className="tabular-nums">{formatRemaining(remaining)}</strong>
              </p>
            </div>
            {(view.serverUrl || view.registerKey) && (
              <div className="mt-4 rounded-lg border border-zinc-200 px-4 py-2">
                <p className="py-1 text-xs leading-5 text-zinc-500">
                  QR을 찍을 수 없으면 앱의 &quot;등록정보 직접 입력&quot;에 아래 값을 입력해 주세요.
                </p>
                <CopyRow label="서버 URL" value={view.serverUrl} />
                <CopyRow label="등록 코드" value={view.registerKey} />
              </div>
            )}
            <p className="mt-6 text-xs leading-5 text-zinc-500">
              등록이 끝나면 이 화면이 자동으로 바뀝니다.
            </p>
          </>
        )}

        {view.kind === "qrExpired" && (
          <>
            <p className="text-sm leading-6 text-zinc-700">QR 코드 유효 시간이 지났습니다.</p>
            <button
              className="mt-6 flex h-12 w-full items-center justify-center rounded-md bg-zinc-950 text-sm font-semibold text-white transition hover:bg-zinc-800"
              onClick={() => void load()}
              type="button"
            >
              QR 코드 다시 받기
            </button>
          </>
        )}

        {view.kind === "registered" && (
          <>
            <p className="text-sm leading-6 text-zinc-700">
              패스워드리스에 등록되어 있습니다. 해제하면 비밀번호로만 로그인할 수 있습니다.
            </p>
            <button
              className="mt-6 flex h-12 w-full items-center justify-center rounded-md border border-red-300 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-40"
              disabled={pending}
              onClick={unregister}
              type="button"
            >
              {pending ? "해제 중…" : "패스워드리스 해제"}
            </button>
          </>
        )}

        {view.kind === "message" && (
          <p
            className={`text-sm leading-6 ${view.error ? "text-red-700" : "text-zinc-700"}`}
            role={view.error ? "alert" : "status"}
          >
            {view.text}
          </p>
        )}
      </div>
      <div className="mt-4 shrink-0">
        <button
          className="flex h-14 w-full items-center justify-center rounded-md border border-zinc-300 text-sm font-semibold text-zinc-800 transition hover:border-zinc-950 hover:bg-zinc-50 disabled:opacity-40"
          disabled={pending}
          onClick={onClose}
          type="button"
        >
          뒤로
        </button>
      </div>
    </div>
  );
}
