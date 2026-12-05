"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import type { ISeasonalFX } from "seasonalfx";

const effects = {
  winter: { variant: "light", intensity: "moderate" },
  spring: { variant: "softPetals", intensity: "subtle" },
  summer: { variant: "sunDust", intensity: "subtle" },
  autumn: { variant: "maple", intensity: "subtle" },
} as const;

export default function SeasonalEffect({ season }: { season: keyof typeof effects }) {
  const isHome = usePathname() === "/";
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = container.current;
    if (!target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let disposed = false;
    let effect: ISeasonalFX | undefined;
    import("seasonalfx").then(({ createSeasonalFX }) => {
      if (disposed) return;
      effect = createSeasonalFX({
        target, season, seasonConfig: effects, disableOnMobile: false, maxFPS: 24,
      });
      effect.start();
    }).catch((error) => console.error("Impossible de charger l’effet saisonnier", error));

    return () => {
      disposed = true;
      effect?.destroy();
    };
  }, [isHome, season]);

  if (!isHome) return null;
  return <div ref={container} aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 overflow-hidden opacity-60 motion-reduce:hidden" />;
}
