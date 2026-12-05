import { ArrowLeftRight, ChevronLeft, ChevronRight, Download, HardDriveDownload, ListEnd, ListPlus, ListStart, MoreHorizontal, Star, ThumbsDown, Video } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Menu, MenuHeader, MenuItem, MenuSeparator, type MenuPlacement } from '@/components/Menu';
import {
  useAddToPlaylist,
  useLikeStatus,
  usePlaylistOptions,
  useSetLiked,
  useSignedIn,
} from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { PlayerControlMenuItems, saveTrackWithToast, SleepTimerChoices } from '@/shell/PlayerExtrasMenu';
import { useContentFilter } from '@/state/contentFilter';
import { usePlayer } from '@/state/player';
import { showToast } from '@/state/toast';

function PlaylistChoices({ videoId, onDone, onBack }: { videoId: string; onDone: () => void; onBack: () => void }) {
  const options = usePlaylistOptions(videoId, true);
  const add = useAddToPlaylist();
  return (
    <>
      <MenuItem icon={<ChevronLeft size={14} />} onSelect={onBack}>
        Back
      </MenuItem>
      <MenuSeparator />
      <MenuHeader>Add to Playlist</MenuHeader>
      {options.isPending && (
        <MenuItem disabled onSelect={() => {}}>
          Loading…
        </MenuItem>
      )}
      {options.isError && (
        <MenuItem disabled onSelect={() => {}}>
          Couldn’t load your playlists
        </MenuItem>
      )}
      {options.data?.length === 0 && (
        <MenuItem disabled onSelect={() => {}}>
          No playlists yet
        </MenuItem>
      )}
      {options.data?.map((option) => (
        <MenuItem
          key={option.playlistId}
          onSelect={() => {
            add.mutate({ playlistId: option.playlistId, videoId });
            onDone();
          }}
        >
          {option.title}
        </MenuItem>
      ))}
    </>
  );
}

/** Favorite and Add to Playlist: the account's actions, signed in only. */
function AccountItems({ track, onClose, onPlaylists }: { track: Track; onClose: () => void; onPlaylists: () => void }) {
  const status = useLikeStatus(track.videoId);
  const setLiked = useSetLiked();
  const liked = status.data === 'LIKE';
  return (
    <>
      <MenuSeparator />
      <MenuItem
        icon={<Star size={15} fill={liked ? 'currentColor' : 'none'} />}
        disabled={status.isPending}
        onSelect={() => {
          setLiked.mutate({ videoId: track.videoId, liked: !liked });
          onClose();
        }}
      >
        {liked ? 'Unfavorite' : 'Favorite'}
      </MenuItem>
      <MenuItem icon={<ListPlus size={15} />} trailing={<ChevronRight size={14} />} onSelect={onPlaylists}>
        Add to Playlist
      </MenuItem>
    </>
  );
}

export interface TrackVideoAction {
  loading?: boolean;
  active: boolean;
  onToggle: () => void;
}

