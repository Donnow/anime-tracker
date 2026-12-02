import { useEffect, useRef, useState } from 'preact/hooks';
import { biliLink } from '../../shared/records.ts';
import type { RecordsMap, ShowInfo, TrackRecord } from '../../shared/types.ts';
import type { LinkEditorTarget } from './ShowCard.tsx';

export interface LinkDialogProps {
  target: LinkEditorTarget | null;
  records: RecordsMap;
  onClose: () => void;
  onSaveRecord: (
    id: string,
    show: ShowInfo,
    patch: Partial<TrackRecord>,
    message: string,
  ) => boolean;
}

export function LinkDialog({ target, records, onClose, onSaveRecord }: LinkDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const episodeKey = target?.episode != null ? String(target.episode) : 'show';
  const existingUrl = target ? (records[target.id]?.links?.[episodeKey] ?? '') : '';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (target) {
      setUrlInput(existingUrl);
      setErrorMessage('');
      if (!dialog.open) {
        dialog.showModal();
      }
      inputRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [target, existingUrl]);

  function closeAndRestoreFocus() {
    const opener = target?.opener;
    onClose();
    opener?.focus();
  }

  function applyUrl(nextUrl: string | null) {
    if (!target) return;
    const links = { ...records[target.id]?.links };
    if (nextUrl) links[episodeKey] = nextUrl;
    else delete links[episodeKey];

    const ok = onSaveRecord(
      target.id,
      target.show,
      { links },
      nextUrl ? 'B 站链接已保存。' : '已清除这条地址。',
    );
    if (ok) {
      closeAndRestoreFocus();
    } else {
      setErrorMessage('浏览器存储不可用。');
    }
  }

  const titleText = target
    ? target.episode != null
      ? `${target.show.title} · 第 ${target.episode} 集`
      : target.show.title
    : '';

  return (
    <dialog
      ref={dialogRef}
      id="link-dialog"
      onClose={() => {
        if (target) onClose();
      }}
    >
      <form
        id="link-form"
        onSubmit={event => {
          event.preventDefault();
          const normalized = biliLink(urlInput);
          if (normalized) {
            applyUrl(normalized);
          } else {
            setErrorMessage('请输入 B 站视频、番剧或 b23.tv 分享地址。');
          }
        }}
      >
        <h2>保存 B 站链接</h2>
        <p id="link-title" class="muted">
          {titleText}
        </p>
        <label for="link-input">视频或番剧地址</label>
        <input
          ref={inputRef}
          id="link-input"
          type="url"
          placeholder="https://www.bilibili.com/video/BV…"
          autocomplete="off"
          value={urlInput}
          onInput={event => setUrlInput(event.currentTarget.value)}
        />
        <p id="link-error" role="alert">
          {errorMessage}
        </p>
        <div class="dialog-actions">
          <button
            type="button"
            class="quiet"
            id="clear-link"
            hidden={!existingUrl}
            onClick={() => applyUrl(null)}
          >
            清除地址
          </button>
          <button type="button" id="cancel-link" onClick={closeAndRestoreFocus}>
            取消
          </button>
          <button type="submit" class="primary">
            保存
          </button>
        </div>
      </form>
    </dialog>
  );
}
