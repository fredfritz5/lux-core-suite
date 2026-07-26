import { useState } from "react";
import { Facebook, Instagram, MessageCircle, Music2, Twitter } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NotConnectedNotice } from "./NotConnectedNotice";

const FIELDS = [
  { key: "instagram", label: "Instagram", icon: Instagram, placeholder: "https://instagram.com/yourhotel" },
  { key: "facebook", label: "Facebook", icon: Facebook, placeholder: "https://facebook.com/yourhotel" },
  { key: "twitter", label: "X / Twitter", icon: Twitter, placeholder: "https://x.com/yourhotel" },
  { key: "tiktok", label: "TikTok", icon: Music2, placeholder: "https://tiktok.com/@yourhotel" },
  { key: "whatsapp", label: "WhatsApp", icon: MessageCircle, placeholder: "+254 700 000 000" },
] as const;

export function SocialLinksModule() {
  const [values, setValues] = useState<Record<string, string>>({});

  return (
    <div className="grid gap-6">
      <NotConnectedNotice />
      <div className="grid gap-4 max-w-md">
        {FIELDS.map(({ key, label, icon: Icon, placeholder }) => (
          <div key={key}>
            <Label className="flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" /> {label}</Label>
            <Input
              className="mt-1.5"
              value={values[key] ?? ""}
              onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
              placeholder={placeholder}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
