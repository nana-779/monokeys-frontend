import Link from 'next/link'

const guides = [
  ['배송 안내', '주문 내역에서 배송 상태를 확인할 수 있습니다. 운송장이 등록되면 주문 상세에 택배사와 운송장 번호가 표시됩니다.'],
  ['취소·반품 및 환불', '운송장 등록 전에는 주문 내역에서 취소를 요청할 수 있습니다. 수령 확인 후에는 단순 변심은 7일, 불량·오배송은 30일 이내에 반품을 신청하세요. 관리자가 승인하면 환불이 진행됩니다.'],
  ['커스텀 제작 안내', '조립대행을 신청한 키보드는 수령 후 불량·오배송에 한해 완제품 단위로 반품할 수 있습니다. 구성 부품만 따로 반품할 수 없습니다.'],
]

const policies = [
  ['서비스 이용약관 요약', '회원은 정확한 가입 정보를 제공하고 계정을 안전하게 관리합니다. 이 사이트는 주문과 결제 흐름을 체험하는 교육용 프로젝트이며 실제 상품은 배송되지 않습니다.'],
  ['개인정보 처리 방침', 'MONO / KEYS는 회원 관리 및 이메일 인증을 위해 이메일 주소를 수집하며, 테스트 주문 내역을 관리하기 위해 주문 시 입력한 이름, 연락처 및 배송지를 수집·보관합니다. 비밀번호는 일방향 해시로 변환하여 저장합니다. 회원가입 시 인증 메일을 수신할 수 있는 이메일 주소를 입력해 주세요. 본 서비스에서는 실제 결제 및 배송이 이루어지지 않으므로, 테스트 주문 시 이름, 연락처 및 배송지는 예시 정보를 입력해 주시기 바랍니다.'],
]

function FooterSection({ title, items }: { title: string; items: string[][] }) {
  return (
    <section>
      <h2 className="mb-4 text-xs font-semibold tracking-[0.14em] text-zinc-400">{title}</h2>
      {items.map(([label, text]) => (
        <details key={label} className="group text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2 hover:text-zinc-300 [&::-webkit-details-marker]:hidden">
            {label}
            <span aria-hidden="true" className="text-zinc-400 transition-transform group-open:rotate-45">+</span>
          </summary>
          <p className="pb-3 pt-1 text-xs leading-6 text-zinc-300">{text}</p>
        </details>
      ))}
    </section>
  )
}

export function StoreFooter() {
  return (
    <footer className="bg-zinc-950 text-white">
      <div className="mx-auto w-[min(80%,1440px)] break-keep py-14 max-lg:w-[92%]">
        <div className="grid gap-9 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr] lg:gap-16">
          <div className="sm:col-span-2 lg:col-span-1">
            <Link href="/" className="text-2xl font-semibold tracking-[-0.04em]">MONO / KEYS</Link>
            <p className="mt-3 text-sm text-white">집중의 시간을 위한 커스텀 키보드 스튜디오</p>
            <p className="mt-3 text-sm text-white">고객 문의처 support@monokeys.xyz</p>
            <p className="mt-6 text-xs leading-5 text-zinc-200">교육용 프로젝트 사이트입니다. <br/>결제는 테스트로 진행되며 실제 결제 및 상품은 배송되지 않습니다.</p>
          </div>
          <div>
            <FooterSection title="CUSTOMER SERVICE" items={guides} />
          </div>
          <FooterSection title="INFORMATION" items={policies} />
        </div>
        <div className="mt-10 border-t border-zinc-800 pt-6 text-xs leading-6 text-zinc-400">
          <h2 className="mb-2 font-semibold text-zinc-300">사업자 정보</h2>
          <div className="flex flex-wrap gap-x-5">
            <span>상호 MONO / KEYS</span><span>대표자 김그린</span>
            <span>사업자등록번호 000-00-00000</span><span>통신판매업 신고번호 제2026-대구중구-0000호</span>
          </div>
          <div className="flex flex-wrap gap-x-5">
            <span>주소 대구광역시 중구 ○○로 00</span><span>전화 000-0000-0000</span>
            <span>이메일 support@monokeys.xyz</span>
          </div>
          <div className="mt-5 flex flex-wrap justify-between gap-x-6">
            <span>호스팅 Amazon Web Services · 결제 토스페이먼츠</span>
            <span>© 2026 MONO / KEYS All rights reserved.</span>
          </div>
        </div>
      </div>
    </footer>
  )
}
