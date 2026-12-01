'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Skeleton } from '@/components/common/skeleton'
import { RefundPageSkeleton } from '@/features/orders/order-skeletons'
import { apiRequest } from '@/lib/api-client'

export const labels = {
  PENDING_APPROVAL: '승인 대기 중', REQUESTED: '환불 처리 중', COMPLETED: '환불 완료',
  REJECTED: '거절', WITHDRAWN: '철회', AWAITING_RETURN: '보류 · 회수 대기',
}
export const reasons = { CHANGE_OF_MIND: '단순 변심', DEFECT: '상품 불량', WRONG_ITEM: '오배송' }
// <반품 가능한 수량과 공임을 제외한 개당 환불액을 화면에 전달합니다.>
type ReturnItem = { orderItemId: number; name: string; quantity: number; unitRefund: number; assemblyFee: number | null }
export type Workflow = {
  options: ReturnItem[]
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

export function RefundWorkflow({ orderNumber, compact = false, shipping = false }: { orderNumber: string; compact?: boolean; shipping?: boolean }) {
  const router = useRouter()
  const [submittedType, setSubmittedType] = useState<Workflow['availableType']>(null)
  const [row, setRow] = useState<Workflow | null>(null)
  const [error, setError] = useState('')
  const [quantities, setQuantities] = useState<Record<number, number>>({})
  const [returnReason, setReturnReason] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const path = '/api/payments/orders/' + encodeURIComponent(orderNumber) + '/refund/request'
  const page = '/checkout/refund/' + encodeURIComponent(orderNumber)
  useEffect(() => {
    const controller = new AbortController()
    apiRequest<{data: Workflow}>(path, { signal: controller.signal }).then(({data}) => {
      if (!controller.signal.aborted) setRow(data)
    }).catch((e) => { if (!controller.signal.aborted) setError(e.message) })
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
    } catch (e) {
      setError(e instanceof Error ? e.message : '처리에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }
  const button = compact ? 'inline-flex h-9 w-24 max-w-full items-center justify-center whitespace-nowrap rounded-md border border-neutral-300 px-2 text-xs font-semibold disabled:opacity-50' : 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'
  const cancellation = row?.availableType === 'CANCELLATION'
  const reasonTooShort = cancellation && reason.trim().length < 5
  // <선택한 수량으로 예상 환불액을 계산하고 조립 상품의 단순 변심 신청을 제한합니다.>
  const chosen = (row?.options ?? []).filter(item => quantities[item.orderItemId] > 0)
  const includesAssembly = chosen.some(item => item.assemblyFee !== null)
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
  return <div className={compact ? 'grid w-full min-w-0 justify-items-center gap-2 break-words text-sm' : 'mx-auto max-w-lg space-y-5 text-center text-sm'}>
    {error && <p role="alert">{error}</p>}
    {row?.status && <p role="status">{row.type === 'CANCELLATION' && row.status === 'COMPLETED'
      ? (row.availableType === 'CANCELLATION' ? '부분 취소 완료' : '취소 완료') : row.status === 'PENDING_APPROVAL' ? (row.type === 'RETURN' ? '반품 승인 대기 중' : '취소 승인 대기 중') : labels[row.status]}</p>}
    {!compact && !!row?.selected?.length && <ul>{row.selected.map(item =>
      <li key={item.orderItemId}>{item.name} · {item.quantity}개</li>)}</ul>}
    {row?.rejectionReason && <p>거절 사유 {row.rejectionReason}</p>}
    {row?.status === 'PENDING_APPROVAL' && <button className={button} disabled={busy}
      onClick={() => void send(path + '/' + row.id + '/withdraw')}>{row.type === 'RETURN' ? '반품 철회' : '취소 철회'}</button>}
    {compact && shipping && row && !row.availableType && !row.status &&
      <Link href={detail} className={button}>반품/환불 신청</Link>}
    {row?.availableType && (compact ? <Link href={page} className={button}>{title}</Link> :
      <form className="grid max-w-lg gap-3" onSubmit={(e) => {
        e.preventDefault()
        if (reasonTooShort) return
        const fields = new FormData(e.currentTarget)
        void send(path, { type: row.availableType, reason: reason.trim(), returnReason: fields.get('returnReason'),
          items: chosen.map(item => ({ orderItemId: item.orderItemId, quantity: quantities[item.orderItemId] })) })
      }}>
        {!cancellation && <p>수령 확인일부터 단순 변심은 7일, 상품 불량·오배송은 30일 이내에 신청할 수 있습니다.</p>}
          {/* <반품할 완제품과 수량을 선택하고 제외되는 조립 공임을 확인합니다.> */}
          <fieldset className="space-y-2 text-left">
            <legend className="font-semibold">{cancellation ? '취소할 상품과 수량' : '반품할 상품과 수량'}</legend>
            <label className="block text-xs"><input type="checkbox"
              checked={row.options.length > 0 && row.options.every(item => quantities[item.orderItemId] === item.quantity)}
              onChange={e => setQuantities(e.target.checked
                ? Object.fromEntries(row.options.map(item => [item.orderItemId, item.quantity])) : {})} /> 전체 선택</label>
            {row.options.map(item => (
              <div key={item.orderItemId} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 py-2">
                <label><input type="checkbox" checked={!!quantities[item.orderItemId]}
                  onChange={e => setQuantities({ ...quantities, [item.orderItemId]: e.target.checked ? 1 : 0 })} /> {item.name}
                  {!cancellation && item.assemblyFee !== null && <span className="block text-xs">완제품 반품 · 불량/오배송만 가능 · 대당 공임 {item.assemblyFee.toLocaleString()}원 제외</span>}
                </label>
                {!!quantities[item.orderItemId] && <input type="number" aria-label={item.name + ' 환불 수량'}
                  min={1} max={item.quantity} required value={quantities[item.orderItemId]}
                  className="w-16 rounded border p-1" onChange={e => setQuantities({ ...quantities,
                    [item.orderItemId]: Math.min(item.quantity, Math.max(1, Math.trunc(Number(e.target.value)))) })} />}
              </div>
            ))}
          </fieldset>
          <p>예상 환불 금액 {estimate.toLocaleString()}원</p>
          {!cancellation ? <label>반품 사유 <select name="returnReason" required value={returnReason} onChange={e => setReturnReason(e.target.value)} className={button}>
            <option value="" disabled>선택해 주세요</option>
            {Object.entries(reasons).map(([key, name]) => <option key={key} value={key} disabled={key === 'CHANGE_OF_MIND' && includesAssembly}>{name}</option>)}
          </select></label> : <p>단순 변심에 의한 취소 요청은 취소가 승인되기 전까지 요청을 철회할 수 있습니다. <br/>승인되면 선택한 상품과 수량에 해당하는 금액이 환불됩니다. <br/>카드 결제의 경우 주말과 공휴일을 제외하고 3~5영업일이 소요될 수 있습니다.</p>}

        <p/>
        <p/>
        <p/>
        <label>상세 사유<textarea name="reason" required maxLength={140}
          value={reason} onChange={(event) => setReason(event.target.value)}
          minLength={cancellation ? 5 : undefined}
          placeholder={cancellation ? '취소 사유를 5자 이상 입력해 주세요. \n상세 사유는 판매자가 확인할 수 있습니다.' : undefined} className="block w-full resize-none w-80 h-40 rounded-md border p-2" /></label>
        <p/>
        <button className={`${button} transition-colors enabled:hover:bg-black enabled:hover:text-white ${cancellation ? 'w-1/2 justify-self-center' : ''}`}
          disabled={busy || reasonTooShort || !estimate || (!cancellation && includesAssembly && returnReason === 'CHANGE_OF_MIND')}>{title}</button>
      </form>)}
    {!compact && row && !row.status && !row.availableType && <p>현재 신청할 수 없습니다. 반품은 수령 확인 후 신청해 주세요.</p>}
    {(!compact || row?.status === 'COMPLETED') && <Link href={page + '?view=history'} className="underline">환불 내역</Link>}
  </div>
}

export function RefundSpinner() {
  return <div role="status" className="flex justify-center py-2">
    <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-800" />
    <span className="sr-only">처리 중입니다</span>
  </div>
}
