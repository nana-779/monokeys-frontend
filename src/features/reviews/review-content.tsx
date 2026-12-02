'use client'

import { useEffect, useRef, useState } from 'react'

export const MIN_REVIEW_CONTENT_LENGTH = 10
export const MAX_REVIEW_CONTENT_LENGTH = 1000
export const REVIEW_DELETE_CONFIRM_MESSAGE =
  '리뷰를 삭제하시겠습니까?\n삭제 후엔 다시 리뷰를 남길 수 없습니다.'

const MIN_MEANINGFUL_CHARS = 5
const EXCESSIVE_NEWLINES_RE = /[ \t]*\n(?:[ \t]*\n){2,}/g
const REPEATED_CHAR_SPAM_RE = /(\S)\1{7,}/
const MEANINGFUL_CHAR_RE = /[가-힣a-zA-Z0-9]/g

export function validateReviewContent(
  raw: string,
): { ok: true; content: string } | { ok: false; message: string } {
  const unified = raw.replace(/\r\n?/g, '\n').trim()
  if (!unified) {
    return { ok: false, message: '리뷰 내용을 입력해 주세요.' }
  }

  const normalized = unified.replace(EXCESSIVE_NEWLINES_RE, '\n\n')
  if (normalized.length > MAX_REVIEW_CONTENT_LENGTH) {
    return { ok: false, message: `리뷰 내용은 ${MAX_REVIEW_CONTENT_LENGTH}자 이하로 입력해 주세요.` }
  }

  const nonWhitespaceCount = normalized.replace(/\s+/g, '').length
  const meaningfulCount = normalized.match(MEANINGFUL_CHAR_RE)?.length ?? 0
  if (nonWhitespaceCount < MIN_REVIEW_CONTENT_LENGTH || meaningfulCount < MIN_MEANINGFUL_CHARS) {
    return { ok: false, message: `리뷰 내용은 공백·기호 제외 최소 ${MIN_REVIEW_CONTENT_LENGTH}자 이상 입력해 주세요.` }
  }

  if (REPEATED_CHAR_SPAM_RE.test(normalized)) {
    return { ok: false, message: '같은 문자나 기호를 과도하게 반복한 내용은 등록할 수 없습니다.' }
  }

  return { ok: true, content: normalized }
}

/** 장문·다중 개행 리뷰가 목록 화면을 과도하게 차지하지 않도록 4줄 기준으로 접어 표시합니다. */
export function ExpandableReviewContent({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const textRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    setExpanded(false)
  }, [content])

  useEffect(() => {
    const el = textRef.current
    if (!el || expanded) return

    const measure = () => {
      setOverflowing(el.scrollHeight > el.clientHeight + 1)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [content, expanded])

  return (
    <div>
      <p
        ref={textRef}
        className={`whitespace-pre-line break-words text-sm leading-6 text-zinc-700 ${
          expanded ? '' : 'line-clamp-4'
        }`}
      >
        {content}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-1.5 cursor-pointer text-xs font-semibold text-zinc-500 underline underline-offset-4 hover:text-zinc-900"
        >
          {expanded ? '접기' : '더보기'}
        </button>
      )}
    </div>
  )
}
