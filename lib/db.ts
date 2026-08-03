export interface Pub {
  id: number;
  name: string;
  lat: number;
  lon: number;
  custom?: boolean;
}

export interface RouteStop {
  pubId: number;
  openTime: string;
  closeTime: string;
}

export interface SavedRoute {
  id: string;
  name: string;
  stops: RouteStop[];
  createdAt: string;
  updatedAt?: string;
}

import pubsSeed from '../data/pubs.json';
import routesSeed from '../data/routes.json';

function hasRedis() {
  return !!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL);
}

// On Vercel without Redis the filesystem is read-only and data/ isn't deployed,
// so serve the JSON committed to the repo (baked in at build time) and reject writes.
function isReadOnlyDeployment() {
  return !!process.env.VERCEL && !hasRedis();
}

function getRedisConfig() {
  return {
    url: (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)!,
    token: (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN)!,
  };
}

// ── File-based (local dev) ────────────────────────────────────────────────────

async function readFile<T>(key: string): Promise<T> {
  const fs = await import('fs');
  const path = await import('path');
  const file = path.join(process.cwd(), 'data', `${key}.json`);
  if (!fs.existsSync(file)) return [] as unknown as T;
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

async function writeFile<T>(key: string, data: T): Promise<void> {
  const fs = await import('fs');
  const path = await import('path');
  const dir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify(data, null, 2));
}

// ── Redis (Vercel / production) ───────────────────────────────────────────────

async function getRedis() {
  const { Redis } = await import('@upstash/redis');
  return new Redis(getRedisConfig());
}

async function readRedis<T>(key: string): Promise<T> {
  const redis = await getRedis();
  return (await redis.get<T>(key)) ?? ([] as unknown as T);
}

async function writeRedis<T>(key: string, data: T): Promise<void> {
  const redis = await getRedis();
  await redis.set(key, data);
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function getPubs(): Promise<Pub[]> {
  if (hasRedis()) return readRedis<Pub[]>('pubs');
  if (isReadOnlyDeployment()) return pubsSeed as Pub[];
  return readFile<Pub[]>('pubs');
}

export async function setPubs(pubs: Pub[]): Promise<void> {
  if (hasRedis()) await writeRedis('pubs', pubs);
  else if (isReadOnlyDeployment()) throw new Error('read-only deployment');
  else await writeFile('pubs', pubs);
}

export async function getRoutes(): Promise<SavedRoute[]> {
  if (hasRedis()) return readRedis<SavedRoute[]>('routes');
  if (isReadOnlyDeployment()) return routesSeed as SavedRoute[];
  return readFile<SavedRoute[]>('routes');
}

export async function setRoutes(routes: SavedRoute[]): Promise<void> {
  if (hasRedis()) await writeRedis('routes', routes);
  else if (isReadOnlyDeployment()) throw new Error('read-only deployment');
  else await writeFile('routes', routes);
}
