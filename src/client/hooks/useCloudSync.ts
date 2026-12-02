import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { validateRecords } from '../../shared/records.ts';
import type {
  ProgressReadResponse,
  ProgressWriteRequest,
  ProgressWriteResponse,
  RecordsMap,
} from '../../shared/types.ts';

const settingsKey = 'anime-tracker.cloud.v1';
export const syncKeyPattern = /^[a-f0-9]{64}$/;

interface SyncSettings {
  key: string;
  revision: number;
  base: string;
}

function loadSettings(): SyncSettings | null {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) || 'null');
    if (
      saved &&
      syncKeyPattern.test(saved.key) &&
      Number.isSafeInteger(saved.revision) &&
      typeof saved.base === 'string'
    ) {
      return saved as SyncSettings;
    }
  } catch {
    // Local tracking remains available if sync settings cannot be read.
  }
  return null;
}

async function fetchCloudProgress(key: string): Promise<ProgressReadResponse>;
async function fetchCloudProgress(
  key: string,
  payload: ProgressWriteRequest,
): Promise<ProgressWriteResponse | null>;
async function fetchCloudProgress(
  key: string,
  payload?: ProgressWriteRequest,
): Promise<ProgressReadResponse | ProgressWriteResponse | null> {
  const response = await fetch('./api/progress', {
    method: payload ? 'PUT' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
    body: payload ? JSON.stringify(payload) : undefined,
  });

  if (response.status === 409) return null;
  if (response.status === 413) throw new Error('追番数据太大，可先导出备份。');
  if (!response.ok) throw new Error('暂时无法同步到 D1，改动保留在本机。');

  const result = (await response.json()) as Record<string, unknown>;
  if (typeof result.revision !== 'number' || !Number.isSafeInteger(result.revision) || result.revision < 0) {
    throw new Error('同步响应异常，改动保留在本机。');
  }
  if (!payload) {
    return {
      revision: result.revision,
      records: validateRecords(result.records),
    };
  }
  return { revision: result.revision };
}

export interface CloudSyncController {
  statusMessage: string;
  connectedKey: string | null;
  running: boolean;
  conflict: boolean;
  requestSync: () => void;
  connect: (rawKey: string) => void;
  disconnect: () => void;
  resolveConflict: (resolution: 'cloud' | 'local') => void;
  setStatusMessage: (message: string) => void;
}

export function useCloudSync({
  readRecords,
  applyRecords,
}: {
  readRecords: () => RecordsMap;
  applyRecords: (next: RecordsMap) => void;
}): CloudSyncController {
  const initialSettings = useRef<SyncSettings | null>(loadSettings());
  const settingsRef = useRef<SyncSettings | null>(initialSettings.current);
  const runningRef = useRef(false);
  const pendingRef = useRef(false);
  const conflictRef = useRef(false);

  const readRef = useRef(readRecords);
  readRef.current = readRecords;
  const applyRef = useRef(applyRecords);
  applyRef.current = applyRecords;

  const [connectedKey, setConnectedKey] = useState<string | null>(initialSettings.current?.key ?? null);
  const [running, setRunning] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    initialSettings.current ? '正在同步到 Cloudflare D1…' : '记录仅保存在这台设备。',
  );

  const persistSettings = useCallback((next: SyncSettings | null) => {
    if (next) localStorage.setItem(settingsKey, JSON.stringify(next));
    else localStorage.removeItem(settingsKey);
    settingsRef.current = next;
    setConnectedKey(next?.key ?? null);
  }, []);

  const setConflictState = useCallback((value: boolean) => {
    conflictRef.current = value;
    setConflict(value);
  }, []);

  const synchronize = useCallback(
    async (resolution?: 'cloud' | 'local') => {
      const currentSettings = settingsRef.current;
      if (!currentSettings || (conflictRef.current && !resolution)) return;
      if (runningRef.current) {
        pendingRef.current = true;
        return;
      }

      runningRef.current = true;
      setRunning(true);
      let nextMessage = '已同步到 Cloudflare D1';
      setStatusMessage('正在同步到 Cloudflare D1…');

      try {
        const { key } = currentSettings;
        const remote = await fetchCloudProgress(key);
        const localRecords = validateRecords(readRef.current());
        const localData = JSON.stringify(localRecords);
        const remoteData = JSON.stringify(remote.records);
        const matchesCloud = localData === remoteData;
        const localChanged = localData !== currentSettings.base;
        const cloudChanged = remoteData !== currentSettings.base;
        const cloudRolledBack = remote.revision < currentSettings.revision;
        const needsResolution = !matchesCloud && ((localChanged && cloudChanged) || cloudRolledBack);

        if (matchesCloud) {
          persistSettings({ key, revision: remote.revision, base: remoteData });
          setConflictState(false);
        } else if (!resolution && needsResolution) {
          setConflictState(true);
          nextMessage = '本机和云端的记录有差异，请选择保留哪一份。';
        } else if (resolution === 'cloud' || (!localChanged && resolution !== 'local')) {
          applyRef.current(remote.records);
          persistSettings({ key, revision: remote.revision, base: remoteData });
          setConflictState(false);
        } else {
          const saved = await fetchCloudProgress(key, {
            revision: remote.revision,
            records: localRecords,
          });
          if (saved) {
            persistSettings({ key, revision: saved.revision, base: localData });
            setConflictState(false);
          } else {
            setConflictState(true);
            nextMessage = '另一台设备刚修改了云端记录，请确认要保留的版本。';
          }
        }
      } catch (error) {
        nextMessage =
          error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
            ? error.message
            : '暂时无法同步到 D1，改动保留在本机。';
      } finally {
        runningRef.current = false;
        setRunning(false);
        setStatusMessage(nextMessage);
        if (pendingRef.current) {
          pendingRef.current = false;
          if (!conflictRef.current) {
            void synchronize();
          }
        }
      }
    },
    [persistSettings, setConflictState],
  );

  const requestSync = useCallback(() => {
    void synchronize();
  }, [synchronize]);

  const connect = useCallback(
    (rawKey: string) => {
      const key = rawKey.trim();
      if (!syncKeyPattern.test(key)) {
        setStatusMessage('请输入 64 位同步密钥，或点击生成新密钥。');
        return;
      }
      try {
        if (settingsRef.current?.key !== key) {
          persistSettings({ key, revision: 0, base: '{}' });
          setConflictState(false);
        }
        requestSync();
      } catch {
        setStatusMessage('无法保存同步设置。');
      }
    },
    [persistSettings, requestSync, setConflictState],
  );

  const disconnect = useCallback(() => {
    try {
      persistSettings(null);
      setConflictState(false);
      setStatusMessage('已断开云同步，现有记录仍保留在本机和云端。');
    } catch {
      setStatusMessage('无法清除同步设置。');
    }
  }, [persistSettings, setConflictState]);

  const resolveConflict = useCallback(
    (resolution: 'cloud' | 'local') => {
      void synchronize(resolution);
    },
    [synchronize],
  );

  useEffect(() => {
    if (settingsRef.current) {
      requestSync();
    }
    window.addEventListener('online', requestSync);
    window.addEventListener('focus', requestSync);
    return () => {
      window.removeEventListener('online', requestSync);
      window.removeEventListener('focus', requestSync);
    };
  }, [requestSync]);

  return {
    statusMessage,
    connectedKey,
    running,
    conflict,
    requestSync,
    connect,
    disconnect,
    resolveConflict,
    setStatusMessage,
  };
}
