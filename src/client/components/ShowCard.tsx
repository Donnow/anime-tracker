import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlatformLink, ScheduleEntry, ShowInfo, TrackRecord } from '../../shared/types.ts';
import { formatShanghaiClock } from '../utils/date.ts';

function buildSearchLink(show: ShowInfo, entry?: ScheduleEntry): string {
  const keyword = [show.title, entry?.episode != null ? `第${entry.episode}集` : '动画'].join(' ');
  return 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(keyword);
}

function buildEpisodeMetadata(entry: ScheduleEntry, watched: number): string {
  const parts: string[] = [];
  if (entry.time) parts.push(formatShanghaiClock(entry.time) + ' 常规时刻');
  parts.push(entry.dateSource === 'weekly' ? '周播排期 · 分集日期待定' : `第 ${entry.episode} 集`);
  if (entry.dateSource === 'episode' && !entry.time) parts.push('日本日期');
  if (entry.time && Date.parse(entry.time) > Date.now()) parts.push('预计放送');
  if (entry.episode != null && watched >= entry.episode && watched > 0) parts.push('已看');
  return parts.join(' · ');
}

export interface LinkEditorTarget {
  id: string;
  show: ShowInfo;
  episode?: number | string;
  opener: HTMLElement | null;
}

export interface ShowCardProps {
  id: string;
  show: ShowInfo;
  record?: TrackRecord;
  entry?: ScheduleEntry;
  canMarkWatched?: boolean;
  platformLinks: PlatformLink[];
  onSaveRecord: (
    id: string,
    show: ShowInfo,
    patch: Partial<TrackRecord>,
    message: string,
  ) => boolean;
  onOpenLinkEditor: (target: LinkEditorTarget) => void;
}

export function ShowCard({
  id,
  show,
  record,
  entry,
  canMarkWatched = false,
  platformLinks,
  onSaveRecord,
  onOpenLinkEditor,
}: ShowCardProps) {
  const [failedCover, setFailedCover] = useState<string | null>(null);
  const watched = record?.watched ?? 0;
  const [draftWatched, setDraftWatched] = useState<string>(String(watched));
  const followButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setDraftWatched(String(watched));
  }, [watched]);

  const episodeKey = entry?.episode != null ? String(entry.episode) : 'show';
  const savedUrl = record?.links?.[episodeKey] || record?.links?.show;
  const hasSpecificLink = Boolean(record?.links?.[episodeKey]);
  const episodeLinks = !entry && record
    ? Object.entries(record.links).filter(([key]) => key !== 'show')
    : [];

  return (
    <article class="card">
      <div class="cover">
        {show.cover && failedCover !== show.cover && (
          <img
            src={show.cover}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailedCover(show.cover)}
          />
        )}
      </div>

      <div>
        {entry && <p class="meta">{buildEpisodeMetadata(entry, watched)}</p>}
        <h3>{show.title}</h3>
        {show.original && show.original !== show.title && (
          <p class="muted original">{show.original}</p>
        )}
        {entry?.title && <p class="episode-title">{entry.title}</p>}

        {!entry && (
          <>
            <form
              class="progress"
              onSubmit={event => {
                event.preventDefault();
                const numeric = Number(draftWatched);
                if (Number.isFinite(numeric)) {
                  onSaveRecord(id, show, { watched: numeric }, '观看进度已更新。');
                }
              }}
            >
              <label for={`progress-${id}`}>已看到</label>
              <input
                id={`progress-${id}`}
                type="number"
                min="0"
                max="99999"
                step="any"
                required
                value={draftWatched}
                onInput={event => setDraftWatched(event.currentTarget.value)}
              />
              <span>集</span>
              <button type="submit" class="primary">
                保存
              </button>
            </form>
            {'latest' in show && show.latest != null && (
              <p class="episode-title">{`最近登记至第 ${show.latest} 集`}</p>
            )}
          </>
        )}
      </div>

      <div class="actions">
        {savedUrl && (
          <a class="action" href={savedUrl} target="_blank" rel="noreferrer">
            播放已存链接
          </a>
        )}
        {platformLinks.map(link => (
          <a key={link.url} class="action" href={link.url} target="_blank" rel="noreferrer">
            {link.label}
          </a>
        ))}
        <a
          class="action"
          href={buildSearchLink(show, entry)}
          target="_blank"
          rel="noreferrer"
        >
          {entry?.episode != null ? 'B 站搜本集' : 'B 站搜索'}
        </a>

        <button
          type="button"
          id={`link-${entry ? 'calendar' : 'library'}-${id}-${episodeKey}`}
          onClick={event =>
            onOpenLinkEditor({
              id,
              show,
              episode: entry?.episode,
              opener: event.currentTarget,
            })
          }
        >
          {hasSpecificLink ? '编辑链接' : '添加链接'}
        </button>

        {entry ? (
          <>
            <button
              ref={followButtonRef}
              type="button"
              id={`follow-${id}-${episodeKey}`}
              class="primary"
              aria-pressed={record?.tracked === true}
              onClick={() => {
                const nextTracked = !record?.tracked;
                onSaveRecord(
                  id,
                  show,
                  { tracked: nextTracked },
                  nextTracked ? '已加入追番。' : '已移出追番清单。',
                );
              }}
            >
              {record?.tracked ? '已追番' : '追这部'}
            </button>

            {entry.episode != null &&
              Number.isFinite(entry.episode) &&
              entry.episode > watched &&
              canMarkWatched && (
                <button
                  type="button"
                  onClick={() => {
                    const ep = entry.episode!;
                    onSaveRecord(
                      id,
                      show,
                      { tracked: true, watched: ep },
                      `已记录看到第 ${ep} 集。`,
                    );
                    followButtonRef.current?.focus();
                  }}
                >
                  看到本集
                </button>
              )}
          </>
        ) : (
          <button
            type="button"
            class={record?.tracked ? 'quiet' : 'primary'}
            onClick={() => {
              const wasTracked = Boolean(record?.tracked);
              const willRemoveCard = wasTracked && Object.keys(record?.links ?? {}).length === 0;
              onSaveRecord(
                id,
                show,
                { tracked: !wasTracked },
                wasTracked ? '已移出追番清单。' : '已加入追番。',
              );
              if (willRemoveCard) {
                document.getElementById('library-tab')?.focus();
              }
            }}
          >
            {record?.tracked ? '取消追番' : '追这部'}
          </button>
        )}
      </div>

      {episodeLinks.length > 0 && (
        <div class="actions">
          {episodeLinks.map(([epKey, url]) => {
            const label = `第 ${epKey} 集`;
            return (
              <Fragment key={epKey}>
                <a class="action" href={url} target="_blank" rel="noreferrer">
                  {label}
                </a>
                <button
                  type="button"
                  class="quiet"
                  id={`saved-library-${id}-${epKey}`}
                  aria-label={`编辑${label}链接`}
                  onClick={event =>
                    onOpenLinkEditor({
                      id,
                      show: record ?? show,
                      episode: epKey,
                      opener: event.currentTarget,
                    })
                  }
                >
                  编辑
                </button>
              </Fragment>
            );
          })}
        </div>
      )}
    </article>
  );
}
