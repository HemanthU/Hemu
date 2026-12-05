import { Download, HardDrive, Play, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/music/States';
import type { Track } from '@/data/music/types';
import {
  getOfflineTrack,
  listOfflineTracks,
  removeOfflineTrack,
  type OfflineTrackRecord,
} from '@/playback/offlineCache';
import { usePlayer } from '@/state/player';

type OfflineTrackMeta = Omit<OfflineTrackRecord, 'blob'>;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toPlayerTrack(item: OfflineTrackMeta): Track {
  return {
    videoId: item.videoId,
    title: item.title,
    artists: item.artist ? [{ name: item.artist, id: null }] : [],
    album: null,
    durationSec: 0,
    thumbnail: item.artworkUrl ?? '',
    explicit: false,
    index: null,
    plays: null,
  };
}

export default function OfflinePage() {
  const [tracks, setTracks] = useState<OfflineTrackMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const nowPlayingId = usePlayer((s) => s.nowPlaying?.videoId);

  const refresh = useCallback(async () => {
    setLoading(true);
    const list = await listOfflineTracks();
    setTracks(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const totalBytes = tracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);

  const playAt = (index: number) => {
    if (!tracks.length) return;
    usePlayer.getState().playTracks(
      tracks.map(toPlayerTrack),
      index,
      { title: 'Offline Downloads', type: 'library', id: 'offline' },
    );
  };

  const handleExport = async (item: OfflineTrackMeta) => {
    const full = await getOfflineTrack(item.videoId);
    if (!full) return;
    const ext = full.mimeType.includes('webm') ? 'webm' : 'm4a';
    const safeName = `${full.title}${full.artist ? ` - ${full.artist}` : ''}`.replace(/[\\/:*?"<>|]/g, '_');
    const url = URL.createObjectURL(full.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const handleDelete = async (videoId: string) => {
    await removeOfflineTrack(videoId);
    setTracks((prev) => prev.filter((t) => t.videoId !== videoId));
  };

  const handleClearAll = async () => {
    await Promise.all(tracks.map((t) => removeOfflineTrack(t.videoId)));
    setTracks([]);
  };

  return (
    <>
      <PageHeader title="Offline Downloads" />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-lg bg-key/15 text-key">
            <HardDrive size={20} />
          </div>
          <div>
            <div className="type-body-emphasized text-primary">
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} cached
            </div>
            <div className="type-caption text-secondary">
              {formatBytes(totalBytes)} used in browser offline storage
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refresh()}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 type-subhead text-primary hover:bg-white/15"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          {tracks.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => playAt(0)}
                className="flex items-center gap-1.5 rounded-lg bg-key px-3.5 py-1.5 type-subhead-emphasized text-white hover:brightness-110"
              >
                <Play size={14} fill="currentColor" />
                Play All
              </button>
              <button
                type="button"
                onClick={() => void handleClearAll()}
                className="flex items-center gap-1.5 rounded-lg bg-red-500/15 px-3 py-1.5 type-subhead text-red-400 hover:bg-red-500/25"
              >
                <Trash2 size={14} />
                Clear All
              </button>
            </>
          )}
        </div>
      </div>

      {!loading && tracks.length === 0 ? (
        <EmptyState
          title="No offline tracks yet"
          detail="Open any track's ⋯ menu and choose Save Offline to cache it for playback without internet."
        />
      ) : (
        <ul className="flex flex-col divide-y divide-white/5">
          {tracks.map((item, idx) => {
            const active = nowPlayingId === item.videoId;
            return (
              <li
                key={item.videoId}
                className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-white/5"
              >
                <button
                  type="button"
                  onClick={() => playAt(idx)}
                  className="relative size-11 flex-none overflow-hidden rounded-md bg-white/10"
                  aria-label={`Play ${item.title}`}
                >
                  {item.artworkUrl ? (
                    <img src={item.artworkUrl} alt="" className="size-full object-cover" />
                  ) : (
                    <div className="grid size-full place-items-center text-secondary">
                      <HardDrive size={18} />
                    </div>
                  )}
                  <span className="absolute inset-0 grid place-items-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play size={16} fill="currentColor" className="text-white" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => playAt(idx)}
                  className="min-w-0 flex-1 text-start"
                >
                  <div className={`truncate type-body-emphasized ${active ? 'text-key' : 'text-primary'}`}>
                    {item.title}
                  </div>
                  <div className="truncate type-caption text-secondary">
                    {item.artist || 'Unknown Artist'} · {formatBytes(item.sizeBytes)}
                  </div>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleExport(item)}
                    title="Export audio file"
                    aria-label={`Download ${item.title}`}
                    className="grid size-8 place-items-center rounded-md text-secondary hover:bg-white/10 hover:text-primary"
                  >
                    <Download size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.videoId)}
                    title="Remove from offline cache"
                    aria-label={`Remove ${item.title}`}
                    className="grid size-8 place-items-center rounded-md text-secondary hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
