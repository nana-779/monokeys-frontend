'use client'

import { ProductImage } from '@/components/common/product-image'
import { readMyOrder, type MyOrder } from '@/features/orders/my-orders-api'
import { formatRefundMethod, readOrderRefundPreview } from './order-refund-api'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Skeleton } from '@/components/common/skeleton'
import { RefundPageSkeleton } from '@/features/orders/order-skeletons'
import { apiRequest } from '@/lib/api-client'
import { CustomBuildThumbnail } from '@/components/common/custom-build-thumbnail'

export const labels = {
  PENDING_APPROVAL: '승인 대기 중', REQUESTED: '환불 처리 중', COMPLETED: '환불 완료',
  REJECTED: '거절', WITHDRAWN: '철회', AWAITING_RETURN: '보류 · 회수 대기',
}
export const reasons = { CHANGE_OF_MIND: '단순 변심', DEFECT: '상품 불량', WRONG_ITEM: '오배송' }
// 반품 가능한 수량과 주문 당시 개당 환불액을 화면에 전달
type ReturnItem = { orderItemId: number; name: string; quantity: number; unitRefund: number; assemblyFee: number | null }
export type Workflow = {
  options?: ReturnItem[] | null
  activeRequests?: Array<Pick<Workflow, 'id' | 'type' | 'status' | 'selected'>>
  completedRequests?: Array<Pick<Workflow, 'id' | 'type' | 'status' | 'selected'>>
  selected: ReturnItem[]
  id: number | null
  orderNumber: string
  status: keyof typeof labels | null
  type: 'CANCELLATION' | 'RETURN' | null
  availableType: 'CANCELLATION' | 'RETURN' | null
  reason: string | null
  rejectionReason: string | null
  returnReason: keyof typeof reasons | null
  requestedAt: string | null
  amount: number
}

