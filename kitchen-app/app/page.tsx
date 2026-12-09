import { redirect } from "next/navigation";
import { KitchenApp } from "@/components/kitchen-app";
import { hasValidSession } from "@/lib/session";

export default async function HomePage() {
  if (!(await hasValidSession())) redirect("/login");
  return <KitchenApp />;
}
