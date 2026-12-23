import { z } from "zod";
import type { Circuit } from "./circuits/types.js";
import { addDays, romeNow } from "./dates.js";
import type { createStore } from "./store.js";
import type { IsoDay, Showing } from "./types.js";

type Store = ReturnType<typeof createStore>;

export const DAY_PROGRAMME_FILE = "day-programme.json";
export const OPENED_DAYS = 30;

const showingSchema = z.object({
  key: z.string(),
  theatreSlug: z.string(),
  movie: z.object({ slug: z.string(), title: z.string(), poster: z.string().nullable() }),
  format: z.string(),
  formatGroup: z.string(),
  language: z.string().nullable(),
  day: z.string(),
  startsAt: z.string(),
  time: z.string(),
  room: z.string(),
  durationMinutes: z.number().nullable(),
  endsAt: z.string().exactOptional(),
  cartUrl: z.string(),
});

const fileSchema = z.object({
  version: z.literal(1),
  day: z.string(),
  theatres: z.record(z.string(), z.array(showingSchema)),
  opened: z.record(z.string(), z.string()),
});

type DayFile = z.infer<typeof fileSchema>;

export interface DayProgramme {
  record(theatreSlug: string, showings: Showing[]): void;
  withStarted(theatreSlug: string, programming: Map<IsoDay, Showing[]>): Map<IsoDay, Showing[]>;
  markOpened(theatreSlug: string): void;
  unread(wantedTheatres: string[]): string[];
  save(): Promise<void>;
}

export function hasStarted(showing: Pick<Showing, "startsAt">, at: number): boolean {
  const { day, time } = romeNow(new Date(at));
  return showing.startsAt.slice(0, 16) <= `${day}T${time}`;
}

async function load(store: Store): Promise<DayFile | null> {
  const parsed = fileSchema.safeParse(await store.readJson(DAY_PROGRAMME_FILE).catch(() => null));
  return parsed.success ? parsed.data : null;
}

export async function createDayProgramme(store: Store, now: () => number): Promise<DayProgramme> {
  const today = (): IsoDay => romeNow(new Date(now())).day;
  let file: DayFile = (await load(store)) ?? { version: 1, day: today(), theatres: {}, opened: {} };
  let saved = JSON.stringify(file);

  function current(): DayFile {
    const day = today();
    if (file.day !== day) {
      const oldest = addDays(day, -OPENED_DAYS);
      file = { version: 1, day, theatres: {}, opened: Object.fromEntries(Object.entries(file.opened).filter(([, opened]) => opened >= oldest)) };
    }
    return file;
  }

  function startedMissingFrom(theatreSlug: string, listed: Showing[]): Showing[] {
    const keys = new Set(listed.map((showing) => showing.key));
    return (current().theatres[theatreSlug] ?? []).filter((showing) => !keys.has(showing.key) && hasStarted(showing, now()));
  }

  return {
    record(theatreSlug, showings) {
      const kept = startedMissingFrom(theatreSlug, showings);
      current().theatres[theatreSlug] = [...kept, ...showings];
    },
    withStarted(theatreSlug, programming) {
      const missing = startedMissingFrom(theatreSlug, [...programming.values()].flat());
      if (missing.length === 0) return programming;
      const day = today();
      return new Map(programming).set(day, [...missing.map((showing) => ({ ...showing, delisted: true as const })), ...(programming.get(day) ?? [])]);
    },
    markOpened(theatreSlug) {
      current().opened[theatreSlug] = today();
    },
    unread(wantedTheatres) {
      const { theatres, opened } = current();
      return [...new Set([...wantedTheatres, ...Object.keys(opened)])].filter((theatreSlug) => theatres[theatreSlug] === undefined);
    },
    async save() {
      const next = JSON.stringify(current());
      if (next === saved) return;
      await store.writeJson(DAY_PROGRAMME_FILE, file);
      saved = next;
    },
  };
}

export function recording(circuit: Circuit, programme: DayProgramme, now: () => number): Circuit {
  const today = (): IsoDay => romeNow(new Date(now())).day;
  return {
    ...circuit,
    async programming(theatreSlug, fresh) {
      const programming = await circuit.programming(theatreSlug, fresh);
      programme.record(theatreSlug, programming.get(today()) ?? []);
      return programming;
    },
    async programmingDays(theatreSlug, days, fresh) {
      const day = today();
      const asked = circuit.daysInOneRead && !days.includes(day) ? [day, ...days] : days;
      const results = await circuit.programmingDays(theatreSlug, asked, fresh);
      for (const result of results) if ("showings" in result && result.day === day) programme.record(theatreSlug, result.showings);
      return results.filter((result) => days.includes(result.day));
    },
  };
}
