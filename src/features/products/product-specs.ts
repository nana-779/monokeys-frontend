import { formatPrice, isProductSoldOut, type StoreMedia, type StoreProduct } from '@/lib/store-shared'

export interface ProductSpecRow {
  label: string
  value: string
}

export interface CompatibilityRule {
  title: string
  status: string
  detail: string
}

export interface CompatibilityGuide {
  eyebrow: string
  title: string
  summary: string
  rules: CompatibilityRule[]
  caution: string
}

const SWITCH_TYPE_LABELS: Record<string, string> = {
  linear: '리니어 (Linear)',
  tactile: '택타일 (Tactile)',
  silent: '저소음 (Silent)',
  click: '클릭 (Clicky)',
  clicky: '클릭 (Clicky)',
}

/** 일반 키캡 세트(커스텀 키캡 제외) 중 DB 역할이 MOUNTED_PREVIEW인 상세 이미지를 판별합니다. */
export function isMountedKeycapPreview(
  product: StoreProduct,
  image?: Pick<StoreMedia, 'imageRole'> | null,
): boolean {
  return (
    product.category === 'keycaps' &&
    product.categoryId !== 'keycap-custom' &&
    image?.imageRole === 'MOUNTED_PREVIEW'
  )
}

export const MOUNTED_KEYCAP_PREVIEW_BADGE = '실제 키보드 장착 예시'
export const MOUNTED_KEYCAP_PREVIEW_NOTE = '키캡 단품 구성 · 하우징/스위치 미포함'
export const MOUNTED_KEYCAP_PREVIEW_CAPTION =
  '실제 키보드에 장착했을 때의 예시 컷입니다. 본 상품은 키캡 단품 구성이며 하우징·스위치는 포함되지 않습니다.'

export function isBareboneProduct(product: StoreProduct): boolean {
  return product.category === 'pcb' && Boolean(product.categoryId?.startsWith('kb-'))
}

export function isSolderPcbProduct(product: StoreProduct): boolean {
  return (
    product.categoryId === 'pcb-solder' ||
    Boolean(product.subCategoryName?.includes('솔더링'))
  )
}

export function getCategoryDisplayName(product: StoreProduct): string {
  if (product.category === 'housing') return '하우징'
  if (product.category === 'switches') return '스위치'
  if (product.category === 'keycaps') return '키캡'
  if (isBareboneProduct(product)) return '베어본 키트'
  return '기판 (PCB)'
}

export function formatSwitchType(switchType?: string): string | null {
  if (!switchType?.trim()) return null
  const normalized = switchType.trim().toLowerCase()
  return SWITCH_TYPE_LABELS[normalized] ?? switchType.trim()
}

export function formatLayoutLabel(product: StoreProduct): string | null {
  if (product.category === 'keycaps') {
    return '풀배열 공용 (104키 이하 ANSI 호환)'
  }
  const raw = product.layout?.trim()
  if (!raw) return null
  if (/^\d+$/.test(raw)) return `${raw}% 배열`
  if (raw.toUpperCase() === 'TKL') return '텐키리스 (TKL)'
  return raw
}

export function formatConnectivity(product: StoreProduct): string | null {
  const sub = product.subCategoryName || ''
  if (
    product.isWireless === true ||
    product.categoryId === 'pcb-wireless' ||
    sub.includes('무선')
  ) {
    return '유·무선 겸용 (USB-C / 블루투스 / 2.4GHz)'
  }
  if (product.isWireless === false || product.category === 'pcb') {
    return '유선 USB Type-C'
  }
  return null
}

function buildCoreSpecRows(product: StoreProduct): ProductSpecRow[] {
  const rows: ProductSpecRow[] = []
  const layoutLabel = formatLayoutLabel(product)
  const connectivity = formatConnectivity(product)
  const switchTypeLabel = formatSwitchType(product.switchType)

  if (layoutLabel) {
    rows.push({ label: '배열 규격', value: layoutLabel })
  }

  if (product.material?.trim()) {
    rows.push({ label: '주요 소재', value: product.material.trim() })
  }

  if (connectivity) {
    rows.push({ label: '연결 방식', value: connectivity })
  }

  if (product.category === 'pcb') {
    rows.push({
      label: '스위치 체결 방식',
      value: isSolderPcbProduct(product)
        ? '솔더링 (납땜 장착)'
        : '핫스왑 (무납땜 교체형)',
    })
  }

  if (switchTypeLabel) {
    rows.push({ label: '스위치 타입', value: switchTypeLabel })
  }

  if (product.pin) {
    rows.push({ label: '스위치 핀 규격', value: `${product.pin}핀` })
  }

  if (product.supportPins && product.supportPins.length > 0) {
    rows.push({
      label: '지원 스위치 핀',
      value: `${product.supportPins.join(' / ')}핀 지원`,
    })
  }

  return rows
}

