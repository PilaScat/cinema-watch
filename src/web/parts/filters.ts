import type { Context } from "hono";
import type { IsoDay, Showing } from "../../types.js";
import { catalogFormats, hasFormat, hasLanguage } from "../../uci.js";

export type ShowingFilterQuery = Record<"format" | "lang", string | undefined>;

export interface FilterChoices {
  formats: string[];
  languages: string[];
  selected: ShowingFilterQuery;
}

function chosen(options: string[], value: string | undefined): string | undefined {
  return options.find((option) => option === value);
}

export function filterChoices(c: Context, showings: Showing[]): FilterChoices {
  const formats = catalogFormats(showings.map((showing) => showing.format)).sort();
  const languages = [...new Set(showings.flatMap((showing) => showing.language ?? []))].sort();
  return { formats, languages, selected: { format: chosen(formats, c.req.query("format")), lang: chosen(languages, c.req.query("lang")) } };
}

export function matching(days: Array<[IsoDay, Showing[]]>, { format, lang }: ShowingFilterQuery): Array<[IsoDay, Showing[]]> {
  return days
    .map(([day, showings]): [IsoDay, Showing[]] => [
      day,
      showings.filter((showing) => (format === undefined || hasFormat(showing, [format])) && (lang === undefined || hasLanguage(showing, [lang]))),
    ])
    .filter(([, showings]) => showings.length > 0);
}
