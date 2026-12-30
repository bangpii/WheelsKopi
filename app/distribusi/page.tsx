"use client";

import { useCallback, useEffect, useMemo, useRef, useState, Suspense } from "react";
import type { ChangeEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  Box, Disc3, Eye, FileSpreadsheet, FileText, Plus, ReceiptText, Search, Settings,
  Trash2, TriangleAlert, Upload, X, Pencil, ChevronDown, ChevronRight, Check, Layers,
  Download,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { RegisterProductModal } from "@/components/distribusi/register-product-modal";
import { ProductDetailModal } from "@/components/distribusi/product-detail-modal";
import { rupiah } from "@/lib/dashboard-data";
import { displayDate } from "@/lib/transaction-data";
import { useData, toProduct, type Product } from "@/lib/context/data-context";
import { findBanProduct } from "@/lib/ban-match";
import type { DistribusiCategory, DistribusiFormValues } from "@/lib/distribusi-data";
import { formToItem } from "@/lib/distribusi-data";
import { computeReceiptTagihan, findOrderForReceipt, resolveArrivalDate, syncPurchaseOrderCodes } from "@/lib/integration";
import { useCan } from "@/lib/permissions";
import { useCanSeeHargaAsli, useDivision } from "@/lib/use-division";
import { useStockAges } from "@/lib/use-stock-ages";
import { StockAgeBadge } from "@/components/stock/stock-age-badge";
import { isOldStock, oldestDate, summarizeByYear, yearOf, type StockLayer } from "@/lib/stock-age";
import { OtpDialog } from "@/components/otp-dialog";
import { useCategoryAccess } from "@/lib/role-limits";
import { fetchJson, setOtpGrant } from "@/lib/api";
import { useCurrentUser } from "@/lib/use-current-user";
import { useBranchOptions, useShowBranchFilter, useFormStores } from "@/lib/use-branch-options";
import { useTenant } from "@/lib/use-tenant";
import { useClientMounted } from "@/lib/use-client-mounted";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { isApiMode, uploadMedia } from "@/lib/api";
import { useDeleteApproval } from "@/components/delete-approval";
import {
  createBrand,
  createBrandType,
  createCategory,
  createRing,
  deleteBrand,
  deleteBrandType,
  deleteCategory,
  deleteRing,
  loadMasterData,
  resolveMasterTenantId,
  updateBrand,
  updateBrandType,
  updateCategory,
  updateRing,
} from "@/lib/master-data-api";

const statusOptions = ["Semua Status Stok", "Tersedia", "Menipis", "Wajib Pesan"];

function statusOf(stok: number) {
  if (stok < 2) return "Wajib Pesan";
  if (stok <= 5) return "Menipis";
  return "Tersedia";
}

function specOf(item: Product) {
  if (item.kategori === "Ban") {
    return [item.ukuranTapak && item.ukuranTinggi ? `${item.ukuranTapak}/${item.ukuranTinggi}` : item.ukuranTapak || item.ukuranTinggi, item.ring].filter(Boolean).join(" ");
  }
  if (item.subKategori === "Velg") {
    return [item.typeVelg, item.ring, item.wide, item.hole, item.et ? `ET ${item.et}` : "", item.colour, item.nobes].filter(Boolean).join(" • ");
  }
  return item.keterangan || item.ukuran || "-";
}

function money(value?: number) { return value ? rupiah.format(value) : "-"; }

interface DetailColumn { label: string; value: (item: Product) => string; align?: "left" | "right" | "center"; }

function getDetailColumns(priceLabel: string, arrivalDateOf: (item: Product) => string, layersOf: (item: Product) => StockLayer[], ownerOf: (item: Product) => string): DetailColumn[] {
  return [
    { label: "Kode", value: (item) => item.kodeBarang || "-" },
    { label: "Nama Barang", value: (item) => item.namaBarang },
    { label: "Pemilik Barang", value: ownerOf },
    { label: "Supplier", value: (item) => item.supplier || "-" },
    { label: "Spesifikasi", value: specOf },
    { label: "Stok", value: (item) => String(item.stok), align: "right" },
    { label: "Status", value: (item) => statusOf(item.stok), align: "center" },
    { label: "Tgl PO Terlama", value: (item) => { const date = oldestDate(layersOf(item)); return date ? displayDate(date) : "-"; } },
    { label: "Stok per Tahun PO", value: (item) => summarizeByYear(layersOf(item)) || "-" },
    { label: priceLabel, value: (item) => money(item.standarPrice || item.hargaModalAsli), align: "right" },
    { label: "Tagihan Toko", value: (item) => money(item.hargaModalToko), align: "right" },
    { label: "Nomor Bon", value: (item) => item.nomorBon || "-", align: "left" },
    { label: "Arrival Date", value: arrivalDateOf },
    { label: "Stock Owner", value: (item) => item.stockOwner || "-" },
    { label: "Notes", value: (item) => item.notes || "-" },
  ];
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Cabang pemilik barang. Barang Movement tetap milik cabang asalnya. */
function ownerLabel(item: Product, branchStoreName: string): string {
  return item.asalCabang || item.stockOwner || branchStoreName || "Semua Cabang";
}

const PAGE_SIZE = 8;
const INVENTORY_CATEGORIES: DistribusiCategory[] = ["Ban", "Others", "Sorted"];

interface ReceiptSummaryRow {
  id: string;
  mainCategory: DistribusiCategory;
  kategori: string;
  namaBarang: string;
  ring: string;
  hole: string;
  qty: number;
  tagihanToko: number;
  tagihanTotal: number;
  shippingFee: number;
  up: number;
  receiptNumber: string;
  poNumber: string;
}

function DistribusiContent() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "others" ? "Others" : searchParams.get("tab") === "sorted" ? "Sorted" : "Ban";
  const { products, setProducts, suppliers, purchaseOrders, receipts, users, setPurchaseOrders, setReceipts, hydrated } = useData();
  const { storeNames } = useFormStores();
  const can = useCan();
  const division = useDivision();
  const access = useCategoryAccess();
  const canAddIn = (kategori: string | undefined) => access.canAdd("distribusi", kategori);
  const canWriteIn = (kategori: string | undefined) => access.canWrite("distribusi", kategori);
  const showHargaAsli = useCanSeeHargaAsli();
  const { confirmDelete, dialog: deleteDialog } = useDeleteApproval();
  // Registrasi barang tugas Backoffice; divisi lain di cabang wajib OTP.
  const needsOtp = isApiMode() && division !== "admin" && division !== "backoffice";
  const [otpAction, setOtpAction] = useState<(() => void) | null>(null);
  const currentUser = useCurrentUser();
  const tenant = useTenant();
  const currentUserStore = users.find((user) => user.email.trim().toLowerCase() === currentUser.email.trim().toLowerCase())?.store ?? "";

  const [category, setCategory] = useState<DistribusiCategory>(initialTab);
  const [showReceiptSummary, setShowReceiptSummary] = useState(false);
  const [itemsPage, setItemsPage] = useState(1);
  const [receiptPage, setReceiptPage] = useState(1);
  const [inventoryCategories, setInventoryCategories] = useState<DistribusiCategory[]>(INVENTORY_CATEGORIES);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("All");
  const [status, setStatus] = useState("Semua Status Stok");
  const [subCategory, setSubCategory] = useState("Semua");
  // Filter umur stok: "All", "old" (semua stok lama), atau tahun tertentu.
  const [stockYear, setStockYear] = useState("All");
  const { remaining: stockLayers } = useStockAges();
  const layersOf = useCallback((item: Product) => stockLayers.get(item.id) ?? [], [stockLayers]);
  
  // State Kategori Dinamis (Others & Sorted)
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [otherCategories, setOtherCategories] = useState<string[]>([]);

  const [sortedCategories, setSortedCategories] = useState<string[]>([]);
  
  const [registerOpen, setRegisterOpen] = useState(false);
  const [editItem, setEditItem] = useState<Product | null>(null);
  const [detailItem, setDetailItem] = useState<Product | null>(null);
  
  const [notice, setNotice] = useState("");
  const mounted = useClientMounted();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [banData, setBanData] = useState<Record<string, string[]>>({});

  const [ringData, setRingData] = useState<string[]>([]);

  // State Panel Master Data
  const [isMasterDataOpen, setIsMasterDataOpen] = useState(false);

  // ID record backend untuk operasi ubah/hapus.
  const [masterTenantId, setMasterTenantId] = useState("");
  const [brandIds, setBrandIds] = useState<Record<string, string>>({});
  const [typeIds, setTypeIds] = useState<Record<string, string>>({});
  const [ringIds, setRingIds] = useState<Record<string, string>>({});
  const [otherCategoryIds, setOtherCategoryIds] = useState<Record<string, string>>({});
  const [sortedCategoryIds, setSortedCategoryIds] = useState<Record<string, string>>({});
  const [masterDataLoading, setMasterDataLoading] = useState(false);
  
  // State Merek
  const [newBrand, setNewBrand] = useState("");
  const [newBrandType, setNewBrandType] = useState("");
  const [expandedBrand, setExpandedBrand] = useState<string | null>(null);
  const [newTypeInput, setNewTypeInput] = useState("");
  const [editBrandName, setEditBrandName] = useState<string | null>(null);
  const [editBrandValue, setEditBrandValue] = useState("");
  const [editTypeData, setEditTypeData] = useState<{ brand: string; index: number; value: string } | null>(null);

  // State Ring
  const [newRing, setNewRing] = useState("");
  const [editRingIndex, setEditRingIndex] = useState<number | null>(null);
  const [editRingValue, setEditRingValue] = useState("");

  const [otherSplit, setOtherSplit] = useState<"Semua" | "Velg" | "Non Velg">("Semua");
  // State Master Kategori (Others & Sorted)
  const [newOtherCategory, setNewOtherCategory] = useState("");
  const [newSortedCategory, setNewSortedCategory] = useState("");
  const [editMasterCategoryData, setEditMasterCategoryData] = useState<{ type: "Others" | "Sorted"; index: number; value: string } | null>(null);

  // mounted berasal dari useClientMounted()

  const lastMasterKeyRef = useRef("");

  const loadMaster = useCallback(async (force = false) => {
    if (!isApiMode()) return;
    const key = `${tenant.id}|${tenant.kind}|${typeof window !== "undefined" ? (localStorage.getItem("wheelskopi_branch_store") ?? "") : ""}`;
    if (!force && lastMasterKeyRef.current === key) return;
    lastMasterKeyRef.current = key;
    setMasterDataLoading(true);
    try {
      const tenantId = await resolveMasterTenantId(tenant.id, tenant.kind);
      setMasterTenantId(tenantId);
      if (!tenantId) return;
      const bundle = await loadMasterData();
      setOtherCategories(bundle.otherCategories);
      setSortedCategories(bundle.sortedCategories);
      setBanData(bundle.banData);
      setRingData(bundle.ringData);
      setBrandIds(bundle.brandIds);
      setTypeIds(bundle.typeIds);
      setRingIds(bundle.ringIds);
      setOtherCategoryIds(bundle.otherCategoryIds);
      setSortedCategoryIds(bundle.sortedCategoryIds);
    } catch (error) {
      lastMasterKeyRef.current = "";
      setNotice(error instanceof Error ? error.message : "Gagal memuat master data.");
    } finally {
      setMasterDataLoading(false);
    }
  }, [tenant.id, tenant.kind]);

  useEffect(() => {
    if (!mounted) return;
    void loadMaster();
  }, [loadMaster, mounted]);

  const runMaster = (task: (tenantId: string) => Promise<void>) => {
    void (async () => {
      try {
        const tenantId = masterTenantId || (await resolveMasterTenantId(tenant.id, tenant.kind));
        if (!tenantId) throw new Error("Tenant master data tidak ditemukan.");
        await task(tenantId);
        await loadMaster(true);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Gagal menyimpan master data.");
      }
    })();
  };

  useEffect(() => {
    const tab = searchParams.get("tab");
    const next = tab === "others" ? "Others" : tab === "sorted" ? "Sorted" : tab === "ban" ? "Ban" : null;
    if (!next) return;
    const t = setTimeout(() => setCategory(next), 0);
    return () => clearTimeout(t);
  }, [searchParams]);

  useEffect(() => {
    if (!categoryDropdownOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      // SAFETY: document mousedown target is always a Node.
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(event.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCategoryDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [categoryDropdownOpen]);

  const supplierOptions = suppliers.map((s) => ({ name: s.name }));
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const { storeNames: formStoreNames, pickStore } = useFormStores();
  // Website cabang: barang tanpa catatan pemilik adalah milik cabang ini.
  const branchStoreName = pickStore ? "" : (formStoreNames[0] ?? "");
  const categoryItems = products.filter((item) => item.kategoriUtama === category);

  const filteredItems = categoryItems.filter((item) => {
    const keyword = search.trim().toLowerCase();
    const searchTarget = [item.namaBarang, item.subKategori, item.supplier, item.merekBan, item.merekProduk, item.ukuran, item.ukuranTapak, item.ukuranTinggi, item.ring, item.item].filter(Boolean).join(" ").toLowerCase();
    const matchSearch = keyword.length === 0 || searchTarget.includes(keyword);
    const computedStatus = statusOf(item.stok);
    const matchStatus = status === "Semua Status Stok" || computedStatus === status;
    
    const velg = (item.subKategori ?? "").trim().toLowerCase() === "velg";
    if (category === "Others" && otherSplit !== "Semua" && velg !== (otherSplit === "Velg")) return false;
    // Filter Sub-Kategori (berlaku untuk Others & Sorted)
    const matchSubCategory = (category !== "Others" && category !== "Sorted") || subCategory === "Semua" || item.subKategori === subCategory;

    // Filter Cabang berdasarkan toko pemilik stok.
    const matchBranch = branch === "All" || item.stockOwner === branch;
    
    const matchYear =
      stockYear === "All" ||
      layersOf(item).some((layer) => (stockYear === "old" ? isOldStock(layer.date) : yearOf(layer.date) === stockYear));

    return matchSearch && matchStatus && matchSubCategory && matchBranch && matchYear;
  });

  const stockYears = Array.from(
    new Set(categoryItems.flatMap((item) => layersOf(item).map((layer) => yearOf(layer.date))).filter(Boolean)),
  ).sort();
  const oldStockCount = categoryItems.filter((item) => layersOf(item).some((layer) => isOldStock(layer.date))).length;

  const receiptSummaryRows = useMemo<ReceiptSummaryRow[]>(() => {
    const rows: ReceiptSummaryRow[] = [];
    const coveredReceipts = new Set<string>();
    const coveredProducts = new Set<string>();

    for (const receipt of receipts) {
      if (!receipt.sentToDistribusi || receipt.status !== "Completed") continue;

      const order = findOrderForReceipt(purchaseOrders, receipt);

      if (!order) continue;

      const code = order.kodeBarang.trim().toLowerCase();
      const itemName = order.item.trim().toLowerCase();

      const matchedProduct = order.category === "Ban"
        ? findBanProduct(products, order)
        : products.filter((product) => !product.asalCabang).find(
            (product) =>
              product.receiptNumber === receipt.number ||
              product.poNumber === order.number ||
              (code && product.id.toLowerCase() === code) ||
              (code && product.kodeBarang?.toLowerCase() === code) ||
              (itemName && product.namaBarang.toLowerCase() === itemName),
          );

      const pricing = computeReceiptTagihan(order, receipt.shippingFee);

      const kategoriLabel = matchedProduct
        ? matchedProduct.subKategori &&
          matchedProduct.subKategori !== matchedProduct.kategoriUtama
          ? `${matchedProduct.kategoriUtama} · ${matchedProduct.subKategori}`
          : matchedProduct.kategoriUtama
        : order.category;

      const holeValue =
        matchedProduct?.hole ||
        order.hole ||
        (matchedProduct?.kategoriUtama === "Ban"
          ? [matchedProduct.ukuranTapak, matchedProduct.ukuranTinggi]
              .filter(Boolean)
              .join("/")
          : "");

      coveredReceipts.add(receipt.number);

      if (matchedProduct) {
        coveredProducts.add(matchedProduct.id);
      }

      rows.push({
        id: `rcp-${receipt.id}`,
        mainCategory: matchedProduct?.kategoriUtama ?? order.category,
        kategori: kategoriLabel || "-",
        namaBarang: matchedProduct?.namaBarang || order.item || order.kodeBarang || order.number,
        ring: matchedProduct?.ring || order.ring || "-",
        hole: holeValue || "-",
        qty: order.qty || matchedProduct?.receiptQty || matchedProduct?.stok || 0,
        tagihanToko: pricing.tagihanTokoPerUnit,
        tagihanTotal: pricing.subTotal,
        shippingFee: pricing.shippingTotal,
        up: pricing.up,
        receiptNumber: receipt.number,
        poNumber: order.number,
      });
    }

    for (const product of products) {
      if (!product.sentFromReceipt) continue;

      if (coveredProducts.has(product.id)) continue;

      if (product.receiptNumber && coveredReceipts.has(product.receiptNumber)) continue;

      const kategoriLabel =
        product.subKategori && product.subKategori !== product.kategoriUtama
          ? `${product.kategoriUtama} · ${product.subKategori}`
          : product.kategoriUtama;

      const holeValue =
        product.hole ||
        (product.kategoriUtama === "Ban"
          ? [product.ukuranTapak, product.ukuranTinggi].filter(Boolean).join("/")
          : "");

      const tagihanToko =
        product.hargaTagihanToko || product.modal1Set || product.hargaModalToko || 0;

      const qty = product.receiptQty ?? product.stok ?? 0;

      rows.push({
        id: `prod-${product.id}`,
        mainCategory: product.kategoriUtama,
        kategori: kategoriLabel || "-",
        namaBarang: product.namaBarang,
        ring: product.ring || "-",
        hole: holeValue || "-",
        qty,
        tagihanToko,
        tagihanTotal: product.subTotalModalTP || tagihanToko * qty,
        shippingFee: product.shippingFee || 0,
        up: product.up || 0,
        receiptNumber: product.receiptNumber || "-",
        poNumber: product.poNumber || "-",
      });
    }

    return rows;
  }, [products, purchaseOrders, receipts]);

  const isAllInventorySelected = inventoryCategories.length === INVENTORY_CATEGORIES.length;

  const inventoryFilterLabel = isAllInventorySelected
    ? "All (Ban, Others, Sorted)"
    : inventoryCategories.length === 0
      ? "Pilih Kategori"
      : inventoryCategories.join(", ");

  const toggleAllInventoryCategories = () => {
    setInventoryCategories(isAllInventorySelected ? [] : [...INVENTORY_CATEGORIES]);
    setReceiptPage(1);
  };

  const toggleInventoryCategory = (cat: DistribusiCategory) => {
    setInventoryCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat],
    );
    setReceiptPage(1);
  };

  const filteredReceiptRows = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return receiptSummaryRows.filter((row) => {
      if (!inventoryCategories.includes(row.mainCategory)) return false;

      if (!keyword) return true;

      return [row.kategori, row.namaBarang, row.ring, row.hole, row.receiptNumber, row.poNumber]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    });
  }, [inventoryCategories, receiptSummaryRows, search]);

  const { page: currentItemsPage, rows: pagedItems } = paginateRows(filteredItems, itemsPage, PAGE_SIZE);
  const { page: currentReceiptPage, rows: pagedReceiptRows } = paginateRows(filteredReceiptRows, receiptPage, PAGE_SIZE);

  const handleRegister = (values: DistribusiFormValues) => {
    const sameCategory = editItem?.kategoriUtama === values.kategori;
    if ((editItem && !canWriteIn(editItem.kategoriUtama)) || !(sameCategory ? canWriteIn(values.kategori) : canAddIn(values.kategori))) {
      setNotice(`Role Anda tidak boleh mengelola barang ${values.kategori}.`);
      return;
    }
    if (needsOtp && !editItem) {
      setOtpAction(() => () => saveProduct(values));
      return;
    }
    saveProduct(values);
  };

  const saveProduct = (values: DistribusiFormValues) => {
    const payload = branch === "All" ? values : { ...values, stockOwner: branch, branchScope: branch };

    if (editItem) {
      const updatedItem = formToItem(editItem.id, payload);
      const updatedProduct: Product = { ...editItem, ...updatedItem, kategoriUtama: payload.kategori, hargaModalAsli: editItem.hargaModalAsli, hargaModalToko: editItem.hargaModalToko, history: [...editItem.history, `[${new Date().toLocaleString("id-ID")}] Diperbarui`] };
      setProducts((prev) => prev.map((p) => (p.id === editItem.id ? updatedProduct : p)));
      setPurchaseOrders((prev) => syncPurchaseOrderCodes(prev, editItem, updatedProduct));
      setNotice(`Produk "${updatedProduct.namaBarang}" diperbarui.`);
      setEditItem(null);
    } else {
      const newItem = formToItem(`WK-${Date.now().toString().slice(-6)}`, payload);
      const newProduct = toProduct(newItem, "Didaftarkan dari Distribusi");
      setProducts((prev) => [newProduct, ...prev]);
      setNotice(`Produk "${newProduct.namaBarang}" didaftarkan.`);
    }
    
    // Auto add sub-kategori jika baru diketik manual di form
    const ensureCategory = (kind: "Others" | "Sorted", name: string) => {
      const existing = kind === "Others" ? otherCategories : sortedCategories;
      const isNew = !existing.some((item) => item.toLowerCase() === name.toLowerCase());
      const apply = (prev: string[]) =>
        prev.some((item) => item.toLowerCase() === name.toLowerCase()) ? prev : [...prev, name];

      if (kind === "Others") setOtherCategories(apply);
      else setSortedCategories(apply);

      if (isApiMode() && isNew) {
        runMaster(async (tenantId) => {
          await createCategory(tenantId, kind, name);
        });
      }
    };

    if (payload.kategori === "Others" && payload.subKategori) {
      setIsAddingCategory(false); setSubCategory(payload.subKategori);
      ensureCategory("Others", payload.subKategori);
    }
    if (payload.kategori === "Sorted" && payload.subKategori) {
      setIsAddingCategory(false); setSubCategory(payload.subKategori);
      ensureCategory("Sorted", payload.subKategori);
    }

    setCategory(payload.kategori);
    setRegisterOpen(false);
  };

  // --- FUNGSI MASTER MEREK & TIPE ---
  const handleAddBrand = () => {
    const brand = newBrand.trim(); const type = newBrandType.trim();
    if (!canAddIn("Ban")) { setNotice("Role Anda tidak boleh mengelola Merek Ban."); return; }
    if (!brand || !type || banData[brand]) return;
    setNewBrand(""); setNewBrandType("");

    if (isApiMode()) {
      runMaster(async (tenantId) => {
        const brandId = await createBrand(tenantId, brand);
        await createBrandType(brandId, type);
      });
      return;
    }

    setBanData(prev => { if (prev[brand]) return prev; return { ...prev, [brand]: [type] }; });
  };

  const handleAddTypeToBrand = (brand: string) => {
    const type = newTypeInput.trim(); if (!type) return;
    if (!canAddIn("Ban")) { setNotice("Role Anda tidak boleh mengelola Tipe Ban."); return; }
    if ((banData[brand] ?? []).includes(type)) return;
    setNewTypeInput("");

    if (isApiMode()) {
      runMaster(async () => {
        const brandId = brandIds[brand];
        if (!brandId) throw new Error(`Merek "${brand}" tidak ditemukan.`);
        await createBrandType(brandId, type);
      });
      return;
    }

    setBanData(prev => { const current = prev[brand] || []; if (current.includes(type)) return prev; return { ...prev, [brand]: [...current, type] }; });
  };

  const handleDeleteBrand = async (brand: string) => {
    if (!(await confirmDelete(brandIds[brand] ?? "", `merek ${brand}`, `Hapus merek "${brand}" beserta semua tipenya?`))) return;
    if (expandedBrand === brand) setExpandedBrand(null);

    if (isApiMode()) {
      runMaster(async () => {
        const id = brandIds[brand];
        if (!id) throw new Error(`Merek "${brand}" tidak ditemukan.`);
        await deleteBrand(id);
      });
      return;
    }

    setBanData(prev => { const copy = { ...prev }; delete copy[brand]; return copy; });
  };

  const handleDeleteType = async (brand: string, typeIndex: number) => {
    const type = banData[brand]?.[typeIndex];
    if (!type) return;
    // Tanpa konfirmasi untuk divisi lain, sama seperti sebelumnya.
    if (division === "backoffice" && !(await confirmDelete(typeIds[`${brand}::${type}`] ?? "", `tipe ${type}`, `Hapus tipe "${type}"?`))) return;

    if (isApiMode()) {
      runMaster(async () => {
        const id = typeIds[`${brand}::${type}`];
        if (!id) throw new Error(`Tipe "${type}" tidak ditemukan.`);
        await deleteBrandType(id);
      });
      return;
    }

    setBanData(prev => ({ ...prev, [brand]: prev[brand].filter((_, i) => i !== typeIndex) }));
  };

  const handleSaveEditBrand = () => {
    const newName = editBrandValue.trim();
    if (!newName || !editBrandName || newName === editBrandName) { setEditBrandName(null); return; }

    if (isApiMode()) {
      const oldName = editBrandName;
      setEditBrandName(null);
      runMaster(async () => {
        const id = brandIds[oldName];
        if (!id) throw new Error(`Merek "${oldName}" tidak ditemukan.`);
        await updateBrand(id, newName);
      });
      return;
    }

    setBanData(prev => { const copy = { ...prev }; copy[newName] = copy[editBrandName]; delete copy[editBrandName]; return copy; });
    setEditBrandName(null);
  };

  const handleSaveEditType = () => {
    if (!editTypeData) return;
    const { brand, index, value } = editTypeData;
    const newName = value.trim();
    if (!newName) return;
    const oldName = banData[brand]?.[index];

    setEditTypeData(null);

    if (isApiMode()) {
      runMaster(async () => {
        const id = oldName ? typeIds[`${brand}::${oldName}`] : "";
        if (!id) throw new Error(`Tipe "${oldName ?? ""}" tidak ditemukan.`);
        await updateBrandType(id, newName);
      });
      return;
    }

    setBanData(prev => ({ ...prev, [brand]: prev[brand].map((t, i) => i === index ? newName : t) }));
  };

  // --- FUNGSI MASTER RING ---
  const handleAddRing = () => {
    const ring = newRing.trim(); if (!ring || ringData.includes(ring)) return;
    setNewRing("");

    if (isApiMode()) {
      runMaster(async (tenantId) => { await createRing(tenantId, ring); });
      return;
    }

    setRingData(prev => Array.from(new Set([...prev, ring])).sort((a, b) => Number(a) - Number(b)));
  };

  const handleDeleteRing = async (index: number) => {
    const ring = ringData[index];
    if (!ring) return;
    if (division === "backoffice" && !(await confirmDelete(ringIds[ring] ?? "", `ring ${ring}`, `Hapus ring "${ring}"?`))) return;

    if (isApiMode()) {
      runMaster(async () => {
        const id = ringIds[ring];
        if (!id) throw new Error(`Ring "${ring}" tidak ditemukan.`);
        await deleteRing(id);
      });
      return;
    }

    setRingData(prev => prev.filter((_, i) => i !== index));
  };

  const handleSaveEditRing = () => {
    if (editRingIndex === null || !editRingValue.trim()) return;
    const index = editRingIndex;
    const newSize = editRingValue.trim();
    const oldSize = ringData[index];
    setEditRingIndex(null); setEditRingValue("");

    if (isApiMode()) {
      runMaster(async () => {
        const id = oldSize ? ringIds[oldSize] : "";
        if (!id) throw new Error(`Ring "${oldSize ?? ""}" tidak ditemukan.`);
        await updateRing(id, newSize);
      });
      return;
    }

    setRingData(prev => prev.map((r, i) => i === index ? newSize : r).sort((a, b) => Number(a) - Number(b)));
  };

  // --- FUNGSI MASTER KATEGORI (OTHERS & SORTED) ---
  const handleAddMasterCategory = (type: "Others" | "Sorted") => {
    if (!canAddIn(type)) { setNotice(`Role Anda tidak boleh menambah kategori ${type}.`); return; }
    const name = (type === "Others" ? newOtherCategory : newSortedCategory).trim(); if (!name) return;
    const existing = type === "Others" ? otherCategories : sortedCategories;
    if (existing.some((item) => item.toLowerCase() === name.toLowerCase())) return;
    if (type === "Others") setNewOtherCategory("");
    else setNewSortedCategory("");

    if (isApiMode()) {
      runMaster(async (tenantId) => { await createCategory(tenantId, type, name); });
      return;
    }

    if (type === "Others") {
      setOtherCategories(prev => prev.some(i => i.toLowerCase() === name.toLowerCase()) ? prev : [...prev, name]);
    } else {
      setSortedCategories(prev => prev.some(i => i.toLowerCase() === name.toLowerCase()) ? prev : [...prev, name]);
    }
  };

  const handleDeleteMasterCategory = async (type: "Others" | "Sorted", index: number) => {
    const list = type === "Others" ? otherCategories : sortedCategories;
    const name = list[index];
    if (!name) return;
    const categoryId = (type === "Others" ? otherCategoryIds : sortedCategoryIds)[name] ?? "";
    if (!(await confirmDelete(categoryId, `kategori ${name}`, "Hapus kategori ini?"))) return;

    if (isApiMode()) {
      const ids = type === "Others" ? otherCategoryIds : sortedCategoryIds;
      runMaster(async () => {
        const id = ids[name];
        if (!id) throw new Error(`Kategori "${name}" tidak ditemukan.`);
        await deleteCategory(id);
      });
      return;
    }

    if (type === "Others") setOtherCategories(prev => prev.filter((_, i) => i !== index));
    else setSortedCategories(prev => prev.filter((_, i) => i !== index));
  };

  const handleSaveEditMasterCategory = () => {
    if (!editMasterCategoryData || !editMasterCategoryData.value.trim()) return;
    const { type, index, value } = editMasterCategoryData;
    const newName = value.trim();
    const list = type === "Others" ? otherCategories : sortedCategories;
    const oldName = list[index];
    setEditMasterCategoryData(null);

    if (isApiMode()) {
      const ids = type === "Others" ? otherCategoryIds : sortedCategoryIds;
      runMaster(async () => {
        const id = oldName ? ids[oldName] : "";
        if (!id) throw new Error(`Kategori "${oldName ?? ""}" tidak ditemukan.`);
        await updateCategory(id, newName);
      });
      return;
    }

    if (type === "Others") setOtherCategories(prev => prev.map((c, i) => i === index ? newName : c));
    else setSortedCategories(prev => prev.map((c, i) => i === index ? newName : c));
  };

  const commitCategory = () => {
    const name = newCategory.trim(); if (!name || !canAddIn(category)) return;

    if (category === "Others") {
      setOtherCategories((prev) => prev.some((item) => item.toLowerCase() === name.toLowerCase()) ? prev : [...prev, name]);
      setSubCategory(name);
      if (isApiMode() && !otherCategories.some((item) => item.toLowerCase() === name.toLowerCase())) {
        runMaster(async (tenantId) => { await createCategory(tenantId, "Others", name); });
      }
    } else if (category === "Sorted") {
      setSortedCategories((prev) => prev.some((item) => item.toLowerCase() === name.toLowerCase()) ? prev : [...prev, name]);
      setSubCategory(name);
      if (isApiMode() && !sortedCategories.some((item) => item.toLowerCase() === name.toLowerCase())) {
        runMaster(async (tenantId) => { await createCategory(tenantId, "Sorted", name); });
      }
    }

    setNewCategory(""); setIsAddingCategory(false);
    setNotice(`Kategori "${name}" ditambahkan ke ${category}.`);
  };

  const handleDelete = async (item: Product) => {
    const code = (item.kodeBarang ?? item.id ?? "").trim().toLowerCase();
    const name = (item.namaBarang ?? "").trim().toLowerCase();
    const linkedOrderIds = new Set<string>();
    for (const po of item.asalCabang ? [] : purchaseOrders) {
      const poCode = (po.kodeBarang ?? "").trim().toLowerCase();
      const poName = (po.item ?? "").trim().toLowerCase();
      const matches = po.category === "Ban"
        ? findBanProduct(products, po)?.id === item.id
        : (item.poNumber && po.number === item.poNumber) || (code && poCode && poCode === code) || (name && poName && poName === name);
      if (matches) linkedOrderIds.add(po.id);
    }
    const linkedReceiptIds = new Set<string>();
    for (const receipt of item.asalCabang ? [] : receipts) {
      const matches = (item.receiptNumber && receipt.number === item.receiptNumber) || (item.poNumber && receipt.poNumber === item.poNumber) || (receipt.poId ? linkedOrderIds.has(receipt.poId) : false);
      if (matches) { linkedReceiptIds.add(receipt.id); if (receipt.poId) linkedOrderIds.add(receipt.poId); }
    }
    if (linkedOrderIds.size > 0 || linkedReceiptIds.size > 0) {
      window.alert(`Tidak bisa hapus "${item.namaBarang}" karena masih terhubung transaksi (${linkedOrderIds.size} PO, ${linkedReceiptIds.size} Receipt). Hapus/batalkan PO-Receipt terkait dari menu PO/Receipt agar stok & finance ikut benar.`);
      return;
    }
    if (!(await confirmDelete(item.id, item.namaBarang, `Hapus "${item.namaBarang}" dari stock list?`))) return;
    setProducts((prev) => prev.filter((entry) => entry.id !== item.id));
    setNotice(`Produk "${item.namaBarang}" dihapus.`);
  };

  const openEdit = (item: Product) => { setEditItem(item); setRegisterOpen(true); };

  const detailColumns = useMemo(
    () => {
      const priceLabel = `Harga Asli ${category}`;
      return getDetailColumns(priceLabel, (item) => resolveArrivalDate(item, purchaseOrders), layersOf, (item) => ownerLabel(item, branchStoreName))
        .filter((column) => showHargaAsli || column.label !== priceLabel);
    },
    [category, purchaseOrders, layersOf, showHargaAsli, branchStoreName],
  );

  const handleExportExcel = () => {
    if (showReceiptSummary) {
      if (filteredReceiptRows.length === 0) {
        setNotice("Tidak ada data.");

        return;
      }

      const headers = ["Kategori", "Nama Barang", "Ring", "Hole", "Qty", "Tagihan Toko"];

      const rows = filteredReceiptRows.map((row) =>
        [row.kategori, row.namaBarang, row.ring, row.hole, String(row.qty), money(row.tagihanToko)]
          .map((cell) => `"${cell.replace(/"/g, '""')}"`)
          .join(","),
      );

      const csv = `\uFEFF${[headers.join(","), ...rows].join("\n")}`;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Iventory_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setNotice("Excel berhasil diunduh.");

      return;
    }

    if (filteredItems.length === 0) { setNotice("Tidak ada data."); return; }
    const header = detailColumns.map((column) => column.label).join(",");
    const rows = filteredItems.map((item) => detailColumns.map((column) => `"${column.value(item).replace(/"/g, '""')}"`).join(","));
    const csv = `\uFEFF${[header, ...rows].join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = `StockList_${category}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link); link.click(); document.body.removeChild(link); URL.revokeObjectURL(url); setNotice("Excel berhasil diunduh.");
  };

  const handleExportDocument = () => {
    if (showReceiptSummary) {
      if (filteredReceiptRows.length === 0) {
        setNotice("Tidak ada data.");

        return;
      }

      const printWindow = window.open("", "_blank");

      if (!printWindow) {
        setNotice("Popup diblokir.");

        return;
      }

      const tableHead = "<tr><th>Kategori</th><th>Nama Barang</th><th>Ring</th><th>Hole</th><th>Qty</th><th>Tagihan Toko</th></tr>";

      const rows = filteredReceiptRows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.kategori)}</td><td>${escapeHtml(row.namaBarang)}</td><td>${escapeHtml(row.ring)}</td><td>${escapeHtml(row.hole)}</td><td>${row.qty}</td><td>${escapeHtml(money(row.tagihanToko))}</td></tr>`,
        )
        .join("");

      printWindow.document.write(`<html><head><title>Iventory - Receipt PO</title><style>@page { size: landscape; } body { font-family: sans-serif; padding: 24px; } table { width: 100%; border-collapse: collapse; font-size: 11px; } th, td { border: 1px solid #d9d5dc; padding: 6px; } th { background: #f5f4f6; }</style></head><body><h1>Iventory — Data Tagihan Receipt PO</h1><p>Filter Kategori: ${escapeHtml(inventoryFilterLabel)} · Dicetak ${new Date().toLocaleString("id-ID")}</p><table><thead>${tableHead}</thead><tbody>${rows}</tbody></table></body></html>`);
      printWindow.document.close();
      printWindow.focus();
      window.setTimeout(() => printWindow.print(), 400);

      return;
    }

    if (filteredItems.length === 0) { setNotice("Tidak ada data."); return; }
    const printWindow = window.open("", "_blank"); if (!printWindow) { setNotice("Popup diblokir."); return; }
    const rows = filteredItems.map((item) => `<tr>${detailColumns.map((column) => `<td>${escapeHtml(column.value(item))}</td>`).join("")}</tr>`).join("");
    const tableHead = `<tr>${detailColumns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("")}</tr>`;
    printWindow.document.write(`<html><head><title>Stock List - ${escapeHtml(category)}</title><style>@page { size: landscape; } body { font-family: sans-serif; padding: 24px; } table { width: 100%; border-collapse: collapse; font-size: 9px; } th, td { border: 1px solid #d9d5dc; padding: 5px; } th { background: #f5f4f6; }</style></head><body><h1>Stock List - ${escapeHtml(category)}</h1><p>Dicetak ${new Date().toLocaleString("id-ID")}</p><table><thead>${tableHead}</thead><tbody>${rows}</tbody></table></body></html>`);
    printWindow.document.close(); printWindow.focus(); window.setTimeout(() => printWindow.print(), 400);
  };

  const handleDownloadTemplate = () => {
    const headers = category === "Ban"
      ? ["Merek Ban", "Tipe Ban", "Ukuran Tapak", "Ukuran Tinggi", "Ring", "Supplier", "Stok"]
      : ["Sub Kategori", "Merek Produk", "Tipe Velg", "Ring", "Wide", "Hole", "ET", "Colour", "Nobes", "Keterangan", "Supplier", "Stok", "Catatan"];
    const example = category === "Ban"
      ? ["Swallow", "Front", "90/80", "80", "17", "PT Ban Jaya", "12"]
      : [category, "Enkei", "RPF1", "17", "7.5", "5x114", "40", "Silver", "4", "Ringan", "PT Velg Jaya", "10", "-"];
    const csv = `\uFEFF${[
      headers.join(","),
      example.map((value) => `"${value.replace(/"/g, '""')}"`).join(","),
    ].join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Template_Import_${category}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNotice("Template CSV berhasil diunduh. Sesuaikan data contoh lalu hapus baris contoh sebelum import.");
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    const name = file.name.toLowerCase();
    const isCsv = name.endsWith(".csv");
    const isXlsx = name.endsWith(".xlsx");
    if (!isCsv && !isXlsx) { setNotice("Gunakan file .csv atau .xlsx."); return; }

    let rows: string[][] = [];
    try {
      if (isCsv) {
        const text = await file.text();
        rows = text
          .split(/\r?\n/)
          .filter((line) => line.trim().length > 0)
          .map((line) => line.split(",").map((value) => value.trim().replace(/^"|"$/g, "")));
      } else {
        const { readSheet } = await import("read-excel-file/browser");
        const sheet = await readSheet(file);
        rows = sheet
          .map((row) => row.map((cell) => (cell == null ? "" : String(cell).trim())))
          .filter((row) => row.some((cell) => cell.length > 0));
      }
    } catch {
      setNotice("Gagal membaca file. Pastikan format CSV/XLSX valid.");
      return;
    }

    if (!canAddIn(category)) { setNotice(`Role Anda tidak boleh menambahkan barang ${category}.`); return; }

    const dataRows = rows.slice(1);
    const imported: Product[] = dataRows.map((cols, index) => {
      const id = `IMP-${Date.now().toString().slice(-5)}-${index + 1}`;
      if (category === "Ban") {
        const [merekBan = "", typeBan = "", ukuranTapak = "", ukuranTinggi = "", ring = "", supplier = "", stok = "0"] = cols;
        return toProduct(formToItem(id, { kategori: "Ban", merekBan, typeBan, ukuranTapak, ukuranTinggi, ring, supplier, stok, gambar: "" }), `Import`);
      }
      
      const [subKategori = category, merekProduk = "", typeVelg = "", ring = "", wide = "", hole = "", et = "", colour = "", nobes = "", keterangan = "", supplier = "", stok = "0", notes = ""] = cols;
      return toProduct(formToItem(id, { kategori: category, subKategori, merekProduk, typeVelg, ring, wide, hole, et, colour, nobes, keterangan, supplier, stok, notes, gambar: "" }), `Import`);
    });
    if (imported.length === 0) { setNotice("Tidak ada data."); return; }

    let archiveNote = "";
    if (isApiMode()) {
      try {
        await uploadMedia(file, "raw");
        archiveNote = " File arsip tersimpan di Cloudinary.";
      } catch {
        archiveNote = " (file arsip gagal diunggah ke Cloudinary)";
      }
    }
    const commit = () => {
      setProducts((prev) => [...imported, ...prev]);
      setNotice(`${imported.length} produk diimport ke database.${archiveNote}`);
    };
    if (needsOtp) setOtpAction(() => commit);
    else commit();
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Inventory</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Management Product Distributor</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Kelola pendaftaran barang, supplier, dan stok dalam satu tampilan.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {can("distribusi", "input") && ["Ban", "Others", "Sorted"].some(canAddIn) && (
              <>
                <button type="button" onClick={() => { setEditItem(null); setRegisterOpen(true); }} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_16px_32px_-16px_var(--primary)] transition-transform hover:-translate-y-0.5 active:translate-y-0"><Plus className="size-4" /> Register Produk Baru</button>
              </>
            )}
          </div>
        </header>

        <section className="surface overflow-visible" aria-label="Stock list distribusi">
          
          {/* HEADER TAB & TOMBOL MASTER DATA (Sudah Dipindah) */}
          <div className="flex flex-col gap-3 rounded-t-3xl border-b border-border px-4 pt-1 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-4">
              {/* Tab Kategori Utama */}
              <div className="flex items-center gap-2 py-2">
                {(["Ban", "Others", "Sorted"] as const).map((tab) => {
                  const TabIcon = tab === "Ban" ? Disc3 : tab === "Others" ? Box : Layers;
                  const tabActive = !showReceiptSummary && category === tab;
                  return (
                    <button key={tab} type="button" onClick={() => { setShowReceiptSummary(false); setCategory(tab); setSubCategory("Semua"); setItemsPage(1); }} className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${tabActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}><TabIcon className="size-3.5" /> {tab}</button>
                  );
                })}
              </div>

              {/* Tombol Kelola Master Data & Data Receipt PO */}
              <div className="flex flex-wrap items-center gap-2">
                {(can("distribusi", "input") || can("distribusi", "edit") || can("distribusi", "delete")) && (
                  <button type="button" onClick={() => setIsMasterDataOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted">
                    <Settings className="size-3.5" /> Kelola Merek, Tipe, Ring & Kategori
                  </button>
                )}
              </div>
            </div>

            {mounted && !showReceiptSummary && category === "Others" && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Velg atau Non Velg">
                {(["Semua", "Velg", "Non Velg"] as const).map((name) => (
                  <button key={name} type="button" aria-pressed={otherSplit === name} onClick={() => { setOtherSplit(name); setSubCategory("Semua"); }} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${otherSplit === name ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60"}`}>
                    {name}
                  </button>
                ))}
              </div>
            )}

            {/* Sub-Kategori Dinamis (Others / Sorted) */}
            {mounted && !showReceiptSummary && (category === "Others" || category === "Sorted") && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-muted/50 p-1">
                <button type="button" onClick={() => { setSubCategory("Semua"); setItemsPage(1); }} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${subCategory === "Semua" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>Semua</button>
                {(category === "Others" ? otherCategories.filter((name) => otherSplit === "Semua" || (name.toLowerCase() === "velg") === (otherSplit === "Velg")) : sortedCategories).map((item) => (
                  <button key={item} type="button" onClick={() => { setSubCategory(item); setItemsPage(1); }} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${subCategory === item ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{item}</button>
                ))}
                {isAddingCategory ? (
                  <input autoFocus value={newCategory} onChange={(e) => setNewCategory(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitCategory(); } if (e.key === "Escape") { setNewCategory(""); setIsAddingCategory(false); } }} onBlur={() => { if (!newCategory.trim()) setIsAddingCategory(false); }} placeholder="Kategori..." className="w-32 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary" />
                ) : (
                  can("distribusi", "input") && canAddIn(category) && <button type="button" onClick={() => setIsAddingCategory(true)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-card"><Plus className="size-3" /> Kategori</button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 border-b border-border bg-muted/20 p-4 sm:p-5 lg:grid-cols-12 lg:items-center">
            <div className="relative lg:col-span-4">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input type="text" value={search} onChange={(e) => { setSearch(e.target.value); setItemsPage(1); setReceiptPage(1); }} placeholder="Cari..." className="w-full rounded-xl border border-border bg-background/70 py-2.5 pr-3 pl-9 text-sm outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" />
            </div>
            {showBranchFilter && (
              <select value={branch} onChange={(e) => { setBranch(e.target.value); setItemsPage(1); }} className="field-select lg:col-span-2">
                <option value="All">Semua Cabang</option>
                {branchOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            )}
            {showReceiptSummary ? (
              <div ref={categoryDropdownRef} className="relative lg:col-span-2">
                <button
                  type="button"
                  onClick={() => setCategoryDropdownOpen((prev) => !prev)}
                  aria-expanded={categoryDropdownOpen}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2.5 text-left text-sm outline-none transition-colors hover:bg-muted/40 focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
                >
                  <span className="truncate">{inventoryFilterLabel}</span>
                  <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${categoryDropdownOpen ? "rotate-180" : ""}`} />
                </button>

                {categoryDropdownOpen && (
                  <div className="absolute top-full left-0 z-40 mt-1.5 w-full min-w-[190px] rounded-xl border border-border bg-popover p-1.5 shadow-xl">
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors hover:bg-muted/60">
                      <input
                        type="checkbox"
                        checked={isAllInventorySelected}
                        onChange={toggleAllInventoryCategories}
                        className="size-4 rounded border-border accent-primary"
                      />
                      <span>All</span>
                    </label>
                    <div className="my-1 border-t border-border/70" />
                    {INVENTORY_CATEGORIES.map((cat) => (
                      <label
                        key={cat}
                        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors hover:bg-muted/60"
                      >
                        <input
                          type="checkbox"
                          checked={inventoryCategories.includes(cat)}
                          onChange={() => toggleInventoryCategory(cat)}
                          className="size-4 rounded border-border accent-primary"
                        />
                        <span>{cat}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <select value={status} onChange={(e) => { setStatus(e.target.value); setItemsPage(1); }} className="field-select lg:col-span-2">
                {statusOptions.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            )}
            {!showReceiptSummary && (
              <select value={stockYear} onChange={(e) => { setStockYear(e.target.value); setItemsPage(1); }} className="field-select lg:col-span-2" aria-label="Filter tahun stok">
                <option value="All">Semua Tahun PO</option>
                <option value="old">Stok Lama saja ({oldStockCount} barang)</option>
                {stockYears.map((year) => <option key={year} value={year}>PO tahun {year}</option>)}
              </select>
            )}
            <div className="flex flex-wrap gap-2 lg:col-span-4 lg:justify-end">
              <input ref={fileInputRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={handleImportFile} />
              {can("distribusi", "input") && canAddIn(category) && <button type="button" onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl border border-border bg-background/70 px-3.5 py-2.5 text-xs font-semibold transition-colors hover:bg-muted"><Upload className="size-4" /> Import CSV/Excel</button>}
              <button type="button" onClick={handleDownloadTemplate} className="inline-flex items-center gap-2 rounded-xl border border-border bg-background/70 px-3.5 py-2.5 text-xs font-semibold transition-colors hover:bg-muted"><Download className="size-4" /> Template CSV</button>
              <button type="button" onClick={handleExportExcel} className="inline-flex items-center gap-2 rounded-xl bg-success px-3.5 py-2.5 text-xs font-semibold text-white transition-transform hover:-translate-y-0.5 active:translate-y-0"><FileSpreadsheet className="size-4" /> Excel</button>
              <button type="button" onClick={handleExportDocument} className="inline-flex items-center gap-2 rounded-xl bg-danger px-3.5 py-2.5 text-xs font-semibold text-white transition-transform hover:-translate-y-0.5 active:translate-y-0"><FileText className="size-4" /> PDF</button>
            </div>
          </div>

          {isApiMode() && !hydrated && !notice && (
            <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground sm:px-6">
              <span className="size-3.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
              <span>Memuat data distribusi...</span>
            </div>
          )}
          {notice && (
            <div className="flex items-center justify-between gap-3 border-b border-border bg-primary-soft px-4 py-2.5 text-xs font-medium text-accent-foreground sm:px-6">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice("")} className="flex size-6 items-center justify-center rounded-lg transition-colors hover:bg-black/5"><X className="size-3.5" /></button>
            </div>
          )}

          <div className="overflow-x-auto">
            {showReceiptSummary ? (
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Kategori</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Nama Barang</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Ring</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Hole</th>
                    <th className="whitespace-nowrap px-4 py-3.5 text-right font-semibold">Qty</th>
                    <th className="whitespace-nowrap px-4 py-3.5 text-right font-semibold">Tagihan Toko</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {!mounted || (isApiMode() && !hydrated) ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i}>
                        <td colSpan={6} className="px-6 py-3">
                          <div className="h-10 animate-pulse rounded-lg bg-muted/60" />
                        </td>
                      </tr>
                    ))
                  ) : filteredReceiptRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-16">
                        <div className="flex flex-col items-center justify-center gap-3 text-center">
                          <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                            <ReceiptText className="size-6" />
                          </span>
                          <div>
                            <p className="text-sm font-semibold">
                              {receiptSummaryRows.length === 0
                                ? "Belum ada data dari Receipt PO"
                                : inventoryCategories.length === 0
                                  ? "Tidak ada kategori dipilih"
                                  : "Tidak ada data yang cocok dengan filter"}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {receiptSummaryRows.length === 0
                                ? "Klik tombol ceklis pada data yang sudah selesai di halaman Receipt PO untuk menampilkannya di sini."
                                : inventoryCategories.length === 0
                                  ? "Centang minimal satu kategori (Ban, Others, Sorted) atau pilih All pada filter."
                                  : "Coba ubah kata kunci pencarian atau pilihan kategori filter."}
                            </p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pagedReceiptRows.map((row) => (
                      <tr key={row.id} className="transition-colors hover:bg-muted/40">
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs">
                          <span className="rounded-full border border-border bg-muted/60 px-2.5 py-1 font-medium">
                            {row.kategori}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium">{row.namaBarang}</p>
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                            {row.receiptNumber} · {row.poNumber}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs">{row.ring}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs">{row.hole}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums">
                          {row.qty}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums">
                          <p className="text-sm font-semibold text-primary">
                            {rupiah.format(row.tagihanToko)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Total: {rupiah.format(row.tagihanTotal)}
                            {row.shippingFee > 0 ? ` · Ongkir: ${rupiah.format(row.shippingFee)}` : ""}
                            {row.up > 0 ? ` · UP: ${rupiah.format(row.up)}` : ""}
                          </p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full min-w-375 text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                  <tr>
                    {detailColumns.map((column) => <th key={column.label} className={`whitespace-nowrap px-3 py-3.5 font-semibold ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""}`}>{column.label}</th>)}
                    <th className="whitespace-nowrap px-3 py-3.5 text-center font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {!mounted || (isApiMode() && !hydrated) ? (
                    Array.from({ length: 4 }).map((_, i) => <tr key={i}><td colSpan={detailColumns.length + 1} className="px-6 py-3"><div className="h-10 animate-pulse rounded-lg bg-muted/60" /></td></tr>)
                  ) : filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={detailColumns.length + 1} className="px-6 py-16">
                        <div className="flex flex-col items-center justify-center gap-3 text-center">
                          <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><Box className="size-6" /></span>
                          <div><p className="text-sm font-semibold">Belum ada barang terdaftar</p><p className="mt-1 text-xs text-muted-foreground">Tambahkan produk atau import CSV/Excel.</p></div>
                          {can("distribusi", "input") && canAddIn(category) && <button type="button" onClick={() => { setEditItem(null); setRegisterOpen(true); }} className="mt-1 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"><Plus className="size-3.5" /> Register Produk Baru</button>}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pagedItems.map((item) => {
                      const stockStatus = statusOf(item.stok);
                      const statusClass = stockStatus === "Wajib Pesan" ? "bg-danger-soft text-danger" : stockStatus === "Menipis" ? "bg-warning-soft text-warning" : "bg-success-soft text-success";
                      const initials = (item.merekBan || item.merekProduk || item.subKategori || "?").slice(0, 3).toUpperCase();
                      return (
                        <tr key={item.id} className="group transition-colors hover:bg-muted/40">
                          {detailColumns.map((column) => {
                            const value = column.value(item);
                            const alignClass = column.align === "right" ? "text-right font-mono tabular-nums" : column.align === "center" ? "text-center" : "";
                            if (column.label === "Nama Barang") return (
                              <td key={column.label} className="px-3 py-3.5">
                                <div className="flex min-w-56 items-center gap-3">
                                  {item.gambar ? <img src={item.gambar} alt={item.namaBarang} className="size-10 shrink-0 rounded-xl border border-border object-cover" /> : <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 font-display text-[10px] font-semibold text-primary">{initials}</span>}
                                  <div className="min-w-0"><p className="max-w-56 truncate font-medium">{item.namaBarang}</p><p className="truncate text-[11px] text-muted-foreground">{item.subKategori}</p></div>
                                </div>
                              </td>
                            );
                            if (column.label === "Stok") return <td key={column.label} className="px-3 py-3.5 text-right"><span className={`inline-flex min-w-10 justify-center rounded-full px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${statusClass}`}>{item.stok}</span></td>;
                            if (column.label === "Stok per Tahun PO") return <td key={column.label} className="whitespace-nowrap px-3 py-3.5 text-xs"><StockAgeBadge layers={layersOf(item)} /></td>;
                            if (column.label === "Status") return <td key={column.label} className="px-3 py-3.5 text-center"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass}`}>{stockStatus === "Wajib Pesan" && <TriangleAlert className="size-3.5" />}{stockStatus}</span></td>;
                            if (column.label === "Pemilik Barang") return (
                              <td key={column.label} className="whitespace-nowrap px-3 py-3.5 text-xs">
                                <span className={`rounded-full px-2.5 py-1 font-semibold ${item.asalCabang ? "bg-warning-soft text-warning" : "bg-muted text-foreground"}`}>{value}</span>
                                {item.asalCabang && <p className="mt-1 text-[10px] text-muted-foreground">via Movement {item.movementNumber}</p>}
                              </td>
                            );
                            return <td key={column.label} className={`whitespace-nowrap px-3 py-3.5 text-xs ${alignClass} ${column.label === "Kode" ? "font-mono text-muted-foreground" : ""}`}>{value}</td>;
                          })}
                          <td className="px-3 py-3.5">
                            <div className="flex justify-center gap-1">
                              <button onClick={() => setDetailItem(item)} className="rounded-xl p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><Eye className="size-4" /></button>
                              {can("distribusi", "edit") && canWriteIn(item.kategoriUtama) && <button onClick={() => openEdit(item)} className="rounded-xl p-2 text-muted-foreground transition-colors hover:bg-primary-soft hover:text-primary"><Pencil className="size-4" /></button>}
                              {can("distribusi", "delete") && canWriteIn(item.kategoriUtama) && <button onClick={() => handleDelete(item)} className="rounded-xl p-2 text-muted-foreground transition-colors hover:border-danger/20 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-4" /></button>}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
          {!mounted ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-3xl border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
              <span>Memuat data…</span>
            </div>
          ) : !(isApiMode() && !hydrated) && (
            showReceiptSummary ? (
              <TablePagination page={currentReceiptPage} pageSize={PAGE_SIZE} total={filteredReceiptRows.length} onPageChange={setReceiptPage} />
            ) : (
              <TablePagination page={currentItemsPage} pageSize={PAGE_SIZE} total={filteredItems.length} onPageChange={setItemsPage} />
            )
          )}
        </section>
      </div>

      {registerOpen && (
        <RegisterProductModal
          suppliers={supplierOptions}
          stores={storeNames}
          defaultStore={branch !== "All" ? branch : storeNames.includes(currentUserStore) ? currentUserStore : ""}
          categories={otherCategories}
          blockedCategories={["Ban", "Others", "Sorted"].filter((name) => name !== editItem?.kategoriUtama && !canAddIn(name))}
          sortedCategories={sortedCategories} // Passing data sorted ke modal
          banData={banData}
          ringData={ringData}
          initialSubKategori={(category === "Others" || category === "Sorted") && subCategory !== "Semua" ? subCategory : undefined}
          initialData={editItem}
          onClose={() => { setRegisterOpen(false); setEditItem(null); }}
          onSubmit={handleRegister}
        />
      )}

      {otpAction && (
        <OtpDialog
          purpose="register_product"
          title="Verifikasi registrasi barang"
          description="Registrasi barang butuh kode OTP yang dikirim ke email akun Anda."
          onClose={() => setOtpAction(null)}
          onConfirm={async (code) => {
            const res = await fetchJson<{ grant: string; expiresIn: number }>("/api/v1/action-otp/verify-register", {
              method: "POST",
              body: JSON.stringify({ code }),
            });
            setOtpGrant(res.grant, res.expiresIn);
            otpAction();
            setOtpAction(null);
          }}
        />
      )}

      {detailItem && <ProductDetailModal item={detailItem} onClose={() => setDetailItem(null)} />}

      {isMasterDataOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 p-3 sm:p-6" onClick={() => setIsMasterDataOpen(false)}>
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-6 shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Kelola Master Data</h2>
                <p className="text-sm text-muted-foreground">
                  {masterDataLoading ? "Memuat master data dari database..." : "Merek, Tipe, Ring, dan Kategori tersinkronisasi dengan database."}
                </p>
              </div>
              <button onClick={() => setIsMasterDataOpen(false)} className="rounded-xl p-2 hover:bg-muted"><X className="size-5" /></button>
            </div>

            {/* SECTION KATEGORI OTHERS & SORTED */}
            <div className="mb-8 space-y-6">
              <div>
                <h3 className="mb-3 text-sm font-semibold text-foreground border-b border-border pb-2">Kategori Others</h3>
                {can("distribusi", "input") && canAddIn("Others") && (
                  <div className="mb-3 flex gap-2">
                    <input value={newOtherCategory} onChange={(e) => setNewOtherCategory(e.target.value)} placeholder="Tambah Others (cth: Shock Absorber)" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" onKeyDown={(e) => e.key === "Enter" && handleAddMasterCategory("Others")} />
                    <button onClick={() => handleAddMasterCategory("Others")} className="rounded-lg bg-primary px-3 py-2 text-primary-foreground"><Plus className="size-4" /></button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {otherCategories.map((cat, idx) => {
                    const isEditing = editMasterCategoryData?.type === "Others" && editMasterCategoryData?.index === idx;
                    return (
                      <div key={idx} className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 px-2 py-1 text-sm">
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input autoFocus value={editMasterCategoryData.value} onChange={(e) => setEditMasterCategoryData({ ...editMasterCategoryData, value: e.target.value })} className="w-24 rounded border border-border px-1 py-0.5 text-xs" onKeyDown={(e) => e.key === "Enter" && handleSaveEditMasterCategory()} />
                            <button onClick={handleSaveEditMasterCategory} className="text-primary hover:text-primary/80"><Check className="size-3" /></button>
                            <button onClick={() => setEditMasterCategoryData(null)} className="text-muted-foreground hover:text-foreground"><X className="size-3" /></button>
                          </div>
                        ) : (
                          <>
                            <span>{cat}</span>
                            {can("distribusi", "edit") && canWriteIn("Others") && <button onClick={() => setEditMasterCategoryData({ type: "Others", index: idx, value: cat })} className="ml-1 text-muted-foreground hover:text-primary"><Pencil className="size-3" /></button>}
                            {can("distribusi", "delete") && canWriteIn("Others") && <button onClick={() => handleDeleteMasterCategory("Others", idx)} className="text-muted-foreground hover:text-danger"><Trash2 className="size-3" /></button>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-sm font-semibold text-foreground border-b border-border pb-2">Kategori Sorted</h3>
                {can("distribusi", "input") && canAddIn("Sorted") && (
                  <div className="mb-3 flex gap-2">
                    <input value={newSortedCategory} onChange={(e) => setNewSortedCategory(e.target.value)} placeholder="Tambah Sorted (cth: Parfum)" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" onKeyDown={(e) => e.key === "Enter" && handleAddMasterCategory("Sorted")} />
                    <button onClick={() => handleAddMasterCategory("Sorted")} className="rounded-lg bg-primary px-3 py-2 text-primary-foreground"><Plus className="size-4" /></button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {sortedCategories.map((cat, idx) => {
                    const isEditing = editMasterCategoryData?.type === "Sorted" && editMasterCategoryData?.index === idx;
                    return (
                      <div key={idx} className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 px-2 py-1 text-sm">
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input autoFocus value={editMasterCategoryData.value} onChange={(e) => setEditMasterCategoryData({ ...editMasterCategoryData, value: e.target.value })} className="w-24 rounded border border-border px-1 py-0.5 text-xs" onKeyDown={(e) => e.key === "Enter" && handleSaveEditMasterCategory()} />
                            <button onClick={handleSaveEditMasterCategory} className="text-primary hover:text-primary/80"><Check className="size-3" /></button>
                            <button onClick={() => setEditMasterCategoryData(null)} className="text-muted-foreground hover:text-foreground"><X className="size-3" /></button>
                          </div>
                        ) : (
                          <>
                            <span>{cat}</span>
                            {can("distribusi", "edit") && canWriteIn("Sorted") && <button onClick={() => setEditMasterCategoryData({ type: "Sorted", index: idx, value: cat })} className="ml-1 text-muted-foreground hover:text-primary"><Pencil className="size-3" /></button>}
                            {can("distribusi", "delete") && canWriteIn("Sorted") && <button onClick={() => handleDeleteMasterCategory("Sorted", idx)} className="text-muted-foreground hover:text-danger"><Trash2 className="size-3" /></button>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* SECTION MEREK & TIPE */}
            <div className="mb-8">
              <h3 className="mb-3 text-sm font-semibold text-foreground border-b border-border pb-2">Merek & Tipe Ban</h3>
              
              {can("distribusi", "input") && canAddIn("Ban") && (
                <div className="mb-4 rounded-xl border border-border bg-muted/30 p-4">
                  <h4 className="mb-2 text-xs font-semibold text-foreground">Tambah Merek Baru</h4>
                  <div className="space-y-2">
                    <input value={newBrand} onChange={(e) => setNewBrand(e.target.value)} placeholder="Nama Merek (cth: Hainsen)" className="w-full rounded-lg border border-border px-3 py-2 text-sm" />
                    <input value={newBrandType} onChange={(e) => setNewBrandType(e.target.value)} placeholder="Tipe Pertama (cth: Tipe A)" className="w-full rounded-lg border border-border px-3 py-2 text-sm" onKeyDown={(e) => e.key === "Enter" && handleAddBrand()} />
                    <button onClick={handleAddBrand} className="w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">Tambah Merek & Tipe</button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {Object.keys(banData).map((brand) => {
                  const isExpanded = expandedBrand === brand;
                  const isEditingBrand = editBrandName === brand;
                  return (
                    <div key={brand} className="rounded-xl border border-border overflow-hidden">
                      <div className="flex items-center justify-between bg-muted/50 p-3">
                        {isEditingBrand ? (
                          <div className="flex flex-1 gap-2 mr-2">
                            <input autoFocus value={editBrandValue} onChange={(e) => setEditBrandValue(e.target.value)} className="flex-1 rounded border border-border px-2 py-1 text-sm" onKeyDown={(e) => e.key === "Enter" && handleSaveEditBrand()} />
                            <button onClick={handleSaveEditBrand} className="rounded bg-primary px-2 py-1 text-xs text-white">Simpan</button>
                            <button onClick={() => setEditBrandName(null)} className="rounded bg-muted px-2 py-1 text-xs">Batal</button>
                          </div>
                        ) : (
                          <button onClick={() => setExpandedBrand(isExpanded ? null : brand)} className="flex flex-1 items-center gap-2 text-sm font-semibold">
                            {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                            {brand}
                          </button>
                        )}
                        {!isEditingBrand && (
                          <div className="flex gap-1">
                            {can("distribusi", "edit") && canWriteIn("Ban") && <button onClick={() => { setEditBrandName(brand); setEditBrandValue(brand); }} className="p-1 text-muted-foreground hover:text-primary"><Pencil className="size-3.5" /></button>}
                            {can("distribusi", "delete") && canWriteIn("Ban") && <button onClick={() => handleDeleteBrand(brand)} className="p-1 text-muted-foreground hover:text-danger"><Trash2 className="size-3.5" /></button>}
                          </div>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="p-3 space-y-2 bg-background">
                          {banData[brand].map((type, idx) => {
                            const isEditingType = editTypeData?.brand === brand && editTypeData?.index === idx;
                            return (
                              <div key={idx} className="flex items-center justify-between rounded-lg border border-border/50 bg-muted/20 px-2 py-1.5 text-sm">
                                {isEditingType ? (
                                  <div className="flex flex-1 gap-2 mr-2">
                                    <input autoFocus value={editTypeData.value} onChange={(e) => setEditTypeData({ ...editTypeData, value: e.target.value })} className="flex-1 rounded border border-border px-2 py-1 text-xs" onKeyDown={(e) => e.key === "Enter" && handleSaveEditType()} />
                                    <button onClick={handleSaveEditType} className="rounded bg-primary px-2 py-1 text-xs text-white">Oke</button>
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">{type}</span>
                                )}
                                {!isEditingType && (
                                  <div className="flex gap-1">
                                    {can("distribusi", "edit") && canWriteIn("Ban") && <button onClick={() => setEditTypeData({ brand, index: idx, value: type })} className="p-1 text-muted-foreground hover:text-primary"><Pencil className="size-3" /></button>}
                                    {can("distribusi", "delete") && canWriteIn("Ban") && <button onClick={() => handleDeleteType(brand, idx)} className="p-1 text-muted-foreground hover:text-danger"><Trash2 className="size-3" /></button>}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          
                          {can("distribusi", "input") && canAddIn("Ban") && (
                            <div className="flex gap-2 pt-2 border-t border-border/50 mt-2">
                              <input value={newTypeInput} onChange={(e) => setNewTypeInput(e.target.value)} placeholder="Tambah tipe baru..." className="flex-1 rounded-lg border border-border px-2 py-1.5 text-xs" onKeyDown={(e) => e.key === "Enter" && handleAddTypeToBrand(brand)} />
                              <button onClick={() => handleAddTypeToBrand(brand)} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs text-primary-foreground"><Plus className="size-3" /></button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SECTION RING */}
            <div>
              <h3 className="mb-3 text-sm font-semibold text-foreground border-b border-border pb-2">Master Ring</h3>
              
              {can("distribusi", "input") && (
                <div className="mb-4 flex gap-2">
                  <input value={newRing} onChange={(e) => setNewRing(e.target.value)} placeholder="Tambah Ring (cth: 17)" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" onKeyDown={(e) => e.key === "Enter" && handleAddRing()} />
                  <button onClick={handleAddRing} className="rounded-lg bg-primary px-3 py-2 text-primary-foreground"><Plus className="size-4" /></button>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {ringData.map((ring, idx) => {
                  const isEditing = editRingIndex === idx;
                  return (
                    <div key={idx} className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 px-2 py-1 text-sm">
                      {isEditing ? (
                        <div className="flex items-center gap-1">
                          <input autoFocus value={editRingValue} onChange={(e) => setEditRingValue(e.target.value)} className="w-16 rounded border border-border px-1 py-0.5 text-xs" onKeyDown={(e) => e.key === "Enter" && handleSaveEditRing()} />
                          <button onClick={handleSaveEditRing} className="text-primary hover:text-primary/80"><Check className="size-3" /></button>
                          <button onClick={() => setEditRingIndex(null)} className="text-muted-foreground hover:text-foreground"><X className="size-3" /></button>
                        </div>
                      ) : (
                        <>
                          <span className="font-mono font-semibold">{ring}</span>
                          {can("distribusi", "edit") && <button onClick={() => { setEditRingIndex(idx); setEditRingValue(ring); }} className="ml-1 text-muted-foreground hover:text-primary"><Pencil className="size-3" /></button>}
                          {can("distribusi", "delete") && <button onClick={() => handleDeleteRing(idx)} className="text-muted-foreground hover:text-danger"><Trash2 className="size-3" /></button>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        </div>
      )}
      {deleteDialog}
    </AppShell>
  );
}

export default function DistribusiPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center">Memuat data...</div>}>
      <DistribusiContent />
    </Suspense>
  );
}