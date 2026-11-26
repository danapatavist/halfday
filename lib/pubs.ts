export interface PubLike {
  id: number;
  name: string;
  lat: number;
  lon: number;
  custom?: boolean;
}

/** Same pub, hand-added and from OSM, differs in name case/"The"/punctuation. */
function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/^the\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SAME_PUB_METRES = 200;

// One mapper writes "Dead Wax", another "Dead Wax Social", 3m apart; likewise
// "Sir Toby's Beer"/"Sir Toby's Beers" and "The Garnet"/"The Sir Garnet".
// Within this range, one name containing the other means one place.
const SAME_DOORWAY_METRES = 60;

function metresApart(a: PubLike, b: PubLike): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * True when `candidate` is already in `kept` — same id, or same name within
 * 200m (two genuinely different pubs sharing a name are further apart).
 */
export function isDuplicatePub(candidate: PubLike, kept: PubLike[]): boolean {
  const name = normaliseName(candidate.name);
  return kept.some((p) => {
    if (p.id === candidate.id) return true;
    const other = normaliseName(p.name);
    const gap = metresApart(p, candidate);
    if (other === name) return gap <= SAME_PUB_METRES;
    // Near-identical names at the same doorway: one contains the other, or they
    // differ only by a trailing "s".
    if (gap > SAME_DOORWAY_METRES) return false;
    const a = other.replace(/s$/, '');
    const b = name.replace(/s$/, '');
    return (
      a === b ||
      a.startsWith(`${b} `) || b.startsWith(`${a} `) ||
      a.endsWith(` ${b}`) || b.endsWith(` ${a}`)   // "The Garnet" vs "The Sir Garnet"
    );
  });
}

/** Earlier lists win, so a curated pub always beats its OSM twin. */
export function mergePubs(...lists: PubLike[][]): PubLike[] {
  const kept: PubLike[] = [];
  for (const p of lists.flat()) if (!isDuplicatePub(p, kept)) kept.push(p);
  return kept;
}

/** The members of `incoming` that are genuinely new against `existing`. */
export function newPubsOnly<T extends PubLike>(incoming: T[], existing: PubLike[]): T[] {
  const kept = [...existing];
  const fresh: T[] = [];
  for (const p of incoming) if (!isDuplicatePub(p, kept)) { kept.push(p); fresh.push(p); }
  return fresh;
}