export function RefundWorkflow({
  orderNumber,
  compact = false,
  shipping = false,
  onWorkflowLoaded,
  onWorkflowLoading,
  onWorkflowError,
}: {
  orderNumber: string
  compact?: boolean
  shipping?: boolean
  onWorkflowLoaded?: (workflow: Workflow | null) => void
  onWorkflowLoading?: () => void
  onWorkflowError?: () => void
}) {
  const router = useRouter()
  const [submittedType, setSubmittedType] = useState<Workflow['availableType']>(null)
  const [row, setRow] = useState<Workflow | null>(null)
  const [error, setError] = useState('')
  const [quantities, setQuantities] = useState<Record<number, number>>({})
  const [editingQty, setEditingQty] = useState<{ id: number; text: string } | null>(null)
  const [returnReason, setReturnReason] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [orderItems, setOrderItems] = useState<MyOrder['items']>([])
  const [method, setMethod] = useState('확인 중')
  const showForm = !compact && !!row?.availableType

  useEffect(() => {
    if (!showForm) return

    const controller = new AbortController()
    const { signal } = controller

    readMyOrder(orderNumber, signal).then(order => {
      if (!signal.aborted) setOrderItems(order.items)
    }).catch(() => { if (!signal.aborted) setOrderItems([]) })

    readOrderRefundPreview(orderNumber, signal).then(preview => {
      if (!signal.aborted) setMethod(formatRefundMethod(preview))
    }).catch(() => { if (!signal.aborted) setMethod('정보 없음') })

    return () => controller.abort()
  }, [showForm, orderNumber])

  const path = '/api/payments/orders/' + encodeURIComponent(orderNumber) + '/refund/request'
  const page = '/checkout/refund/' + encodeURIComponent(orderNumber)

  useEffect(() => {
    const controller = new AbortController()
    apiRequest<{data: Workflow}>(path, { signal: controller.signal }).then(({data}) => {
      if (!controller.signal.aborted) {
        setRow(data)
        onWorkflowLoaded?.(data)
        // 새 목록을 받으면 이전 선택 수량과 입력 중인 값을 함께 비우기
        setQuantities({})
        setEditingQty(null)
      }
    }).catch((e) => { if (!controller.signal.aborted) { setError(e.message); onWorkflowError?.() } })
    return () => controller.abort()
  }, [path, refresh])

  useEffect(() => {
    if (!submittedType) return
    const timer = window.setTimeout(() => router.replace('/mypage/orders'), 1500)
    return () => window.clearTimeout(timer)
  }, [submittedType, router])

  async function send(url: string, body?: { type: Workflow['availableType']; reason: string; returnReason: FormDataEntryValue | null; items?: { orderItemId: number; quantity: number }[] }) {
    setBusy(true)
    setError('')
    try {
      await apiRequest(url, { method: 'POST', body: body && JSON.stringify(body) })
      if (body?.type) {
        setSubmittedType(body.type)
        return
      }
      setRefresh((n) => n + 1)
      setRow(null)
      onWorkflowLoading?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : '처리에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const button = compact ? 'inline-flex h-9 w-24 max-w-full items-center justify-center whitespace-nowrap rounded-md border border-neutral-300 px-2 text-xs font-semibold disabled:opacity-50' : 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'
  const cancellation = row?.availableType === 'CANCELLATION'
  // 반품, 취소 둘 다 최소 공백제외 5자 이상 입력하도록 변경
  const reasonTooShort = reason.trim().length < 5
  // 선택한 수량으로 예상 환불액을 계산하고 조립 상품의 단순 변심 신청을 제한
  const options = Array.isArray(row?.options) ? row.options : []
  const chosen = options.filter(item => quantities[item.orderItemId] > 0)
  // 조립비가 숫자로 내려오는지 확인해서 조립대행 상품인지 구분. 조립대행비 가격이 바뀌어도 같은 기준을 사용하도록 숫자로 검사
  const includesAssembly = chosen.some(item => typeof item.assemblyFee === 'number')
  const invalidAssemblyReturn = !cancellation && includesAssembly && returnReason === 'CHANGE_OF_MIND'
  const estimate = chosen.reduce((sum, item) => sum + item.unitRefund * quantities[item.orderItemId], 0)
  const title = row?.availableType === 'RETURN' ? '반품/환불 신청' : '주문 취소 요청'

  if (submittedType) return (
    <div role="status" className="space-y-2 text-center">
      <p className="font-semibold">{submittedType === 'RETURN' ? '반품 신청이 접수되었습니다!' : '취소요청이 완료되었습니다!'}</p>
      <p className="text-sm text-neutral-600">주문내역으로 이동합니다.</p>
    </div>
  )

  if (busy || (!row && !error)) {
    return compact ? <Skeleton className="h-9 w-24 rounded-md" /> : <RefundPageSkeleton />
  }

  const detail = '/mypage/orders/' + encodeURIComponent(orderNumber)

  const requests = [...(row?.activeRequests ?? [])]
  if (row?.status && !requests.some(request => request.id === row.id)) requests.unshift(row)

  return <div className={compact ? 'grid w-full min-w-0 justify-items-center gap-2 break-words text-sm' : 'space-y-5 text-sm text-zinc-900'}>
    {error && <p className="text-red-600" role="alert">{error}</p>}
    {requests.map(request => (
      <div key={request.id} className="grid justify-items-center gap-1">
        <p role="status">{request.type === 'CANCELLATION' && request.status === 'COMPLETED'
          ? (row?.availableType === 'CANCELLATION' ? '부분 취소 완료' : '취소 완료')
          : request.status === 'PENDING_APPROVAL' ? (request.type === 'RETURN' ? '반품 승인 대기 중' : '취소 승인 대기 중')
          : request.status && labels[request.status]}</p>
        {(!compact || requests.length > 1) && !!request.selected?.length && <ul>{request.selected.map(item =>
          <li key={item.orderItemId}>{item.name} · {item.quantity}개</li>)}</ul>}
        {request.status === 'PENDING_APPROVAL' && <button className={button} disabled={busy}
          onClick={() => void send(path + '/' + request.id + '/withdraw')}>{request.type === 'RETURN' ? '반품 철회' : '취소 철회'}</button>}
      </div>
    ))}
    {row?.rejectionReason && <p>거절 사유 {row.rejectionReason}</p>}
    {compact && shipping && row && !row.availableType && !row.status &&
      <Link href={detail} className={button}>반품/환불 신청</Link>}
    {row?.availableType && (compact ? <Link href={page} className={button}>{title}</Link> : options.length === 0 ? (
      <div role="status" className="space-y-3">
        <p>{Array.isArray(row.options) ? '현재 신청할 수 있는 상품이 없습니다.' : '신청 가능한 상품 목록을 불러오지 못했습니다.'}</p>
        <button type="button" className={button} onClick={() => { setError(''); setRow(null); setRefresh(n => n + 1) }}>다시 조회</button>
      </div>
    ) :
      <form className="grid items-start gap-6 lg:grid-cols-[minmax(0,722fr)_minmax(0,450fr)]" onSubmit={(e) => {
        e.preventDefault()

        // 조립대행 상품의 단순 변심 신청을 막고, 일반 상품은 수령 확인일부터 7일 이내에 별도로 신청하도록 안내
        if (invalidAssemblyReturn) {
          window.alert(
            '조립대행 상품은 단순 변심으로 반품할 수 없습니다. 불량 또는 오배송에 해당하면 해당 사유를 선택해 주세요. 일반 상품의 단순 변심 반품은 수령 확인일부터 7일 이내에 별도로 신청해 주세요.'
          )
          return;
        }

        if (reasonTooShort || !chosen.length) return
        const fields = new FormData(e.currentTarget)
        void send(path, { type: row.availableType, reason: reason.trim(), returnReason: fields.get('returnReason'),
          items: chosen.map(item => ({ orderItemId: item.orderItemId, quantity: quantities[item.orderItemId] })) })
      }}>
        <section className="min-w-0 rounded-[10px] border border-zinc-200 bg-white p-5 sm:p-6">
          <h2 className="border-b border-zinc-200 pb-4 text-[17px] font-bold">{cancellation ? '취소' : '반품'} 상품 및 사유</h2>
          <fieldset className="py-4">
            <legend className="sr-only">상품과 수량 선택</legend>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-600"><input type="checkbox" className="accent-black"
              checked={options.length > 0 && options.every(item => quantities[item.orderItemId] === item.quantity)}
              onChange={e => setQuantities(e.target.checked
                ? Object.fromEntries(options.map(item => [item.orderItemId, item.quantity])) : {})} />전체 선택</label>
            {options.map(item => {
              const matchedItem = orderItems.find(product => product.orderItemId === item.orderItemId)
              const parts = Array.isArray(matchedItem?.parts) ? matchedItem.parts : []
              const isBuild = parts.length > 0

              return (
                <div key={item.orderItemId} className="flex items-center gap-3 py-3">
                  <label className="flex min-w-0 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      className="accent-black"
                      checked={!!quantities[item.orderItemId]}
                      onChange={e => setQuantities({ ...quantities, [item.orderItemId]: e.target.checked ? 1 : 0 })}
                    />
                    {isBuild ? (
                      <CustomBuildThumbnail
                        parts={parts}
                        fallbackUrl={matchedItem?.thumbnailUrl}
                        alt={item.name}
                        className="h-14 w-16 shrink-0 rounded border border-zinc-200 object-cover"
                      />
                    ) : (
                      <ProductImage
                        src={matchedItem?.thumbnailUrl}
                        alt={item.name}
                        className="h-14 w-16 shrink-0 rounded object-cover"
                      />
                    )}
                    <span className="min-w-0 space-y-1">
                      <strong className="block break-words">{item.name}</strong>
                      <span className="block text-xs text-zinc-600">
                        개당 환불액 {item.unitRefund.toLocaleString()}원 · 신청 가능 {item.quantity}개
                      </span>
                      <span className="block break-all text-xs text-zinc-500">주문번호 {orderNumber}</span>
                      {!cancellation && typeof item.assemblyFee === 'number' && (
                        <span className="block text-xs">
                          완제품 단위 반품 · 부품별 환불 불가 · 불량/오배송만 가능 · 대당 조립대행비 {item.assemblyFee.toLocaleString()}원 포함
                        </span>
                      )}
                    </span>
                  </label>
                  {!!quantities[item.orderItemId] && (
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={item.name + ' 환불 수량'}
                      className="w-14 rounded border border-zinc-300 p-2"
                      value={editingQty?.id === item.orderItemId ? editingQty.text : quantities[item.orderItemId]}
                      onChange={e => {
                        const text = e.currentTarget.value
                        if (/^[0-9]*$/.test(text)) setEditingQty({ id: item.orderItemId, text })
                      }}
                      onBlur={e => {
                        const quantity = Math.min(item.quantity, Math.max(1, Number(e.currentTarget.value)))
                        setQuantities(current => ({ ...current, [item.orderItemId]: quantity }))
                        setEditingQty(null)
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          e.currentTarget.blur()
                        }
                      }}
                    />
                  )}
                </div>
              )
            })}
          </fieldset>
          <div className="space-y-5 border-t border-zinc-200 pt-5">
            <label className="block font-semibold">{cancellation ? '취소 사유' : '반품 사유'}
              <select name={cancellation ? undefined : 'returnReason'} disabled={cancellation} required
                value={returnReason} onChange={e => setReturnReason(e.target.value)}
                className="mt-2 block h-11 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm font-normal">
                <option value="" disabled>선택해 주세요</option>
                {Object.entries(reasons).map(([key, name]) => <option key={key} value={key} disabled={!cancellation && key === 'CHANGE_OF_MIND' && includesAssembly}>{name}</option>)}
              </select>
            </label>
            <label className="block font-semibold">상세 사유
              <textarea name="reason" required minLength={5} maxLength={140} value={reason} onChange={e => setReason(e.target.value)}
                placeholder={cancellation ? '취소 사유를 5자 이상 입력해 주세요. 판매자가 확인 후 승인합니다.' : '반품 사유를 5자 이상 입력해 주세요. 판매자가 확인 후 승인합니다.'}
                className="mt-2 block min-h-[92px] w-full rounded-md border border-zinc-200 p-3 text-sm font-normal" />
            </label>
          </div>
        </section>
        <aside className="rounded-[10px] border border-zinc-200 bg-white p-5 sm:p-6">
          <h2 className="border-b border-zinc-200 pb-4 text-[17px] font-bold">예상 환불 금액</h2>
          <dl className="space-y-3 py-5">
            <div className="flex justify-between gap-3"><dt>선택 상품 환불액</dt><dd>{estimate.toLocaleString()}원</dd></div>
            <div className="flex justify-between gap-3"><dt>결제 수단</dt><dd>{method}</dd></div>
          </dl>
          <div className="flex items-center justify-between gap-3 border-t border-zinc-200 pt-5 font-bold">
            <span>총 예상 환불 금액</span><output className="text-xl">{estimate.toLocaleString()}원</output>
          </div>
          <p className="my-5 whitespace-pre-line text-xs leading-relaxed text-zinc-600">{cancellation
            ? '*  취소가 승인되기 전까지 요청을 철회할 수 있습니다. \n*  승인되면 선택한 상품과 수량에 해당하는 금액이 환불됩니다. \n*  카드 환불은 주말과 공휴일을 제외하고 3~5영업일이 소요될 수 있습니다.'
            : '*  수령 확인일부터 단순 변심은 7일, 상품 불량·오배송은 30일 이내에 신청할 수 있습니다. \n*  반품 사유가 다르면 별도로 신청해 주세요. 같은 주문의 다른 상품이 반품 진행 중이어도 신청할 수 있습니다. \n*  반품이 승인되면 선택한 상품과 수량에 해당하는 금액이 환불됩니다.'}</p>
            <button type="submit"
            formNoValidate={invalidAssemblyReturn}
            aria-disabled={invalidAssemblyReturn}
            disabled={busy || (!invalidAssemblyReturn && (reasonTooShort || !estimate))}
            className="h-12 w-full rounded-md bg-zinc-900 font-semibold text-white transition-colors enabled:hover:bg-black disabled:opacity-50 aria-disabled:opacity-50">
              {title}
              </button>
        </aside>
      </form>)}
    {!compact && row && !row.status && !row.availableType && <p>현재 신청할 수 없습니다. 반품은 수령 확인 후 신청해 주세요.</p>}
    {!compact && <Link className="mr-5 inline-block text-zinc-600 hover:text-black hover:underline" href="/mypage/orders">← 주문 내역으로 돌아가기</Link>}
    {(!compact || row?.status === 'COMPLETED') && <Link href={page + '?view=history'} className="hover:underline underline-offset-2 decoration-2">환불 내역</Link>}
  </div>
}

export function RefundSpinner() {
  return <div role="status" className="flex justify-center py-2">
    <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-800" />
    <span className="sr-only">처리 중입니다</span>
  </div>
}
