import { getDemoStateSnapshot } from "@/lib/demo-store";
import { CheckoutCrmDashboard } from "@/components/CheckoutCrmDashboard";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialState = getDemoStateSnapshot();
  return <CheckoutCrmDashboard initialState={initialState} />;
}
