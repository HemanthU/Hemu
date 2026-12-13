import { proxyUrl } from '@bitchord/shared/bridge';
import { getBridge } from '@/extension/bridge';
import { getInnertube } from './youtube/innertube';
import { resolvePlayer } from './youtube/resolver';

export interface OfflineTrackRecord {
  videoId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  mimeType: string;
  sizeBytes: number;
  savedAt: number;
  blob: Blob;
}

const DB_NAME = 'hemu:offline-tracks';
const STORE_NAME = 'tracks';
const DB_VERSION = 1;

const cachedVideoIds = new Set<string>();
let indexLoaded = false;

export function isTrackCached(videoId: string): boolean {
  return cachedVideoIds.has(videoId);
}

export async function initOfflineCacheIndex(): Promise<void> {
  if (indexLoaded) return;
  try {
    const db = await openDb();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    });
    for (const k of keys) {
      if (typeof k === 'string') cachedVideoIds.add(k);
    }
    indexLoaded = true;
  } catch {
    // Ignore IDB errors when storage is unavailable.
  }
}

void initOfflineCacheIndex();

async function fetchArtworkAsDataUrl(rawUrl: string | null | undefined): Promise<string | null> {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('data:')) return rawUrl;
  try {
    const url = getBridge()?.transport === 'local' ? proxyUrl(rawUrl) : rawUrl;
    const res = await fetch(url);
    if (!res.ok) return rawUrl;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : rawUrl);
      reader.onerror = () => resolve(rawUrl);
      reader.readAsDataURL(blob);
    });
  } catch {
    return rawUrl;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'videoId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getOfflineTrack(videoId: string): Promise<OfflineTrackRecord | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(videoId);
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listOfflineTracks(): Promise<Omit<OfflineTrackRecord, 'blob'>[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<OfflineTrackRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    return rows
      .map(({ blob: _b, ...meta }) => meta)
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export async function removeOfflineTrack(videoId: string): Promise<void> {
  cachedVideoIds.delete(videoId);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(videoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheAndDownloadTrack(
  videoId: string,
  meta: { title: string; artist: string; artworkUrl?: string | null },
  triggerDownload = false,
): Promise<OfflineTrackRecord> {
  const yt = await getInnertube();
  const resolved = await resolvePlayer(yt, videoId, new Set(), false);
  const formats = (resolved.info.streaming_data?.adaptive_formats ?? [])
    .filter((f) => f.has_audio && !f.has_video && (f.url || f.signature_cipher || f.cipher))
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

  const chosen = formats[0];
  if (!chosen) throw new Error('No direct audio stream available to save offline');

  const rawUrl = await chosen.decipher(yt.session.player);
  const fetchUrl = getBridge()?.transport === 'local' ? proxyUrl(rawUrl) : rawUrl;

  const res = await fetch(fetchUrl);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const mimeType = chosen.mime_type?.split(';')[0] || blob.type || 'audio/mp4';
  const cachedArtwork = await fetchArtworkAsDataUrl(meta.artworkUrl);
  const record: OfflineTrackRecord = {
    videoId,
    title: meta.title || resolved.info.basic_info.title || videoId,
    artist: meta.artist || resolved.info.basic_info.author || '',
    artworkUrl: cachedArtwork,
    mimeType,
    sizeBytes: blob.size,
    savedAt: Date.now(),
    blob,
  };

  cachedVideoIds.add(videoId);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (triggerDownload) {
    const ext = mimeType.includes('webm') ? 'webm' : 'm4a';
    const safeName = `${record.title}${record.artist ? ` - ${record.artist}` : ''}`.replace(/[\\/:*?"<>|]/g, '_');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return record;
}
