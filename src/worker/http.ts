const MAX_JSON_BYTES = 512_000;

export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

export function jsonPrivate(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: privateHeaders });
}

export function methodNotAllowed(allowedMethods: string): Response {
  return new Response(null, {
    status: 405,
    headers: { ...privateHeaders, Allow: allowedMethods },
  });
}

export async function readBoundedJson(source: Request | Response): Promise<unknown> {
  if (!source.body || Number(source.headers.get('Content-Length')) > MAX_JSON_BYTES) {
    throw new RangeError('Body too large');
  }
  const reader = source.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_JSON_BYTES) {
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
