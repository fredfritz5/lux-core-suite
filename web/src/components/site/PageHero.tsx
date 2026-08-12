export function PageHero({
  eyebrow,
  title,
  intro,
  image,
}: {
  eyebrow: string;
  title: string;
  intro?: string;
  image: string;
}) {
  return (
    <section className="relative h-[70svh] min-h-[520px] overflow-hidden">
      <img
        src={image}
        alt=""
        className="absolute inset-0 h-full w-full object-cover ken-burns"
        fetchPriority="high"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-black/60" />
      <div className="relative z-10 h-full container-page flex flex-col justify-end pb-20">
        <div className="max-w-3xl reveal">
          <div className="eyebrow !text-white/80">{eyebrow}</div>
          <h1 className="mt-5 display-xl text-white">{title}</h1>
          {intro && <p className="mt-6 max-w-xl text-white/85 text-lg leading-relaxed">{intro}</p>}
        </div>
      </div>
    </section>
  );
}
