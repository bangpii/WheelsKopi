/**
 * Katalog mobil gabungan (Merek + Model dalam satu daftar) untuk form Sellout
 * dan Library Cars.
 *
 * Sumber data:
 *  1. API global NHTSA vPIC (lewat route /api/catalog/cars?all=1)
 *  2. Daftar model populer pasar Indonesia (di bawah), karena NHTSA hanya
 *     memuat mobil pasar Amerika dan tidak punya Avanza, Xenia, Brio, dll.
 *
 * File ini murni (tanpa React) sehingga dipakai oleh route server dan client.
 */

/** Merek umum. Dipakai memisahkan "Land Rover Defender" => merek "Land Rover". */
export const KNOWN_BRANDS: string[] = [
  "Toyota", "Honda", "Daihatsu", "Suzuki", "Mitsubishi", "Nissan", "Datsun", "Hyundai", "Kia",
  "Wuling", "Mazda", "BMW", "Mercedes-Benz", "Mercedes Benz", "Audi", "Volkswagen", "Volvo",
  "Peugeot", "Renault", "Lexus", "Subaru", "Isuzu", "Ford", "Chevrolet", "Jeep", "Tesla", "BYD",
  "Chery", "MG", "DFSK", "Proton", "Perodua", "Porsche", "Ferrari", "Lamborghini", "Maserati",
  "Jaguar", "Land Rover", "Mini", "Fiat", "Citroen", "Haval", "Alfa Romeo", "Aston Martin",
  "Bentley", "Rolls-Royce", "Rolls Royce", "Great Wall", "Genesis", "Infiniti", "Acura", "Buick",
  "Cadillac", "Chrysler", "Dodge", "GMC", "Lincoln", "Ram", "Opel", "Skoda", "Seat", "Smart",
  "SsangYong", "Tata", "Mahindra", "Hino", "Geely", "Jetour", "Changan", "Neta", "Ora", "Aion",
  "Lotus", "McLaren", "Bugatti", "Polestar", "GWM", "Zotye", "Hummer", "Pontiac", "Saab",
];

/** Model populer pasar Indonesia, dikelompokkan per merek. */
export const INDONESIA_MODELS: Record<string, string[]> = {
  Toyota: [
    "Avanza", "Avanza Veloz", "Veloz", "Rush", "Raize", "Agya", "Calya", "Kijang Innova", "Innova",
    "Innova Zenix", "Fortuner", "Yaris", "Vios", "Corolla Altis", "Corolla Cross", "Camry",
    "Alphard", "Vellfire", "Hiace", "Hilux", "Land Cruiser", "Sienta", "Etios Valco", "Starlet",
    "Kijang Kapsul", "Kijang Super", "Great Corolla", "Cayla", "Voxy", "Dyna",
  ],
  Honda: [
    "Brio", "Brio RS", "Brio Satya", "Jazz", "City", "City Hatchback", "Civic", "Civic Turbo",
    "HR-V", "CR-V", "BR-V", "WR-V", "Mobilio", "Freed", "Accord", "Odyssey", "Stream", "Amaze",
  ],
  Daihatsu: [
    "Xenia", "Terios", "Ayla", "Sigra", "Gran Max", "Luxio", "Sirion", "Rocky", "Taft", "Feroza",
    "Zebra", "Espass", "Ceria", "Charade", "Granmax Pick Up", "Gran Max MPV",
  ],
  Suzuki: [
    "Ertiga", "XL7", "Baleno", "Ignis", "Swift", "APV", "Carry", "Karimun", "Karimun Wagon R",
    "Jimny", "S-Presso", "Grand Vitara", "SX4", "Splash", "Futura", "Escudo", "Katana",
  ],
  Mitsubishi: [
    "Xpander", "Xpander Cross", "Pajero Sport", "Triton", "L300", "Outlander Sport", "Mirage",
    "Colt T120SS", "Eclipse Cross", "Lancer", "Kuda", "Strada",
  ],
  Nissan: [
    "Livina", "Grand Livina", "March", "Juke", "X-Trail", "Serena", "Terrano", "Navara", "Evalia",
    "Kicks", "Almera", "Datsun Go", "Sentra", "Teana",
  ],
  Hyundai: [
    "Creta", "Stargazer", "Stargazer X", "Ioniq 5", "Ioniq 6", "Santa Fe", "Palisade", "Tucson",
    "Kona", "Staria", "H-1", "Atoz", "i20", "Accent", "Avega", "Grand i10", "Elantra",
  ],
  Kia: ["Seltos", "Sonet", "Carens", "Carnival", "Sportage", "Picanto", "Rio", "Sorento", "EV6", "Sephia"],
  Wuling: ["Confero", "Cortez", "Almaz", "Air EV", "Binguo EV", "Cloud EV", "Formo", "Alvez"],
  Mazda: ["Mazda2", "Mazda3", "Mazda6", "CX-3", "CX-5", "CX-30", "CX-60", "MX-5", "Biante", "Tribute", "323"],
  Isuzu: ["Panther", "Elf", "D-Max", "MU-X", "Traga", "Giga", "Phanter Touring"],
  Chevrolet: ["Spin", "Trax", "Captiva", "Orlando", "Aveo", "Zafira", "Colorado"],
  Ford: ["Ranger", "Everest", "EcoSport", "Fiesta", "Focus", "Escape", "Mustang"],
  BYD: ["Atto 3", "Dolphin", "Seal", "M6", "Seagull", "Sealion 7"],
  Chery: ["Omoda 5", "Tiggo 7 Pro", "Tiggo 8 Pro", "Tiggo Cross", "QQ"],
  MG: ["MG 4 EV", "MG ZS EV", "MG HS", "MG 5", "MG 3", "MG VS"],
  "Mercedes-Benz": ["C-Class", "E-Class", "S-Class", "A-Class", "GLA", "GLC", "GLE", "CLA", "G-Class", "Sprinter"],
  BMW: ["320i", "325i", "520i", "X1", "X3", "X5", "M3", "M5", "118i", "218i", "i4", "iX"],
  Volkswagen: ["Golf", "Polo", "Tiguan", "Beetle", "Caravelle", "Scirocco", "Touran", "Passat"],
  Audi: ["A3", "A4", "A6", "Q3", "Q5", "Q7", "TT"],
  Peugeot: ["206", "207", "307", "308", "3008", "5008", "2008"],
  Renault: ["Kwid", "Triber", "Duster", "Kiger", "Koleos", "Captur"],
};

