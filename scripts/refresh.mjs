import { readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const dayMs = 86_400_000;
const age = 7;
const shanghai = 'Asia/Shanghai';
const tokyo = 'Asia/Tokyo';
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const today = dateKey(new Date(), shanghai);
const first = offset(today, -age);
const last = offset(today, age);
const regionLabels = {
  bilibili: 'B 站番剧',
  bilibili_hk_mo_tw: 'B 站番剧（港澳台）',
  bilibili_hk_mo: 'B 站番剧（港澳）',
  bilibili_tw: 'B 站番剧（台湾）',
};

function dateKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return [values.year, values.month, values.day].join('-');
}

function offset(date, days) {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}

async function fetchJson(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await fetch(url, {
        headers: { 'User-Agent': 'donnow/anime-tracker (personal anime calendar)', Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!result.ok) throw new Error(`HTTP ${result.status} from ${url}`);
      return await result.json();
    } catch (error) {
      if (attempt === 2) throw error;
      await delay((attempt + 1) * 1_500);
    }
  }
}

async function episodesFor(id) {
  const all = [];
  const limit = 100;
  // The API returns ascending episode order. Read the recent end for long-running series.
  const page = async (offset = 0) => {
    const result = await fetchJson(`https://api.bgm.tv/v0/episodes?subject_id=${id}&type=0&limit=${limit}&offset=${offset}`);
    if (!Array.isArray(result.data) || !Number.isInteger(result.total)) throw new Error('Invalid episodes response');
    return result;
  };
  const initial = await page();
  if (initial.total <= limit) return initial.data;
  const latest = await page(Math.max(limit, initial.total - limit));
  all.push(...initial.data, ...latest.data);
  return all;
}

function broadcastFor(episodeDate, broadcast) {
  const match = /^R\d*\/([^/]+)\/P7D$/.exec(broadcast);
  const start = match && new Date(match[1]);
  if (!start || !Number.isFinite(+start)) return null;
  const distance = Date.parse(episodeDate) - Date.parse(dateKey(start, tokyo));
  if (distance < 0 || distance % (7 * dayMs)) return null;
  return new Date(+start + distance);
}

function linksFor(source) {
  return source.sites.flatMap(({ site, id }) => Object.hasOwn(regionLabels, site) && /^\d+$/.test(id)
    ? [{ label: regionLabels[site], url: `https://www.bilibili.com/bangumi/media/md${id}/` }]
    : []);
}

const [calendar, dataset] = await Promise.all([
  process.env.BGM_CALENDAR_FILE
    ? readFile(process.env.BGM_CALENDAR_FILE, 'utf8').then(JSON.parse)
    : fetchJson('https://api.bgm.tv/calendar'),
  process.env.BGM_DATA_FILE
    ? readFile(process.env.BGM_DATA_FILE, 'utf8').then(JSON.parse)
    : fetchJson('https://cdn.jsdelivr.net/npm/bangumi-data@latest/dist/data.json'),
]);
if (!Array.isArray(calendar) || calendar.length !== 7 || !Array.isArray(dataset.items)) {
  throw new Error('Invalid calendar or bangumi-data response');
}
const japanese = new Map();
for (const source of dataset.items) {
  if (source.lang !== 'ja' || !['tv', 'web'].includes(source.type)) continue;
  const id = source.sites.find(site => site.site === 'bangumi')?.id;
  if (id) japanese.set(String(id), source);
}

const candidates = new Map();
for (const day of calendar) {
  for (const item of day.items) {
    const source = japanese.get(String(item.id));
    if (!source || (source.end && source.end.slice(0, 10) < first)) continue;
    candidates.set(String(item.id), { item, source, weekday: day.weekday.id });
  }
}
if (!candidates.size) throw new Error('The upstream calendar and dataset had no Japanese series in common');

const snapshot = { generatedAt: new Date().toISOString(), first, last, shows: {}, days: {} };
let unavailable = 0;
const queue = [...candidates];
const add = (date, entry) => (snapshot.days[date] ??= []).push(entry);

await Promise.all(Array.from({ length: 5 }, async () => {
  while (queue.length) {
    const [id, { item, source, weekday }] = queue.shift();
    let episodes;
    try {
      episodes = await episodesFor(id);
    } catch (error) {
      unavailable++;
      console.warn(`Bangumi #${id}: ${error.message}`);
      episodes = [];
    }
    const title = source.titleTranslate?.['zh-Hans']?.[0] || item.name_cn || source.title;
    const cover = item.images?.common?.replace(/^http:/, 'https:') ?? '';
    const show = { title, original: source.title, cover, links: linksFor(source) };
    snapshot.shows[id] = show;

    const dated = episodes.flatMap(ep => {
      if (!isoDate.test(ep.airdate)) return [];
      const number = Number.isFinite(ep.ep) && ep.ep >= 0 ? ep.ep : ep.sort;
      return Number.isFinite(number) && number >= 0 ? [{ ...ep, number }] : [];
    });
    const knownDays = new Set();
    for (const ep of dated) {
      if (ep.airdate < first || ep.airdate > offset(last, 1)) continue;
      const time = broadcastFor(ep.airdate, source.broadcast);
      const date = time ? dateKey(time, shanghai) : ep.airdate;
      knownDays.add(ep.airdate);
      knownDays.add(date);
      if (date < first || date > last) continue;
      add(date, {
        id, episodeId: ep.id, episode: ep.number, title: ep.name_cn || ep.name || '',
        time: time?.toISOString(), dateSource: 'episode',
      });
      if (date <= today && Number.isFinite(ep.number)) show.latest = Math.max(show.latest ?? 0, ep.number);
    }
    for (const ep of dated) {
      if (ep.airdate < first && Number.isFinite(ep.number)) show.latest = Math.max(show.latest ?? 0, ep.number);
    }
    // Dated episodes take precedence. Weekly patterns never fabricate episode numbers.
    if (dated.some(ep => ep.airdate >= today)) continue;
    if (dated.length && episodes.length === dated.length) continue;
    for (let date = today; date <= last; date = offset(date, 1)) {
      if (knownDays.has(date) || new Date(date).getUTCDay() !== weekday % 7) continue;
      if (source.end && date > source.end.slice(0, 10)) continue;
      if (source.begin && date < dateKey(new Date(source.begin), shanghai)) continue;
      add(date, { id, dateSource: 'weekly' });
    }
  }
}));

if (unavailable > Math.max(3, candidates.size * 0.1)) {
  throw new Error(`Too many episode requests failed (${unavailable}/${candidates.size}); keep the last deployment`);
}
snapshot.unavailable = unavailable;
for (const entries of Object.values(snapshot.days)) {
  entries.sort((a, b) => Number(a.dateSource === 'weekly') - Number(b.dateSource === 'weekly')
    || Number(!a.time) - Number(!b.time)
    || (a.time ?? '').localeCompare(b.time ?? '')
    || snapshot.shows[a.id].title.localeCompare(snapshot.shows[b.id].title, 'zh-CN'));
}
const target = new URL('../public/schedule.json', import.meta.url);
const temp = new URL('../public/schedule.json.tmp', import.meta.url);
await writeFile(temp, JSON.stringify(snapshot) + '\n');
await rename(temp, target);
console.log(`Generated ${first} to ${last}: ${candidates.size} titles, ${Object.values(snapshot.days).flat().length} entries, ${unavailable} unavailable.`);
