import { redirect } from "next/navigation";

export default async function TenantLoginRedirect({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  const { tenant } = await params;
  redirect(`/login?tenant=${encodeURIComponent(tenant)}`);
}
