"use client";

import { useCallback, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ProductType } from "../interface/Product";
import { ProductCartContext } from "./CartContext";
import {
  addCartItemApi,
  changeCartItem,
  clearCartApi,
  getCartApi,
  removeCartItemApi,
} from "../api";
import {
  collectRawStockMap,
  computeAvailableForCartItem,
  getRemainingStockForProduct,
  recomputeCartStocks,
} from "../cart-stock";

// cartItemId 우선, 없으면 productId로 대상 식별
const isTargetItem = (p: ProductType, id: number) =>
  p.cartItemId ? p.cartItemId === id : p.productId === id;

const CART_STALE_MS = 15_000;
const QUANTITY_COALESCE_MS = 150;

export function ProductCartProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<ProductType[]>([]);
  // 초기 인증 확인 및 로그인 시 장바구니 조회가 끝나기 전까지 로딩 상태를 유지합니다.
  const [cartLoading, setCartLoading] = useState(true);
  const [cartError, setCartError] = useState<string | null>(null);
  const lastFetchedAtRef = useRef(0);
  const productsRef = useRef<ProductType[]>([]);
  const rawStockMapRef = useRef(new Map<number, number>());
  const desiredQtyByIdRef = useRef(new Map<number, number>());
  const inFlightIdsRef = useRef<Set<number>>(new Set());
  const mutationSeqRef = useRef(0);

  const commitProducts = useCallback((nextList: ProductType[]) => {
    const collected = collectRawStockMap(nextList);
    collected.forEach((stock, pid) => rawStockMapRef.current.set(pid, stock));
    const normalized = recomputeCartStocks(nextList, rawStockMapRef.current);
    productsRef.current = normalized;
    setProducts(normalized);
    return normalized;
  }, []);

  const setProductsSynced = useCallback<Dispatch<SetStateAction<ProductType[]>>>(
    (updater) => {
      mutationSeqRef.current += 1;
      desiredQtyByIdRef.current.clear();
      const base = productsRef.current;
      const next = typeof updater === "function" ? updater(base) : updater;
      if (next.length === 0) {
        rawStockMapRef.current = new Map();
      }
      setCartError(null);
      commitProducts(next);
    },
    [commitProducts],
  );

  // 장바구니 목록 조회 (중간에 더 최신 로컬 변경이 일어나면 구형 응답 폐기)
  const refreshCart = useCallback(async (silent = false) => {
    const startSeq = mutationSeqRef.current;
    if (!silent) {
      setCartLoading(true);
    }
    try {
      const list = await getCartApi();
      if (mutationSeqRef.current !== startSeq) {
        return;
      }
      rawStockMapRef.current = collectRawStockMap(list);
      const normalized = recomputeCartStocks(list, rawStockMapRef.current);
      productsRef.current = normalized;
      setProducts(normalized);
      setCartError(null);
      lastFetchedAtRef.current = Date.now();
    } catch {
      if (mutationSeqRef.current === startSeq) {
        setCartError("장바구니를 불러오지 못했어요.");
      }
    } finally {
      if (!silent) {
        setCartLoading(false);
      }
    }
  }, []);

  // 서랍 오픈 시 대기 중인 수량 동기화가 없고 15초가 넘었을 때만 재조회
  const refreshCartIfStale = useCallback(async () => {
    if (
      cartLoading ||
      inFlightIdsRef.current.size > 0 ||
      desiredQtyByIdRef.current.size > 0 ||
      Date.now() - lastFetchedAtRef.current < CART_STALE_MS
    ) {
      return;
    }
    await refreshCart();
  }, [cartLoading, refreshCart]);

  const flushQuantityQueue = useCallback(
    async (id: number) => {
      if (inFlightIdsRef.current.has(id)) return;
      inFlightIdsRef.current.add(id);
      let failed = false;
      try {
        // 짧은 연타(+ / -)를 한 번의 PATCH 요청으로 모아 레이스 및 RDS 지연을 줄입니다.
        await new Promise((resolve) => setTimeout(resolve, QUANTITY_COALESCE_MS));
        while (desiredQtyByIdRef.current.has(id)) {
          const qtyToSend = desiredQtyByIdRef.current.get(id)!;
          desiredQtyByIdRef.current.delete(id);
          const ok = await changeCartItem(id, qtyToSend);
          if (!ok) {
            desiredQtyByIdRef.current.delete(id);
            failed = true;
            break;
          }
        }
      } finally {
        inFlightIdsRef.current.delete(id);
      }

      if (failed || (inFlightIdsRef.current.size === 0 && desiredQtyByIdRef.current.size === 0)) {
        await refreshCart(true);
      }
    },
    [refreshCart],
  );

  // 장바구니 추가
  async function handleAddCart(newProduct: ProductType): Promise<boolean> {
    const currentList = productsRef.current;
    const knownTotalStock =
      typeof newProduct.totalStockQuantity === "number" ? newProduct.totalStockQuantity : undefined;
    if (newProduct.productId > 0 && typeof knownTotalStock === "number") {
      rawStockMapRef.current.set(newProduct.productId, knownTotalStock);
    }
    for (const part of newProduct.partDetails ?? []) {
      if (part.productId > 0 && typeof part.stockQuantity === "number") {
        rawStockMapRef.current.set(part.productId, part.stockQuantity);
      }
    }

    const isCustomKeycap = Boolean(newProduct.customDesignData?.trim());
    // [커스텀 키캡 분기 처리]
    if (isCustomKeycap) {
      const remaining = getRemainingStockForProduct(
        currentList,
        newProduct.productId,
        knownTotalStock ?? newProduct.stockQuantity,
        rawStockMapRef.current,
      );
      let finalQuantity = newProduct.quantity;
      if (finalQuantity > remaining) {
        if (remaining <= 0) {
          alert(`${newProduct.name}의 남은 재고는 0개입니다. (장바구니 내 동일 상품/빌드 포함)`);
          return false;
        }
        alert(`${newProduct.name}의 남은 재고수는 ${remaining}개입니다.`);
        finalQuantity = remaining;
      }
      mutationSeqRef.current += 1;
      const success = await addCartItemApi(
        {
          productId: newProduct.productId,
          customDesignData: newProduct.customDesignData,
        },
        finalQuantity,
      );

      if (success) {
        await refreshCart();
      }
      return success;
    }

    const isCustom = Boolean(
      newProduct.manualBuildId ||
        newProduct.autoBuildId ||
        newProduct.buildType === "MANUAL" ||
        newProduct.buildType === "AUTO",
    );
    const existing = currentList.find((p) =>
      isCustom
        ? (newProduct.manualBuildId && p.manualBuildId === newProduct.manualBuildId) ||
          (newProduct.autoBuildId && p.autoBuildId === newProduct.autoBuildId)
        : !p.customDesignData && p.productId === newProduct.productId,
    );

    let remainingToAdd = newProduct.quantity;
    let displayMax = newProduct.stockQuantity;

    if (isCustom) {
      if (existing) {
        const availableForRow = computeAvailableForCartItem(
          currentList,
          existing,
          rawStockMapRef.current,
        );
        remainingToAdd = Math.max(0, availableForRow - existing.quantity);
        displayMax = availableForRow;
      } else if (newProduct.partDetails && newProduct.partDetails.length > 0) {
        const partRemainings = newProduct.partDetails.map((part) =>
          getRemainingStockForProduct(
            currentList,
            part.productId,
            part.stockQuantity ?? newProduct.stockQuantity,
            rawStockMapRef.current,
          ),
        );
        remainingToAdd = Math.min(...partRemainings);
        displayMax = remainingToAdd;
      }
    } else if (newProduct.productId > 0) {
      const productTotalStock =
        knownTotalStock ??
        rawStockMapRef.current.get(newProduct.productId) ??
        (existing ? existing.totalStockQuantity ?? existing.stockQuantity : newProduct.stockQuantity);
      remainingToAdd = getRemainingStockForProduct(
        currentList,
        newProduct.productId,
        productTotalStock,
        rawStockMapRef.current,
      );
      displayMax = existing
        ? computeAvailableForCartItem(currentList, existing, rawStockMapRef.current)
        : remainingToAdd;
    }

    let quantityToAdd = newProduct.quantity;
    if (quantityToAdd > remainingToAdd) {
      if (remainingToAdd <= 0) {
        alert("이미 최대 주문 가능 수량만큼 장바구니에 담겨 있습니다.");
        return false;
      }
      alert(
        `${newProduct.name || "해당 상품"}의 최대 주문 가능 수량은 ${displayMax}개입니다.\n(추가 가능 수량 ${remainingToAdd}개만 장바구니에 담깁니다.)`,
      );
      quantityToAdd = remainingToAdd;
    }

    const targetPayload = isCustom
      ? { manualBuildId: newProduct.manualBuildId, autoBuildId: newProduct.autoBuildId }
      : { productId: newProduct.productId };
    mutationSeqRef.current += 1;
    const success = await addCartItemApi(targetPayload, quantityToAdd);

    if (success) {
      await refreshCart();
    }
    return success;
  }

  // 수량 변경 (+ / -): 공유 재고를 즉시 재계산하고 직렬 큐로 서버에 반영합니다.
  async function handleUpdateCount(id: number, newQuantity: number) {
    const currentList = productsRef.current;
    const targetProduct = currentList.find((p) => isTargetItem(p, id));
    if (!targetProduct) return;

    const maxAllowed = computeAvailableForCartItem(
      currentList,
      targetProduct,
      rawStockMapRef.current,
    );

    const maxStock = Math.max(0, Math.min(maxAllowed, 999));
    if (newQuantity > targetProduct.quantity && maxStock <= 0) {
      alert("남은 재고가 없어 수량을 더 늘릴 수 없습니다.");
      return;
    }

    const isDecreasingOverStock = newQuantity < targetProduct.quantity && targetProduct.quantity > maxStock;

    let finalQuantity = Math.max(1, Math.min(newQuantity, maxStock));

    if (!isDecreasingOverStock && newQuantity > maxStock) {
      if (maxAllowed < 999 && maxAllowed < newQuantity) {
        alert(`재고 수를 초과할 수 없습니다. (최대 ${maxAllowed}개)`);
      } else {
        alert(`최대 ${maxStock}개까지 담을 수 있습니다.`);
      }
      finalQuantity = maxStock;
    }

    if (finalQuantity === targetProduct.quantity) {
      return;
    }

    mutationSeqRef.current += 1;
    const nextList = currentList.map((p) =>
      isTargetItem(p, id) ? { ...p, quantity: finalQuantity } : p,
    );
    commitProducts(nextList);

    desiredQtyByIdRef.current.set(id, finalQuantity);
    void flushQuantityQueue(id);
  }

  // 단건 삭제
  async function handleRemoveProduct(id: number) {
    mutationSeqRef.current += 1;
    desiredQtyByIdRef.current.delete(id);
    commitProducts(productsRef.current.filter((p) => !isTargetItem(p, id)));
    await removeCartItemApi(id);
    if (inFlightIdsRef.current.size === 0 && desiredQtyByIdRef.current.size === 0) {
      await refreshCart(true);
    }
  }

  // 전체 비우기
  async function handleClearCart() {
    mutationSeqRef.current += 1;
    desiredQtyByIdRef.current.clear();
    rawStockMapRef.current = new Map();
    commitProducts([]);
    const success = await clearCartApi();
    if (!success) await refreshCart();
  }

  return (
    <ProductCartContext.Provider
      value={{
        products,
        cartLoading,
        cartError,
        setCartLoading,
        handleUpdateCount,
        handleRemoveProduct,
        handleAddCart,
        handleClearCart,
        refreshCart,
        refreshCartIfStale,
        setProducts: setProductsSynced,
      }}
    >
      {children}
    </ProductCartContext.Provider>
  );
}