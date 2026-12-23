import { registerPlugin } from '@capacitor/core';
import type { AppSettings, BackupPayload, CharacterCard, ChatSession, PresetMeta } from '../types';
import { isNativeAndroid } from './nativeStream';

interface FileExportPluginInterface {
  saveTextFile(options: {
    filename: string;
    content: string;
    mimeType?: string;
  }): Promise<{ saved: boolean; cancelled?: boolean }>;
}

const FileExport = registerPlugin<FileExportPluginInterface>('FileExport');

const DB_NAME = 'whalesong-rp-db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'whalesong-rp-settings-v1';

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  proxyUrl: '/api/chat',
  connectionMode: 'proxy',
  activePresetId: 'whalesong-1.0.2',
  userName: '你',
  userPersona: '',
  theme: 'paper',
  thinkingMode: 'off',
  memoryEnabled: false,
  maxHistoryMessages: 30,
  temperature: null,
  fontSize: 'md',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...parsed };
    // DeepSeek 官方已于 2026-07-24 下线 deepseek-chat / deepseek-reasoner，自动迁移到现行 ID
    if (merged.baseUrl.toLowerCase().includes('api.deepseek.com')) {
      const m = merged.model.trim();
      if (m === 'deepseek-chat' || !m) merged.model = 'deepseek-flash';
      if (m === 'deepseek-reasoner') merged.model = 'deepseek-v4-pro';
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('characters')) {
        db.createObjectStore('characters', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('customPresets')) {
        db.createObjectStore('customPresets', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('打开本地数据库失败'));
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error || new Error(`读取 ${storeName} 失败`));
  });
}

async function putToStore<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(`写入 ${storeName} 失败`));
  });
}

async function deleteFromStore(storeName: string, id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(`删除 ${storeName} 失败`));
  });
}

export const dbApi = {
  getCharacters: () => getAllFromStore<CharacterCard>('characters'),
  saveCharacter: (c: CharacterCard) => putToStore('characters', c),
  deleteCharacter: (id: string) => deleteFromStore('characters', id),

  getSessions: () => getAllFromStore<ChatSession>('sessions'),
  saveSession: (s: ChatSession) => putToStore('sessions', s),
  deleteSession: (id: string) => deleteFromStore('sessions', id),

  getCustomPresets: () => getAllFromStore<PresetMeta>('customPresets'),
  saveCustomPreset: (p: PresetMeta) => putToStore('customPresets', p),
  deleteCustomPreset: (id: string) => deleteFromStore('customPresets', id),
};

export function buildBackup(params: {
  characters: CharacterCard[];
  sessions: ChatSession[];
  customPresets: PresetMeta[];
  settings: AppSettings;
}): BackupPayload {
  const { apiKey: _omitKey, ...safeSettings } = params.settings;
  return {
    format: 'whalesong-rp-backup',
    version: 1,
    exportedAt: Date.now(),
    characters: params.characters,
    sessions: params.sessions,
    customPresets: params.customPresets,
    settings: safeSettings,
  };
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 延时回收 blob URL，避免 iOS Safari / 移动端浏览器尚未读取就被撤销
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function exportTextFile(
  filename: string,
  content: string,
  mime = 'application/json;charset=utf-8',
): Promise<{ saved: boolean; cancelled: boolean; method: 'android-picker' | 'browser-download' }> {
  if (isNativeAndroid()) {
    const cleanMime = mime.split(';')[0].trim() || 'application/json';
    const res = await FileExport.saveTextFile({ filename, content, mimeType: cleanMime });
    return {
      saved: Boolean(res.saved),
      cancelled: Boolean(res.cancelled),
      method: 'android-picker',
    };
  }
  downloadTextFile(filename, content, mime);
  return { saved: true, cancelled: false, method: 'browser-download' };
}
