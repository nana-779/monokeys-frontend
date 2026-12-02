export type ReviewSortOption = 'latest' | 'rating_desc' | 'rating_asc'

export type ReviewImageItem = {
  reviewImageId: number
  imageUrl: string
  displayOrder: number
}

export type ReviewItem = {
  reviewId: number
  productId: number
  productName: string
  productThumbnailUrl: string | null
  productAvailable: boolean
  orderItemId: number | null
  orderNumber: string | null
  customKeycap: boolean
  authorName: string
  mine: boolean
  rating: number
  content: string
  images: ReviewImageItem[]
  edited: boolean
  editCount: number
  canEdit: boolean
  editDeadline: string
  createdAt: string
  updatedAt: string
}

export type ProductReviewList = {
  productId: number
  averageRating: number
  totalCount: number
  photoReviewCount: number
  ratingCounts: Record<string, number>
  reviews: ReviewItem[]
  pageNumber: number
  pageSize: number
  totalElements: number
  totalPages: number
}

export type ReviewList = {
  reviews: ReviewItem[]
  pageNumber: number
  pageSize: number
  totalElements: number
  totalPages: number
}

export type WritableReviewItem = {
  orderItemId: number
  orderNumber: string
  orderedAt: string
  productId: number
  productName: string
  thumbnailUrl: string | null
  customKeycap: boolean
  unitPrice: number
  quantity: number
  productAvailable: boolean
}

export type OrderReviewEligibilityStatus =
  | 'NOT_ELIGIBLE_BUILD'
  | 'NOT_CONFIRMED'
  | 'BLOCKED_BY_REFUND'
  | 'WRITABLE'
  | 'WRITTEN'
  | 'DELETED'

export type OrderItemReviewStatus = {
  orderItemId: number
  productId: number | null
  productName: string
  thumbnailUrl: string | null
  customKeycap: boolean
  buildItem: boolean
  status: OrderReviewEligibilityStatus
  writable: boolean
  review: ReviewItem | null
}

export type OrderReviewStatus = {
  orderNumber: string
  orderStatus: 'PENDING' | 'ORDERED' | 'CANCELLED' | 'FAILED' | 'CONFIRMED' | 'REFUNDED'
  confirmed: boolean
  receiptConfirmed: boolean
  hasBlockingRefund: boolean
  items: OrderItemReviewStatus[]
}

export type OrderReviewSummaryStatus =
  | 'WRITABLE'
  | 'PARTIAL_WRITTEN'
  | 'ALL_WRITTEN'
  | 'DELETED'
  | 'NOT_ELIGIBLE_BUILD'
  | 'BLOCKED_BY_REFUND'
  | 'NOT_CONFIRMED'

export type OrderReviewSummary = {
  orderNumber: string
  totalItemCount: number
  writableCount: number
  writtenCount: number
  deletedCount: number
  buildOnlyCount: number
  hasBlockingRefund: boolean
  receiptConfirmed: boolean
  status: OrderReviewSummaryStatus
}
