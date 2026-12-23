import { isSellable, seatState } from "./seats.js";
import type {
  Hall,
  HallLabels,
  HallLegendItem,
  HallRenderOptions,
  PriceTier,
  Occupancy,
  Seat,
  SeatAnalysis,
  SeatRule,
  SeatState,
  ThemeName,
} from "./types.js";

type PaletteKey = SeatState | "background" | "text" | "muted" | "screen" | "zone";

export const HALL_PALETTE: Record<ThemeName, Record<PaletteKey, string>> = {
  dark: {
    background: "#121014",
    text: "#f4efe6",
    muted: "#9a9087",
    screen: "#e8e0d4",
    free: "#2fbf71",
    sold: "#c0392b",
    blocked: "#7f6f66",
    reserved: "#4b4540",
    accessible: "#3b82f6",
    best: "#f5c518",
    zone: "#f5c518",
  },
  light: {
    background: "#faf7f2",
    text: "#1c1917",
    muted: "#6b625a",
    screen: "#3f3a36",
    free: "#1f9d55",
    sold: "#b91c1c",
    blocked: "#a8a29e",
    reserved: "#d6d3d1",
    accessible: "#2563eb",
    best: "#d4a017",
    zone: "#b8860b",
  },
};

const DARK_TEXT_STATES: Record<ThemeName, SeatState[]> = {
  dark: ["free", "best"],
  light: ["blocked", "reserved", "best"],
};
export const TIER_PALETTE: Record<ThemeName, string[]> = {
  dark: ["#f472b6", "#22d3ee", "#e5e7eb"],
  light: ["#a21caf", "#0891b2", "#374151"],
};
const TIER_INK_DARK: Record<ThemeName, boolean> = { dark: true, light: false };

interface TierPaint {
  tier: PriceTier;
  color: string;
  darkInk: boolean;
}

function tierPaints(hall: Hall, rule: SeatRule, tiers: PriceTier[], theme: ThemeName): TierPaint[] {
  const sectors = new Set(hall.seats.filter((seat) => isSellable(seat, rule.sellableTypes)).map((seat) => seat.sector));
  const shown = tiers.filter((tier) => sectors.has(tier.sector)).sort((a, b) => a.price - b.price);
  if (shown.length < 2) return [];
  const extra = TIER_PALETTE[theme];
  return shown.map((tier, index) =>
    index === 0
      ? { tier, color: HALL_PALETTE[theme].free, darkInk: DARK_TEXT_STATES[theme].includes("free") }
      : { tier, color: extra[Math.min(index, extra.length) - 1] as string, darkInk: TIER_INK_DARK[theme] },
  );
}

const DARK_INK = "#121014";
const LIGHT_INK = "#faf7f2";

const CELL = 32;
const GAP = 4;
const PITCH = CELL + GAP;
const MARGIN = 24;
const COMPACT_MARGIN = 8;
const LETTER_WIDTH = 22;
const MIN_WIDTH = 560;
const HEADER_HEIGHT = 84;
const COMPACT_HEADER_HEIGHT = 16;
const SCREEN_HEIGHT = 48;
const LEGEND_ROW_HEIGHT = 28;
const LEGEND_MAX_COLUMNS = 4;
const LEGEND_CHARACTER_WIDTH = 7;
const LEGEND_GAP = 20;
const SWATCH = 16;
const SWATCH_RADIUS = 4;
const TEXT_OFFSET = SWATCH + 8;
const LEGEND_STATES = ["free", "sold", "blocked", "reserved", "accessible", "best"] as const;
const TITLE_FONT = "Bebas Neue, sans-serif";
const BODY_FONT = "Barlow, sans-serif";

interface Bounds {
  minRow: number;
  minColumn: number;
  maxColumn: number;
}

interface LegendEntry {
  colors: string[];
  text: string;
  outline: boolean;
}

export function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function attrs(values: Record<string, string | number>): string {
  return Object.entries(values)
    .map(([name, value]) => `${name}="${escapeXml(String(value))}"`)
    .join(" ");
}

function textElement(
  content: string,
  values: Record<string, string | number>,
): string {
  return `<text ${attrs(values)}>${escapeXml(content)}</text>`;
}

