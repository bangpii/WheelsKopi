import { redirect } from "next/navigation";

// Menu lama sudah digabung; bookmark lama diarahkan ke halaman barunya.
export default function Page() {
  redirect("/transaction/daily-spend");
}
