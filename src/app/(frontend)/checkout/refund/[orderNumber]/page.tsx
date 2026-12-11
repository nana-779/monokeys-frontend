import { RefundWorkflow } from '@/features/payments/refund-workflow'
import { OrderRefundPanel } from '@/features/payments/order-refund-panel'

// 마이페이지에서 주문번호별 결제 취소와 환불 내역을 확인하는 화면입니다.
export default async function OrderRefundPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderNumber: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const [{ orderNumber }, { view }] = await Promise.all([params, searchParams])
  // 같은 주문번호에서 신청서를 열거나 환불 내역만 조회할 수 있도록 화면을 구분합니다.
  const historyOnly = view === 'history'

  return (
    <section className={historyOnly ? "mx-auto w-[92%] max-w-5xl py-10 sm:py-14" : "mx-auto w-[92%] max-w-[1196px] py-10 sm:py-14"}>
      <header className={historyOnly ? undefined : 'mb-8 sm:mb-12'}>
      <p className="mb-2 text-xs text-neutral-500">주문 내역 / 취소 및 환불</p>
      <h1 className="text-3xl font-bold tracking-tight">{historyOnly ? '환불 내역' : '주문 취소 및 환불'}</h1>
      </header>
      {historyOnly ? <OrderRefundPanel orderNumber={orderNumber} historyOnly /> : <RefundWorkflow key={orderNumber} orderNumber={orderNumber} />}
    </section>
  )
}
