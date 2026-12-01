import { validateRecords } from '../public/records.js';

const maxBytes = 512_000;
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });

async function boundedJson(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > maxBytes) {
    throw new RangeError('Body too large');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new RangeError('Body too large');
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

async function serveSchedule(request, env) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  }

  if (env.SCHEDULE_URL) {
    try {
      const remote = await fetch(env.SCHEDULE_URL, {
        headers: { Accept: 'application/json' },
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '400-599': 0 } },
        signal: AbortSignal.timeout(3500),
      });
      const data = remote.ok ? await boundedJson(remote) : null;
      if (data && Number.isFinite(Date.parse(data.generatedAt))
        && /^\d{4}-\d{2}-\d{2}$/.test(data.first) && /^\d{4}-\d{2}-\d{2}$/.test(data.last)
        && data.days && Object.keys(data.shows ?? {}).length) {
        return new Response(request.method === 'HEAD' ? null : JSON.stringify(data), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=180',
            'X-Content-Type-Options': 'nosniff',
            'X-Schedule-Source': 'github',
          },
        });
      }
    } catch {
      // A bundled schedule remains readable if the public snapshot is temporarily unreachable.
    }
  }

  const fallback = await env.ASSETS.fetch(new Request(new URL('/schedule.json', request.url), { method: request.method }));
  const fallbackHeaders = new Headers(fallback.headers);
  fallbackHeaders.set('Cache-Control', 'public, max-age=60');
  fallbackHeaders.set('X-Schedule-Source', 'bundled');
  return new Response(fallback.body, { status: fallback.status, headers: fallbackHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/schedule') return serveSchedule(request, env);
    if (url.pathname !== '/api/progress') return json({ error: 'not_found' }, 404);
    if (!['GET', 'PUT'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, PUT' } });
    }
    const key = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!key) return json({ error: 'key_required' }, 401);
    if (!env.DB) return json({ error: 'database_unavailable' }, 503);

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const db = env.DB.withSession('first-primary');

    try {
      if (request.method === 'GET') {
        const row = await db.prepare('SELECT revision, records FROM tracking WHERE key_hash = ?').bind(id).first();
        return row ? json({ revision: row.revision, records: JSON.parse(row.records) })
          : json({ revision: 0, records: {} });
      }

      if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
        return json({ error: 'json_required' }, 415);
      }
      let revision;
      let records;
      try {
        const body = await boundedJson(request);
        revision = body.revision;
        if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError('Invalid revision');
        records = JSON.stringify(validateRecords(body.records));
      } catch (error) {
        return error instanceof RangeError ? json({ error: 'too_large' }, 413)
          : json({ error: 'invalid_records' }, 400);
      }

      // Revision checking and the write share one SQL statement.
      const row = revision === 0
        ? await db.prepare(`INSERT INTO tracking (key_hash, revision, records) VALUES (?, 1, ?)
            ON CONFLICT (key_hash) DO NOTHING RETURNING revision`).bind(id, records).first()
        : await db.prepare(`UPDATE tracking
            SET revision = revision + 1, records = ?, updated_at = CURRENT_TIMESTAMP
            WHERE key_hash = ? AND revision = ? RETURNING revision`).bind(records, id, revision).first();
      return row ? json({ revision: row.revision }) : json({ error: 'conflict' }, 409);
    } catch {
      return json({ error: 'database_unavailable' }, 503);
    }
  },
};
