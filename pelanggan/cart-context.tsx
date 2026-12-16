"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { useTenant } from "@/lib/use-tenant";
import { getStorefrontProductById } from "./data";
import type { StorefrontProduct } from "./data";

export interface CheckoutFormData {
  customerName: string;
  customerPhone: string;
  storeId: string;
  paymentId: string;
  paymentMethod: string;
  vehicleId: string;
  carText: string;
  licensePlate: string;
  selloutDate: string;
  description: string;
}

export interface CheckoutResult {
  ok: boolean;
  error?: string;
}

interface CartLine {
  productId: string;
  qty: number;
}

export interface CartItem {
  product: StorefrontProduct;
  qty: number;
  lineTotal: number;
}

interface PelangganCartContextValue {
  items: CartItem[];
  count: number;
  subtotal: number;
  isOpen: boolean;
  orderId: string | null;
  openCart: () => void;
  closeCart: () => void;
  checkout: (formData: CheckoutFormData) => Promise<CheckoutResult>;
  addItem: (productId: string, qty?: number) => void;
  setQty: (productId: string, qty: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  qtyOf: (productId: string) => number;
}

const PelangganCartContext = createContext<PelangganCartContextValue | null>(null);

export function PelangganCartProvider({ children }: { children: ReactNode }) {
  const tenant = useTenant();
  const [lines, setLines] = useState<CartLine[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  const openCart = useCallback(() => setIsOpen(true), []);

  const closeCart = useCallback(() => {
    setIsOpen(false);
    setOrderId(null);
  }, []);

  const checkout = useCallback(
    async (formData: CheckoutFormData): Promise<CheckoutResult> => {
      if (lines.length === 0) {
        return { ok: false, error: "Keranjang masih kosong." };
      }

      if (!isApiMode()) {
        setOrderId(`WK-${Date.now().toString().slice(-6)}`);
        setLines([]);
        return { ok: true };
      }

      const slugQuery =
        tenant.id && tenant.id !== "pusat"
          ? `?slug=${encodeURIComponent(tenant.id)}`
          : "";

      const payloadItems = lines.flatMap((line) => {
        const product = getStorefrontProductById(line.productId);
        if (!product) return [];
        return [
          {
            product_id: product.id,
            name: product.name,
            qty: line.qty,
            price: product.price,
          },
        ];
      });

      if (payloadItems.length === 0) {
        return { ok: false, error: "Produk di keranjang tidak ditemukan." };
      }

      try {
        const res = await fetchJson<{ id?: string; number?: string }>(
          `/api/v1/public/sellouts${slugQuery}`,
          {
            method: "POST",
            body: JSON.stringify({
              customer_name: formData.customerName.trim(),
              phone: formData.customerPhone.trim(),
              store_id: formData.storeId,
              payment_id: formData.paymentId,
              payment_method: formData.paymentMethod,
              vehicle_id: formData.vehicleId,
              car_text: formData.carText.trim(),
              license_plate: formData.licensePlate.trim(),
              sellout_date: formData.selloutDate,
              description: formData.description.trim(),
              items: payloadItems,
            }),
          },
          "",
          false,
        );

        setOrderId(res?.number || `SL-${Date.now().toString().slice(-6)}`);
        setLines([]);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Gagal membuat pesanan.",
        };
      }
    },
    [lines, tenant.id],
  );

  const addItem = useCallback((productId: string, qty = 1) => {
    const product = getStorefrontProductById(productId);

    if (!product || product.stock <= 0) {
      return;
    }

    setLines((current) => {
      const existing = current.find((line) => line.productId === productId);

      if (!existing) {
        return [...current, { productId, qty: Math.min(qty, product.stock) }];
      }

      return current.map((line) =>
        line.productId === productId
          ? { ...line, qty: Math.min(line.qty + qty, product.stock) }
          : line,
      );
    });

    setIsOpen(true);
  }, []);

  const setQty = useCallback((productId: string, qty: number) => {
    const product = getStorefrontProductById(productId);

    if (!product) {
      return;
    }

    setLines((current) => {
      if (qty <= 0) {
        return current.filter((line) => line.productId !== productId);
      }

      return current.map((line) =>
        line.productId === productId
          ? { ...line, qty: Math.min(qty, product.stock) }
          : line,
      );
    });
  }, []);

  const removeItem = useCallback((productId: string) => {
    setLines((current) => current.filter((line) => line.productId !== productId));
  }, []);

  const clearCart = useCallback(() => setLines([]), []);

  const qtyOf = useCallback(
    (productId: string) => lines.find((line) => line.productId === productId)?.qty ?? 0,
    [lines],
  );

  const items = useMemo<CartItem[]>(
    () =>
      lines.flatMap((line) => {
        const product = getStorefrontProductById(line.productId);

        if (!product) {
          return [];
        }

        return [{ product, qty: line.qty, lineTotal: product.price * line.qty }];
      }),
    [lines],
  );

  const count = useMemo(() => items.reduce((total, item) => total + item.qty, 0), [items]);
  const subtotal = useMemo(() => items.reduce((total, item) => total + item.lineTotal, 0), [items]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        setOrderId(null);
      }
    };

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  const value = useMemo<PelangganCartContextValue>(
    () => ({
      items,
      count,
      subtotal,
      isOpen,
      orderId,
      openCart,
      closeCart,
      checkout,
      addItem,
      setQty,
      removeItem,
      clearCart,
      qtyOf,
    }),
    [
      items,
      count,
      subtotal,
      isOpen,
      orderId,
      openCart,
      closeCart,
      checkout,
      addItem,
      setQty,
      removeItem,
      clearCart,
      qtyOf,
    ],
  );

  return <PelangganCartContext.Provider value={value}>{children}</PelangganCartContext.Provider>;
}

export function usePelangganCart(): PelangganCartContextValue {
  const context = useContext(PelangganCartContext);

  if (!context) {
    throw new Error("usePelangganCart harus dipakai di dalam PelangganCartProvider.");
  }

  return context;
}
