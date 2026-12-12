import { ChevronLeft, ChevronRight, Download, HardDriveDownload, Moon, MoreHorizontal, PictureInPicture2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { usePlayer, type SleepTimerMode } from '@/state/player';
import { showToast } from '@/state/toast';
import { toggleMiniWidget } from './miniWidget';

export function saveTrackWithToast(
  videoId: string,
  meta: { title: string; artist: string; artworkUrl?: string | null },
  download: boolean,
) {
  showToast(download ? 'Preparing audio download…' : 'Saving track offline…');
  void import('@/playback/offlineCache')
    .then((m) => m.cacheAndDownloadTrack(videoId, meta, download))
    .then(() => {
      showToast(download ? `Downloading "${meta.title}"` : `Saved "${meta.title}" offline`, 'success');
    })
    .catch((err) => {
      showToast(err instanceof Error ? err.message : 'Offline save failed', 'error', 3500);
    });
}

const SLEEP_TIMER_OPTIONS: { mode: SleepTimerMode; label: string; shortLabel?: string }[] = [
  { mode: 'off', label: 'Off' },
  { mode: '15m', label: '15 minutes', shortLabel: '15m' },
  { mode: '30m', label: '30 minutes', shortLabel: '30m' },
  { mode: '45m', label: '45 minutes', shortLabel: '45m' },
  { mode: '60m', label: '1 hour', shortLabel: '1h' },
  { mode: 'end-of-track', label: 'End of current track', shortLabel: 'End' },
];

/** Submenu for choosing the sleep timer duration. */
export function SleepTimerChoices({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const sleepTimerMode = usePlayer((s) => s.sleepTimerMode);
  const setSleepTimer = usePlayer((s) => s.setSleepTimer);

  return (
    <>
      <MenuItem icon={<ChevronLeft size={14} />} onSelect={onBack}>
        Back
      </MenuItem>
      <MenuSeparator />
      <MenuHeader>Sleep Timer</MenuHeader>
      {SLEEP_TIMER_OPTIONS.map((opt) => (
        <MenuItem
          key={opt.mode}
          checked={sleepTimerMode === opt.mode}
          onSelect={() => {
            setSleepTimer(opt.mode);
            showToast(opt.mode === 'off' ? 'Sleep timer turned off' : `Sleep timer set: ${opt.label}`, 'success');
            onDone();
          }}
        >
          {opt.label}
        </MenuItem>
      ))}
    </>
  );
}

/** Shared Sleep Timer + Floating Mini Player menu items for player menus. */
export function PlayerControlMenuItems({
  onClose,
  onOpenSleepTimer,
}: {
  onClose: () => void;
  onOpenSleepTimer: () => void;
}) {
  const sleepTimerMode = usePlayer((s) => s.sleepTimerMode);
  const activeOption = SLEEP_TIMER_OPTIONS.find((o) => o.mode === sleepTimerMode && o.mode !== 'off');

  return (
    <>
      <MenuItem
        icon={<Moon size={15} />}
        trailing={
          <span className="flex items-center gap-1">
            {activeOption?.shortLabel && <span className="type-caption text-key">{activeOption.shortLabel}</span>}
            <ChevronRight size={14} />
          </span>
        }
        onSelect={onOpenSleepTimer}
      >
        Sleep Timer
      </MenuItem>
      <MenuItem
        icon={<PictureInPicture2 size={15} />}
        onSelect={() => {
          onClose();
          void toggleMiniWidget().then((result) => {
            if (result === 'opened') showToast('Mini player opened');
            else if (result === 'closed') showToast('Mini player closed');
            else showToast('Floating mini player is not supported or was blocked by your browser', 'error', 3500);
          });
        }}
      >
        Floating Mini Player
      </MenuItem>
    </>
  );
}

function PlayerMoreMenuItems({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<'main' | 'sleep'>('main');
  const nowPlaying = usePlayer((s) => s.nowPlaying);

  if (view === 'sleep') {
    return <SleepTimerChoices onDone={onClose} onBack={() => setView('main')} />;
  }

  return (
    <>
      <PlayerControlMenuItems onClose={onClose} onOpenSleepTimer={() => setView('sleep')} />
      {nowPlaying && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<HardDriveDownload size={15} />}
            onSelect={() => {
              onClose();
              saveTrackWithToast(
                nowPlaying.videoId,
                { title: nowPlaying.title, artist: nowPlaying.artist, artworkUrl: nowPlaying.artworkUrl },
                false,
              );
            }}
          >
            Save Offline
          </MenuItem>
          <MenuItem
            icon={<Download size={15} />}
            onSelect={() => {
              onClose();
              saveTrackWithToast(
                nowPlaying.videoId,
                { title: nowPlaying.title, artist: nowPlaying.artist, artworkUrl: nowPlaying.artworkUrl },
                true,
              );
            }}
          >
            Download Audio (.m4a)
          </MenuItem>
        </>
      )}
    </>
  );
}

/** Three-dots options button in the bottom PlayerBar pill. */
export function PlayerMoreMenu({ className }: { className?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const sleepTimerMode = usePlayer((s) => s.sleepTimerMode);
  const close = useCallback(() => setAnchor(null), []);

  return (
    <>
      <button
        className={className}
        aria-label="More player options"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-pressed={sleepTimerMode !== 'off'}
        data-open={anchor !== null || undefined}
        onClick={(event) => {
          event.stopPropagation();
          setAnchor(anchor ? null : event.currentTarget);
        }}
      >
        <MoreHorizontal size={18} strokeWidth={2} />
      </button>
      {anchor && (
        <Menu anchor={anchor} placement="above-end" onClose={close} label="Player options">
          <PlayerMoreMenuItems onClose={close} />
        </Menu>
      )}
    </>
  );
}
