import type { Hunt } from "../../model.js";
import type { AppDeps } from "../app.js";
import { copy } from "../i18n.js";
import { listedMovies } from "./movies.js";

const MAX_NAME = 80;
const UNNAMED = "-";

function sentence(words: string): string {
  return `${words.charAt(0).toLocaleUpperCase("it")}${words.slice(1)}`;
}

async function titleOf(deps: AppDeps, hunt: Hunt): Promise<string> {
  if (hunt.movie.kind === "title") return sentence(hunt.movie.words.join(" "));
  const [slug] = hunt.movie.slugs;
  if (slug === undefined) return "";
  const listed = await listedMovies(deps, hunt.theatres);
  const known = listed?.find((movie) => movie.slug === slug) ?? (await deps.watcher.services.movies().catch(() => [])).find((movie) => movie.slug === slug);
  return known?.title ?? sentence(slug.replaceAll("-", " "));
}

async function placeOf(deps: AppDeps, hunt: Hunt): Promise<string> {
  const [first] = hunt.theatres;
  if (first === undefined) return "";
  if (hunt.theatres.length > 1) return copy.ui.hunts.theatreCount(hunt.theatres.length);
  return (await deps.watcher.services.theatres().catch(() => [])).find((theatre) => theatre.slug === first)?.name ?? first;
}

function shortened(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, Math.max(0, length - 1)).trimEnd()}…`;
}

export async function automaticName(deps: AppDeps, hunt: Hunt): Promise<string> {
  const [movie, place] = await Promise.all([titleOf(deps, hunt), placeOf(deps, hunt)]);
  if (movie === "" || place === "") return UNNAMED;
  const around = copy.ui.hunts.autoName("", place).length;
  return shortened(copy.ui.hunts.autoName(shortened(movie, Math.max(1, MAX_NAME - around)), place), MAX_NAME);
}
