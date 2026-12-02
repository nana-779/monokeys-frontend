export interface CartBuildPart {
    productId: number;
    partType: string;
    name: string;
    unitPrice: number;
    stockQuantity?: number;
    thumbnailUrl?: string | null;
}

export interface ProductType {
    cartItemId? : number,        // cart_item 테이블 PK
    productId : number,         // Id
    name : string,              // 이름
    price : number,             // 기본 단가
    stockQuantity : number,             // 현재 행 기준 최대 가능 수량 (다른 장바구니 항목 사용량 제외)
    totalStockQuantity? : number,       // DB 상품 원재고 (또는 빌드 부품 중 최소 원재고)
    quantity : number,          // 담은 수량
    thumbnailUrl : string | undefined,      // 이미지 주소
    partType : string,          // 카테고리 분류
    additionalPrice : number,   // 옵션 추가 금액
    customBuildId : number,     // 커스텀 빌드 외래키 (manual_build_id 또는 auto_build_id)
    manualBuildId? : number,    // manual_build 테이블 외래키
    autoBuildId? : number,      // auto_build 테이블 외래키
    buildType? : string,        // "MANUAL" | "AUTO"
    buildName : string,         // 완제품 이름
    includeAssembly : boolean   // 조립 대행 공임비 포함 여부
    partProductIds? : number[]      // 부품 구성 (상품 id 리스트)
    partDetails? : CartBuildPart[]  // 부품 상세 (부품종류·이름·단가)
    customDesignData? : string   // 커스텀 키캡 정보
}

export interface ProductList {
    product : ProductType;
}