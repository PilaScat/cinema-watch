const ACRONYMS = new Set(["VIP", "OZ", "CT", "PA"]);
const PREPOSITIONS = new Set(["a", "al", "alla", "da", "dal", "dalla", "de", "degli", "dei", "del", "della", "delle", "dello", "di", "e", "in", "sul", "sulla"]);

const KEPT_AS_WRITTEN = /^(?:\d.*|[IVX]{2,})$/;

function capitalized(word: string): string {
  return word.toLowerCase().replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

export function readableName(value: string): string {
  const name = value.replace(/\s+/g, " ").trim();
  if (name !== name.toUpperCase()) return name;
  return name
    .split(" ")
    .map((word, index) => {
      if (ACRONYMS.has(word) || KEPT_AS_WRITTEN.test(word)) return word;
      return index > 0 && PREPOSITIONS.has(word.toLowerCase()) ? word.toLowerCase() : capitalized(word);
    })
    .join(" ");
}
