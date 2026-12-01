const episodeKeyPattern = /^\d+(?:\.\d+)?$/;

export function biliLink(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (url.hostname === 'b23.tv' && /^\/[A-Za-z0-9]+\/?$/.test(url.pathname)) return url.origin + url.pathname;
    if (!['www.bilibili.com', 'bilibili.com', 'm.bilibili.com'].includes(url.hostname)) return null;
    if (!/^\/(?:video\/(?:BV[A-Za-z0-9]{10}|av\d+)|bangumi\/(?:play\/(?:ep|ss)\d+|media\/md\d+))\/?$/.test(url.pathname)) return null;
    const page = url.searchParams.get('p');
    return 'https://www.bilibili.com' + url.pathname + (/^[1-9]\d*$/.test(page ?? '') ? '?p=' + page : '');
  } catch {
    return null;
  }
}

export function validateRecords(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('格式不正确');
  const result = {};
  for (const [id, record] of Object.entries(data)) {
    if (!/^\d+$/.test(id) || !record || typeof record.title !== 'string' || !record.title.trim()) {
      throw new Error('有无法识别的番剧记录');
    }
    const links = {};
    for (const [key, value] of Object.entries(record.links ?? {})) {
      const url = biliLink(value);
      if ((key === 'show' || episodeKeyPattern.test(key)) && url) links[key] = url;
    }
    let cover = typeof record.cover === 'string' ? record.cover : '';
    if (!/^https:\/\/lain\.bgm\.tv\/pic\/cover\//.test(cover)) cover = '';
    result[id] = {
      title: record.title.slice(0, 300),
      original: typeof record.original === 'string' ? record.original.slice(0, 300) : '',
      cover, tracked: record.tracked === true,
      platforms: Array.isArray(record.platforms) ? record.platforms.flatMap(link => {
        const url = biliLink(link?.url);
        return url && typeof link.label === 'string' ? [{ url, label: link.label.slice(0, 30) }] : [];
      }) : [],
      watched: typeof record.watched === 'number' && Number.isFinite(record.watched)
        ? Math.min(Math.max(record.watched, 0), 99999) : 0,
      links,
    };
  }
  return result;
}
