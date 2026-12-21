"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoginModal } from "@/components/login-modal";
import { useData } from "@/lib/context/data-context";
import { isValidSession, readSessionRaw, roleCanUseTenant, parseSessionRole, landingPathForRole } from "@/lib/auth";
import { useTenant } from "@/lib/use-tenant";

export function LoginPageClient() {
  const { users } = useData();
  const tenant = useTenant();
  const router = useRouter();
  const search = useSearchParams();

  useEffect(() => {
    const raw = readSessionRaw();
    const role = parseSessionRole(raw);
    if (raw && isValidSession(raw) && role && roleCanUseTenant(role, tenant)) {
      router.replace(landingPathForRole(role));
    }
  }, [router, tenant]);

  // /login?tenant=kokowheels keeps URL stable for Vercel.
  const hint = search.get("tenant");

  return (
    <main className="min-h-screen bg-background">
      <LoginModal users={users} forceShow />
      {hint ? <span className="sr-only">tenant:{hint}</span> : null}
    </main>
  );
}
