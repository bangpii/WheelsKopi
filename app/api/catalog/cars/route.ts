import { NextResponse } from "next/server";
import { dedupeCarOptions, indonesiaCarOptions } from "@/lib/car-catalog";

type NhtsaMake = { Make_ID: number; Make_Name: string };
type NhtsaModel = { Model_ID: number; Model_Name: string };

const NHTSA_TIMEOUT_MS = 8000;

const FALLBACK_MAKES = [
  "Toyota","Honda","Daihatsu","Suzuki","Mitsubishi","Nissan","Hyundai","Kia","Wuling","Mazda",
  "BMW","Mercedes-Benz","Audi","Volkswagen","Volvo","Peugeot","Renault","Lexus","Subaru","Isuzu",
  "Ford","Chevrolet","Jeep","Tesla","BYD","Chery","MG","DFSK","Proton","Perodua",
  "Porsche","Ferrari","Lamborghini","Maserati","Jaguar","Land Rover","Mini","Fiat","Citroen","Haval",
];

/** NHTSA menulis merek huruf besar semua ("TOYOTA"); rapikan, singkatan pendek tetap kapital. */
function prettyMake(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");

  if (clean.length <= 3 || clean !== clean.toUpperCase()) return clean;

  return clean.replace(
    /[A-Za-z]+/g,
    (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
  );
}

async function fetchModels(make: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMake/${encodeURIComponent(make)}?format=json`,
      {
        next: { revalidate: 86400 },
        signal: AbortSignal.timeout(NHTSA_TIMEOUT_MS),
      },
    );

    if (!res.ok) return [];

    const json = (await res.json()) as { Results?: NhtsaModel[] };

    return (json.Results || []).map((r) => r.Model_Name).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Daftar gabungan "Merek" dan "Merek Model" untuk kolom pilih mobil di form
 * Sellout. Model diambil dari NHTSA untuk merek-merek yang dipakai bengkel,
 * ditambah model populer Indonesia (lib/car-catalog.ts).
 */
async function combinedCatalog(): Promise<string[]> {
  let globalMakes: string[] = [];

  try {
    const res = await fetch(
      "https://vpic.nhtsa.dot.gov/api/vehicles/GetMakesForVehicleType/car?format=json",
      {
        next: { revalidate: 86400 },
        signal: AbortSignal.timeout(NHTSA_TIMEOUT_MS),
      },
    );

    if (res.ok) {
      const json = (await res.json()) as { Results?: NhtsaMake[] };

      globalMakes = (json.Results || []).map((r) => prettyMake(r.Make_Name)).filter(Boolean);
    }
  } catch {
    globalMakes = [];
  }

  const perMake = await Promise.all(
    FALLBACK_MAKES.map(async (make) => {
      const models = await fetchModels(make);

      return models.map((model) => `${make} ${model}`);
    }),
  );

  return dedupeCarOptions([
    ...FALLBACK_MAKES,
    ...globalMakes,
    ...perMake.flat(),
    ...indonesiaCarOptions(),
  ]);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const make = (searchParams.get("make") || "").trim();
  const q = (searchParams.get("q") || "").trim().toLowerCase();

  if (searchParams.get("all")) {
    const names = await combinedCatalog();

    return NextResponse.json({
      source: "nhtsa-vpic+local",
      updatedAt: new Date().toISOString(),
      data: names.map((name) => ({ name })),
    });
  }

  try {
    if (make) {
      const res = await fetch(
        `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMake/${encodeURIComponent(make)}?format=json`,
        {
          next: { revalidate: 3600 },
          signal: AbortSignal.timeout(NHTSA_TIMEOUT_MS),
        },
      );
      if (!res.ok) throw new Error("nhtsa failed");
      const json = (await res.json()) as { Results?: NhtsaModel[] };
      const models = Array.from(
        new Set((json.Results || []).map((r) => r.Model_Name).filter(Boolean)),
      )
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 500)
        .map((name) => ({ name }));
      return NextResponse.json({ source: "nhtsa-vpic", make, data: models });
    }

    const res = await fetch(
      "https://vpic.nhtsa.dot.gov/api/vehicles/GetMakesForVehicleType/car?format=json",
      {
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(NHTSA_TIMEOUT_MS),
      },
    );
    if (!res.ok) throw new Error("nhtsa failed");
    const json = (await res.json()) as { Results?: NhtsaMake[] };
    let makes = Array.from(
      new Set((json.Results || []).map((r) => r.Make_Name).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b));

    // NHTSA kadang menjawab 200 tetapi kosong: anggap gagal agar memakai daftar cadangan.
    if (makes.length === 0) throw new Error("nhtsa returned empty makes");

    if (q) makes = makes.filter((m) => m.toLowerCase().includes(q));
    return NextResponse.json({
      source: "nhtsa-vpic",
      updatedAt: new Date().toISOString(),
      data: makes.slice(0, 800).map((name) => ({ name })),
    });
  } catch {
    let makes = FALLBACK_MAKES;
    if (q) makes = makes.filter((m) => m.toLowerCase().includes(q));
    return NextResponse.json({
      source: "fallback",
      updatedAt: new Date().toISOString(),
      data: makes.map((name) => ({ name })),
    });
  }
}