/** The city's name in an address: "in-up-greater-noida" is /cities/greater-noida. */
export const citySlug = (regionId: string) => regionId.replace(/^in-[a-z]{2}-/, '');

interface City {
  name: { en: string };
  state: { en: string };
}

/** Cities grouped by state or union territory, both in alphabetical order (English names). */
export function byState<T extends City>(cities: readonly T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const c of [...cities].sort((a, b) => a.name.en.localeCompare(b.name.en)))
    groups.set(c.state.en, [...(groups.get(c.state.en) ?? []), c]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
