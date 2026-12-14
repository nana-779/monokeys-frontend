'use client'

import { useEffect, useRef, useState } from 'react'
import { useWithdrawalSession } from '@/features/user/withdrawal-session'
import { deleteReview, getProductReviews } from './api'
import { ExpandableReviewContent, REVIEW_DELETE_CONFIRM_MESSAGE } from './review-content'
import { ReviewEditorModal } from './review-editor-modal'
import { ReviewImageLightbox, StarRatingDisplay, formatReviewDate, formatReviewDeadline } from './review-stars'
import type { ProductReviewList, ReviewItem, ReviewSortOption } from './types'

type SectionState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ProductReviewList }

const SORT_OPTIONS: Array<{ value: ReviewSortOption; label: string }> = [
  { value: 'latest', label: '최신순' },
  { value: 'rating_desc', label: '별점 높은순' },
  { value: 'rating_asc', label: '별점 낮은순' },
]

export function ProductReviewSection({
  productId,
  compact = false,
}: {
  productId: number | string
  compact?: boolean
}) {
  const session = useWithdrawalSession()
  const sectionRef = useRef<HTMLDivElement | null>(null)
  const [shouldLoad, setShouldLoad] = useState(
    () => typeof IntersectionObserver === 'undefined',
  )
  const [sort, setSort] = useState<ReviewSortOption>('latest')
  const [photoOnly, setPhotoOnly] = useState(false)
  const [page, setPage] = useState(0)
  const [refreshTick, setRefreshTick] = useState(0)
  const [state, setState] = useState<SectionState>({ status: 'loading' })
  const [editingReview, setEditingReview] = useState<ReviewItem | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [actionMessage, setActionMessage] = useState('')

  // 상품 상세 상단만 확인하고 이탈하는 경우 하단 리뷰 API·DB 조회를 건너뛰기 위해 뷰포트 근처 도달 시 로드합니다.
  useEffect(() => {
    if (shouldLoad) return
    const target = sectionRef.current
    if (!target || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true)
          observer.disconnect()
        }
      },
      { rootMargin: '400px 0px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [shouldLoad])

  useEffect(() => {
    if (!shouldLoad) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }))
    void getProductReviews(productId, { sort, photoOnly, page, size: 8 }, signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setState({ status: 'ready', data })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : '상품 리뷰를 불러오지 못했습니다.',
        })
      })
    return () => controller.abort()
  }, [shouldLoad, productId, sort, photoOnly, page, refreshTick, session?.user.id, session?.sessionVersion])

  async function handleDelete(review: ReviewItem) {
    if (!window.confirm(REVIEW_DELETE_CONFIRM_MESSAGE)) {
      return
    }
    setDeletingId(review.reviewId)
    setActionMessage('')
    try {
      await deleteReview(review.reviewId)
      setRefreshTick((v) => v + 1)
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : '리뷰를 삭제하지 못했습니다.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div ref={sectionRef} className={compact ? 'space-y-6' : 'space-y-8'}>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-zinc-400">CUSTOMER REVIEWS</p>
          <h2 className="mt-1.5 text-2xl font-medium tracking-[-0.03em] text-zinc-950">
            실구매자 리뷰
          </h2>
        </div>
        <p className="text-xs text-zinc-500">
          구매 확정 후 마이페이지에서 리뷰를 남길 수 있습니다.
        </p>
      </div>

      {state.status === 'loading' && (
        <div className="space-y-4 py-6">
          <div className="h-28 animate-pulse rounded-2xl bg-zinc-100" />
          <div className="h-24 animate-pulse rounded-xl bg-zinc-100" />
        </div>
      )}

      {state.status === 'error' && (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-6 text-center text-sm text-zinc-600">
          <p role="alert">{state.message}</p>
          <button
            type="button"
            onClick={() => {
              setState({ status: 'loading' })
              setRefreshTick((v) => v + 1)
            }}
            className="mt-3 font-semibold text-zinc-900 underline underline-offset-4"
          >
            다시 불러오기
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <>
          {/* 평점 요약 카드 */}
          <div className="grid grid-cols-[14rem_minmax(0,1fr)] gap-8 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 max-md:grid-cols-1">
            <div className="flex flex-col justify-center border-r border-zinc-200 pr-6 max-md:border-r-0 max-md:border-b max-md:pb-5 max-md:pr-0">
              <p className="text-xs font-semibold tracking-wider text-zinc-500">평균 평점</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-4xl font-semibold tracking-tight tabular-nums text-zinc-950">
                  {state.data.totalCount > 0 ? state.data.averageRating.toFixed(1) : '0.0'}
                </span>
                <span className="text-sm text-zinc-400">/ 5.0</span>
              </div>
              <div className="mt-2">
                <StarRatingDisplay rating={state.data.averageRating} size="md" />
              </div>
              <p className="mt-2 text-xs text-zinc-500">
                총 {state.data.totalCount}건 · 포토 리뷰 {state.data.photoReviewCount}건
              </p>
            </div>

            <div className="space-y-2 self-center">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = state.data.ratingCounts[String(star)] ?? 0
                const pct = state.data.totalCount > 0 ? Math.round((count / state.data.totalCount) * 100) : 0
                return (
                  <div key={star} className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-3 text-xs">
                    <span className="font-medium text-zinc-700">{star}점</span>
                    <div className="h-2 overflow-hidden rounded-full bg-zinc-200">
                      <div
                        className="h-full rounded-full bg-zinc-950 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-right tabular-nums text-zinc-500">{count}</span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* 필터 및 정렬 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700">
              <input
                type="checkbox"
                checked={photoOnly}
                onChange={(e) => {
                  setPhotoOnly(e.target.checked)
                  setPage(0)
                }}
                className="size-4 accent-zinc-950"
              />
              포토 리뷰만 보기 ({state.data.photoReviewCount})
            </label>

            <div className="flex items-center gap-1.5">
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setSort(option.value)
                    setPage(0)
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    sort === option.value
                      ? 'bg-zinc-950 text-white'
                      : 'border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {actionMessage && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
              {actionMessage}
            </p>
          )}

          {/* 리뷰 목록 */}
          {state.data.reviews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/40 px-6 py-12 text-center">
              <p className="text-sm font-medium text-zinc-700">
                {photoOnly ? '등록된 사진 리뷰가 아직 없습니다.' : '등록된 리뷰가 아직 없습니다.'}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                {photoOnly ? "제품의 실물 사진과 함께 첫 번째 리뷰를 남겨보세요!" : "첫 번째 리뷰를 남기고 다른 분들께 경험을 공유해 보세요!"}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
              {state.data.reviews.map((review) => (
                <li key={review.reviewId} className="space-y-3 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <StarRatingDisplay rating={review.rating} size="sm" />
                      <span className="text-xs font-semibold text-zinc-900">{review.authorName}</span>
                      {review.mine && (
                        <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          내 리뷰
                        </span>
                      )}
                      {review.customKeycap && (
                        <span className="rounded border border-zinc-300 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                          커스텀 키캡
                        </span>
                      )}
                      {review.edited && (
                        <span className="text-[11px] font-medium text-zinc-400">(수정됨)</span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-zinc-400">
                      <time dateTime={review.createdAt}>{formatReviewDate(review.createdAt)}</time>
                      {review.mine && (
                        <div className="flex items-center gap-2">
                          {review.canEdit ? (
                            <button
                              type="button"
                              onClick={() => setEditingReview(review)}
                              className="font-semibold text-zinc-700 underline underline-offset-4 hover:text-zinc-950"
                            >
                              수정
                            </button>
                          ) : (
                            <span className="text-[11px] text-zinc-400">
                              {review.edited ? '수정 완료 (1/1회)' : '수정 기한 만료'}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={deletingId === review.reviewId}
                            onClick={() => handleDelete(review)}
                            className="font-semibold text-red-600 underline underline-offset-4 hover:text-red-700 disabled:opacity-50"
                          >
                            삭제
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <ExpandableReviewContent content={review.content} />

                  {review.images.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {review.images.map((img, idx) => (
                        <button
                          key={img.reviewImageId}
                          type="button"
                          onClick={() => setLightboxUrl(img.imageUrl)}
                          className="relative size-20 cursor-zoom-in overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 transition hover:opacity-90"
                        >
                          <img
                            src={img.imageUrl}
                            alt={`리뷰 첨부 사진 ${idx + 1}`}
                            className="size-full object-cover"
                            decoding="async"
                            loading="lazy"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {review.mine && review.canEdit && (
                    <p className="text-[11px] text-zinc-400">
                      {formatReviewDeadline(review.editDeadline)}까지 1회 수정 가능 (별점 제외)
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {/* 페이지네이션 */}
          {state.data.totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="h-9 rounded-md border border-zinc-300 px-3 text-xs font-medium text-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                이전
              </button>
              <span className="px-2 text-xs font-medium tabular-nums text-zinc-600">
                {state.data.pageNumber + 1} / {state.data.totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= state.data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-9 rounded-md border border-zinc-300 px-3 text-xs font-medium text-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                다음
              </button>
            </div>
          )}
        </>
      )}

      {editingReview && (
        <ReviewEditorModal
          target={{ mode: 'edit', review: editingReview }}
          onClose={() => setEditingReview(null)}
          onSaved={() => {
            setEditingReview(null)
            setRefreshTick((v) => v + 1)
          }}
        />
      )}

      <ReviewImageLightbox imageUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  )
}
