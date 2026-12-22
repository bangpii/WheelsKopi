import { RadarErrorPage } from "@/components/error/radar-error";

export default function BranchNotFoundPage() {
  return (
    <RadarErrorPage
      code="404"
      title="Cabang tidak ditemukan"
      description="Website cabang ini tidak terdaftar atau sudah dihapus. Periksa kembali alamatnya atau hubungi Administrator WheelsKopi."
      showNavigation={false}
      showPrimaryAction={false}
      showReload
    />
  );
}
