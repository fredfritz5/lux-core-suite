import { Link } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";

// No fabricated address/phone/email/social links — this project has no
// backing data field for any of those yet (Tenant/Property carry only a
// name today). Real contact details are worth adding as a proper field
// later; until then, a generic "get in touch" link to /contact is honest,
// a specific fake street address is not.
export function SiteFooter({ propertyName }: { propertyName: string }) {
  return (
    <footer className="bg-[#12241d] text-white/85">
      <div className="container-luxe py-24">
        <div className="grid gap-16 lg:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <span className="font-display text-3xl text-white">{propertyName}</span>
            <p className="mt-6 max-w-sm text-white/60 leading-relaxed">
              Book directly with the property — real-time availability, instant confirmation, and
              settlement via M-Pesa or card, with no third-party booking fees.
            </p>
          </div>

          <div>
            <div className="eyebrow !text-white/60">Explore</div>
            <ul className="mt-6 space-y-3">
              {[
                ["Rooms & Suites", "/rooms"],
                ["Dining", "/dining"],
                ["Spa & Wellness", "/spa"],
                ["Experiences", "/experiences"],
                ["Weddings & Events", "/weddings"],
                ["Gallery", "/gallery"],
              ].map(([label, to]) => (
                <li key={label}>
                  <Link to={to} className="link-underline text-white/80 hover:text-white">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="eyebrow !text-white/60">Guest</div>
            <ul className="mt-6 space-y-3">
              {[
                ["Reservations", "/booking"],
                ["My Account", "/account"],
                ["Get in Touch", "/contact"],
              ].map(([label, to]) => (
                <li key={label}>
                  <Link to={to} className="link-underline text-white/80 hover:text-white">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
            <Link
              to="/contact"
              className="mt-6 inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"
            >
              <MessageCircle className="h-4 w-4" /> Questions? Reach the property directly
            </Link>
          </div>
        </div>

        <div className="luxe-hairline mt-16 !bg-white/10" />
        <div className="mt-8 flex flex-col md:flex-row justify-between gap-4 text-sm text-white/50">
          <span>
            © {new Date().getFullYear()} {propertyName}. Powered by Hospitality Core.
          </span>
        </div>
      </div>
    </footer>
  );
}
