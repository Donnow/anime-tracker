import { useRef } from 'preact/hooks';
import type { RecordsMap, ScheduleSnapshot, ShowInfo, TrackRecord } from '../../shared/types.ts';
import { type LinkEditorTarget, ShowCard } from './ShowCard.tsx';

export interface LibraryViewProps {
  hidden: boolean;
  records: RecordsMap;
  snapshot: ScheduleSnapshot | null;
  syncStatusMessage: string;
  onOpenSyncDialog: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onSaveRecord: (
    id: string,
    show: ShowInfo,
    patch: Partial<TrackRecord>,
    message: string,
  ) => boolean;
  onOpenLinkEditor: (target: LinkEditorTarget) => void;
}

export function LibraryView({
  hidden,
  records,
  snapshot,
  syncStatusMessage,
  onOpenSyncDialog,
  onExportBackup,
  onImportBackup,
  onSaveRecord,
  onOpenLinkEditor,
}: LibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const trackedIds: string[] = [];
  const savedOnlyIds: string[] = [];
  for (const [id, record] of Object.entries(records)) {
    if (record.tracked) trackedIds.push(id);
    else if (Object.keys(record.links).length > 0) savedOnlyIds.push(id);
  }
  const allIds = [...trackedIds, ...savedOnlyIds];

  return (
    <section id="library" aria-labelledby="library-title" hidden={hidden}>
      <div class="section-head">
        <div>
          <h2 id="library-title">追番清单</h2>
          <span class="muted" id="library-count">
            {`${trackedIds.length} 部在追`}
          </span>
        </div>
        <div class="backup">
          <button type="button" class="quiet" id="sync-button" onClick={onOpenSyncDialog}>
            云同步
          </button>
          <button
            type="button"
            class="quiet"
            id="import-button"
            onClick={() => fileInputRef.current?.click()}
          >
            导入
          </button>
          <button type="button" class="quiet" id="export-button" onClick={onExportBackup}>
            导出
          </button>
          <input
            ref={fileInputRef}
            id="import-file"
            type="file"
            accept="application/json,.json"
            hidden
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) onImportBackup(file);
            }}
          />
        </div>
      </div>

      <div class="cards" id="tracked">
        {allIds.length === 0 ? (
          <div class="empty">还没有追番记录。可以从放送日历加入一部番剧。</div>
        ) : (
          allIds.map(id => {
            const record = records[id];
            const show = snapshot?.shows[id] ?? record;
            return (
              <ShowCard
                key={id}
                id={id}
                show={show}
                record={record}
                platformLinks={snapshot?.shows[id]?.links ?? record?.platforms ?? []}
                onSaveRecord={onSaveRecord}
                onOpenLinkEditor={onOpenLinkEditor}
              />
            );
          })
        )}
      </div>

      <p id="sync-status" role="status" class="muted footnote">
        {syncStatusMessage}
      </p>
    </section>
  );
}
