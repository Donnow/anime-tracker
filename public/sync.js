import { validateRecords } from './records.js';

const settingsKey = 'anime-tracker.cloud.v1';
const keyPattern = /^[a-f0-9]{64}$/;

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) || 'null');
    if (keyPattern.test(saved?.key) && Number.isSafeInteger(saved.revision) && typeof saved.base === 'string') return saved;
  } catch {
    // Local tracking remains available if sync settings could not be read.
  }
  return null;
}

async function fetchRecords(key, data) {
  const response = await fetch('./api/progress', {
    method: data ? 'PUT' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      ...(data && { 'Content-Type': 'application/json' }),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
    body: data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 409) return null;
  if (response.status === 413) throw new Error('追番数据太大，可先导出备份。');
  if (!response.ok) throw new Error('暂时无法同步到 D1，改动保留在本机。');
  const result = await response.json();
  if (!Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error('同步响应异常，改动保留在本机。');
  if (!data) result.records = validateRecords(result.records);
  return result;
}

export function setupSync({ read, apply }) {
  const get = id => document.getElementById(id);
  const status = get('sync-status');
  const dialog = get('sync-dialog');
  const input = get('sync-key');
  let settings = loadSettings();
  let running = false;
  let pending = false;
  let conflict = false;

  function setStatus(message) {
    status.textContent = message;
    get('sync-notice').textContent = message;
    get('sync-conflict').hidden = !conflict;
    get('sync-disconnect').hidden = !settings;
    get('sync-retry').hidden = !settings || conflict;
    for (const id of ['sync-connect', 'sync-disconnect', 'sync-generate', 'sync-retry', 'sync-keep-local', 'sync-use-cloud']) {
      get(id).disabled = running;
    }
    input.readOnly = running;
  }

  function persist(next) {
    if (next) localStorage.setItem(settingsKey, JSON.stringify(next));
    else localStorage.removeItem(settingsKey);
    settings = next;
  }

  async function synchronize(resolution) {
    if (!settings || (conflict && !resolution)) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    let message = '已同步到 Cloudflare D1';
    setStatus('正在同步到 Cloudflare D1…');
    try {
      const key = settings.key;
      const remote = await fetchRecords(key);
      const local = JSON.stringify(validateRecords(read()));
      const remoteData = JSON.stringify(remote.records);
      const localChanged = local !== settings.base;
      const cloudChanged = remoteData !== settings.base;
      const diverged = local !== remoteData
        && ((localChanged && cloudChanged) || remote.revision < settings.revision);
      if (!resolution && diverged) {
        conflict = true;
        message = '本机和云端的记录有差异，请选择保留哪一份。';
      } else if (resolution === 'cloud' || (!localChanged && resolution !== 'local')) {
        if (local !== remoteData) apply(remote.records);
        persist({ key, revision: remote.revision, base: remoteData });
        conflict = false;
      } else if (local === remoteData) {
        persist({ key, revision: remote.revision, base: remoteData });
        conflict = false;
      } else {
        const saved = await fetchRecords(key, { revision: remote.revision, records: JSON.parse(local) });
        if (saved) {
          persist({ key, revision: saved.revision, base: local });
          conflict = false;
        } else {
          conflict = true;
          message = '另一台设备刚修改了云端记录，请确认要保留的版本。';
        }
      }
    } catch (error) {
      message = error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
        ? error.message : '暂时无法同步到 D1，改动保留在本机。';
    } finally {
      running = false;
      setStatus(message);
      if (pending) {
        pending = false;
        if (!conflict) request();
      }
    }
  }

  function request() {
    void synchronize();
  }

  get('sync-button').addEventListener('click', () => {
    input.value = settings?.key ?? '';
    dialog.showModal();
    setStatus(status.textContent);
  });
  get('sync-close').addEventListener('click', () => {
    input.value = '';
    dialog.close();
  });
  dialog.addEventListener('close', () => { input.value = ''; });
  get('sync-generate').addEventListener('click', () => {
    input.value = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    input.focus();
    input.select();
  });
  get('sync-copy').addEventListener('click', async () => {
    const key = input.value.trim();
    if (!keyPattern.test(key)) {
      get('sync-notice').textContent = '请先生成或输入同步密钥。';
      return;
    }
    try {
      await navigator.clipboard.writeText(key);
      get('sync-notice').textContent = '已复制密钥，可保存到密码管理器。';
    } catch {
      input.select();
      get('sync-notice').textContent = '请用系统复制快捷键复制已选中的密钥。';
    }
  });
  get('sync-form').addEventListener('submit', event => {
    event.preventDefault();
    const key = input.value.trim();
    if (!keyPattern.test(key)) {
      setStatus('请输入 64 位同步密钥，或点击生成新密钥。');
      return;
    }
    try {
      if (settings?.key !== key) {
        persist({ key, revision: 0, base: '{}' });
        conflict = false;
      }
      request();
    } catch {
      setStatus('无法保存同步设置。');
    }
  });
  get('sync-disconnect').addEventListener('click', () => {
    try {
      persist(null);
      input.value = '';
      conflict = false;
      setStatus('已断开云同步，现有记录仍保留在本机和云端。');
    } catch {
      setStatus('无法清除同步设置。');
    }
  });
  get('sync-retry').addEventListener('click', request);
  get('sync-use-cloud').addEventListener('click', () => void synchronize('cloud'));
  get('sync-keep-local').addEventListener('click', () => void synchronize('local'));
  window.addEventListener('online', request);
  window.addEventListener('focus', request);

  if (settings) request();
  else setStatus('记录仅保存在这台设备。');
  return { request };
}
