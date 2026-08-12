export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = "left",
}: {
  eyebrow?: string;
  title: string;
  intro?: string;
  align?: "left" | "center";
}) {
  return (
    <div className={`max-w-3xl ${align === "center" ? "mx-auto text-center" : ""}`}>
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h2 className="display-lg mt-4 text-foreground">{title}</h2>
      {intro && <p className="mt-5 text-subtle text-[17px] leading-relaxed max-w-2xl">{intro}</p>}
    </div>
  );
}
