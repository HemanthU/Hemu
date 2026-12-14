import { ChevronLeft, ChevronRight } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { resumeSession } from '@/party/listenTogether';
import { startPartySync } from '@/party/partySync';
import { useDiscordPresence } from '@/playback/discordPresence';
import { startHistoryReporting } from '@/playback/historyReporting';
import { startLivePresence } from '@/playback/livePresence';
import { Outlet, useNavigate } from 'react-router';
import { PrefetchLink } from '@/components/PrefetchLink';
import { config } from '@/config';
import { useExtension } from '@/extension/useExtension';
import { isMobileBrowser } from '@/lib/platform';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { useGlobalHotkeys } from './useGlobalHotkeys';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { Banner, bannerButtonClass } from './Banner';
import { CommandPalette } from './CommandPalette';
import { ShortcutsModal } from './ShortcutsModal';
import { MobileTopBar } from './MobileTopBar';
import { PlayerBar } from './PlayerBar';
import { SidePanel } from './SidePanel';
import { Sidebar } from './Sidebar';
import { ToastHost } from './ToastHost';

const mobile = isMobileBrowser();

// It carries am-lyrics; loaded the first time it opens, as the side panel's lyrics are.
const FullScreenPlayer = lazy(() => import('./FullScreenPlayer').then((m) => ({ default: m.FullScreenPlayer })));

/**
 * The app frame (report §1): glass sidebar, the scrolling page, the floating
 * player pill, the side panel, and the bottom band when there is one.
 */
