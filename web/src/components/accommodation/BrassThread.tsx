import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP);

// The signature element (design plan §2.11, "The Brass Thread"): a 2 px
// brass line down the setup checklist, like the thread through a hotel
// register. Its filled length IS the progress — the share of steps the
// server reports ready. Growth animates `transform: scaleY` only (origin
// top, 600 ms, power2.out), once per change; with prefers-reduced-motion
// it is set to its final length without animation. Decorative to
// assistive technology: the page states the same progress as text in an
// aria-live region.
//
// `orientation="horizontal"` renders the same thread statically as a thin
// progress rule (for the "Setup in progress" banner on later pages).
export function BrassThread({
  fraction,
  orientation = "vertical",
  animate = true,
  className,
}: {
  fraction: number;
  orientation?: "vertical" | "horizontal";
  animate?: boolean;
  className?: string;
}) {
  const fillRef = useRef<HTMLSpanElement>(null);
  const previous = useRef(0);
  const value = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  const vertical = orientation === "vertical";
  const prop = vertical ? "scaleY" : "scaleX";

  useGSAP(
    () => {
      const el = fillRef.current;
      if (!el) return;
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!animate || reduce) {
        gsap.set(el, { [prop]: value });
      } else {
        gsap.fromTo(
          el,
          { [prop]: previous.current },
          { [prop]: value, duration: 0.6, ease: "power2.out" },
        );
      }
      previous.current = value;
    },
    { dependencies: [value, animate, prop] },
  );

  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none block overflow-hidden rounded-full bg-hairline",
        vertical ? "w-[2px]" : "h-[2px] w-full",
        className,
      )}
    >
      <span
        ref={fillRef}
        className="block h-full w-full rounded-full"
        style={{
          background: "var(--gradient-brass)",
          transformOrigin: vertical ? "top" : "left",
          // Server-rendered / pre-hydration state is already the true length.
          transform: vertical ? `scaleY(${value})` : `scaleX(${value})`,
        }}
      />
    </span>
  );
}
