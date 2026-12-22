import { copy } from "./copy.js";
import { formatDay, formatTier } from "./format.js";
import { renderHallSvg } from "./hall-svg.js";
import { PICTURE_WIDTH, svgToPng } from "./png.js";
import type { HuntObservation } from "./runner.js";

export function renderPhotos(keys: string[], observation: HuntObservation, theatreNames: Record<string, string>): Map<string, Uint8Array> {
  const photos = new Map<string, Uint8Array>();
  for (const key of keys) {
    const detail = observation.details.get(key);
    const observed = observation.round.showings.find((item) => item.showing.key === key);
    if (!detail || !observed) continue;
    const { showing } = observed;
    const svg = renderHallSvg(detail.hall, detail.occupancy, detail.analysis, detail.rule, {
      title: showing.movie.title,
      subtitle: copy.hall.subtitle(theatreNames[showing.theatreSlug] ?? showing.theatreSlug, showing.room, formatDay(showing.day), showing.time),
      labels: copy.hall.labels,
      formatTier,
      theme: "dark",
      tiers: detail.tiers,
    });
    photos.set(key, svgToPng(svg, { width: PICTURE_WIDTH }));
  }
  return photos;
}
