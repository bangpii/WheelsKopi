"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { fetchJson } from "@/lib/api";

type Store = { id: string; name: string; ips: string[]; active: boolean; text: string };
type Role = { id: string; name: string; locked: boolean };
type Settings = { myIp: string; stores: Omit<Store, "text">[]; roles: Role[] };

const splitIps = (text: string) => text.split(/[\s,]+/).filter(Boolean);
const message = (error: unknown) => (error instanceof Error ? error.message : "Terjadi kesalahan.");

export default function KunciTokoPage() {
  const [stores, setStores] = useState<Store[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [myIp, setMyIp] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    fetchJson<Settings>("/api/v1/store-lock/settings")
      .then((data) => {
        setStores(data.stores.map((s) => ({ ...s, text: s.ips.join(", ") })));
        setRoles(data.roles);
        setMyIp(data.myIp);
        setReady(true);
      })
      .catch((error) => setNotice(message(error)));
  }, []);

  const patch = (id: string, change: Partial<Store>) =>
    setStores((current) => current.map((s) => (s.id === id ? { ...s, ...change } : s)));

  const save = async () => {
    setSaving(true);
    setNotice("");
    try {
      await fetchJson("/api/v1/store-lock/settings", {
        method: "PUT",
        body: JSON.stringify({
          stores: stores.map((s) => ({ id: s.id, ips: splitIps(s.text), active: s.active })),
          roleIds: roles.filter((r) => r.locked).map((r) => r.id),
        }),
      });
      setNotice("Pengaturan tersimpan.");
    } catch (error) {
      setNotice(message(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <header>
          <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Master Management</p>
          <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Kunci Jaringan Toko</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Role yang dicentang hanya bisa membuat, mengedit, dan menghapus Sellout dari IP tokonya.
            IP koneksi kamu saat ini: <span className="font-mono text-foreground">{myIp || "-"}</span>
          </p>
        </header>

        <section className="surface p-4">
          <h2 className="font-display font-semibold">Role yang dikunci</h2>
          <div className="mt-3 flex flex-wrap gap-4">
            {roles.map((role) => (
              <label key={role.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={role.locked}
                  onChange={(event) =>
                    setRoles((current) => current.map((r) => (r.id === role.id ? { ...r, locked: event.target.checked } : r)))
                  }
                />
                {role.name}
              </label>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          {stores.map((store) => (
            <div key={store.id} className="surface flex flex-col gap-3 p-4 md:flex-row md:items-center">
              <p className="font-medium md:w-56">{store.name}</p>
              <input
                value={store.text}
                onChange={(event) => patch(store.id, { text: event.target.value })}
                placeholder="IP publik, pisahkan dengan koma"
                aria-label={`IP ${store.name}`}
                className="w-full flex-1 rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
              />
              <button
                type="button"
                onClick={() => patch(store.id, { text: [...new Set([...splitIps(store.text), myIp])].join(", ") })}
                className="rounded-xl border border-border px-3 py-2 text-sm font-semibold"
              >
                Pakai IP saya
              </button>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={store.active} onChange={(event) => patch(store.id, { active: event.target.checked })} />
                <Lock className="size-4" /> Aktif
              </label>
            </div>
          ))}
        </section>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={save}
            disabled={!ready || saving}
            className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {saving ? "Menyimpan..." : "Simpan"}
          </button>
          <p role="status" className="text-sm text-muted-foreground">{notice}</p>
        </div>
      </div>
    </AppShell>
  );
}
