import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { usePropertyName } from "@/hooks/use-property-name";
import { getPublicFooter } from "@/lib/api/public";

export function SiteFooter() {
  const { tenantSlug } = useParams({ strict: false }) as { tenantSlug?: string };
  const propertyName = usePropertyName();
  const footer = useQuery({ queryKey: ["public-cms", "footer"], queryFn: getPublicFooter });
  const guest = (path: string) => `/${tenantSlug}/guest${path}`;

  return (
    <footer className="bg-ink text-white">
      <div className="container-page py-24">
        <div className="grid gap-16 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <div className="font-display text-3xl">{propertyName}</div>
            <p className="mt-6 max-w-sm text-white/60 leading-relaxed">
              {footer.data?.tagline ||
                "Book directly with the property — real-time availability, instant confirmation, and settlement via M-Pesa, with no third-party booking fees."}
            </p>
            {(footer.data?.contactEmail || footer.data?.contactPhone) && (
              <div className="mt-6 space-y-1 text-[14px] text-white/60">
                {footer.data?.contactEmail && <div>{footer.data.contactEmail}</div>}
                {footer.data?.contactPhone && <div>{footer.data.contactPhone}</div>}
              </div>
            )}
          </div>

          <FooterCol
            title="Stay"
            links={[
              ["Rooms & Suites", guest("/rooms")],
              ["Book Now", guest("/book")],
              ["Experiences", guest("/experiences")],
              ["Group Bookings", guest("/contact")],
            ]}
          />
          <FooterCol
            title="Experience"
            links={[
              ["Dining", guest("/dining")],
              ["Spa", guest("/spa")],
              ["Facilities", guest("/facilities")],
            ]}
          />
          <FooterCol
            title="Info"
            links={[
              ["Policies", guest("/policies")],
              ["FAQ", guest("/faq")],
              ["Guest Portal", "/account"],
            ]}
          />
        </div>

        <div className="mt-20 pt-8 border-t border-white/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-[13px] text-white/50">
          <div>
            © {new Date().getFullYear()} {propertyName}. Powered by Hospitality Core.
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <div className="eyebrow text-white/60 !text-white/60">{title}</div>
      <ul className="mt-6 space-y-3">
        {links.map(([label, to]) => (
          <li key={label}>
            <Link to={to} className="text-white/80 hover:text-white transition text-[15px]">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
