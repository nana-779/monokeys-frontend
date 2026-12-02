'use client'

export function StarIcon({ filled, className = 'size-4' }: { filled: boolean; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.6}
      viewBox="0 0 24 24"
    >
      <path
        d="M12 2.75l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.29l-5.7 3 1.09-6.35-4.61-4.49 6.37-.93L12 2.75z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function StarRatingDisplay({
  rating,
  size = 'sm',
}: {
  rating: number
  size?: 'sm' | 'md' | 'lg'
}) {
  const iconSize = size === 'lg' ? 'size-5' : size === 'md' ? 'size-4' : 'size-3.5'
  const rounded = Math.round(rating)
  return (
    <span aria-label={`별점 5점 만점에 ${rating}점`} className="inline-flex items-center gap-0.5 text-zinc-950">
      {[1, 2, 3, 4, 5].map((star) => (
        <StarIcon
          key={star}
          filled={star <= rounded}
          className={`${iconSize} ${star <= rounded ? 'text-zinc-950' : 'text-zinc-300'}`}
        />
      ))}
    </span>
  )
}

export function StarRatingInput({
  value,
  onChange,
  disabled = false,
}: {
  value: number
  onChange: (rating: number) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-label="별점 선택" className="inline-flex items-center gap-1.5">
      {[1, 2, 3, 4, 5].map((star) => {
        const selected = star <= value
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star}점`}
            disabled={disabled}
            onClick={() => onChange(star)}
            className={`rounded p-1 transition ${
              disabled
                ? 'cursor-not-allowed opacity-70'
                : 'cursor-pointer hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950'
            }`}
          >
            <StarIcon
              filled={selected}
              className={`size-6 ${selected ? 'text-zinc-950' : 'text-zinc-300'}`}
            />
          </button>
        )
      })}
      <span className="ml-2 text-sm font-semibold tabular-nums text-zinc-900">{value}점</span>
    </div>
  )
}

export function formatReviewDate(iso: string) {
  if (!iso) return ''
  return iso.slice(0, 10).replaceAll('-', '.')
}

import { CloseIcon } from '@/components/icons'

export function ReviewImageLightbox({
  imageUrl,
  onClose,
}: {
  imageUrl: string | null
  onClose: () => void
}) {
  if (!imageUrl) return null
  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/90 p-6 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
    >
      <button
        aria-label="리뷰 사진 확대 닫기"
        type="button"
        onClick={onClose}
        className="absolute right-6 top-6 flex size-10 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
      >
        <CloseIcon className="size-5" />
      </button>
      <img
        src={imageUrl}
        alt="확대된 리뷰 사진"
        className="max-h-[85vh] max-w-4xl rounded-xl object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  )
}

export function formatReviewDeadline(iso: string) {
  if (!iso) return ''
  const [datePart, timePart] = iso.split('T')
  const formattedDate = datePart.replaceAll('-', '.')
  const hhmm = timePart ? timePart.slice(0, 5) : ''
  return hhmm ? `${formattedDate} ${hhmm}` : formattedDate
}
