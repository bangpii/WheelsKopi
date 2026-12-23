import { redirect } from "next/navigation";

// Halaman Kerja sudah dihapus. Bookmark lama diarahkan ke Invoice.
export default function WorkPage() {
  redirect("/transaction/invoice");
}