function hallBounds(hall: Hall): Bounds {
  const rows = hall.seats.map((seat) => seat.row);
  const columns = hall.seats.map((seat) => seat.column);
  return {
    minRow: Math.min(...rows),
    minColumn: Math.min(...columns),
    maxColumn: Math.max(...columns),
  };
}

function rowLabels(hall: Hall): Map<number, string> {
  const counts = new Map<number, Map<string, number>>();
  for (const seat of hall.seats) {
    const labels = counts.get(seat.row) ?? new Map<string, number>();
    labels.set(seat.rowLabel, (labels.get(seat.rowLabel) ?? 0) + 1);
    counts.set(seat.row, labels);
  }
  const result = new Map<number, string>();
  for (const [row, labels] of counts) {
    const [top] = [...labels.entries()].sort((a, b) => b[1] - a[1]);
    if (top) result.set(row, top[0]);
  }
  return result;
}

function countStates(hall: Hall, occupancy: Occupancy, rule: SeatRule): Record<SeatState, number> {
  const counts: Record<SeatState, number> = {
    free: 0,
    sold: 0,
    blocked: 0,
    reserved: 0,
    accessible: 0,
    best: 0,
  };
  for (const seat of hall.seats) counts[seatState(seat, occupancy, rule.sellableTypes)]++;
  return counts;
}

function legendEntries(
  labels: HallLabels,
  counts: Record<SeatState, number>,
  analysis: SeatAnalysis,
  palette: Record<PaletteKey, string>,
  paints: TierPaint[],
  formatTier: (tier: PriceTier) => string,
): LegendEntry[] {
  const bestSeats = new Set(analysis.best.flatMap((group) => group.seatIds)).size;
  const freeColors = paints.length === 0 ? [palette.free] : paints.map((paint) => paint.color);
  const states = LEGEND_STATES.map((state) => ({
    colors: state === "free" ? freeColors : [palette[state]],
    text: `${labels[state]} ${state === "best" ? bestSeats : counts[state]}`,
    outline: false,
  }));
  return [
    ...states,
    { colors: [palette.zone], text: `${labels.zone} ${analysis.sellableInZone}`, outline: true },
    ...paints.map((paint) => ({ colors: [paint.color], text: formatTier(paint.tier), outline: false })),
  ];
}

function inkFor(state: SeatState, theme: ThemeName): string {
  return DARK_TEXT_STATES[theme].includes(state) ? DARK_INK : LIGHT_INK;
}

function renderSeat(
  seat: Seat,
  state: SeatState,
  theme: ThemeName,
  paint: TierPaint | undefined,
  bounds: Bounds,
  originX: number,
  originY: number,
): string {
  const palette = HALL_PALETTE[theme];
  const x = originX + (seat.column - bounds.minColumn) * PITCH;
  const y = originY + (seat.row - bounds.minRow) * PITCH;
  const rect = `<rect ${attrs({
    "data-seat": seat.id,
    "data-row": seat.rowLabel,
    ...(seat.number === null ? {} : { "data-number": seat.number }),
    x,
    y,
    width: CELL,
    height: CELL,
    rx: 6,
    fill: paint?.color ?? palette[state],
  })}/>`;
  if (seat.number === null) return rect;
  const label = textElement(String(seat.number), {
    x: x + CELL / 2,
    y: y + CELL / 2 + 4.5,
    "text-anchor": "middle",
    "font-family": BODY_FONT,
    "font-size": 13,
    "font-weight": 600,
    fill: paint ? (paint.darkInk ? DARK_INK : LIGHT_INK) : inkFor(state, theme),
  });
  return rect + label;
}

function renderZoneOutlines(
  hall: Hall,
  analysis: SeatAnalysis,
  theme: ThemeName,
  bounds: Bounds,
  originX: number,
  originY: number,
): string {
  const zoneIds = new Set(analysis.zoneSeatIds);
  const byRow = new Map<number, number[]>();
  for (const seat of hall.seats) {
    if (!zoneIds.has(seat.id)) continue;
    byRow.set(seat.row, [...(byRow.get(seat.row) ?? []), seat.column]);
  }
  const pad = 3;
  return [...byRow.entries()]
    .map(([row, columns]) => {
      const first = Math.min(...columns);
      const last = Math.max(...columns);
      return `<rect ${attrs({
        x: originX + (first - bounds.minColumn) * PITCH - pad,
        y: originY + (row - bounds.minRow) * PITCH - pad,
        width: (last - first) * PITCH + CELL + pad * 2,
        height: CELL + pad * 2,
        rx: 9,
        fill: "none",
        stroke: HALL_PALETTE[theme].zone,
        "stroke-width": 1.5,
        "stroke-dasharray": "5 3",
      })}/>`;
    })
    .join("");
}

