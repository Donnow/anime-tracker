import { biliLink, validateRecords } from './records.js';
import { setupSync } from './sync.js';

const $ = id => document.getElementById(id);
const storageKey = 'anime-tracker.v1';
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
const shanghaiClock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateParts = Object.fromEntries(dateFormat.formatToParts(new Date()).map(part => [part.type, part.value]));
const today = [dateParts.year, dateParts.month, dateParts.day].join('-');
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

let records = {};
let snapshot;
let loading = true;
let selected = today;
let view = 'calendar';
let linkTarget;
try {
  records = validateRecords(JSON.parse(localStorage.getItem(storageKey) || '{}'));
} catch {
  $('notice').textContent = '无法读取浏览器里的追番记录。';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function btn(text, className, handler) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function a(text, url) {
  const node = el('a', 'action', text);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noreferrer';
  return node;
}

function save(id, show, patch, message, focus) {
  const record = records[id] ?? {
    title: show.title, original: show.original, cover: show.cover,
    platforms: show.links ?? show.platforms ?? [], tracked: false, watched: 0, links: {},
  };
  const updated = { ...records, [id]: { ...record, ...patch } };
  try {
    localStorage.setItem(storageKey, JSON.stringify(updated));
    records = updated;
    sync.request();
    $('notice').textContent = message;
    render();
    if (focus) document.getElementById(focus)?.focus();
    return true;
  } catch {
    $('notice').textContent = '保存失败。请检查浏览器存储设置。';
    return false;
  }
}

function shift(date, days) {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

function dateLabel(date) {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日 ${weekdays[new Date(date).getUTCDay()]}`;
}

function searchLink(show, entry) {
  const keyword = [show.title, entry?.episode != null ? `第${entry.episode}集` : '动画'].join(' ');
  return 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(keyword);
}

function renderCard(id, show, entry) {
  const record = records[id];
  const watched = record?.watched ?? 0;
  const episodeKey = entry?.episode != null ? String(entry.episode) : 'show';
  const saved = record?.links?.[episodeKey] || record?.links?.show;
  const card = el('article', 'card');
  const cover = el('div', 'cover');
  if (show.cover) {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = show.cover;
    cover.append(img);
  }
  const content = el('div');
  if (entry) {
    const parts = [];
    if (entry.time) parts.push(shanghaiClock.format(new Date(entry.time)) + ' 常规时刻');
    parts.push(entry.dateSource === 'weekly' ? '周播排期 · 分集日期待定' : `第 ${entry.episode} 集`);
    if (entry.dateSource === 'episode' && !entry.time) parts.push('日本日期');
    if (entry.time && Date.parse(entry.time) > Date.now()) parts.push('预计放送');
    if (entry.episode != null && watched >= entry.episode && watched > 0) parts.push('已看');
    content.append(el('p', 'meta', parts.join(' · ')));
  }
  content.append(el('h3', '', show.title));
  if (show.original && show.original !== show.title) content.append(el('p', 'muted original', show.original));
  if (entry?.title) content.append(el('p', 'episode-title', entry.title));

  const actions = el('div', 'actions');
  const automatic = snapshot?.shows[id]?.links ?? record?.platforms ?? [];
  if (saved) actions.append(a('播放已存链接', saved));
  for (const link of automatic) actions.append(a(link.label, link.url));
  actions.append(a(entry?.episode != null ? 'B 站搜本集' : 'B 站搜索', searchLink(show, entry)));
  const edit = btn(record?.links?.[episodeKey] ? '编辑链接' : '添加链接', '', () => editLink(id, show, entry, edit));
  edit.id = `link-${view}-${id}-${episodeKey}`;
  actions.append(edit);

  if (entry) {
    const follow = btn(record?.tracked ? '已追番' : '追这部', 'primary', () => {
      const tracked = !record?.tracked;
      save(id, show, { tracked }, tracked ? '已加入追番。' : '已移出追番清单。', follow.id);
    });
    follow.id = `follow-${id}-${episodeKey}`;
    follow.setAttribute('aria-pressed', String(record?.tracked === true));
    actions.append(follow);
    if (Number.isFinite(entry.episode) && entry.episode > watched && (entry.time ? Date.parse(entry.time) <= Date.now() : selected <= today)) {
      const mark = btn('看到本集', '', () => save(id, show, { tracked: true, watched: entry.episode }, `已记录看到第 ${entry.episode} 集。`, follow.id));
      actions.append(mark);
    }
  } else {
    const progress = el('form', 'progress');
    const label = el('label', '', '已看到');
    label.htmlFor = `progress-${id}`;
    const input = el('input');
    input.id = label.htmlFor;
    input.type = 'number';
    input.min = '0';
    input.max = '99999';
    input.step = 'any';
    input.required = true;
    input.value = watched;
    const submit = el('button', 'primary', '保存');
    submit.type = 'submit';
    progress.append(label, input, el('span', '', '集'), submit);
    progress.addEventListener('submit', event => {
      event.preventDefault();
      save(id, show, { watched: input.valueAsNumber }, '观看进度已更新。', input.id);
    });
    content.append(progress);
    if (show.latest) content.append(el('p', 'episode-title', `最近登记至第 ${show.latest} 集`));
    actions.append(btn('取消追番', 'quiet', () => save(id, show, { tracked: false }, '已移出追番清单。', 'library-tab')));
  }
  card.append(cover, content, actions);
  return card;
}

function editLink(id, show, entry, opener) {
  const key = entry?.episode != null ? String(entry.episode) : 'show';
  linkTarget = { id, show, key, opener };
  const old = records[id]?.links?.[key] ?? '';
  $('link-title').textContent = entry?.episode != null ? `${show.title} · 第 ${entry.episode} 集` : show.title;
  $('link-input').value = old;
  $('clear-link').hidden = !old;
  $('link-error').textContent = '';
  $('link-dialog').showModal();
  $('link-input').focus();
}

function updateLink(url) {
  const { id, show, key, opener } = linkTarget;
  const links = { ...records[id]?.links };
  if (url) links[key] = url;
  else delete links[key];
  if (save(id, show, { links }, url ? 'B 站链接已保存。' : '已清除这条地址。')) {
    $('link-dialog').close();
    document.getElementById(opener.id)?.focus();
  } else {
    $('link-error').textContent = '浏览器存储不可用。';
  }
}

function empty(where, note) {
  where.replaceChildren(el('div', 'empty', note));
}

function select(date, focus = false) {
  selected = date;
  renderCalendar();
  if (focus) document.getElementById('date-' + date)?.focus();
}

function bounds() {
  const first = snapshot && snapshot.first < today ? snapshot.first : shift(today, -7);
  const last = snapshot && snapshot.last > today ? snapshot.last : shift(today, 7);
  return { first, last };
}

function renderCalendar() {
  const { first, last } = bounds();
  const centered = shift(selected, -3);
  const latestStart = shift(last, -6);
  const start = centered < first ? first : centered > latestStart ? latestStart : centered;
  const days = Array.from({ length: 7 }, (_, index) => shift(start, index));
  $('days').replaceChildren(...days.map(date => {
    const node = btn('', 'day', () => select(date, true));
    node.id = 'date-' + date;
    node.setAttribute('aria-label', dateLabel(date) + (date === today ? '，今天' : ''));
    node.setAttribute('aria-pressed', String(date === selected));
    const [, month, day] = date.split('-').map(Number);
    node.append(el('span', '', date === today ? '今天' : weekdays[new Date(date).getUTCDay()]), el('strong', '', month + '/' + day));
    return node;
  }));
  $('previous').disabled = selected <= first;
  $('next').disabled = selected >= last;
  $('today-button').disabled = selected === today;
  $('day-title').textContent = selected === today ? '今日放送' : dateLabel(selected);
  const entries = snapshot?.days[selected] ?? [];
  $('count').textContent = entries.length ? `${entries.length} 条` : '';
  const target = $('entries');
  if (loading) empty(target, '正在读取放送日历…');
  else if (!snapshot) empty(target, '日历暂时无法读取。刷新页面可重试。');
  else if (selected < snapshot.first || selected > snapshot.last) empty(target, '这一天超出当前数据范围，等待下次更新。');
  else if (!entries.length) empty(target, '这天暂无收录的日本动画放送。');
  else target.replaceChildren(...entries.map(entry => renderCard(entry.id, snapshot.shows[entry.id], entry)));
}

function renderLibrary() {
  const tracked = Object.entries(records).filter(([, record]) => record.tracked);
  const savedOnly = Object.entries(records).filter(([, record]) => !record.tracked && Object.keys(record.links).length);
  $('library-count').textContent = `${tracked.length} 部在追`;
  if (!tracked.length && !savedOnly.length) {
    empty($('tracked'), '还没有追番记录。可以从放送日历加入一部番剧。');
    return;
  }
  const cards = [...tracked, ...savedOnly].map(([id, record]) => {
    const card = renderCard(id, snapshot?.shows[id] ?? record);
    if (!record.tracked) {
      const actions = card.lastElementChild;
      actions.lastElementChild.replaceWith(btn('追这部', 'primary', () => save(id, record, { tracked: true }, '已加入追番。', 'library-tab')));
    }
    const episodeLinks = Object.entries(record.links).filter(([key]) => key !== 'show');
    if (episodeLinks.length) {
      const group = el('div', 'actions');
      for (const [key, url] of episodeLinks) {
        const label = `第 ${key} 集`;
        const edit = btn('编辑', 'quiet', () => editLink(id, record, { episode: key }, edit));
        edit.setAttribute('aria-label', '编辑' + label + '链接');
        edit.id = `saved-library-${id}-${key}`;
        group.append(a(label, url), edit);
      }
      card.append(group);
    }
    return card;
  });
  $('tracked').replaceChildren(...cards);
}

function render() {
  $('calendar').hidden = view !== 'calendar';
  $('library').hidden = view !== 'library';
  for (const name of ['calendar', 'library']) {
    const tab = $(name + '-tab');
    if (view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('heading').textContent = view === 'calendar' ? '新番放送日历' : '我的追番';
  $('description').textContent = view === 'calendar' ? '按日期查看日本新番，顺手记下看到第几集。' : '管理正在追看的番剧、观看进度和收藏的播放地址。';
  if (view === 'calendar') renderCalendar();
  else renderLibrary();
}

$('intro-date').textContent = dateLabel(today) + ' · 北京时间';
for (const name of ['calendar', 'library']) {
  $(name + '-tab').addEventListener('click', () => { view = name; render(); });
}
$('previous').addEventListener('click', () => select(shift(selected, -1)));
$('next').addEventListener('click', () => select(shift(selected, 1)));
$('today-button').addEventListener('click', () => select(today, true));
$('cancel-link').addEventListener('click', () => $('link-dialog').close());
$('clear-link').addEventListener('click', () => updateLink(null));
$('link-form').addEventListener('submit', event => {
  event.preventDefault();
  const url = biliLink($('link-input').value);
  if (url) updateLink(url);
  else $('link-error').textContent = '请输入 B 站视频、番剧或 b23.tv 分享地址。';
});
$('export-button').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ version: 1, records }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const download = el('a');
  download.href = url;
  download.download = `放送簿-${today}.json`;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('import-button').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error('备份文件过大');
    const data = JSON.parse(await file.text());
    if (data?.version !== 1) throw new Error('备份格式不正确');
    const imported = validateRecords(data.records);
    const merged = { ...records };
    for (const [id, item] of Object.entries(imported)) {
      merged[id] = { ...item, links: { ...records[id]?.links, ...item.links } };
    }
    localStorage.setItem(storageKey, JSON.stringify(merged));
    records = merged;
    sync.request();
    $('notice').textContent = `已导入 ${Object.keys(imported).length} 条记录，同一番剧的状态和进度以备份为准。`;
    render();
  } catch (error) {
    $('notice').textContent = `导入失败。请检查文件格式或浏览器存储。 ${error.message}`;
  }
});

const sync = setupSync({
  read: () => records,
  apply: next => {
    localStorage.setItem(storageKey, JSON.stringify(next));
    records = next;
    render();
  },
});

window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  try {
    records = validateRecords(JSON.parse(event.newValue || '{}'));
    render();
    sync.request();
  } catch {
    $('notice').textContent = '无法读取其他标签页的追番记录。';
  }
});

render();
try {
  const response = await fetch('./api/schedule');
  if (!response.ok) throw new Error('Schedule unavailable');
  snapshot = await response.json();
  const date = new Date(snapshot.generatedAt);
  const updated = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
  const missing = snapshot.unavailable ? ` · ${snapshot.unavailable} 部分集数据暂缺` : '';
  const fallback = response.headers.get('X-Schedule-Source') === 'bundled' ? ' · 发布时快照' : '';
  $('source-status').textContent = `数据更新于 ${updated}${missing}${fallback}`;
} catch {
  snapshot = null;
  $('source-status').textContent = '放送数据暂不可用';
} finally {
  loading = false;
  render();
}
