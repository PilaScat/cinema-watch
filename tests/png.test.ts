import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { formatTier } from "../src/format.js";
import { renderHallSvg } from "../src/hall-svg.js";
import { FONT_DIR, svgToPng, TELEGRAM_PHOTO_WIDTH } from "../src/png.js";
import { analyzeSeats } from "../src/seats.js";
import type { Hall, HallLabels, Occupancy, Seat, SeatRule, TakenStatus } from "../src/types.js";

function readFixture(name: string): unknown {
  return JSON.parse(fs.readFileSync(new URL(`./fixtures/webtic-direct/${name}`, import.meta.url), "utf8"));
}

function loadHall(file: string): Hall {
  const raw = readFixture(file) as {
    DS: { MapSeats: { posti: { idposto: string; tipologia: string; settore: string; fila: number; colonna: number }[] } };
  };
  const seats: Seat[] = raw.DS.MapSeats.posti.map((seat) => {
    const [rowLabel = "", number = ""] = seat.idposto.split("/");
    return {
      id: seat.idposto,
      rowLabel,
      number: Number(number),
      row: seat.fila,
      column: seat.colonna,
      sector: seat.settore,
      type: seat.tipologia,
    };
  });
  return { key: /(\d+-\d+)\.json$/.exec(file)?.[1] ?? "", seats, fetchedAt: 0 };
}

function loadOccupancy(file: string): Occupancy {
  const raw = readFixture(file) as { DS: { Occupancy: { posti: { idposto: string; status: string }[] } } };
  const taken: Record<string, TakenStatus> = {};
  for (const seat of raw.DS.Occupancy.posti) {
    taken[seat.idposto] = seat.status === "BLOCCATO" ? "blocked" : "sold";
  }
  return { key: /(\d+-\d+)\.json$/.exec(file)?.[1] ?? "", taken };
}

const LABELS: HallLabels = {
  screen: "SCHERMO",
  free: "Liberi",
  sold: "Venduti",
  blocked: "Nel carrello",
  reserved: "Riservati",
  accessible: "Disabili",
  best: "Migliori",
  zone: "Zona buona",
};

const RULE: SeatRule = {
  zone: { kind: "absolute", rows: ["F", "G", "H", "J", "K", "L"], seatFrom: 5, seatTo: 16 },
  together: 3,
  sellableTypes: ["STANDARD"],
};

const hall = loadHall("map-5116-2.json");
const occupancy = loadOccupancy("occupancy-5116-575978.json");
const svg = renderHallSvg(hall, occupancy, analyzeSeats(hall, occupancy, RULE), RULE, {
  title: "Dune: Parte Tre",
  subtitle: "UCI Verona · SALA 1 IMAX · 15/12 20:30",
  labels: LABELS,
  formatTier,
  theme: "dark",
});
const SIZE = /width="(\d+)" height="(\d+)"/.exec(svg);
const SVG_WIDTH = Number(SIZE?.[1]);
const SVG_HEIGHT = Number(SIZE?.[2]);

function header(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

describe("svgToPng", () => {
  it("produces a PNG with the signature", () => {
    const png = svgToPng(svg);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it("scales the dimensions by 2 by default", () => {
    expect(header(svgToPng(svg))).toEqual({ width: SVG_WIDTH * 2, height: SVG_HEIGHT * 2 });
  });

  it("honors an explicit scale", () => {
    expect(header(svgToPng(svg, { scale: 1 }))).toEqual({ width: SVG_WIDTH, height: SVG_HEIGHT });
    expect(header(svgToPng(svg, { scale: 3 }))).toEqual({ width: SVG_WIDTH * 3, height: SVG_HEIGHT * 3 });
  });

  it("works with an explicit font directory", () => {
    expect(FONT_DIR.replaceAll("\\", "/")).toMatch(/assets\/fonts\/$/);
    const png = svgToPng(svg, { fontDir: FONT_DIR });
    expect(png.length).toBeGreaterThan(1000);
  });

  it("renders at the width Telegram keeps for photos", () => {
    const png = svgToPng(svg, { width: TELEGRAM_PHOTO_WIDTH });
    expect(png.readUInt32BE(16)).toBe(1280);
  });

  it.skipIf(process.platform === "win32" || process.env.STRYKER_MUTATOR_WORKER !== undefined)("renders the Dune hall for Telegram in under 500 ms on Linux after warm-up", () => {
    svgToPng(svg, { width: TELEGRAM_PHOTO_WIDTH });
    const start = performance.now();
    svgToPng(svg, { width: TELEGRAM_PHOTO_WIDTH });
    expect(performance.now() - start).toBeLessThan(500);
  });
});
