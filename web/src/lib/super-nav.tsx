import { Blocks, CreditCard, Gauge } from "lucide-react";

export const SUPER_NAV = [
  { label: "Tenants", to: "/platform", icon: <Gauge className="h-4 w-4" /> },
  { label: "Business Units", to: "/platform/business-units", icon: <Blocks className="h-4 w-4" /> },
  { label: "Billing", to: "/platform/billing", icon: <CreditCard className="h-4 w-4" /> },
];
