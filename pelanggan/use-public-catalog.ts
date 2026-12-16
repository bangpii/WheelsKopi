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
    void loadProducts();
    void loadServices();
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
