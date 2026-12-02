import { useEffect, useRef, useState } from 'preact/hooks';
import { type CloudSyncController, syncKeyPattern } from '../hooks/useCloudSync.ts';

export interface SyncDialogProps {
  open: boolean;
  onClose: () => void;
  sync: CloudSyncController;
}

export function SyncDialog({ open, onClose, sync }: SyncDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [keyInput, setKeyInput] = useState('');
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setKeyInput(sync.connectedKey ?? '');
      setLocalNotice(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      setKeyInput('');
      setLocalNotice(null);
      dialog.close();
    }
  }, [open, sync.connectedKey]);

  const displayedNotice = localNotice ?? sync.statusMessage;

  return (
    <dialog
      ref={dialogRef}
      id="sync-dialog"
      aria-labelledby="sync-title"
      onClose={() => {
        setKeyInput('');
        setLocalNotice(null);
        if (open) onClose();
      }}
    >
      <form
        id="sync-form"
        onSubmit={event => {
          event.preventDefault();
          setLocalNotice(null);
          sync.connect(keyInput);
        }}
      >
        <h2 id="sync-title">云同步</h2>
        <p class="muted">
          生成密钥后请妥善保存。其他设备输入同一个密钥即可读取和修改这份追番记录。
        </p>
        <label for="sync-key">同步密钥</label>
        <input
          ref={inputRef}
          type="password"
          id="sync-key"
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          readOnly={sync.running}
          value={keyInput}
          onInput={event => setKeyInput(event.currentTarget.value)}
        />
        <p id="sync-notice" role="status" class="muted">
          {displayedNotice}
        </p>

        <div id="sync-conflict" class="dialog-actions" hidden={!sync.conflict}>
          <button
            type="button"
            id="sync-use-cloud"
            disabled={sync.running}
            onClick={() => {
              setLocalNotice(null);
              sync.resolveConflict('cloud');
            }}
          >
            用云端覆盖本机
          </button>
          <button
            type="button"
            id="sync-keep-local"
            disabled={sync.running}
            onClick={() => {
              setLocalNotice(null);
              sync.resolveConflict('local');
            }}
          >
            用本机覆盖云端
          </button>
        </div>

        <div class="dialog-actions">
          <button
            type="button"
            class="quiet"
            id="sync-disconnect"
            hidden={!sync.connectedKey}
            disabled={sync.running}
            onClick={() => {
              setKeyInput('');
              setLocalNotice(null);
              sync.disconnect();
            }}
          >
            断开
          </button>
          <button type="button" class="quiet" id="sync-close" onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            id="sync-retry"
            hidden={!sync.connectedKey || sync.conflict}
            disabled={sync.running}
            onClick={() => {
              setLocalNotice(null);
              sync.requestSync();
            }}
          >
            立即同步
          </button>
          <button
            type="button"
            id="sync-generate"
            disabled={sync.running}
            onClick={() => {
              const generated = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
                byte.toString(16).padStart(2, '0'),
              ).join('');
              setKeyInput(generated);
              setLocalNotice(null);
              queueMicrotask(() => {
                inputRef.current?.focus();
                inputRef.current?.select();
              });
            }}
          >
            生成密钥
          </button>
          <button
            type="button"
            id="sync-copy"
            onClick={async () => {
              const trimmed = keyInput.trim();
              if (!syncKeyPattern.test(trimmed)) {
                setLocalNotice('请先生成或输入同步密钥。');
                return;
              }
              try {
                await navigator.clipboard.writeText(trimmed);
                setLocalNotice('已复制密钥，可保存到密码管理器。');
              } catch {
                inputRef.current?.select();
                setLocalNotice('请用系统复制快捷键复制已选中的密钥。');
              }
            }}
          >
            复制密钥
          </button>
          <button type="submit" id="sync-connect" class="primary" disabled={sync.running}>
            连接
          </button>
        </div>
      </form>
    </dialog>
  );
}
