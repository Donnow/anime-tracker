import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { validateRecords } from '../shared/records.ts';
import type { RecordsMap, ScheduleSnapshot, ShowInfo, TrackRecord } from '../shared/types.ts';
import { CalendarView } from './components/CalendarView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { LinkDialog } from './components/LinkDialog.tsx';
import type { LinkEditorTarget } from './components/ShowCard.tsx';
import { SyncDialog } from './components/SyncDialog.tsx';
import { useCloudSync } from './hooks/useCloudSync.ts';
import { dateLabel, formatUpdatedTimestamp, today } from './utils/date.ts';

const storageKey = 'anime-tracker.v1';
type ViewMode = 'calendar' | 'library';

function readInitialRecords(): { records: RecordsMap; initialNotice: string } {
  try {
    const raw = localStorage.getItem(storageKey) || '{}';
    return { records: validateRecords(JSON.parse(raw)), initialNotice: '' };
  } catch {
    return { records: {}, initialNotice: '无法读取浏览器里的追番记录。' };
  }
}

export function App() {
  const initial = useRef(readInitialRecords());
  const [records, setRecords] = useState<RecordsMap>(initial.current.records);
  const recordsRef = useRef<RecordsMap>(initial.current.records);

  const [snapshot, setSnapshot] = useState<ScheduleSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<ViewMode>('calendar');
  const [notice, setNotice] = useState(initial.current.initialNotice);
  const [sourceStatus, setSourceStatus] = useState('正在读取放送数据…');

  const [linkTarget, setLinkTarget] = useState<LinkEditorTarget | null>(null);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);

  const storeRecords = useCallback((next: RecordsMap) => {
    localStorage.setItem(storageKey, JSON.stringify(next));
    recordsRef.current = next;
    setRecords(next);
  }, []);

  const sync = useCloudSync({
    readRecords: () => recordsRef.current,
    applyRecords: storeRecords,
  });

  const saveRecord = useCallback(
    (id: string, show: ShowInfo, patch: Partial<TrackRecord>, message: string): boolean => {
      const defaultPlatforms = Array.isArray(show.links)
        ? show.links
        : 'platforms' in show && Array.isArray(show.platforms)
          ? show.platforms
          : [];
      const current = recordsRef.current[id] ?? {
        title: show.title,
        original: show.original,
        cover: show.cover,
        platforms: defaultPlatforms,
        tracked: false,
        watched: 0,
        links: {},
      };
      const updatedRecord: TrackRecord = {
        ...current,
        ...patch,
        watched:
          patch.watched != null && Number.isFinite(patch.watched)
            ? Math.min(Math.max(patch.watched, 0), 99999)
            : current.watched,
      };
      const next: RecordsMap = { ...recordsRef.current, [id]: updatedRecord };

      try {
        storeRecords(next);
        sync.requestSync();
        setNotice(message);
        return true;
      } catch {
        setNotice('保存失败。请检查浏览器存储设置。');
        return false;
      }
    },
    [storeRecords, sync],
  );

  const selectDate = useCallback((date: string, focusDay = false) => {
    setSelected(date);
    if (focusDay) {
      requestAnimationFrame(() => {
        document.getElementById('date-' + date)?.focus();
      });
    }
  }, []);

  const exportBackup = useCallback(() => {
    const blob = new Blob([JSON.stringify({ version: 1, records: recordsRef.current }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = url;
    download.download = `放送簿-${today}.json`;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const importBackup = useCallback(
    async (file: File) => {
      try {
        if (file.size > 2_000_000) throw new Error('备份文件过大');
        const data = JSON.parse(await file.text()) as { version?: unknown; records?: unknown };
        if (data?.version !== 1) throw new Error('备份格式不正确');
        const imported = validateRecords(data.records);
        const merged: RecordsMap = { ...recordsRef.current };
        for (const [id, item] of Object.entries(imported)) {
          merged[id] = {
            ...item,
            links: { ...recordsRef.current[id]?.links, ...item.links },
          };
        }
        storeRecords(merged);
        sync.requestSync();
        setNotice(
          `已导入 ${Object.keys(imported).length} 条记录，同一番剧的状态和进度以备份为准。`,
        );
      } catch (error) {
        const reason = error instanceof Error ? ` ${error.message}` : '';
        setNotice(`导入失败。请检查文件格式或浏览器存储。${reason}`);
      }
    },
    [storeRecords, sync],
  );

  useEffect(() => {
    let active = true;
    async function loadSchedule() {
      try {
        const response = await fetch('./api/schedule');
        if (!response.ok) throw new Error('Schedule unavailable');
        const data = (await response.json()) as ScheduleSnapshot;
        if (!active) return;
        setSnapshot(data);
        const updated = formatUpdatedTimestamp(data.generatedAt);
        const missing = data.unavailable ? ` · ${data.unavailable} 部分集数据暂缺` : '';
        const fallback =
          response.headers.get('X-Schedule-Source') === 'bundled' ? ' · 发布时快照' : '';
        setSourceStatus(`数据更新于 ${updated}${missing}${fallback}`);
      } catch {
        if (!active) return;
        setSnapshot(null);
        setSourceStatus('放送数据暂不可用');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadSchedule();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== storageKey) return;
      try {
        const next = validateRecords(JSON.parse(event.newValue || '{}'));
        recordsRef.current = next;
        setRecords(next);
        sync.requestSync();
      } catch {
        setNotice('无法读取其他标签页的追番记录。');
      }
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [sync]);

  return (
    <>
      <header class="top">
        <div class="shell top-inner">
          <a class="brand" href="./">
            <span class="brand-mark" aria-hidden="true" />
            放送簿
          </a>
          <nav aria-label="主导航">
            <button
              type="button"
              class="tab"
              id="calendar-tab"
              aria-current={view === 'calendar' ? 'page' : undefined}
              onClick={() => setView('calendar')}
            >
              放送日历
            </button>
            <button
              type="button"
              class="tab"
              id="library-tab"
              aria-current={view === 'library' ? 'page' : undefined}
              onClick={() => setView('library')}
            >
              我的追番
            </button>
          </nav>
        </div>
      </header>

      <main class="shell">
        <section class="intro">
          <p class="eyebrow" id="intro-date">{`${dateLabel(today)} · 北京时间`}</p>
          <h1 id="heading">{view === 'calendar' ? '新番放送日历' : '我的追番'}</h1>
          <p class="subhead" id="description">
            {view === 'calendar'
              ? '按日期查看日本新番，顺手记下看到第几集。'
              : '管理正在追看的番剧、观看进度和收藏的播放地址。'}
          </p>
        </section>

        <CalendarView
          hidden={view !== 'calendar'}
          snapshot={snapshot}
          selected={selected}
          loading={loading}
          records={records}
          onSelectDate={selectDate}
          onSaveRecord={saveRecord}
          onOpenLinkEditor={setLinkTarget}
        />

        <LibraryView
          hidden={view !== 'library'}
          records={records}
          snapshot={snapshot}
          syncStatusMessage={sync.statusMessage}
          onOpenSyncDialog={() => setSyncDialogOpen(true)}
          onExportBackup={exportBackup}
          onImportBackup={importBackup}
          onSaveRecord={saveRecord}
          onOpenLinkEditor={setLinkTarget}
        />

        <p id="notice" role="status">
          {notice}
        </p>

        <footer class="muted">
          <span id="source-status">{sourceStatus}</span>
          <span>
            数据{' '}
            <a href="https://bgm.tv/calendar" target="_blank" rel="noreferrer">
              Bangumi
            </a>{' '}
            ·{' '}
            <a
              href="https://github.com/bangumi-data/bangumi-data"
              target="_blank"
              rel="noreferrer"
            >
              bangumi-data
            </a>
          </span>
        </footer>
      </main>

      <LinkDialog
        target={linkTarget}
        records={records}
        onClose={() => setLinkTarget(null)}
        onSaveRecord={saveRecord}
      />

      <SyncDialog
        open={syncDialogOpen}
        onClose={() => setSyncDialogOpen(false)}
        sync={sync}
      />
    </>
  );
}
