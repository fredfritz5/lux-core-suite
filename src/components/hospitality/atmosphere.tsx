import bgLobby from "@/assets/bg-lobby.jpg";
import bgCorridor from "@/assets/bg-corridor.jpg";
import bgSkyline from "@/assets/bg-skyline.jpg";

const map = {
  lobby: bgLobby,
  corridor: bgCorridor,
  skyline: bgSkyline,
} as const;

export function Atmosphere({
  variant = "lobby",
  intensity = 0.06,
}: {
  variant?: keyof typeof map;
  intensity?: number;
}) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
      <img
        src={map[variant]}
        alt=""
        width={1920}
        height={1080}
        loading="eager"
        className="absolute inset-0 h-full w-full scale-110 object-cover blur-2xl"
        style={{ opacity: intensity, filter: "saturate(0.5)" }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-background/85 via-background/92 to-background" />
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at top, color-mix(in oklab, var(--primary) 5%, transparent), transparent 60%)",
        }}
      />
    </div>
  );
}
