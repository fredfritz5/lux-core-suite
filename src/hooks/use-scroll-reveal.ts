import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

// One shared implementation for every "cards fade/rise in as you scroll to
// them" moment — menu cards, facility cards, gallery photos. transform
// (translateY) and opacity only, per the project's motion policy; nothing
// here ever animates layout properties. Respects prefers-reduced-motion by
// skipping straight to the final visible state instead of animating to it.
// Re-runs its stagger whenever `deps` changes (e.g. once real data has
// loaded and the cards actually exist in the DOM) — animating zero cards on
// first render, before a query resolves, would be a no-op anyway.
export function useScrollReveal<T extends HTMLElement>(deps: unknown[] = []) {
  const containerRef = useRef<T>(null);

  useGSAP(
    () => {
      if (!containerRef.current) return;
      const items = containerRef.current.children;
      if (items.length === 0) return;

      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (prefersReducedMotion) {
        gsap.set(items, { opacity: 1, y: 0 });
        return;
      }

      gsap.set(items, { opacity: 0, y: 28 });
      gsap.to(items, {
        opacity: 1,
        y: 0,
        duration: 0.7,
        ease: "power2.out",
        stagger: 0.08,
        scrollTrigger: {
          trigger: containerRef.current,
          start: "top 88%",
          once: true,
        },
      });
    },
    { scope: containerRef, dependencies: deps },
  );

  return containerRef;
}