function TrackMenuItems({
  track,
  onClose,
  videoAction,
  includePlayerOptions,
}: {
  track: Track;
  onClose: () => void;
  videoAction?: TrackVideoAction;
  includePlayerOptions?: boolean;
}) {
  const [view, setView] = useState<'main' | 'playlists' | 'sleep'>('main');
  const signedIn = useSignedIn();
  if (view === 'playlists') {
    return <PlaylistChoices videoId={track.videoId} onDone={onClose} onBack={() => setView('main')} />;
  }
  if (view === 'sleep') {
    return <SleepTimerChoices onDone={onClose} onBack={() => setView('main')} />;
  }
  const { playNext, addToQueue, switchCurrentStream, next, nowPlaying } = usePlayer.getState();
  const isCurrent = nowPlaying?.videoId === track.videoId;
  const disliked = useContentFilter((s) => s.dislikedIds.includes(track.videoId));
  return (
    <>
      {videoAction && (
        <>
          <MenuItem
            icon={<Video size={15} />}
            disabled={videoAction.loading}
            onSelect={() => {
              videoAction.onToggle();
              onClose();
            }}
          >
            {videoAction.loading
              ? 'Finding Music Video…'
              : videoAction.active
                ? 'Hide Music Video'
                : 'Switch to Music Video'}
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      <MenuItem
        icon={<ListStart size={15} />}
        onSelect={() => {
          onClose();
          playNext([track]);
          showToast('Playing next');
        }}
      >
        Play Next
      </MenuItem>
      <MenuItem
        icon={<ListEnd size={15} />}
        onSelect={() => {
          onClose();
          addToQueue([track]);
          showToast('Added to queue');
        }}
      >
        Add to Queue
      </MenuItem>
      <MenuItem
        icon={<HardDriveDownload size={15} />}
        onSelect={() => {
          onClose();
          saveTrackWithToast(
            track.videoId,
            { title: track.title, artist: track.artists.map((a) => a.name).join(', '), artworkUrl: track.thumbnail ?? null },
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
            track.videoId,
            { title: track.title, artist: track.artists.map((a) => a.name).join(', '), artworkUrl: track.thumbnail ?? null },
            true,
          );
        }}
      >
        Download Audio (.m4a)
      </MenuItem>
      <MenuItem
        icon={<ThumbsDown size={15} />}
        onSelect={() => {
          onClose();
          const nowDisliked = useContentFilter.getState().toggleDislikeTrack(track.videoId);
          showToast(nowDisliked ? 'Disliked — will auto-skip' : 'Removed dislike');
          if (nowDisliked && isCurrent) next();
        }}
      >
        {disliked ? 'Remove Dislike' : isCurrent ? 'Dislike & Skip' : 'Dislike Track'}
      </MenuItem>
      {isCurrent && (
        <MenuItem
          icon={<ArrowLeftRight size={15} />}
          onSelect={() => {
            onClose();
            const raw = window.prompt('Enter replacement YouTube Video ID or URL:', track.videoId);
            if (!raw) return;
            const match = /(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(raw.trim());
            const id = match?.[1] ?? raw.trim();
            if (id && id !== track.videoId) void switchCurrentStream(id);
          }}
        >
          Switch Stream (Video ID)
        </MenuItem>
      )}
      {signedIn && <AccountItems track={track} onClose={onClose} onPlaylists={() => setView('playlists')} />}
      {includePlayerOptions && (
        <>
          <MenuSeparator />
          <PlayerControlMenuItems onClose={onClose} onOpenSleepTimer={() => setView('sleep')} />
        </>
      )}
    </>
  );
}

/**
 * The ⋯ button at the end of a track row (report §14): Play Next and Add to
 * Queue for everyone; Favorite and Add to Playlist signed in.
 */
export function TrackMenu({
  track,
  className,
  placement,
  onOpenChange,
  videoAction,
  includePlayerOptions,
}: {
  track: Track;
  className?: string;
  /** Where the menu opens from the button; the player's sit at the bottom of the window. */
  placement?: MenuPlacement;
  /** Told when the menu opens and closes; most mounts don't need to know. */
  onOpenChange?: (open: boolean) => void;
  videoAction?: TrackVideoAction;
  /** Include Sleep Timer and Floating Mini Player controls (used in the main player). */
  includePlayerOptions?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  useEffect(() => {
    onOpenChange?.(anchor !== null);
  }, [anchor, onOpenChange]);
  return (
    <>
      <button
        className={className}
        aria-label={`More options for ${track.title}`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        data-open={anchor !== null || undefined}
        onClick={(event) => {
          event.stopPropagation();
          setAnchor(anchor ? null : event.currentTarget);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <MoreHorizontal size={18} strokeWidth={2} />
      </button>
      {anchor && (
        <Menu anchor={anchor} placement={placement} onClose={close} label={track.title}>
          <TrackMenuItems
            track={track}
            onClose={close}
            videoAction={videoAction}
            includePlayerOptions={includePlayerOptions}
          />
        </Menu>
      )}
    </>
  );
}
