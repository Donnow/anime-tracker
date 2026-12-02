import type { PlatformLink, RecordsMap } from './types.ts';

const episodeKeyPattern = /^\d+(?:\.\d+)?$/;

export function biliLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (url.hostname === 'b23.tv' && /^\/[A-Za-z0-9]+\/?$/.test(url.pathname)) {
      return url.origin + url.pathname;
    }
    if (!['www.bilibili.com', 'bilibili.com', 'm.bilibili.com'].includes(url.hostname)) return null;
    if (!/^\/(?:video\/(?:BV[A-Za-z0-9]{10}|av\d+)|bangumi\/(?:play\/(?:ep|ss)\d+|media\/md\d+))\/?$/.test(url.pathname)) {
      return null;
    }
    const page = url.searchParams.get('p');
    return 'https://www.bilibili.com' + url.pathname + (/^[1-9]\d*$/.test(page ?? '') ? '?p=' + page : '');
  } catch {
    return null;
  }
}

export function validateRecords(data: unknown): RecordsMap {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('格式不正确');
  }
  const result: RecordsMap = {};
  for (const [id, raw] of Object.entries(data)) {
    if (!/^\d+$/.test(id) || !raw || typeof raw !== 'object') {
      throw new Error('有无法识别的番剧记录');
    }
    const record = raw as Record<string, unknown>;
    if (typeof record.title !== 'string' || !record.title.trim()) {
      throw new Error('有无法识别的番剧记录');
    }

    const links: Record<string, string> = {};
    if (record.links && typeof record.links === 'object' && !Array.isArray(record.links)) {
      for (const [key, value] of Object.entries(record.links)) {
        const url = biliLink(value);
        if ((key === 'show' || episodeKeyPattern.test(key)) && url) {
          links[key] = url;
        }
      }
    }

    let cover = typeof record.cover === 'string' ? record.cover : '';
    if (!/^https:\/\/lain\.bgm\.tv\/pic\/cover\//.test(cover)) {
      cover = '';
    }

    const platforms: PlatformLink[] = Array.isArray(record.platforms)
      ? record.platforms.flatMap((item: unknown) => {
          if (!item || typeof item !== 'object') return [];
          const candidate = item as Record<string, unknown>;
          const url = biliLink(candidate.url);
          return url && typeof candidate.label === 'string'
            ? [{ url, label: candidate.label.slice(0, 30) }]
            : [];
        })
      : [];

    result[id] = {
      title: record.title.slice(0, 300),
      original: typeof record.original === 'string' ? record.original.slice(0, 300) : '',
      cover,
      tracked: record.tracked === true,
      platforms,
      watched:
        typeof record.watched === 'number' && Number.isFinite(record.watched)
          ? Math.min(Math.max(record.watched, 0), 99999)
          : 0,
      links,
    };
  }
  return result;
}