function renderSwatch(entry: LegendEntry, x: number, y: number): string {
  const [first = "none"] = entry.colors;
  const box = { x, y, width: SWATCH, height: SWATCH, rx: SWATCH_RADIUS };
  if (entry.outline) return `<rect ${attrs({ ...box, fill: "none", stroke: first, "stroke-width": 1.5, "stroke-dasharray": "4 2" })}/>`;
  const stripe = SWATCH / entry.colors.length;
  const others = entry.colors.slice(1).map((color, index, list) => {
    const left = x + stripe * (index + 1);
    if (index < list.length - 1) return `<rect ${attrs({ x: left, y, width: stripe, height: SWATCH, fill: color })}/>`;
    const r = SWATCH_RADIUS;
    return `<path ${attrs({ d: `M ${left} ${y} H ${x + SWATCH - r} a ${r} ${r} 0 0 1 ${r} ${r} V ${y + SWATCH - r} a ${r} ${r} 0 0 1 -${r} ${r} H ${left} Z`, fill: color })}/>`;
  });
  return `<rect ${attrs({ ...box, fill: first })}/>${others.join("")}`;
}

interface LegendGrid {
  columns: number;
  columnWidth: number;
  height: number;
}

function legendGrid(entries: LegendEntry[], width: number): LegendGrid {
  const available = width - MARGIN * 2;
  const longest = Math.max(...entries.map((entry) => entry.text.length));
  const needed = TEXT_OFFSET + longest * LEGEND_CHARACTER_WIDTH + LEGEND_GAP;
  const columns = Math.min(LEGEND_MAX_COLUMNS, Math.max(1, Math.floor((available + LEGEND_GAP) / needed)));
  return { columns, columnWidth: available / columns, height: Math.ceil(entries.length / columns) * LEGEND_ROW_HEIGHT };
}

function renderLegend(entries: LegendEntry[], theme: ThemeName, grid: LegendGrid, top: number): string {
  const palette = HALL_PALETTE[theme];
  return entries
    .map((entry, index) => {
      const x = MARGIN + (index % grid.columns) * grid.columnWidth;
      const y = top + Math.floor(index / grid.columns) * LEGEND_ROW_HEIGHT;
      return (
        renderSwatch(entry, x, y) +
        textElement(entry.text, {
          x: x + TEXT_OFFSET,
          y: y + 13,
          "font-family": BODY_FONT,
          "font-size": 14,
          fill: palette.text,
        })
      );
    })
    .join("");
}

function renderScreen(
  label: string,
  theme: ThemeName,
  width: number,
  top: number,
  gridWidth: number,
): string {
  const palette = HALL_PALETTE[theme];
  const left = (width - gridWidth) / 2;
  const right = left + gridWidth;
  const arc = `<path ${attrs({
    d: `M ${left} ${top + 22} Q ${width / 2} ${top - 8} ${right} ${top + 22}`,
    fill: "none",
    stroke: palette.screen,
    "stroke-width": 5,
    "stroke-linecap": "round",
  })}/>`;
  const caption = textElement(label, {
    x: width / 2,
    y: top + 42,
    "text-anchor": "middle",
    "font-family": BODY_FONT,
    "font-size": 12,
    "font-weight": 600,
    "letter-spacing": 3,
    fill: palette.muted,
  });
  return arc + caption;
}

function renderRowLetters(
  labels: Map<number, string>,
  theme: ThemeName,
  bounds: Bounds,
  gridLeft: number,
  gridRight: number,
  originY: number,
): string {
  const palette = HALL_PALETTE[theme];
  return [...labels.entries()]
    .map(([row, label]) => {
      const y = originY + (row - bounds.minRow) * PITCH + CELL / 2 + 5;
      const common = {
        y,
        "text-anchor": "middle",
        "font-family": BODY_FONT,
        "font-size": 15,
        "font-weight": 700,
        fill: palette.muted,
      };
      return (
        textElement(label, { ...common, x: gridLeft - LETTER_WIDTH / 2 - 4 }) +
        textElement(label, { ...common, x: gridRight + LETTER_WIDTH / 2 + 4 })
      );
    })
    .join("");
}

