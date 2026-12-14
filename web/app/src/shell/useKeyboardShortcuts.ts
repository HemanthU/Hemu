import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { getPlayhead, usePlayer } from '@/state/player';
import { showToast } from '@/state/toast';
import { useUi } from '@/state/ui';
import { togglePictureInPicture, useVideo } from '@/state/video';

/** Typing in a field shouldn't trigger the player. */
function typing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName);
}

function focusSearch(navigate: ReturnType<typeof useNavigate>) {
  const field = document.querySelector<HTMLInputElement>('input[type="search"]');
  if (field) return field.focus();
  navigate('/search');
  // The search page is lazy: focus its field once it has rendered (for up to 3 s).
  const started = performance.now();
  const attempt = () => {
    const field = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (field) field.focus();
    else if (performance.now() - started < 3000) setTimeout(attempt, 50);
  };
  attempt();
}

/**
 * The web player's shortcuts, which TuneIN matches (report §8): Space
 * play/pause; ⌘/Ctrl+→ / ← next/previous; ⌘/Ctrl+↑ / ↓ volume; ⌘/Ctrl+F or
 * "/" focuses search; Esc closes the full-screen player, else the side panel.
 */
export function useKeyboardShortcuts() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const player = usePlayer.getState();
      const command = event.metaKey || event.ctrlKey;

      const hasAlt = event.altKey || event.getModifierState('AltGraph');
      if (hasAlt && (!command || event.getModifierState('AltGraph'))) {
        if (event.code === 'Space') {
          event.preventDefault();
          return player.togglePlay();
        }
        if (event.key === ',' || event.code === 'Comma') {
          event.preventDefault();
          return player.previous();
        }
        if (event.key === '.' || event.code === 'Period') {
          event.preventDefault();
          return player.next();
        }
        return;
      }
      if (hasAlt) return;

      if (command && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        const ui = useUi.getState();
        ui.setCommandPaletteOpen(!ui.commandPaletteOpen);
        return;
      }
      if (command && (event.key === 'f' || event.key === 'F')) {
        event.preventDefault();
        return focusSearch(navigate);
      }
      if (typing(event.target)) return;

      if (event.code === 'Space' && !command) {
        if ((event.target as HTMLElement | null)?.closest('[role="menu"], [role="listbox"], [role="option"], [role="slider"]')) return;
        event.preventDefault();
        return player.togglePlay();
      }
      if (!command && (event.key === 'j' || event.key === 'J')) {
        event.preventDefault();
        const sec = getPlayhead()?.sec ?? 0;
        player.seek(Math.max(0, sec - 10));
        return;
      }
      if (!command && (event.key === 'l' || event.key === 'L')) {
        event.preventDefault();
        const sec = getPlayhead()?.sec ?? 0;
        player.seek(sec + 10);
        return;
      }
      if (!command && (event.key === 'p' || event.key === 'P')) {
        event.preventDefault();
        void togglePictureInPicture();
        return;
      }
      if (!command && (event.key === 't' || event.key === 'T')) {
        const ui = useUi.getState();
        const vid = usePlayer.getState().nowPlaying?.videoId;
        if (ui.fullScreen && vid && useVideo.getState().videoId === vid) {
          event.preventDefault();
          ui.setFullScreenPanel(ui.fullScreenPanel ? null : 'queue');
          return;
        }
      }
      if (!command && (event.key === 'm' || event.key === 'M')) {
        event.preventDefault();
        player.toggleMute();
        showToast(usePlayer.getState().muted ? 'Muted' : 'Unmuted');
        return;
      }
      if (!command && event.shiftKey && (event.key === 'f' || event.key === 'F')) {
        event.preventDefault();
        const ui = useUi.getState();
        ui.setFullScreen(!ui.fullScreen);
        return;
      }
      if (!command && !event.shiftKey && (event.key === 'f' || event.key === 'F')) {
        event.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        }
        return;
      }
      if (event.key === '/' && !command) {
        event.preventDefault();
        return focusSearch(navigate);
      }
      if ((event.key === '[' || event.key === '<') && !command) {
        event.preventDefault();
        const nextRate = Math.max(0.25, Math.round((player.playbackRate - 0.25) * 100) / 100);
        return player.setPlaybackRate(nextRate);
      }
      if ((event.key === ']' || event.key === '>') && !command) {
        event.preventDefault();
        const nextRate = Math.min(3.0, Math.round((player.playbackRate + 0.25) * 100) / 100);
        return player.setPlaybackRate(nextRate);
      }
      if (event.key === '\\' && !command) {
        event.preventDefault();
        return player.setPlaybackRate(1.0);
      }
      if (event.key === '?' && !command) {
        event.preventDefault();
        const ui = useUi.getState();
        ui.setShortcutsOpen(!ui.shortcutsOpen);
        return;
      }
      if (event.key === 'Escape') {
        const ui = useUi.getState();
        // A menu or dialog over the player closes first, on its own.
        if ((event.target as HTMLElement | null)?.closest('[role="menu"], [role="dialog"]:not([data-full-screen])')) return;
        if (ui.fullScreen) {
          if (ui.fullScreenPanel) ui.setFullScreenPanel(null);
          else ui.setFullScreen(false);
        } else if (ui.sidePanel) ui.closeSidePanel();
        return;
      }
      if (!command) return;
      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault();
          return player.next();
        case 'ArrowLeft':
          event.preventDefault();
          return player.previous();
        case 'ArrowUp':
          event.preventDefault();
          return player.setVolume(player.volume + 0.1);
        case 'ArrowDown':
          event.preventDefault();
          return player.setVolume(player.volume - 0.1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [navigate]);
}
