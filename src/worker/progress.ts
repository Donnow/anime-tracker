import { Hono } from 'hono';
import { validateRecords } from '../shared/records.ts';
import type { ProgressReadResponse, ProgressWriteResponse } from '../shared/types.ts';
import { jsonPrivate, methodNotAllowed, readBoundedJson } from './http.ts';
import type { Env } from './types.ts';

interface ProgressVars {
  db: D1DatabaseSession;
  keyHash: string;
}

interface TrackingRow {
  revision: number;
  records: string;
}

async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export const progressRoutes = new Hono<{ Bindings: Env; Variables: ProgressVars }>();

progressRoutes.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'PUT') {
    return methodNotAllowed('GET, PUT');
  }

  const authorization = c.req.header('Authorization') ?? '';
  const key = /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1];
  if (!key) return jsonPrivate({ error: 'key_required' }, 401);
  if (!c.env.DB) return jsonPrivate({ error: 'database_unavailable' }, 503);

  c.set('keyHash', await hashKey(key));
  c.set('db', c.env.DB.withSession('first-primary'));

  try {
    await next();
  } catch {
    return jsonPrivate({ error: 'database_unavailable' }, 503);
  }
});

progressRoutes.get('/', async c => {
  const db = c.get('db');
  const keyHash = c.get('keyHash');

  try {
    const row = await db
      .prepare('SELECT revision, records FROM tracking WHERE key_hash = ?')
      .bind(keyHash)
      .first<TrackingRow>();

    const payload: ProgressReadResponse = row
      ? { revision: row.revision, records: JSON.parse(row.records) }
      : { revision: 0, records: {} };

    return jsonPrivate(payload);
  } catch {
    return jsonPrivate({ error: 'database_unavailable' }, 503);
  }
});

progressRoutes.put('/', async c => {
  if (!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return jsonPrivate({ error: 'json_required' }, 415);
  }

  let revision: number;
  let serializedRecords: string;
  try {
    const body = (await readBoundedJson(c.req.raw)) as Record<string, unknown> | null;
    const rawRevision = body?.revision;
    if (typeof rawRevision !== 'number' || !Number.isSafeInteger(rawRevision) || rawRevision < 0) {
      throw new TypeError('Invalid revision');
    }
    revision = rawRevision;
    serializedRecords = JSON.stringify(validateRecords(body?.records));
  } catch (error) {
    if (error instanceof RangeError) return jsonPrivate({ error: 'too_large' }, 413);
    return jsonPrivate({ error: 'invalid_records' }, 400);
  }

  const db = c.get('db');
  const keyHash = c.get('keyHash');

  try {
    const row =
      revision === 0
        ? await db
            .prepare(`
              INSERT INTO tracking (key_hash, revision, records)
              VALUES (?, 1, ?)
              ON CONFLICT (key_hash) DO NOTHING
              RETURNING revision
            `)
            .bind(keyHash, serializedRecords)
            .first<{ revision: number }>()
        : await db
            .prepare(`
              UPDATE tracking
              SET revision = revision + 1, records = ?, updated_at = CURRENT_TIMESTAMP
              WHERE key_hash = ? AND revision = ?
              RETURNING revision
            `)
            .bind(serializedRecords, keyHash, revision)
            .first<{ revision: number }>();

    if (!row) return jsonPrivate({ error: 'conflict' }, 409);
    const payload: ProgressWriteResponse = { revision: row.revision };
    return jsonPrivate(payload);
  } catch {
    return jsonPrivate({ error: 'database_unavailable' }, 503);
  }
});
