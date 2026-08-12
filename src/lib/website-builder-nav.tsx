import {
  Contact as ContactIcon,
  Palette,
  Globe,
  Image,
  LayoutTemplate,
  Search,
  Settings2,
  Share2,
  ShieldAlert,
  Sparkles,
  Type,
  UtensilsCrossed,
  Waves,
  BedDouble,
  Building2,
} from "lucide-react";
import type { ReactNode } from "react";

export type WebsiteBuilderModuleKey =
  | "brand"
  | "homepage"
  | "rooms"
  | "facilities"
  | "dining"
  | "spa"
  | "gallery"
  | "experiences"
  | "contact"
  | "booking"
  | "theme"
  | "seo"
  | "social"
  | "domain"
  | "advanced";

export interface WebsiteBuilderNavEntry {
  key: WebsiteBuilderModuleKey;
  label: string;
  icon: ReactNode;
  connected: boolean;
}

// `connected: true` means this module reads/writes real backend data today
// (reusing the same endpoints as the existing Content/Settings pages);
// `false` means it's UI-only scaffolding — see NotConnectedNotice.
export const WEBSITE_BUILDER_NAV: WebsiteBuilderNavEntry[] = [
  {
    key: "brand",
    label: "Brand Identity",
    icon: <Palette className="h-4 w-4" />,
    connected: false,
  },
  {
    key: "homepage",
    label: "Homepage",
    icon: <LayoutTemplate className="h-4 w-4" />,
    connected: true,
  },
  {
    key: "rooms",
    label: "Rooms Display",
    icon: <BedDouble className="h-4 w-4" />,
    connected: false,
  },
  {
    key: "facilities",
    label: "Facilities",
    icon: <Building2 className="h-4 w-4" />,
    connected: false,
  },
  {
    key: "dining",
    label: "Dining",
    icon: <UtensilsCrossed className="h-4 w-4" />,
    connected: false,
  },
  { key: "spa", label: "Spa", icon: <Waves className="h-4 w-4" />, connected: false },
  { key: "gallery", label: "Gallery", icon: <Image className="h-4 w-4" />, connected: true },
  {
    key: "experiences",
    label: "Experiences",
    icon: <Sparkles className="h-4 w-4" />,
    connected: false,
  },
  { key: "contact", label: "Contact", icon: <ContactIcon className="h-4 w-4" />, connected: true },
  {
    key: "booking",
    label: "Booking Settings",
    icon: <Settings2 className="h-4 w-4" />,
    connected: false,
  },
  { key: "theme", label: "Theme", icon: <Type className="h-4 w-4" />, connected: false },
  { key: "seo", label: "SEO", icon: <Search className="h-4 w-4" />, connected: false },
  { key: "social", label: "Social Links", icon: <Share2 className="h-4 w-4" />, connected: false },
  { key: "domain", label: "Domain", icon: <Globe className="h-4 w-4" />, connected: true },
  {
    key: "advanced",
    label: "Advanced",
    icon: <ShieldAlert className="h-4 w-4" />,
    connected: false,
  },
];