export function AppShell() {
  useKeyboardShortcuts();
  useGlobalHotkeys();
  useDiscordPresence();
  // Listen Together: pick a party back up after a reload, and keep the player in step with it.
  useEffect(() => {
    resumeSession();
    return startPartySync();
  }, []);
  // Plays into the account's YouTube Music history (Settings › Share Listening Activity).
  useEffect(() => startHistoryReporting(), []);
  // Counts this tab in the "listening now" figure beside the phone and PC apps.
  useEffect(() => startLivePresence(), []);
  const navigate = useNavigate();
  const extension = useExtension();
  const bannerDismissed = useUi((s) => s.installBannerDismissed);
  const dismissBanner = useUi((s) => s.dismissInstallBanner);
  const fullScreen = useUi((s) => s.fullScreen);
  const hasNowPlaying = usePlayer((s) => s.nowPlaying !== null);
  const sidebarCollapsed = useUi((s) => s.sidebarCollapsed);

  // Preload FullScreenPlayer chunk as soon as a track loads so opening it is instant.
  useEffect(() => {
    if (hasNowPlaying || fullScreen) {
      void import('./FullScreenPlayer');
    }
  }, [hasNowPlaying, fullScreen]);
  const customBackground = useUi((s) => s.customBackground);
  const backgroundOpacity = useUi((s) => s.backgroundOpacity);
  const backgroundFade = useUi((s) => s.backgroundFade);
  const backgroundBlur = useUi((s) => s.backgroundBlur);
  const backgroundBrightness = useUi((s) => s.backgroundBrightness);
  const backgroundPositionX = useUi((s) => s.backgroundPositionX);
  const backgroundPositionY = useUi((s) => s.backgroundPositionY);
  const backgroundZoom = useUi((s) => s.backgroundZoom);

  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const needsExtension =
    extension.state === 'missing' ||
    (extension.state === 'present' && extension.extension.bridge.transport === 'local' && !isLocalHost);

  let banner = null;
  if (mobile) {
    if (config.androidAppUrl && !bannerDismissed) {
      banner = (
        <Banner
          title="TuneIN is better in the app."
          detail="Anonymous search & playback work here. Get the Android app for signed-in YouTube Music & Spotify."
          action={
            <a className={bannerButtonClass} href={config.androidAppUrl} target="_blank" rel="noreferrer">
              Get the App
            </a>
          }
          onDismiss={dismissBanner}
        />
      );
    }
  } else if (needsExtension && !bannerDismissed) {
    banner = (
      <Banner
        title="Play YouTube Music with the TuneIN extension."
        detail="Playback, YouTube Music sign-in, Spotify and Discord need the extension. Addons and lyrics work without it."
        action={
          <PrefetchLink className={bannerButtonClass} to="/extension">
            Get the Extension
          </PrefetchLink>
        }
        onDismiss={dismissBanner}
      />
    );
  }

  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)_auto]">
      {/* The side panel slides in from beyond the right edge; never let it scroll the page. */}
      <div
        className="relative min-h-0 overflow-hidden"
        style={{
          ['--web-navigation-width' as any]: sidebarCollapsed ? '72px' : '260px',
        }}
      >
        {customBackground && (
          <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
            <img
              src={customBackground}
              alt=""
              className="size-full object-cover transition-[opacity,filter,transform] duration-300"
              style={{
                opacity: backgroundOpacity,
                objectPosition: `${backgroundPositionX}% ${backgroundPositionY}%`,
                filter: `blur(${backgroundBlur}px) brightness(${backgroundBrightness})`,
                transform: (() => {
                  const isPanning = backgroundPositionX !== 50 || backgroundPositionY !== 50;
                  const panScale = isPanning ? 1.35 : 1;
                  const blurScale = backgroundBlur > 0 ? 1.06 : 1;
                  const zoomScale = backgroundZoom / 100;
                  const totalScale = Math.max(panScale, blurScale) * zoomScale;
                  const maxShift = (totalScale - 1) * 50;
                  const shiftX = ((50 - backgroundPositionX) / 50) * maxShift;
                  const shiftY = ((50 - backgroundPositionY) / 50) * maxShift;
                  return `translate(${shiftX.toFixed(2)}%, ${shiftY.toFixed(2)}%) scale(${totalScale.toFixed(3)})`;
                })(),
              }}
            />
            {backgroundFade && (
              <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/40 to-black/75 transition-opacity duration-300" />
            )}
          </div>
        )}
        <Sidebar />
        <MobileTopBar />
        {/* The page scrolls under the fixed sidebar and the floating player. */}
        <main
          id="scrollable-page"
          className={`absolute inset-0 overflow-x-hidden overflow-y-auto pl-(--web-navigation-width) [scrollbar-gutter:stable] ${
            customBackground ? '' : 'data-tint:bg-(--page-tint) '
          }data-tint:transition-[background-color,padding-left] data-tint:duration-300 data-tint:ease-panel max-sm:pt-(--mobile-top-bar-height) max-sm:pl-0 transition-[padding-left] duration-300 ease-panel`}
        >
          <div className="sticky top-0 z-20 flex items-center gap-2 px-6 pt-3 pb-1 pointer-events-none max-sm:hidden">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Go back"
              title="Back"
              className="pointer-events-auto grid size-8 place-items-center rounded-full bg-black/35 backdrop-blur-md border border-white/10 text-secondary hover:text-primary hover:bg-black/55 transition active:scale-95 cursor-pointer"
            >
              <ChevronLeft size={18} strokeWidth={2.2} />
            </button>
            <button
              type="button"
              onClick={() => navigate(1)}
              aria-label="Go forward"
              title="Forward"
              className="pointer-events-auto grid size-8 place-items-center rounded-full bg-black/35 backdrop-blur-md border border-white/10 text-secondary hover:text-primary hover:bg-black/55 transition active:scale-95 cursor-pointer"
            >
              <ChevronRight size={18} strokeWidth={2.2} />
            </button>
          </div>
          {/* Clears the floating pill: its height, its offset, and some air. */}
          <div className="min-h-full pb-[calc(var(--player-pill-height)+var(--player-bottom-offset)+40px)]">
            <Outlet />
            <footer className="mt-8 border-t border-white/10 px-6 py-4 text-center type-caption text-tertiary">
              <span>Powered by </span>
              <a
                href="https://tunein1.vercel.app"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-secondary underline decoration-white/25 underline-offset-4 hover:text-primary"
              >
                TuneIN
              </a>
            </footer>
          </div>
        </main>
        <PlayerBar />
        <SidePanel />
      </div>
      {banner}
      <ToastHost />
      <CommandPalette />
      <ShortcutsModal />
      {(fullScreen || hasNowPlaying) && (
        <Suspense fallback={null}>
          <FullScreenPlayer />
        </Suspense>
      )}
    </div>
  );
}
