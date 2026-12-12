import { Suspense } from "react";
import { PelangganHome } from "@/pelanggan/pelanggan-home";

interface PelangganPageProps {
  searchParams: Promise<{ q?: string | string[] }>;
}

export default function PelangganPage({ searchParams }: PelangganPageProps) {
  return (
    <Suspense fallback={<PelangganHome />}>
      <PelangganHomeWithSearch searchParams={searchParams} />
    </Suspense>
  );
}

async function PelangganHomeWithSearch({ searchParams }: PelangganPageProps) {
  const params = await searchParams;
  const initialQuery = typeof params.q === "string" ? params.q : "";

  return <PelangganHome initialQuery={initialQuery} />;
}
