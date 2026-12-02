import type { Context } from 'hono';
import type { ScheduleSnapshot } from '../shared/types.ts';
import { readBoundedJson } from './http.ts';
import type { Env } from './types.ts';

function isScheduleSnapshot(data: unknown): data is ScheduleSnapshot {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  return (
    typeof candidate.generatedAt === 'string' &&
    Number.isFinite(Date.parse(candidate.generatedAt)) &&
    typeof candidate.first === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(candidate.first) &&
    typeof candidate.last === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(candidate.last) &&
    Boolean(candidate.days && typeof candidate.days === 'object') &&
    Boolean(
      candidate.shows &&
        typeof candidate.shows === 'object' &&
        Object.keys(candidate.shows).length > 0,
    )
  );
}

export async function serveSchedule(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { request } = c.req.raw ? { request: c.req.raw } : { request: new Request(c.req.url) };

  if (c.env.SCHEDULE_URL) {
    try {
      const remote = await fetch(c.env.SCHEDULE_URL, {
        headers: { Accept: 'application/json' },
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '400-599': 0 } },
        signal: AbortSignal.timeout(3500),
      });
      const data = remote.ok ? await readBoundedJson(remote) : null;
      if (isScheduleSnapshot(data)) {
        return new Response(c.req.method === 'HEAD' ? null : JSON.stringify(data), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=180',
            'X-Content-Type-Options': 'nosniff',
            'X-Schedule-Source': 'github',
          },
        });
      }
    } catch {
      // Fall back to the bundled schedule snapshot if GitHub is temporarily unreachable.
    }
  }

  const snapshotUrl = new URL('/schedule.json', request.url);
  const fallback = await c.env.ASSETS.fetch(new Request(snapshotUrl, { method: c.req.method }));
  const fallbackHeaders = new Headers(fallback.headers);
  fallbackHeaders.set('Cache-Control', 'public, max-age=60');
  fallbackHeaders.set('X-Schedule-Source', 'bundled');
  return new Response(fallback.body, { status: fallback.status, headers: fallbackHeaders });
}
