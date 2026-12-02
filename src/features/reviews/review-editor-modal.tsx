'use client'

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { CloseIcon } from '@/components/icons'
import { ProductImage } from '@/components/common/product-image'
import {
  MAX_REVIEW_IMAGES,
  createReview,
  deleteUnreferencedReviewImage,
  updateReview,
  uploadReviewImage,
} from './api'
import {
  MAX_REVIEW_CONTENT_LENGTH,
  MIN_REVIEW_CONTENT_LENGTH,
  validateReviewContent,
} from './review-content'
import { StarRatingInput, formatReviewDeadline } from './review-stars'
import type { ReviewItem } from './types'

export type ReviewEditorTarget =
  | {
      mode: 'create'
      orderItemId: number
      productName: string
      thumbnailUrl: string | null
      customKeycap: boolean
    }
  | {
      mode: 'edit'
      review: ReviewItem
    }

export function ReviewEditorModal({
  target,
  onClose,
  onSaved,
}: {
  target: ReviewEditorTarget
  onClose: () => void
  onSaved: (review: ReviewItem) => void
}) {
  const isEdit = target.mode === 'edit'
  const initialRating = isEdit ? target.review.rating : 5
  const initialContent = isEdit ? target.review.content : ''
  const initialImageUrls = isEdit ? target.review.images.map((img) => img.imageUrl) : []

  const [rating, setRating] = useState(initialRating)
  const [content, setContent] = useState(initialContent)
  const [imageUrls, setImageUrls] = useState<string[]>(initialImageUrls)
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  // 작성/수정 도중 새로 업로드했지만 저장하지 않고 닫을 때 정리할 URL 목록
  const newlyUploadedRef = useRef<Set<string>>(new Set())
  const submittedRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) handleCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitting])

  useEffect(() => {
    return () => {
      if (submittedRef.current) return
      newlyUploadedRef.current.forEach((url) => {
        void deleteUnreferencedReviewImage(url)
      })
    }
  }, [])

  function handleCancel() {
    if (submitting) return
    onClose()
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    const remainingSlots = MAX_REVIEW_IMAGES - imageUrls.length
    if (remainingSlots <= 0) {
      setError(`리뷰 이미지는 최대 ${MAX_REVIEW_IMAGES}장까지 첨부할 수 있습니다.`)
      return
    }
    if (files.length > remainingSlots) {
      setError(`리뷰 이미지는 최대 ${MAX_REVIEW_IMAGES}장까지 첨부할 수 있습니다. (${remainingSlots}장 더 가능)`)
      return
    }

    setError('')
    setUploading(true)
    try {
      const uploaded: string[] = []
      for (const file of files) {
        const url = await uploadReviewImage(file)
        newlyUploadedRef.current.add(url)
        uploaded.push(url)
      }
      setImageUrls((prev) => [...prev, ...uploaded])
    } catch (err) {
      setError(err instanceof Error ? err.message : '이미지 업로드에 실패했습니다.')
    } finally {
      setUploading(false)
    }
  }

  function handleRemoveImage(targetUrl: string) {
    setImageUrls((prev) => prev.filter((url) => url !== targetUrl))
    if (newlyUploadedRef.current.has(targetUrl)) {
      newlyUploadedRef.current.delete(targetUrl)
      void deleteUnreferencedReviewImage(targetUrl)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (uploading || submitting) return

    const validated = validateReviewContent(content)
    if (!validated.ok) {
      setError(validated.message)
      return
    }
    const trimmed = validated.content

    setError('')
    setSubmitting(true)
    try {
      const saved =
        target.mode === 'create'
          ? await createReview({
              orderItemId: target.orderItemId,
              rating,
              content: trimmed,
              imageUrls,
            })
          : await updateReview(target.review.reviewId, {
              content: trimmed,
              imageUrls,
            })
      submittedRef.current = true
      const keptSet = new Set(imageUrls)
      newlyUploadedRef.current.forEach((url) => {
        if (!keptSet.has(url)) {
          void deleteUnreferencedReviewImage(url)
        }
      })
      newlyUploadedRef.current.clear()
      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : '리뷰 저장에 실패했습니다.')
    } finally {
      setSubmitting(false)
    }
  }

  const productName = isEdit ? target.review.productName : target.productName
  const thumbnailUrl = isEdit ? target.review.productThumbnailUrl : target.thumbnailUrl
  const customKeycap = isEdit ? target.review.customKeycap : target.customKeycap

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
      onClick={handleCancel}
      role="dialog"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.18em] text-zinc-400">
              {isEdit ? 'EDIT REVIEW' : 'WRITE REVIEW'}
            </p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-zinc-950">
              {isEdit ? '리뷰 수정' : '실구매 리뷰 작성'}
            </h2>
          </div>
          <button
            aria-label="리뷰 작성 창 닫기"
            className="flex size-8 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
            onClick={handleCancel}
            type="button"
          >
            <CloseIcon className="size-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3 rounded-lg bg-zinc-50 p-3">
          <ProductImage
            src={thumbnailUrl}
            alt={productName}
            className="size-12 shrink-0 rounded-md border border-zinc-200 object-cover"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {customKeycap && (
                <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  커스텀 키캡
                </span>
              )}
              <p className="truncate text-sm font-semibold text-zinc-900">{productName}</p>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {isEdit
                ? `최초 1회만 수정할 수 있습니다. (${formatReviewDeadline(target.review.editDeadline)}까지 가능)`
                : '작성 후 24시간 이내에 내용과 사진만 최대 1회 수정할 수 있습니다.'}
            </p>
          </div>
        </div>

        <form className="mt-5 space-y-5" onSubmit={handleSubmit}>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold tracking-wide text-zinc-700">별점 평가</label>
              {isEdit && (
                <span className="text-xs font-medium text-zinc-500">수정 시 별점은 변경할 수 없습니다</span>
              )}
            </div>
            <div className="mt-2">
              <StarRatingInput value={rating} onChange={setRating} disabled={isEdit} />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="review-content-input" className="text-xs font-semibold tracking-wide text-zinc-700">
                리뷰 내용
              </label>
              <span className="text-xs tabular-nums text-zinc-400">
                {content.length} / {MAX_REVIEW_CONTENT_LENGTH}
              </span>
            </div>
            <textarea
              id="review-content-input"
              className="mt-2 min-h-32 w-full resize-y rounded-lg border border-zinc-300 p-3 text-sm leading-6 text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
              maxLength={MAX_REVIEW_CONTENT_LENGTH}
              placeholder="타건감, 마감, 색상, 호환성 등 실제 사용해 보신 후기를 자세히 남겨주세요."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
            />
            <p className="mt-1 text-[11px] text-zinc-400">
              공백·기호 제외 {MIN_REVIEW_CONTENT_LENGTH}자 이상 ~ {MAX_REVIEW_CONTENT_LENGTH}자 이하 작성 가능 (반복 문자·과도한 빈 줄 제한)
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-zinc-700">
                사진 첨부 (선택, 최대 {MAX_REVIEW_IMAGES}장)
              </span>
              <span className="text-xs text-zinc-400">JPG, PNG, WEBP · 장당 5MB 이하</span>
            </div>

            <div className="mt-2 flex flex-wrap gap-2.5">
              {imageUrls.map((url, idx) => (
                <div
                  key={url}
                  className="relative size-20 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
                >
                  <img
                    src={url}
                    alt={`첨부 리뷰 이미지 ${idx + 1}`}
                    className="size-full object-cover"
                  />
                  <button
                    aria-label={`첨부 이미지 ${idx + 1} 제거`}
                    className="absolute right-1 top-1 flex size-5 cursor-pointer items-center justify-center rounded-full bg-zinc-950/80 text-white transition hover:bg-zinc-950"
                    onClick={() => handleRemoveImage(url)}
                    type="button"
                  >
                    <CloseIcon className="size-3" />
                  </button>
                </div>
              ))}

              {imageUrls.length < MAX_REVIEW_IMAGES && (
                <button
                  type="button"
                  disabled={uploading || submitting}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex size-20 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-xs font-medium text-zinc-500 transition hover:border-zinc-900 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {uploading ? '업로드중' : '+ 사진 추가'}
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              onChange={handleFileSelect}
            />
          </div>

          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCancel}
              className="h-10 cursor-pointer rounded-md border border-zinc-300 px-4 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={uploading || submitting}
              className="h-10 cursor-pointer rounded-md bg-zinc-950 px-5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? '저장 중...' : isEdit ? '수정 완료' : '리뷰 등록'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