function legendOf(hall: Hall, occupancy: Occupancy, analysis: SeatAnalysis, rule: SeatRule, options: HallRenderOptions): LegendEntry[] {
  const paints = tierPaints(hall, rule, options.tiers ?? [], options.theme);
  return legendEntries(options.labels, countStates(hall, occupancy, rule), analysis, HALL_PALETTE[options.theme], paints, options.formatTier);
}

export function hallLegend(hall: Hall, occupancy: Occupancy, analysis: SeatAnalysis, rule: SeatRule, options: HallRenderOptions): HallLegendItem[] {
  return legendOf(hall, occupancy, analysis, rule, options).map((entry) => ({
    swatch: `<svg ${attrs({ xmlns: "http://www.w3.org/2000/svg", width: SWATCH + 2, height: SWATCH + 2, viewBox: `-1 -1 ${SWATCH + 2} ${SWATCH + 2}`, "aria-hidden": "true" })}>${renderSwatch(entry, 0, 0)}</svg>`,
    text: entry.text,
  }));
}

export function renderHallSvg(
  hall: Hall,
  occupancy: Occupancy,
  analysis: SeatAnalysis,
  rule: SeatRule,
  options: HallRenderOptions,
): string {
  const { theme, labels } = options;
  const palette = HALL_PALETTE[theme];
  const bounds = hallBounds(hall);
  const columns = bounds.maxColumn - bounds.minColumn + 1;
  const rowCount = Math.max(...hall.seats.map((seat) => seat.row)) - bounds.minRow + 1;
  const gridWidth = columns * PITCH - GAP;
  const gridHeight = rowCount * PITCH - GAP;
  const margin = options.compact ? COMPACT_MARGIN : MARGIN;
  const width = Math.max(options.compact ? 0 : MIN_WIDTH, gridWidth + (margin + LETTER_WIDTH + 8) * 2);
  const originX = (width - gridWidth) / 2;
  const screenTop = options.compact ? COMPACT_HEADER_HEIGHT : HEADER_HEIGHT;
  const paints = tierPaints(hall, rule, options.tiers ?? [], theme);
  const paintOf = new Map(paints.map((paint) => [paint.tier.sector, paint]));
  const originY = screenTop + SCREEN_HEIGHT + 16;
  const legendTop = originY + gridHeight + 28;
  const legend = options.compact ? [] : legendOf(hall, occupancy, analysis, rule, options);
  const grid = legendGrid(legend, width);
  const height = options.compact ? originY + gridHeight + COMPACT_MARGIN : legendTop + grid.height + MARGIN - 8;
  const bestIds = new Set(analysis.best.flatMap((group) => group.seatIds));
  const seats = hall.seats
    .map((seat) => {
      const base = seatState(seat, occupancy, rule.sellableTypes);
      const state = bestIds.has(seat.id) && base === "free" ? "best" : base;
      return renderSeat(seat, state, theme, state === "free" ? paintOf.get(seat.sector) : undefined, bounds, originX, originY);
    })
    .join("");
  const parts = [
    `<svg ${attrs({
      xmlns: "http://www.w3.org/2000/svg",
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
    })}>`,
    `<rect ${attrs({ width, height, fill: palette.background })}/>`,
    ...(options.compact
      ? []
      : [
          textElement(options.title, { x: MARGIN, y: 40, "font-family": TITLE_FONT, "font-size": 34, fill: palette.text }),
          textElement(options.subtitle, { x: MARGIN, y: 64, "font-family": BODY_FONT, "font-size": 15, fill: palette.muted }),
        ]),
    renderScreen(labels.screen, theme, width, screenTop, gridWidth),
    renderRowLetters(rowLabels(hall), theme, bounds, originX, originX + gridWidth, originY),
    seats,
    renderZoneOutlines(hall, analysis, theme, bounds, originX, originY),
    renderLegend(legend, theme, grid, legendTop),
    "</svg>",
  ];
  return parts.join("");
}