export interface CarSplit {
  merk: string;
  type: string;
}

function collapse(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Pisahkan teks "Merek + Model" menjadi merek dan tipe.
 * Merek dikenali dari daftar merek umum (yang terpanjang menang, sehingga
 * "Land Rover Defender" => Land Rover + Defender). Merek tak dikenal memakai
 * kata pertama sebagai merek.
 */
export function splitCarText(text: string): CarSplit {
  const clean = collapse(text);

  if (!clean) return { merk: "", type: "" };

  const lower = clean.toLowerCase();
  let best = "";

  for (const brand of KNOWN_BRANDS) {
    const b = brand.toLowerCase();

    if (
      (lower === b || lower.startsWith(`${b} `)) &&
      brand.length > best.length
    ) {
      best = brand;
    }
  }

  if (best) {
    return {
      merk: clean.slice(0, best.length),
      type: collapse(clean.slice(best.length)),
    };
  }

  const space = clean.indexOf(" ");

  if (space < 0) return { merk: clean, type: "" };

  return { merk: clean.slice(0, space), type: collapse(clean.slice(space + 1)) };
}

/** Gabungkan merek dan tipe untuk ditampilkan: "Toyota Avanza". */
export function joinCarText(merk: string, type: string): string {
  return collapse(`${merk ?? ""} ${type ?? ""}`);
}

/** Daftar "Merek Model" dari model populer Indonesia. */
export function indonesiaCarOptions(): string[] {
  const out: string[] = [];

  for (const [brand, models] of Object.entries(INDONESIA_MODELS)) {
    out.push(brand);

    for (const model of models) out.push(`${brand} ${model}`);
  }

  return out;
}

/** Hilangkan duplikat (tanpa peduli huruf besar/kecil) lalu urutkan. */
export function dedupeCarOptions(options: string[]): string[] {
  const seen = new Map<string, string>();

  for (const raw of options) {
    const value = collapse(raw);

    if (!value) continue;

    const key = value.toLowerCase();

    if (!seen.has(key)) seen.set(key, value);
  }

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

/**
 * Cari di daftar gabungan. Semua kata yang diketik harus ada (urutan bebas),
 * jadi "avanza toyota" atau "toy ava" sama-sama menemukan "Toyota Avanza".
 * Hasil yang diawali kata ketikan ditaruh paling atas.
 */
export function searchCarOptions(
  options: string[],
  query: string,
  limit = 60,
): string[] {
  const tokens = collapse(query).toLowerCase().split(" ").filter(Boolean);

  if (tokens.length === 0) return options.slice(0, limit);

  const starts: string[] = [];
  const contains: string[] = [];
  const first = tokens.join(" ");

  for (const option of options) {
    const lower = option.toLowerCase();

    if (!tokens.every((token) => lower.includes(token))) continue;

    if (lower.startsWith(first)) starts.push(option);
    else contains.push(option);

    if (starts.length >= limit) break;
  }

  return [...starts, ...contains].slice(0, limit);
}

let cachedOptions: Promise<string[]> | null = null;

/** Muat daftar gabungan sekali per sesi browser (cache di memori). */
export function loadCarOptions(): Promise<string[]> {
  if (cachedOptions) return cachedOptions;

  cachedOptions = fetch("/api/catalog/cars?all=1")
    .then((res) => {
      if (!res.ok) throw new Error("katalog gagal");

      return res.json() as Promise<{ data?: Array<{ name: string }> }>;
    })
    .then((json) =>
      dedupeCarOptions([
        ...(json.data ?? []).map((row) => row.name),
        ...indonesiaCarOptions(),
      ]),
    )
    .catch(() => {
      // Jaringan/API gagal: tetap bisa memilih dari daftar lokal.
      cachedOptions = null;

      return dedupeCarOptions(indonesiaCarOptions());
    });

  return cachedOptions;
}