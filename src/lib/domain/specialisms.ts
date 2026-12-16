/**
 * The "Specialisms:" line in /llms.txt, built from the live categories.
 *
 * It used to be a hard-coded sentence, and it went stale the moment an admin
 * added a category in the console: it still named five specialisms after the
 * directory had grown to eleven, so assistants reading the file described a
 * smaller marketplace than GLAMNET actually runs. Deriving it from the same
 * rows the directory renders means it cannot drift again.
 */

export interface SpecialismSource {
  name: string;
  blurb: string;
}

/** Lower-cases a blurb's first letter so it reads inside brackets. */
function asClause(blurb: string): string {
  const text = blurb.trim().replace(/[.\s]+$/, "");
  if (!text) return "";
  // Leave an initial acronym alone: "BIAB and gel" must not become "bIAB".
  const startsWithAcronym = /^[A-Z]{2,}/.test(text);
  return startsWithAcronym ? text : `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

export function specialismsLine(categories: readonly SpecialismSource[]): string | null {
  const parts = categories
    .map((category) => {
      const name = category.name.trim();
      if (!name) return null;
      const clause = asClause(category.blurb);
      return clause ? `${name} (${clause})` : name;
    })
    .filter((part): part is string => part !== null);

  return parts.length > 0 ? `Specialisms: ${parts.join("; ")}.` : null;
}