/** 상품 상세 상단 요약 영역에 표시할 사양 행 목록 */
export function getProductSummarySpecs(product: StoreProduct): ProductSpecRow[] {
  const isSoldOut = isProductSoldOut(product)
  const rows: ProductSpecRow[] = [
    {
      label: '재고 상태',
      value: isSoldOut ? '품절' : `${product.stockQuantity}개 구매 가능`,
    },
    {
      label: '배송비',
      value: product.shippingFee > 0 ? formatPrice(product.shippingFee) : '무료 배송',
    },
    ...buildCoreSpecRows(product),
  ]

  if (product.kcCertificationNumber?.trim()) {
    rows.push({
      label: 'KC 인증번호',
      value: product.kcCertificationNumber.trim(),
    })
  }

  return rows
}

/** 하단 03. 스펙 & 호환성 섹션의 상세 사양표 행 목록 */
export function getProductDetailSpecs(product: StoreProduct): ProductSpecRow[] {
  const categoryName = getCategoryDisplayName(product)
  const classification = product.subCategoryName
    ? `${categoryName} (${product.subCategoryName})`
    : categoryName

  const rows: ProductSpecRow[] = [
    { label: '브랜드', value: product.brand },
    { label: '제품 분류', value: classification },
    ...buildCoreSpecRows(product),
    {
      label: '배송비',
      value: product.shippingFee > 0 ? formatPrice(product.shippingFee) : '전 지역 무료 배송',
    },
  ]

  if (product.kcCertificationNumber?.trim()) {
    rows.push({
      label: 'KC 인증번호',
      value: product.kcCertificationNumber.trim(),
    })
  }

  return rows
}

