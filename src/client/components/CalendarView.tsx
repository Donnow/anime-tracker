import type { RecordsMap, ScheduleSnapshot, ShowInfo, TrackRecord } from '../../shared/types.ts';
import { dateLabel, shiftDate, shortMonthDay, today, weekdayText } from '../utils/date.ts';
import { type LinkEditorTarget, ShowCard } from './ShowCard.tsx';

function calendarBounds(snapshot: ScheduleSnapshot | null) {
  const first = snapshot && snapshot.first < today ? snapshot.first : shiftDate(today, -7);
  const last = snapshot && snapshot.last > today ? snapshot.last : shiftDate(today, 7);
  return { first, last };
}

export interface CalendarViewProps {
  hidden: boolean;
  snapshot: ScheduleSnapshot | null;
  selected: string;
  loading: boolean;
  records: RecordsMap;
  onSelectDate: (date: string, focusDay?: boolean) => void;
  onSaveRecord: (
    id: string,
    show: ShowInfo,
    patch: Partial<TrackRecord>,
    message: string,
  ) => boolean;
  onOpenLinkEditor: (target: LinkEditorTarget) => void;
}

export function CalendarView({
  hidden,
  snapshot,
  selected,
  loading,
  records,
  onSelectDate,
  onSaveRecord,
  onOpenLinkEditor,
}: CalendarViewProps) {
  const { first, last } = calendarBounds(snapshot);
  const centeredStart = shiftDate(selected, -3);
  const latestStart = shiftDate(last, -6);
  let start = centeredStart;
  if (centeredStart < first) start = first;
  else if (centeredStart > latestStart) start = latestStart;

  const days = Array.from({ length: 7 }, (_, index) => shiftDate(start, index));
  const entries = snapshot?.days[selected] ?? [];

  return (
    <section id="calendar" aria-labelledby="day-title" hidden={hidden}>
      <div class="date-controls">
        <button
          type="button"
          class="icon-button"
          id="previous"
          aria-label="前一天"
          disabled={selected <= first}
          onClick={() => onSelectDate(shiftDate(selected, -1))}
        >
          ‹
        </button>

        <div class="days" id="days" aria-label="选择放送日期">
          {days.map(date => (
            <button
              key={date}
              type="button"
              class="day"
              id={`date-${date}`}
              aria-label={dateLabel(date) + (date === today ? '，今天' : '')}
              aria-pressed={date === selected}
              onClick={() => onSelectDate(date, true)}
            >
              <span>{weekdayText(date)}</span>
              <strong>{shortMonthDay(date)}</strong>
            </button>
          ))}
        </div>

        <button
          type="button"
          class="icon-button"
          id="next"
          aria-label="后一天"
          disabled={selected >= last}
          onClick={() => onSelectDate(shiftDate(selected, 1))}
        >
          ›
        </button>
      </div>

      <div class="section-head">
        <div>
          <h2 id="day-title">{selected === today ? '今日放送' : dateLabel(selected)}</h2>
          <span id="count" class="muted">
            {entries.length ? `${entries.length} 条` : ''}
          </span>
        </div>
        <button
          type="button"
          id="today-button"
          class="quiet"
          disabled={selected === today}
          onClick={() => onSelectDate(today, true)}
        >
          回到今天
        </button>
      </div>

      <div class="cards" id="entries">
        {loading ? (
          <div class="empty">正在读取放送日历…</div>
        ) : !snapshot ? (
          <div class="empty">日历暂时无法读取。刷新页面可重试。</div>
        ) : selected < snapshot.first || selected > snapshot.last ? (
          <div class="empty">这一天超出当前数据范围，等待下次更新。</div>
        ) : entries.length === 0 ? (
          <div class="empty">这天暂无收录的日本动画放送。</div>
        ) : (
          entries.map(entry => {
            const show = snapshot.shows[entry.id];
            if (!show) return null;
            const canMarkWatched = entry.time
              ? Date.parse(entry.time) <= Date.now()
              : selected <= today;
            const entryKey = `${entry.id}-${entry.episodeId ?? entry.episode ?? entry.dateSource}`;
            return (
              <ShowCard
                key={entryKey}
                id={entry.id}
                show={show}
                entry={entry}
                record={records[entry.id]}
                canMarkWatched={canMarkWatched}
                platformLinks={show.links ?? records[entry.id]?.platforms ?? []}
                onSaveRecord={onSaveRecord}
                onOpenLinkEditor={onOpenLinkEditor}
              />
            );
          })
        )}
      </div>

      <p class="muted footnote">
        日本放送日期来自 Bangumi。可推算的常规时刻显示为北京时间；B 站上架时间以站内为准。
      </p>
    </section>
  );
}
