"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchJson, getWebSocketUrl, isApiMode } from "@/lib/api";
import { mapProductFromApi, mapServiceFromApi } from "@/lib/api-sync";
import { useData, type Product } from "@/lib/context/data-context";
import type { ServiceRecord } from "@/lib/master-data";
import { useTenant } from "@/lib/use-tenant";

interface PublicListResponse {
  data?: Record<string, unknown>[];
}

const PRODUCT_EVENT_PREFIXES = [
  "products.",
  "purchase-orders.",
  "receipts.",
  "sellouts.",
  "movements.",
];

export function usePublicCatalog(): {
  products: Product[];
  services: ServiceRecord[];
} {
  const { products: contextProducts, services: contextServices } = useData();
  const tenant = useTenant();
  const apiMode = isApiMode();

  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);

  const slugQuery =
    tenant.id && tenant.id !== "pusat"
      ? `?slug=${encodeURIComponent(tenant.id)}`
      : "";

  const loadProducts = useCallback(async () => {
    try {
      const res = await fetchJson<PublicListResponse>(
        `/api/v1/public/products${slugQuery}`,
        { method: "GET" },
        "",
        false,
      );
      const rows = Array.isArray(res?.data) ? res.data : [];
      setProducts(rows.map((row) => mapProductFromApi(row)));
    } catch {
      // Abaikan error sementara agar UI tetap stabil.
    }
  }, [slugQuery]);

  const loadServices = useCallback(async () => {
    try {
      const res = await fetchJson<PublicListResponse>(
        `/api/v1/public/services${slugQuery}`,
        { method: "GET" },
        "",
        false,
      );
      const rows = Array.isArray(res?.data) ? res.data : [];
      setServices(rows.map((row) => mapServiceFromApi(row)));
    } catch {
      // Abaikan error sementara agar UI tetap stabil.
    }
  }, [slugQuery]);

  useEffect(() => {
    if (!apiMode) return;
    const t = setTimeout(() => {
      void loadProducts();
      void loadServices();
    }, 0);
    return () => clearTimeout(t);
  }, [apiMode, loadProducts, loadServices]);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingProductsRef = useRef(false);
  const pendingServicesRef = useRef(false);

  useEffect(() => {
    if (!apiMode || typeof window === "undefined") return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const scheduleFlush = () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        if (pendingProductsRef.current) {
          pendingProductsRef.current = false;
          void loadProducts();
        }
        if (pendingServicesRef.current) {
          pendingServicesRef.current = false;
          void loadServices();
        }
      }, 250);
    };

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(getWebSocketUrl());
        ws.onmessage = (message) => {
          if (closed) return;
          let eventType = "";
          try {
            const parsed = JSON.parse(String(message.data)) as { type?: string };
            eventType = typeof parsed.type === "string" ? parsed.type : "";
          } catch {
            eventType = "";
          }

          if (!eventType) return;
          if (PRODUCT_EVENT_PREFIXES.some((prefix) => eventType.startsWith(prefix))) {
            pendingProductsRef.current = true;
            scheduleFlush();
          }
          if (eventType.startsWith("services.")) {
            pendingServicesRef.current = true;
            scheduleFlush();
          }
        };
        ws.onclose = () => {
          if (closed) return;
          reconnectTimer = setTimeout(connect, 3000);
        };
      } catch {
        reconnectTimer = setTimeout(connect, 5000);
      }
    };

    connect();

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void loadProducts();
        void loadServices();
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      closed = true;
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [apiMode, loadProducts, loadServices]);

  if (!apiMode) {
    return { products: contextProducts, services: contextServices };
  }

  return { products, services };
}

export interface PublicStoreOption {
  id: string;
  storeName: string;
  code: string;
  city: string;
  tenantSlug: string;
}

export interface PublicPaymentOption {
  id: string;
  name: string;
}

export interface PublicCarOption {
  id: string;
  brand: string;
  model: string;
}

interface CheckoutOptionsResponse {
  stores?: Record<string, unknown>[];
  payments?: Record<string, unknown>[];
  libraryCars?: Record<string, unknown>[];
}

export function usePublicCheckoutOptions(): {
  stores: PublicStoreOption[];
  payments: PublicPaymentOption[];
  cars: PublicCarOption[];
} {
  const { stores: ctxStores, payments: ctxPayments, libraryCars: ctxCars } = useData();
  const tenant = useTenant();
  const apiMode = isApiMode();

  const [stores, setStores] = useState<PublicStoreOption[]>([]);
  const [payments, setPayments] = useState<PublicPaymentOption[]>([]);
  const [cars, setCars] = useState<PublicCarOption[]>([]);

  const slugQuery =
    tenant.id && tenant.id !== "pusat"
      ? `?slug=${encodeURIComponent(tenant.id)}`
      : "";

  const loadOptions = useCallback(async () => {
    try {
      const res = await fetchJson<CheckoutOptionsResponse>(
        `/api/v1/public/checkout-options${slugQuery}`,
        { method: "GET" },
        "",
        false,
      );
      setStores(
        (Array.isArray(res?.stores) ? res.stores : []).map((s) => ({
          id: String(s.id ?? ""),
          storeName: String(s.store_name ?? ""),
          code: String(s.code ?? ""),
          city: String(s.city ?? ""),
          tenantSlug: String(s.tenant_slug ?? ""),
        })),
      );
      setPayments(
        (Array.isArray(res?.payments) ? res.payments : []).map((p) => ({
          id: String(p.id ?? ""),
          name: String(p.name ?? ""),
        })),
      );
      setCars(
        (Array.isArray(res?.libraryCars) ? res.libraryCars : []).map((c) => ({
          id: String(c.id ?? ""),
          brand: String(c.brand ?? ""),
          model: String(c.model ?? ""),
        })),
      );
    } catch {
      // Abaikan error sementara agar form tetap stabil.
    }
  }, [slugQuery]);

  useEffect(() => {
    if (!apiMode) return;
    const t = setTimeout(() => { void loadOptions(); }, 0);
    return () => clearTimeout(t);
  }, [apiMode, loadOptions]);

  useEffect(() => {
    if (!apiMode || typeof window === "undefined") return;
    let ws: WebSocket | null = null;
    let closed = false;
    try {
      ws = new WebSocket(getWebSocketUrl());
      ws.onmessage = (message) => {
        if (closed) return;
        try {
          const parsed = JSON.parse(String(message.data)) as { type?: string };
          const eventType = typeof parsed.type === "string" ? parsed.type : "";
          if (
            eventType.startsWith("stores.") ||
            eventType.startsWith("payments.") ||
            eventType.startsWith("library-cars.")
          ) {
            void loadOptions();
          }
        } catch {
          // Abaikan payload non-JSON.
        }
      };
    } catch {
      // Abaikan error WebSocket.
    }
    return () => {
      closed = true;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [apiMode, loadOptions]);

  if (!apiMode) {
    return {
      stores: ctxStores.map((s) => ({
        id: s.id,
        storeName: s.storeName,
        code: s.code ?? "",
        city: s.kota ?? "",
        tenantSlug: s.tenantId ?? "",
      })),
      payments: ctxPayments
        .filter((p) => p.status === "Aktif")
        .map((p) => ({ id: p.id, name: p.name })),
      cars: ctxCars.map((c) => ({ id: c.id, brand: c.merk, model: c.type })),
    };
  }

  return { stores, payments, cars };
}