/** 카테고리 및 실측 스펙 기반 호환성 체크리스트 */
export function getProductCompatibilityGuide(product: StoreProduct): CompatibilityGuide {
  const layoutText = formatLayoutLabel(product) || '동일 배열'
  const pinsText = product.supportPins?.length
    ? product.supportPins.join('/')
    : '3/5'
  const connectivityText = formatConnectivity(product) || '유선 USB Type-C'

  if (product.category === 'housing') {
    return {
      eyebrow: 'HOUSING COMPATIBILITY',
      title: '호환성 체크리스트',
      summary: `${layoutText} 규격을 기준으로 PCB와 보강판을 선택하면 안정적으로 조립할 수 있습니다.`,
      rules: [
        {
          title: '호환 PCB 배열',
          status: `${layoutText} 전용`,
          detail: `${layoutText} 표준 규격의 PCB 기판과 나사 홀·USB-C 포트 위치에 맞춰 설계되었습니다.`,
        },
        {
          title: '스위치 · 키캡 조합',
          status: 'PCB 기준 확인',
          detail:
            '장착할 PCB가 지원하는 3/5핀 규격의 기계식 스위치 및 표준 십자(+) 스템 키캡과 함께 사용합니다.',
        },
        {
          title: '유·무선 PCB 사용 시',
          status: '수납 공간 확인',
          detail:
            '무선 기판을 함께 구성할 경우 하우징 하판 내부 배터리 수납 공간 확보 여부를 확인해 주세요.',
        },
      ],
      caution:
        '하우징 제조사별 도터보드/USB 포트 위치가 다를 수 있으므로 동일 규격 배열 파츠와 조합하세요.',
    }
  }

  if (product.category === 'pcb' && isBareboneProduct(product)) {
    return {
      eyebrow: 'BAREBONE COMPATIBILITY',
      title: '호환성 체크리스트',
      summary:
        '하우징·보강판·스테빌라이저가 기본 결합된 베어본 키트로, 스위치와 키캡만 장착하면 완성됩니다.',
      rules: [
        {
          title: '지원 스위치 핀',
          status: `${pinsText}핀 호환`,
          detail: `표준 체리 MX 방식의 ${pinsText}핀 기계식 스위치를 납땜 없이 바로 장착할 수 있습니다.`,
        },
        {
          title: '지원 키캡 규격',
          status: '십자(+) 스템 공용',
          detail: `대부분의 체리·OEM·SA 프로파일 키캡이 호환되며, ${layoutText}에 맞는 모디파이어 키 구성을 확인하세요.`,
        },
        {
          title: '연결 인터페이스',
          status: connectivityText,
          detail:
            product.isWireless
              ? '동봉 리시버 또는 블루투스를 통한 무선 연결과 USB-C 유선 연결을 모두 지원합니다.'
              : '분리형 USB Type-C 케이블을 연결해 바로 사용할 수 있습니다.',
        },
      ],
      caution:
        '배열에 따라 우측 쉬프트(1.75u 등)·스페이스바(6.25u) 길이가 다르므로 키캡 호환 키 구성을 확인해 주세요.',
    }
  }

  if (product.category === 'pcb') {
    const isSolder = isSolderPcbProduct(product)
    const isWireless = Boolean(
      product.isWireless ||
        product.categoryId === 'pcb-wireless' ||
        product.subCategoryName?.includes('무선'),
    )
    return {
      eyebrow: 'PCB COMPATIBILITY',
      title: '호환성 체크리스트',
      summary: `${layoutText} 하우징과 결합되는 핵심 기판으로, 핀 규격과 연결 방식을 함께 확인해야 합니다.`,
      rules: [
        {
          title: '호환 하우징 배열',
          status: `${layoutText} 규격`,
          detail: `동일한 ${layoutText} 표준 마운트 및 USB-C 포트 위치의 하우징과 체결됩니다.`,
        },
        {
          title: '스위치 장착 규격',
          status: isSolder ? `${pinsText}핀 · 솔더링` : `${pinsText}핀 · 핫스왑`,
          detail: isSolder
            ? '납땜(솔더링) 작업이 필요한 기판으로 다양한 스플릿/특수 배열 커스텀에 적합합니다.'
            : '정품 핫스왑 소켓이 장착되어 납땜 없이 스위치를 간편하게 교체할 수 있습니다.',
        },
        {
          title: '전원 및 연결 조건',
          status: connectivityText,
          detail: isWireless
            ? '무선 구동용 배터리를 장착할 수 있는 하우징 내부 공간이 확보되어야 합니다.'
            : '표준 USB Type-C 유선 연결을 지원하여 별도 배터리 없이 안정적으로 동작합니다.',
        },
      ],
      caution:
        '핫스왑/솔더링 방식과 관계없이 구매 전 사용 중인 하우징과의 나사 홀·포트 위치를 확인해 주세요.',
    }
  }

  if (product.category === 'switches') {
    const pin = product.pin || 5
    const switchTypeLabel =
      formatSwitchType(product.switchType) || product.subCategoryName || '기계식'
    return {
      eyebrow: 'SWITCH COMPATIBILITY',
      title: '호환성 체크리스트',
      summary:
        '표준 체리식(+) 스템을 채택한 기계식 스위치로, 기판의 핀 지원 여부를 확인하면 바로 장착할 수 있습니다.',
      rules: [
        {
          title: '기판(PCB) 핀 호환',
          status: `${pin}핀 (PCB 마운트)`,
          detail:
            pin === 3
              ? '3핀 및 5핀 지원 모든 핫스왑·솔더링 기판에 별도 가공 없이 장착할 수 있습니다.'
              : '5핀 지원 PCB에 그대로 결합되며, 3핀 전용 기판에는 하단 양쪽 플라스틱 핀 제거 후 장착 가능합니다.',
        },
        {
          title: '키캡 스템 규격',
          status: '십자(+) MX 스템',
          detail:
            'PBT·ABS·POM 등 표준 십자(+) 홈을 가진 대부분의 기계식 키캡과 완벽히 결합됩니다.',
        },
        {
          title: '타건 성향 및 용도',
          status: switchTypeLabel,
          detail:
            '핫스왑 기판에서는 공구로 기존 스위치를 뽑은 뒤 핀이 휘지 않도록 수직으로 맞춰 눌러 장착하세요.',
        },
      ],
      caution:
        '로우프로파일(LP) 스위치 전용 기판이나 자석축(래피드트리거) 전용 기판과는 호환되지 않습니다.',
    }
  }

  // keycaps
  const materialLabel = product.material || product.subCategoryName || '프리미엄'
  return {
    eyebrow: 'KEYCAP COMPATIBILITY',
    title: '호환성 체크리스트',
    summary:
      '표준 기계식 스위치 스템과 다양한 키보드 배열을 고려한 키캡 세트입니다.',
    rules: [
      {
        title: '호환 스위치 스템',
        status: '표준 십자(+) MX 스템',
        detail:
          '체리, 게이트론, 카일, HMX 등 십자(+) 모양 스템을 사용하는 대부분의 기계식 스위치에 장착됩니다.',
      },
      {
        title: '지원 키보드 배열',
        status: '104키 ~ 65% 공용',
        detail:
          '104키 풀배열, 87키 텐키리스(TKL), 75%, 65% 배열까지 대응하는 모디파이어 키가 포함되어 있습니다.',
      },
      {
        title: '소재 · 프로파일 체크',
        status: `${materialLabel} 소재`,
        detail:
          '기존 키캡과 섞어 사용할 경우 키캡 높이(프로파일) 차이로 단차가 생길 수 있으므로 세트 전체 교체를 권장합니다.',
      },
    ],
    caution:
      '비표준 스페이스바(7u 등), 변형 스태빌라이저, 로우프로파일 전용 키보드에는 일부 키가 맞지 않을 수 있습니다.',
  }
}
