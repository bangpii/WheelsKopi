import { Suspense } from "react";
import { MekanikHome } from "@/mekanik/mekanik-home";

interface MekanikPageProps {
  searchParams: Promise<{ q?: string | string[] }>;
}

export default function MekanikPage({ searchParams }: MekanikPageProps) {
  return (
    <Suspense fallback={<MekanikHome />}>
      <MekanikHomeWithSearch searchParams={searchParams} />
    </Suspense>
  );
}

async function MekanikHomeWithSearch({ searchParams }: MekanikPageProps) {
  const params = await searchParams;
  const initialQuery = typeof params.q === "string" ? params.q : "";

  return <MekanikHome initialQuery={initialQuery} />;
}
