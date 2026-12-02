'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ProductImage } from '@/components/common/product-image'
import { formatPrice } from '@/lib/store-shared'
import { ApiRequestError } from '@/lib/api-client'
import { deleteReview, getMyReviews, getWritableReviews } from './api'
import { ExpandableReviewContent, REVIEW_DELETE_CONFIRM_MESSAGE } from './review-content'
import { ReviewEditorModal, type ReviewEditorTarget } from './review-editor-modal'
import { ReviewImageLightbox, StarRatingDisplay, formatReviewDate, formatReviewDeadline } from './review-stars'
import type { ReviewItem, WritableReviewItem } from './types'

type Tab = 'writable' | 'written'

export function MyReviewsView() {
  const [tab, setTab] = useState<Tab>('writable')
  const [writable, setWritable] = useState<WritableReviewItem[]>([])
  const [written, setWritten] = useState<ReviewItem[]>([])
  const [writtenPage, setWrittenPage] = useState(0)
  const [writtenTotalPages, setWrittenTotalPages] = useState(0)
  const [writtenTotal, setWrittenTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loginRequired, setLoginRequired] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const [editorTarget, setEditorTarget] = useState<ReviewEditorTarget | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const hasLoadedRef = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    if (!hasLoadedRef.current) {
      setLoading(true)
    }
    setError('')
    setLoginRequired(false)

    void Promise.all([
      getWritableReviews(signal),
      getMyReviews(writtenPage, 10, signal),
    ])
      .then(([writableList, myList]) => {
        if (controller.signal.aborted) return
        hasLoadedRef.current = true
        setWritable(writableList)
        setWritten(myList.reviews)
        setWrittenTotalPages(myList.totalPages)
        setWrittenTotal(myList.totalElements)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (!hasLoadedRef.current) {
          setLoginRequired(err instanceof ApiRequestError && err.status === 401)
          setError(err instanceof Error ? err.message : '리뷰 정보를 불러오지 못했습니다.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [writtenPage, refreshTick])

  useEffect(() => {
    const syncOnReturn = () => setRefreshTick((v) => v + 1)
    window.addEventListener('focus', syncOnReturn)
    window.addEventListener('pageshow', syncOnReturn)
    return () => {
      window.removeEventListener('focus', syncOnReturn)
      window.removeEventListener('pageshow', syncOnReturn)
    }
  }, [])

  async function handleDelete(review: ReviewItem) {
    if (!window.confirm(REVIEW_DELETE_CONFIRM_MESSAGE)) {
      return
    }
    setDeletingId(review.reviewId)
    setError('')
    try {
      await deleteReview(review.reviewId)
      setWritten((prev) => prev.filter((item) => item.reviewId !== review.reviewId))
      setWrittenTotal((prev) => Math.max(0, prev - 1))
      setRefreshTick((v) => v + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : '리뷰를 삭제하지 못했습니다.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-4">
        <button
          type="button"
          onClick={() => setTab('writable')}
          className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold transition ${
            tab === 'writable'
              ? 'bg-zinc-950 text-white'
              : 'border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950'
          }`}
        >
          작성 가능한 리뷰 ({writable.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('written')}
          className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold transition ${
            tab === 'written'
              ? 'bg-zinc-950 text-white'
              : 'border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950'
          }`}
        >
          내가 작성한 리뷰 ({writtenTotal})
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p role="alert">{loginRequired ? '다시 로그인해 주세요.' : error}</p>
          {loginRequired ? (
            <Link href="/?login=1" className="mt-2 inline-block font-semibold underline">
              스토어에서 로그인
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setRefreshTick((v) => v + 1)}
              className="mt-2 cursor-pointer font-semibold underline"
            >
              다시 조회
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-xl bg-zinc-100" />
          <div className="h-24 animate-pulse rounded-xl bg-zinc-100" />
        </div>
      ) : tab === 'writable' ? (
        writable.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/50 p-10 text-center text-sm text-zinc-500">
            현재 작성 가능한 리뷰가 없습니다.
            <p className="mt-1 text-xs">
              단품·커스텀 키캡을 <strong>구매 확정</strong>하면 리뷰를 남길 수 있습니다.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
            {writable.map((item) => (
              <li
                key={item.orderItemId}
                className="flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <ProductImage
                    src={item.thumbnailUrl}
                    alt={item.productName}
                    className="size-16 shrink-0 rounded-md border border-zinc-200 object-cover"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      <time dateTime={item.orderedAt}>{formatReviewDate(item.orderedAt)}</time>
                      <span>·</span>
                      <Link
                        href={`/mypage/orders/${encodeURIComponent(item.orderNumber)}`}
                        className="underline underline-offset-4 hover:text-zinc-900"
                      >
                        {item.orderNumber}
                      </Link>
                      {item.customKeycap && (
                        <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          커스텀 키캡
                        </span>
                      )}
                    </div>
                    {item.productAvailable ? (
                      <Link
                        href={`/products/${item.productId}`}
                        className="block truncate text-sm font-semibold text-zinc-950 hover:underline"
                      >
                        {item.productName}
                      </Link>
                    ) : (
                      <p className="truncate text-sm font-semibold text-zinc-950">{item.productName}</p>
                    )}
                    <p className="text-xs text-zinc-500">
                      {formatPrice(item.unitPrice)} · {item.quantity}개
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setEditorTarget({
                      mode: 'create',
                      orderItemId: item.orderItemId,
                      productName: item.productName,
                      thumbnailUrl: item.thumbnailUrl,
                      customKeycap: item.customKeycap,
                    })
                  }
                  className="h-9 cursor-pointer rounded-md bg-zinc-950 px-4 text-xs font-semibold text-white transition hover:bg-zinc-800"
                >
                  리뷰 작성
                </button>
              </li>
            ))}
          </ul>
        )
      ) : written.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/50 p-10 text-center text-sm text-zinc-500">
          작성하신 리뷰가 아직 없습니다.
        </div>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
            {written.map((review) => (
              <li key={review.reviewId} className="space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <ProductImage
                      src={review.productThumbnailUrl}
                      alt={review.productName}
                      className="size-12 shrink-0 rounded-md border border-zinc-200 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {review.customKeycap && (
                          <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            커스텀 키캡
                          </span>
                        )}
                        {review.productAvailable ? (
                          <Link
                            href={`/products/${review.productId}`}
                            className="truncate text-sm font-semibold text-zinc-950 hover:underline"
                          >
                            {review.productName}
                          </Link>
                        ) : (
                          <span className="truncate text-sm font-semibold text-zinc-950">
                            {review.productName}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                        <StarRatingDisplay rating={review.rating} size="sm" />
                        <span>·</span>
                        <time dateTime={review.createdAt}>{formatReviewDate(review.createdAt)}</time>
                        {review.orderNumber && (
                          <>
                            <span>·</span>
                            <Link
                              href={`/mypage/orders/${encodeURIComponent(review.orderNumber)}`}
                              className="underline underline-offset-4 hover:text-zinc-900"
                            >
                              {review.orderNumber}
                            </Link>
                          </>
                        )}
                        {review.edited && <span className="text-zinc-400">(수정됨)</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    {review.canEdit ? (
                      <button
                        type="button"
                        onClick={() => setEditorTarget({ mode: 'edit', review })}
                        className="h-8 cursor-pointer rounded-md border border-zinc-300 px-3 font-semibold text-zinc-800 transition hover:bg-zinc-50"
                      >
                        수정
                      </button>
                    ) : (
                      <span className="rounded-md bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                        {review.edited ? '수정 완료 (1/1회)' : '수정 기한 만료'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={deletingId === review.reviewId}
                      onClick={() => handleDelete(review)}
                      className="h-8 cursor-pointer rounded-md border border-red-200 px-3 font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                    >
                      삭제
                    </button>
                  </div>
                </div>

                <ExpandableReviewContent content={review.content} />

                {review.images.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {review.images.map((img, idx) => (
                      <button
                        key={img.reviewImageId}
                        type="button"
                        onClick={() => setLightboxUrl(img.imageUrl)}
                        className="relative size-20 cursor-zoom-in overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
                      >
                        <img
                          src={img.imageUrl}
                          alt={`첨부 리뷰 이미지 ${idx + 1}`}
                          className="size-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {review.canEdit && (
                  <p className="text-[11px] text-zinc-400">
                    {formatReviewDeadline(review.editDeadline)}까지 1회 수정 가능 (별점 제외)
                  </p>
                )}
              </li>
            ))}
          </ul>

          {writtenTotalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={writtenPage === 0}
                onClick={() => setWrittenPage((p) => Math.max(0, p - 1))}
                className="h-9 cursor-pointer rounded-md border border-zinc-300 px-3 text-xs font-medium disabled:opacity-40"
              >
                이전
              </button>
              <span className="px-2 text-xs tabular-nums text-zinc-600">
                {writtenPage + 1} / {writtenTotalPages}
              </span>
              <button
                type="button"
                disabled={writtenPage + 1 >= writtenTotalPages}
                onClick={() => setWrittenPage((p) => p + 1)}
                className="h-9 cursor-pointer rounded-md border border-zinc-300 px-3 text-xs font-medium disabled:opacity-40"
              >
                다음
              </button>
            </div>
          )}
        </div>
      )}

      {editorTarget && (
        <ReviewEditorModal
          target={editorTarget}
          onClose={() => setEditorTarget(null)}
          onSaved={(savedReview) => {
            const wasCreate = editorTarget.mode === 'create'
            setEditorTarget(null)
            if (wasCreate) {
              setWritable((prev) => prev.filter((item) => item.orderItemId !== savedReview.orderItemId))
              setWrittenTotal((prev) => prev + 1)
              if (writtenPage === 0) {
                setWritten((prev) => [savedReview, ...prev])
              } else {
                setWrittenPage(0)
              }
              setTab('written')
            } else {
              setWritten((prev) =>
                prev.map((item) => (item.reviewId === savedReview.reviewId ? savedReview : item)),
              )
            }
            setRefreshTick((v) => v + 1)
          }}
        />
      )}

      <ReviewImageLightbox imageUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  )
}
