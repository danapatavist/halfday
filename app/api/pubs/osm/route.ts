import { NextResponse } from 'next/server';

const CACHE_TTL_SECONDS = 60 * 60 * 24; // 24 hours
// ⚠️ `nwr`, not `node`: 131 of Norwich's 167 pubs are mapped as building WAYS.
// A node-only query saw 7. `out center;` gives ways/relations a lat/lon.
const OSM_QUERY = `[out:json][timeout:90];nwr["amenity"~"^(pub|bar)$"](52.58,1.22,52.68,1.36);out center;`;

// ⚠️ OSM ids are unique per TYPE, not globally: way 9517147447 and node
// 9517147447 are different places. Offset so a way can never collide with a
// node id or a hand-added pub's Date.now() id (~1.8e12).
const ID_OFFSET: Record<string, number> = { node: 0, way: 4e12, relation: 5e12 };

// A mirror that answers fast with a truncated result used to win the race,
// which is why the pub count swung between 5 and 42 between page loads.
const MIN_PLAUSIBLE_RESULTS = 50;
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

interface Pub { id: number; name: string; lat: number; lon: number; amenity?: string; }

let memCache: { data: Pub[]; expires: number } | null = null;

function isVercel() {
  return !!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL);
}

async function getRedis() {
  const { Redis } = await import('@upstash/redis');
  return new Redis({
    url: (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)!,
    token: (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN)!,
  });
}

async function tryEndpoint(endpoint: string): Promise<Pub[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000); // a 167-result nwr query takes ~20-60s
  try {
    const res = await fetch(`${endpoint}?data=${encodeURIComponent(OSM_QUERY)}`, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'halfday-app/1.0' },
    });
    const text = await res.text();
    if (text.trimStart().startsWith('<')) throw new Error('xml');
    const json = JSON.parse(text);
    type El = {
      id: number; type: string; tags?: { name?: string; amenity?: string };
      lat?: number; lon?: number; center?: { lat: number; lon: number };
    };
    const pubs: Pub[] = (json.elements ?? [])
      .filter((el: El) => el.tags?.name && (el.center || (el.lat != null && el.lon != null)))
      .map((el: El) => ({
        id: el.id + (ID_OFFSET[el.type] ?? 0),
        name: el.tags!.name!,
        lat: (el.center?.lat ?? el.lat)!,
        lon: (el.center?.lon ?? el.lon)!,
        amenity: el.tags!.amenity,
      }));
    if (pubs.length < MIN_PLAUSIBLE_RESULTS) throw new Error('truncated result');
    return pubs;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromOverpass(): Promise<Pub[]> {
  try {
    return await Promise.any(OVERPASS_ENDPOINTS.map(tryEndpoint));
  } catch {
    return [];
  }
}

export async function GET() {
  try {
    if (isVercel()) {
      const redis = await getRedis();
      const cached = await redis.get<Pub[]>('osm_pubs');
      return NextResponse.json(cached ?? [], {
        headers: { 'Cache-Control': 'public, max-age=3600' },
      });
    }
    if (memCache && memCache.expires > Date.now()) {
      return NextResponse.json(memCache.data);
    }
    return NextResponse.json([]);
  } catch {
    return NextResponse.json([]);
  }
}

export async function POST(req: Request) {
  let pubs: Pub[] = [];
  try { pubs = await req.json(); } catch { /* empty body */ }
  if (!Array.isArray(pubs) || pubs.length === 0) {
    pubs = await fetchFromOverpass();
  }
  if (pubs.length === 0) return NextResponse.json([]);

  try {
    if (isVercel()) {
      const redis = await getRedis();
      await redis.set('osm_pubs', pubs, { ex: CACHE_TTL_SECONDS });
    } else {
      memCache = { data: pubs, expires: Date.now() + CACHE_TTL_SECONDS * 1000 };
    }
  } catch { /* cache write failed, still return data */ }

  return NextResponse.json(pubs);
}
