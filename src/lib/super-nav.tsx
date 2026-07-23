import { CreditCard, Gauge } from "lucide-react";

export const SUPER_NAV = [
  { label: "Tenants", to: "/super", icon: <Gauge className="h-4 w-4" /> },
  { label: "Billing", to: "/super/billing", icon: <CreditCard className="h-4 w-4" /> },
];
