import { ChevronRight, ImagePlus, Users, X } from 'lucide-react';
import { lazy, Suspense, useRef, useState, type ChangeEvent, type ComponentType, type ReactNode } from 'react';
import { MdOutlineExtension } from 'react-icons/md';
import { SiApplemusic, SiDiscord, SiSpotify, SiYoutubemusic } from 'react-icons/si';
import { PageHeader } from '@/components/PageHeader';
import { PrefetchLink } from '@/components/PrefetchLink';
import { useDiscord } from '@/extension/useDiscord';
import { useExtension } from '@/extension/useExtension';
import { useYtAuth } from '@/extension/useYtAuth';
import { useParty } from '@/party/useParty';
import { useHistorySettings } from '@/playback/historyReporting';
import { Select } from '@/components/Select';
import { AUTOMIX_BARS } from '@/playback/automix/choices';
import { CROSSFADE_CHOICES, usePlayer, type SleepTimerMode } from '@/state/player';
import { useContentFilter } from '@/state/contentFilter';
import { CURATED_WALLPAPERS, useUi, type ThemePreset } from '@/state/ui';
import { showToast } from '@/state/toast';
import { AppleMusicIntegration, AppleMusicToggles, CanvasToggle, DiscordIntegration, LyricSourcesAccess, SpotifyIntegration, Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

const THEMES: { id: ThemePreset; name: string; swatch: string }[] = [
  { id: 'frosted', name: 'Frosted Glass', swatch: 'linear-gradient(135deg, #48484a, #1c1c1e)' },
  { id: 'oled', name: 'Midnight OLED', swatch: 'linear-gradient(135deg, #27272a, #000000)' },
  { id: 'indigo', name: 'Deep Indigo', swatch: 'linear-gradient(135deg, #4338ca, #080c18)' },
  { id: 'emerald', name: 'Emerald Glow', swatch: 'linear-gradient(135deg, #059669, #040e0a)' },
  { id: 'amber', name: 'Sunset Amber', swatch: 'linear-gradient(135deg, #d97706, #0f0803)' },
];

const LyricsSettings = lazy(() => import('@/shell/LyricsSettings').then((m) => ({ default: m.LyricsSettings })));
const AudioDspPanel = lazy(() => import('@/shell/AudioDspPanel').then((m) => ({ default: m.AudioDspPanel })));

/** An integration's coloured glyph, as on the Extension page. */
function Glyph({ Icon, color, ink }: { Icon: ComponentType<{ size?: number }>; color: string; ink?: string }) {
  return (
    <span className={settingsUi.integrationIcon} style={{ backgroundColor: color, ...(ink && { color: ink }) }}>
      <Icon size={15} />
    </span>
  );
}

/** A row that opens a page of its own. */
function LinkRow({ to, icon, title, value }: { to: string; icon?: ReactNode; title: string; value?: string | null }) {
  return (
    <PrefetchLink to={to} className={`${icon ? settingsUi.integration : settingsUi.integrationPlain} ${settingsUi.linkRow}`}>
      {icon}
      <span className={settingsUi.integrationName}>{title}</span>
      <span className={settingsUi.value}>
        {value}
        <ChevronRight size={16} />
      </span>
    </PrefetchLink>
  );
}

function youtubeText(auth: ReturnType<typeof useYtAuth>): string {
  if (auth.state === 'checking') return 'Checking…';
  if (auth.state === 'unavailable') return 'Needs the extension';
  const { browserSignedIn, connected, active } = auth.auth;
  if (!browserSignedIn) return 'Not signed in';
  if (!connected) return 'Disconnected';
  return active ? active.name : 'Signed in';
}

/**
 * Settings (SettingsSheet on the phone): the account and its integrations,
 * Listen Together, playback and lyrics, in the same grouped rows.
 */
export default function SettingsPage() {
  const extension = useExtension();
  const yt = useYtAuth();
  const discord = useDiscord();
  const party = useParty();
  const autoplay = usePlayer((s) => s.autoplay);
  const crossfadeSec = usePlayer((s) => s.crossfadeSec);
  const automix = usePlayer((s) => s.automix);
  const automixBars = usePlayer((s) => s.automixBars);
  const showNerdStats = usePlayer((s) => s.showNerdStats);
  const waveformScrubber = usePlayer((s) => s.waveformScrubber);
  const playbackRate = usePlayer((s) => s.playbackRate);
  const autoUnpause = usePlayer((s) => s.autoUnpause);
  const dsp = usePlayer((s) => s.dsp);
  const precacheCount = usePlayer((s) => s.precacheCount);
  const sleepTimerMode = usePlayer((s) => s.sleepTimerMode);
  const shareHistory = useHistorySettings((s) => s.share);
  const setShareHistory = useHistorySettings((s) => s.setShare);
  const { setAutoplay, setCrossfade, setAutomix, setAutomixBars, setShowNerdStats, setWaveformScrubber, setPlaybackRate, setAutoUnpause, setDsp, setPrecacheCount, setSleepTimer } = usePlayer.getState();
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen);
  const videoCenterControls = useUi((s) => s.videoCenterControls);
  const setVideoCenterControls = useUi((s) => s.setVideoCenterControls);
  const videoBarLayout = useUi((s) => s.videoBarLayout);
  const setVideoBarLayout = useUi((s) => s.setVideoBarLayout);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const glassMorphism = useUi((s) => s.glassMorphism);
  const setGlassMorphism = useUi((s) => s.setGlassMorphism);
  const customBackground = useUi((s) => s.customBackground);
  const setCustomBackground = useUi((s) => s.setCustomBackground);
  const backgroundOpacity = useUi((s) => s.backgroundOpacity);
  const setBackgroundOpacity = useUi((s) => s.setBackgroundOpacity);
  const backgroundFade = useUi((s) => s.backgroundFade);
  const setBackgroundFade = useUi((s) => s.setBackgroundFade);
  const backgroundBlur = useUi((s) => s.backgroundBlur);
  const setBackgroundBlur = useUi((s) => s.setBackgroundBlur);
  const backgroundBrightness = useUi((s) => s.backgroundBrightness);
  const setBackgroundBrightness = useUi((s) => s.setBackgroundBrightness);
  const backgroundPositionX = useUi((s) => s.backgroundPositionX);
  const setBackgroundPositionX = useUi((s) => s.setBackgroundPositionX);
  const backgroundPositionY = useUi((s) => s.backgroundPositionY);
  const setBackgroundPositionY = useUi((s) => s.setBackgroundPositionY);
  const backgroundZoom = useUi((s) => s.backgroundZoom);
  const setBackgroundZoom = useUi((s) => s.setBackgroundZoom);
  const bgFileRef = useRef<HTMLInputElement>(null);

  const onPickBackground = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = reader.result;
      if (typeof rawUrl !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const maxDim = 1920;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setCustomBackground(rawUrl);
          showToast('Background photo updated', 'success');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.86);
        setCustomBackground(compressed);
        showToast('Background photo updated', 'success');
      };
      img.onerror = () => {
        setCustomBackground(rawUrl);
        showToast('Background photo updated', 'success');
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };
  const reactiveWaveform = useUi((s) => s.reactiveWaveform);
  const { setReactiveWaveform } = useUi.getState();
  const hideExplicit = useContentFilter((s) => s.hideExplicit);
  const hideAiGenerated = useContentFilter((s) => s.hideAiGenerated);
  const autoSkipDuplicates = useContentFilter((s) => s.autoSkipDuplicates);
  const autoSkipDisliked = useContentFilter((s) => s.autoSkipDisliked);
  const { setHideExplicit, setHideAiGenerated, setAutoSkipDuplicates, setAutoSkipDisliked } = useContentFilter.getState();
  const [lyrics, setLyrics] = useState(false);
  const present = extension.state === 'present';
  const discordText =
    discord.state === 'ready' && discord.discord.connected
      ? discord.discord.enabled
        ? 'On'
        : 'Off'
      : discord.state === 'ready' && discord.discord.available
        ? 'Not connected'
        : null;

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Settings" />
      <div className={settingsUi.body}>
        <h2 className={settingsUi.sectionHeader}>Account & Integrations</h2>
        <section className={settingsUi.group}>
          <div className={settingsUi.integration}>
            <Glyph Icon={SiYoutubemusic} color="#ffffff" ink="#ff0033" />
            <span className={settingsUi.integrationName}>YouTube Music</span>
            <span className={settingsUi.value}>{youtubeText(yt)}</span>
          </div>
          <div className={settingsUi.integration}>
            <Glyph Icon={SiSpotify} color="#1ed760" />
            <span className={settingsUi.integrationName}>Spotify</span>
            {present ? <SpotifyIntegration /> : <span className={settingsUi.value}>Needs the extension</span>}
          </div>
          {present && discord.state === 'ready' && discord.discord.available && (
            <LinkRow to="/settings/discord" icon={<Glyph Icon={SiDiscord} color="#5865f2" />} title="Discord" value={discordText} />
          )}
          <LinkRow
            to="/extension"
            icon={<Glyph Icon={MdOutlineExtension} color="#636366" />}
            title="TuneIN Extension"
            value={present ? `v${extension.extension.info.version}` : 'Not installed'}
          />
        </section>
        <section className={`${settingsUi.group} mt-3 empty:hidden`}>
          <Toggle
            label="Share Listening Activity to YouTube"
            detail={
              present && !extension.extension.info.capabilities.includes('yt.stats')
                ? 'Update the TuneIN extension to share: this version can’t send plays to YouTube.'
                : 'Songs you play here go to your YouTube Music history and shape its recommendations.'
            }
            checked={shareHistory}
            onChange={setShareHistory}
          />
          <CanvasToggle />
        </section>

        <h2 className={settingsUi.sectionHeader}>Apple Music</h2>
        <section className={settingsUi.group}>
          <div className={settingsUi.integration}>
            <Glyph Icon={SiApplemusic} color="#fa2d48" />
            <span className={settingsUi.integrationName}>Extension Access</span>
            {present ? <AppleMusicIntegration /> : <span className={settingsUi.value}>Needs the extension</span>}
          </div>
          <AppleMusicToggles />
        </section>
        <p className={settingsUi.footer}>From Apple Music’s public pages. No Apple Music account or sign-in needed.</p>

        <h2 className={settingsUi.sectionHeader}>Listen Together</h2>
        <section className={settingsUi.group}>
          <LinkRow
            to="/settings/listen-together"
            icon={<Glyph Icon={Users} color="#fa2d48" />}
            title="Listen Together"
            value={party.code ? `In party ${party.code}` : 'Listen in sync with friends'}
          />
        </section>

        <h2 className={settingsUi.sectionHeader}>Appearance & Themes</h2>
        <section className={settingsUi.group}>
          <div className="flex flex-col gap-3 p-4">
            <span className="type-body-emphasized text-primary">Theme Preset</span>
            <div className="grid grid-cols-5 gap-2.5 max-sm:grid-cols-2">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  className={`group relative flex flex-col items-center gap-2 rounded-xl p-3 border transition-all ${
                    theme === t.id
                      ? 'border-key bg-white/10 ring-2 ring-key/40 shadow-md'
                      : 'border-white/10 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="size-7 rounded-full shadow-inner border border-white/20 transition-transform group-hover:scale-110"
                    style={{ background: t.swatch }}
                  />
                  <span className="type-caption-1 font-semibold text-primary truncate">{t.name}</span>
                </button>
              ))}
            </div>
          </div>
          <Toggle
            label="Glassmorphism Reflections"
            detail="Enhanced specular edge highlights, depth blur, and glass reflection gradients on navigation and player dock."
            checked={glassMorphism}
            onChange={setGlassMorphism}
          />
          <div className={settingsUi.row}>
            <div className={settingsUi.rowText}>
              <span>Custom Background</span>
              <span className={settingsUi.rowDetail}>Set a custom wallpaper image behind the player.</span>
            </div>
            <div className="flex items-center gap-2">
              <input ref={bgFileRef} type="file" accept="image/*" className="hidden" onChange={onPickBackground} />
              {customBackground && (
                <>
                  <img
                    src={customBackground}
                    alt="Background preview"
                    className="h-8 w-12 rounded-md object-cover border border-white/15 shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setCustomBackground(null)}
                    aria-label="Clear custom background"
                    title="Clear background"
                    className="grid size-8 place-items-center rounded-lg bg-white/10 hover:bg-white/20 text-secondary hover:text-primary transition cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => bgFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-primary transition active:scale-95 cursor-pointer"
              >
                <ImagePlus size={14} />
                <span>{customBackground ? 'Change' : 'Choose Image'}</span>
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 px-4 pb-3.5">
            <span className="type-caption-1 font-medium text-secondary">Curated Wallpapers</span>
            <div className="grid grid-cols-3 gap-2.5">
              {CURATED_WALLPAPERS.map((w) => {
                const active = customBackground === w.url;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setCustomBackground(active ? null : w.url)}
                    className={`flex items-center gap-2.5 rounded-xl p-2 border transition cursor-pointer ${
                      active
                        ? 'border-key bg-white/10 ring-2 ring-key/40'
                        : 'border-white/10 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    <span className="size-6 flex-none rounded-md border border-white/20" style={{ background: w.preview }} />
                    <span className="type-caption-1 font-semibold text-primary truncate">{w.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {customBackground && (
            <>
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span>Background Opacity</span>
                  <span className={settingsUi.rowDetail}>Slide left to right to adjust wallpaper visibility.</span>
                </div>
                <div className="flex items-center gap-3 min-w-[190px]">
                  <input
                    type="range"
                    min={5}
                    max={100}
                    step={1}
                    value={Math.round(backgroundOpacity * 100)}
                    onChange={(e) => setBackgroundOpacity(Number(e.target.value) / 100)}
                    aria-label="Background Opacity"
                    className="h-1.5 w-32 cursor-pointer appearance-none rounded-full outline-none accent-key"
                    style={{
                      background: `linear-gradient(to right, var(--keyColor) 0%, var(--keyColor) ${Math.round(
                        backgroundOpacity * 100,
                      )}%, rgba(255,255,255,0.16) ${Math.round(backgroundOpacity * 100)}%, rgba(255,255,255,0.16) 100%)`,
                    }}
                  />
                  <span className="w-10 text-right tabular-nums text-xs font-semibold text-primary">
                    {Math.round(backgroundOpacity * 100)}%
                  </span>
                </div>
              </div>
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span>Background Blur</span>
                  <span className={settingsUi.rowDetail}>Soften the wallpaper behind cards and text (0px–24px).</span>
                </div>
                <div className="flex items-center gap-3 min-w-[190px]">
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={backgroundBlur}
                    onChange={(e) => setBackgroundBlur(Number(e.target.value))}
                    aria-label="Background Blur"
                    className="h-1.5 w-32 cursor-pointer appearance-none rounded-full outline-none accent-key"
                    style={{
                      background: `linear-gradient(to right, var(--keyColor) 0%, var(--keyColor) ${Math.round(
                        (backgroundBlur / 24) * 100,
                      )}%, rgba(255,255,255,0.16) ${Math.round((backgroundBlur / 24) * 100)}%, rgba(255,255,255,0.16) 100%)`,
                    }}
                  />
                  <span className="w-10 text-right tabular-nums text-xs font-semibold text-primary">
                    {backgroundBlur}px
                  </span>
                </div>
              </div>
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span>Photo Horizontal Position</span>
                  <span className={settingsUi.rowDetail}>Slide background photo left or right (0%–100%).</span>
                </div>
                <div className="flex items-center gap-3 min-w-[190px]">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={backgroundPositionX}
                    onChange={(e) => setBackgroundPositionX(Number(e.target.value))}
                    aria-label="Photo Horizontal Position"
                    className="h-1.5 w-32 cursor-pointer appearance-none rounded-full outline-none accent-key"
                    style={{
                      background: `linear-gradient(to right, var(--keyColor) 0%, var(--keyColor) ${backgroundPositionX}%, rgba(255,255,255,0.16) ${backgroundPositionX}%, rgba(255,255,255,0.16) 100%)`,
                    }}
                  />
                  <span className="w-10 text-right tabular-nums text-xs font-semibold text-primary">
                    {backgroundPositionX}%
                  </span>
                </div>
              </div>
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span>Photo Vertical Position</span>
                  <span className={settingsUi.rowDetail}>Slide background photo up or down (0%–100%).</span>
                </div>
                <div className="flex items-center gap-3 min-w-[190px]">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={backgroundPositionY}
                    onChange={(e) => setBackgroundPositionY(Number(e.target.value))}
                    aria-label="Photo Vertical Position"
                    className="h-1.5 w-32 cursor-pointer appearance-none rounded-full outline-none accent-key"
                    style={{
                      background: `linear-gradient(to right, var(--keyColor) 0%, var(--keyColor) ${backgroundPositionY}%, rgba(255,255,255,0.16) ${backgroundPositionY}%, rgba(255,255,255,0.16) 100%)`,
                    }}
                  />
                  <span className="w-10 text-right tabular-nums text-xs font-semibold text-primary">
                    {backgroundPositionY}%
                  </span>
                </div>
              </div>
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span>Photo Zoom / Crop</span>
                  <span className={settingsUi.rowDetail}>Zoom in to crop and pan the background photo (100%–200%).</span>
                </div>
                <div className="flex items-center gap-3 min-w-[190px]">
                  <input
                    type="range"
                    min={100}
                    max={200}
                    step={5}
                    value={backgroundZoom}
                    onChange={(e) => setBackgroundZoom(Number(e.target.value))}
                    aria-label="Photo Zoom"
                    className="h-1.5 w-32 cursor-pointer appearance-none rounded-full outline-none accent-key"
                    style={{
                      background: `linear-gradient(to right, var(--keyColor) 0%, var(--keyColor) ${backgroundZoom - 100}%, rgba(255,255,255,0.16) ${backgroundZoom - 100}%, rgba(255,255,255,0.16) 100%)`,
                    }}
                  />
                  <span className="w-10 text-right tabular-nums text-xs font-semibold text-primary">
                    {backgroundZoom}%
                  </span>
                </div>
              </div>
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span>Background Brightness</span>
                  <span className={settingsUi.rowDetail}>Adjust wallpaper brightness (30%–150%).</span>
                </div>
                <div className="flex items-center gap-3 min-w-[190px]">
                  <input
                    type="range"
                    min={30}
                    max={150}
                    step={5}
                    value={Math.round(backgroundBrightness * 100)}
                    onChange={(e) => setBackgroundBrightness(Number(e.target.value) / 100)}
                    aria-label="Background Brightness"
                    className="h-1.5 w-32 cursor-pointer appearance-none rounded-full outline-none accent-key"
                    style={{
                      background: `linear-gradient(to right, var(--keyColor) 0%, var(--keyColor) ${Math.round(
                        ((backgroundBrightness * 100 - 30) / 120) * 100,
                      )}%, rgba(255,255,255,0.16) ${Math.round(
                        ((backgroundBrightness * 100 - 30) / 120) * 100,
                      )}%, rgba(255,255,255,0.16) 100%)`,
                    }}
                  />
                  <span className="w-10 text-right tabular-nums text-xs font-semibold text-primary">
                    {Math.round(backgroundBrightness * 100)}%
                  </span>
                </div>
              </div>
              <Toggle
                label="Background Fade Layer"
                detail="Add a subtle dark gradient veil over the background for higher text contrast. Turn off for full clarity."
                checked={backgroundFade}
                onChange={setBackgroundFade}
              />
            </>
          )}
        </section>

        <h2 className={settingsUi.sectionHeader}>Playback</h2>
        <section className={settingsUi.group}>
          <Toggle
            label="AutoPlay"
            detail="When the queue ends, keep playing similar music."
            checked={autoplay}
            onChange={setAutoplay}
          />
          <label className={settingsUi.controlRow}>
            <span>Crossfade</span>
            <Select<number | 'automix'>
              label="Crossfade"
              value={automix ? 'automix' : crossfadeSec}
              options={[
                ...CROSSFADE_CHOICES.map((seconds) => ({ value: seconds, label: seconds === 0 ? 'Off' : `${seconds} seconds` })),
                { value: 'automix', label: 'Automix' },
              ]}
              onChange={(value) => (value === 'automix' ? setAutomix(true) : setCrossfade(value))}
            />
          </label>
          {automix && (
            <label className={settingsUi.controlRow}>
              <span>Blend Length</span>
              <Select
                label="Blend Length"
                value={automixBars}
                options={AUTOMIX_BARS.map((bars) => ({ value: bars, label: `Up to ${bars} bars` }))}
                onChange={setAutomixBars}
              />
            </label>
          )}
          <Toggle
            label="Waveform Progress Bar"
            detail="Discrete vertical audio waveform spectrum bars (mobile app style) instead of a plain line."
            checked={waveformScrubber}
            onChange={setWaveformScrubber}
          />
          <Toggle
            label="Live Audio-Reactive Waveform"
            detail="Bounce waveform bars in real time to live audio frequencies in Mini Player and Full-Screen Player."
            checked={reactiveWaveform}
            onChange={setReactiveWaveform}
          />
          <Toggle
            label="Video Center Overlay Controls"
            detail="Show -10s, Play/Pause, and +10s buttons in the center of YouTube videos."
            checked={videoCenterControls}
            onChange={setVideoCenterControls}
          />
          <label className={settingsUi.controlRow}>
            <span>Video Waveform Bar</span>
            <Select<'above' | 'inline'>
              label="Video Waveform Bar"
              value={videoBarLayout}
              options={[
                { value: 'above', label: 'Full Width (Above Controls)' },
                { value: 'inline', label: 'Inline (Center Single Row)' },
              ]}
              onChange={setVideoBarLayout}
            />
          </label>
          <label className={settingsUi.controlRow}>
            <span>Playback Speed</span>
            <Select<number>
              label="Playback Speed"
              value={playbackRate}
              options={[
                { value: 0.25, label: '0.25x' },
                { value: 0.5, label: '0.5x' },
                { value: 0.75, label: '0.75x' },
                { value: 0.85, label: '0.85x' },
                { value: 1.0, label: '1.0x (Normal)' },
                { value: 1.15, label: '1.15x' },
                { value: 1.25, label: '1.25x' },
                { value: 1.5, label: '1.5x' },
                { value: 1.75, label: '1.75x' },
                { value: 2.0, label: '2.0x' },
                { value: 2.5, label: '2.5x' },
                { value: 3.0, label: '3.0x' },
              ]}
              onChange={setPlaybackRate}
            />
          </label>
          <label className={settingsUi.controlRow}>
            <span>Sleep Timer</span>
            <Select<SleepTimerMode>
              label="Sleep Timer"
              value={sleepTimerMode}
              options={[
                { value: 'off', label: 'Off' },
                { value: '15m', label: '15 minutes' },
                { value: '30m', label: '30 minutes' },
                { value: '45m', label: '45 minutes' },
                { value: '60m', label: '1 hour' },
                { value: 'end-of-track', label: 'End of current track' },
              ]}
              onChange={setSleepTimer}
            />
          </label>
          <label className={settingsUi.controlRow}>
            <span>Pre-Cache Upcoming Songs</span>
            <Select<0 | 2 | 4>
              label="Pre-Cache Upcoming Songs"
              value={precacheCount}
              options={[
                { value: 0, label: 'Off' },
                { value: 2, label: 'Next 2 songs' },
                { value: 4, label: 'Next 4 songs' },
              ]}
              onChange={setPrecacheCount}
            />
          </label>
          <Toggle
            label="Show Stats for Nerds"
            detail="Codec, bitrate and sample rate under the artist in the full-screen player, and what Automix is doing."
            checked={showNerdStats}
            onChange={setShowNerdStats}
          />
          <Toggle
            label="Auto-Unpause"
            detail="Automatically resume playback if the browser or OS pauses unexpectedly without your input."
            checked={autoUnpause}
            onChange={setAutoUnpause}
          />
          <Toggle
            label="Dynamic Range Compressor"
            detail="Levels out loud peaks and quiet passages for consistent listening volume."
            checked={dsp.compressorEnabled}
            onChange={(on) => setDsp({ compressorEnabled: on })}
          />
          <Toggle
            label="Parametric Equalizer & AutoEQ"
            detail="10-band graphic EQ with AutoEQ headphone profile (.txt) import."
            checked={dsp.eqEnabled}
            onChange={(on) => setDsp({ eqEnabled: on })}
          />
          {dsp.eqEnabled && (
            <Suspense fallback={null}>
              <AudioDspPanel />
            </Suspense>
          )}
        </section>
        {automix && (
          <p className={settingsUi.footer}>
            Automix finds each song’s tempo, key and phrases, then blends on the beat: the next song is time-stretched to match, and
            the bass swaps over halfway. Where it can, it loops a few instrumental bars of each song and ramps the tempo between
            them. Songs it can’t read in time play to the end and crossfade. Based on AutoMix by David Finnegan (AGPL-3.0).
          </p>
        )}

        <h2 className={settingsUi.sectionHeader}>Content &amp; Discovery</h2>
        <section className={settingsUi.group}>
          <Toggle
            label="Hide Explicit Tracks"
            detail="Filter out tracks marked explicit from AutoPlay and Smart Playlists."
            checked={hideExplicit}
            onChange={setHideExplicit}
          />
          <Toggle
            label="Hide AI-Generated Music"
            detail="Skip tracks tagged as AI covers or generated by AI music tools in AutoPlay."
            checked={hideAiGenerated}
            onChange={setHideAiGenerated}
          />
          <Toggle
            label="Auto-Skip Duplicate Tracks"
            detail="Prevent Radio and AutoPlay from queuing songs already in your current queue."
            checked={autoSkipDuplicates}
            onChange={setAutoSkipDuplicates}
          />
          <Toggle
            label="Auto-Skip Disliked Tracks"
            detail="Automatically skip tracks you mark as Disliked in the ⋯ menu."
            checked={autoSkipDisliked}
            onChange={setAutoSkipDisliked}
          />
        </section>

        <h2 className={settingsUi.sectionHeader}>Lyrics</h2>
        <section className={settingsUi.group}>
          <button className={`${settingsUi.integrationPlain} ${settingsUi.linkRow}`} onClick={() => setLyrics(true)}>
            <span className={settingsUi.integrationName}>Lyric Sources</span>
            <span className={settingsUi.value}>
              Order, sources, syllable timing
              <ChevronRight size={16} />
            </span>
          </button>
          <div className={settingsUi.integrationPlain}>
            <span className={settingsUi.integrationName}>Lyric Sources Access</span>
            {present ? <LyricSourcesAccess /> : <span className={settingsUi.value}>Needs the extension</span>}
          </div>
        </section>

        <h2 className={settingsUi.sectionHeader}>Backup &amp; Restore</h2>
        <section className={settingsUi.group}>
          <div className={settingsUi.controlRow}>
            <div>
              <div className="text-primary">Export App Backup</div>
              <div className="text-xs text-secondary">Save playlists, listening stats, theme, wallpaper, and settings as JSON.</div>
            </div>
            <button
              type="button"
              onClick={() => {
                const data: Record<string, string> = {};
                for (let i = 0; i < localStorage.length; i++) {
                  const k = localStorage.key(i);
                  if (k && (k.startsWith('hemu:') || k.startsWith('bitchord:'))) {
                    const v = localStorage.getItem(k);
                    if (v !== null) data[k] = v;
                  }
                }
                const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), data }, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `backup-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                showToast('Backup exported', 'success');
              }}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-white/10"
            >
              Export JSON
            </button>
          </div>
          <label className={`${settingsUi.controlRow} cursor-pointer`}>
            <div>
              <div className="text-primary">Import App Backup</div>
              <div className="text-xs text-secondary">Restore from a previously exported JSON backup file.</div>
            </div>
            <span className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-white/10">
              Choose File
            </span>
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => {
                  try {
                    const parsed = JSON.parse(txt) as { data?: Record<string, string> };
                    if (!parsed.data || typeof parsed.data !== 'object') throw new Error('Invalid backup');
                    for (const [k, v] of Object.entries(parsed.data)) {
                      if ((k.startsWith('hemu:') || k.startsWith('bitchord:')) && typeof v === 'string') {
                        localStorage.setItem(k, v);
                      }
                    }
                    showToast('Backup restored — reload to apply all settings', 'success', 4000);
                  } catch {
                    showToast('Invalid backup file', 'error');
                  }
                });
                e.target.value = '';
              }}
            />
          </label>
        </section>

        <h2 className={settingsUi.sectionHeader}>Shortcuts &amp; Help</h2>
        <section className={settingsUi.group}>
          <button
            type="button"
            className={`${settingsUi.integrationPlain} ${settingsUi.linkRow}`}
            onClick={() => setShortcutsOpen(true)}
          >
            <span className={settingsUi.integrationName}>Keyboard Shortcuts</span>
            <span className={settingsUi.value}>
              Press <kbd className="mx-1 rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-primary">?</kbd> anytime
              <ChevronRight size={16} />
            </span>
          </button>
        </section>
      </div>
      {lyrics && (
        <Suspense fallback={null}>
          <LyricsSettings onClose={() => setLyrics(false)} />
        </Suspense>
      )}
    </div>
  );
}
