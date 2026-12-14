import shaka from 'shaka-player/dist/shaka-player.compiled';
import { proxyUrl } from '@bitchord/shared/bridge';
import { getBridge } from '@/extension/bridge';
import { getVideoElement, qualityLabel, setVideoQuality, useVideo, type VideoQuality } from '@/state/video';
import { trackLog } from '../trackLog';
import type { YouTubeEngine } from './engine';

/**
 * A music video's picture, as Apple Music plays one: a second Shaka player,
 * video only and muted, on the shared <video> element (state/video.ts),
 * held to the audio element of the deck in front. The audio stays the clock;
 * the picture follows it, nudging its rate for small drift and seeking for
 * large. It streams only while a surface shows it.
 */

/** Past this the picture jumps to the audio; under it, its rate is nudged. */
const SEEK_DRIFT_SEC = 1.5;
const IGNORE_DRIFT_SEC = 0.04;
const SYNC_EVERY_MS = 250;

/**
 * Start around 720p (~1.8 Mbps) so playback begins quickly without immediate
 * stalls, then let Shaka ABR climb to 1080p once bandwidth is measured.
 */
const AUTO_START_BPS = 1_800_000;

/**
 * What Auto climbs to: H.264 tops out here on YouTube and every browser
 * decodes it in hardware, so Auto never asks the machine for a VP9 2K or 4K
 * frame it may have to decode in software. Above this is the listener's call,
 * in the quality switcher.
 */
const AUTO_MAX_HEIGHT = 1080;

let player: shaka.Player | null = null;
let source: { engine: YouTubeEngine; audio: HTMLAudioElement } | null = null;
/** The video whose manifest is loaded (or loading) in the picture player, and at which quality. */
let loaded: string | null = null;
let loadedQuality: VideoQuality | null = null;
let generation = 0;
let retriedVideoId: string | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let unloadGraceTimer: ReturnType<typeof setTimeout> | null = null;
let listening: HTMLAudioElement | null = null;

async function ensurePlayer(): Promise<shaka.Player> {
  if (player) return player;
  const created = new shaka.Player();
  created.configure({
    manifest: { disableAudio: true, disableText: true, disableThumbnails: true },
    // Prefer VP9 first for sharper 1080p/2K/4K SDR playback, falling back to H.264 and AV1.
    preferredVideoCodecs: ['vp9', 'avc1', 'av01'],
    preferredDecodingAttributes: ['smooth', 'powerEfficient'],
    streaming: {
      bufferingGoal: 24,
      rebufferingGoal: 2.0,
      bufferBehind: 30,
      retryParameters: { maxAttempts: 2, baseDelay: 1000, backoffFactor: 2, fuzzFactor: 0.5, timeout: 30_000 },
    },
  });
  await created.attach(getVideoElement());
  created.getNetworkingEngine()?.registerRequestFilter((_type, request) => {
    if (getBridge()?.transport !== 'local') return;
    request.uris = request.uris.map((u) =>
      u.startsWith('https://') && (u.includes('youtube.com') || u.includes('googlevideo.com'))
        ? proxyUrl(u)
        : u,
    );
  });
  created.addEventListener('error', (event) => {
    const error = (event as unknown as { detail: shaka.util.Error }).detail;
    trackLog.d(`video: Shaka error ${error.code} (severity ${error.severity})`, loaded);
  });
  // Auto moves between renditions as it measures the connection; the switcher shows where it landed.
  for (const event of ['adaptation', 'variantchanged'] as const) {
    created.addEventListener(event, () => reportActive(created));
  }
  player = created;
  return created;
}

/** Holds the picture at [quality]: Auto adapts up to the H.264 ceiling, a picked height doesn't move. */
function configureQuality(target: shaka.Player, quality: VideoQuality) {
  target.configure({
    abr: {
      enabled: quality === 'auto',
      defaultBandwidthEstimate: AUTO_START_BPS,
      restrictions: { maxHeight: quality === 'auto' ? AUTO_MAX_HEIGHT : Infinity },
    },
  });
}

function reportActive(target: shaka.Player) {
  const active = target.getVariantTracks().find((t) => t.active);
  useVideo.setState({ activeHeight: active?.height ?? null });
}

/** The deck in front changed track, or recovered it: show its picture, if it has one. */
export function followVideo(engine: YouTubeEngine, audio: HTMLAudioElement): void {
  source = { engine, audio };
  listen(audio);
  void refresh();
}

/** Nothing is playing: drop the picture. */
export function stopVideo(): void {
  source = null;
  if (unloadGraceTimer) {
    clearTimeout(unloadGraceTimer);
    unloadGraceTimer = null;
  }
  void refresh();
}

useVideo.subscribe((state, previous) => {
  if (state.surfaces > 0 !== previous.surfaces > 0 || state.quality !== previous.quality) {
    if (state.surfaces > 0 && unloadGraceTimer) {
      clearTimeout(unloadGraceTimer);
      unloadGraceTimer = null;
    }
    void refresh();
  }
});

async function refresh(): Promise<void> {
  const surfaces = useVideo.getState().surfaces;
  // Brief grace period when surfaces momentarily hit 0 during route/player transitions
  // so moving <video> between elements never unloads and re-buffers the Shaka stream.
  if (source && surfaces === 0) {
    if (!unloadGraceTimer) {
      unloadGraceTimer = setTimeout(() => {
        unloadGraceTimer = null;
        if (useVideo.getState().surfaces === 0) void refresh();
      }, 900);
    }
    return;
  }
  if (unloadGraceTimer) {
    clearTimeout(unloadGraceTimer);
    unloadGraceTimer = null;
  }
  const run = ++generation;
  const quality = useVideo.getState().quality;
  const wanted = source && surfaces > 0 ? source : null;
  const stream = wanted ? await wanted.engine.videoStream(quality === 'auto' ? null : quality).catch(() => null) : null;
  if (run !== generation) return;
  if (!stream) {
    await unload();
    return;
  }
  if (stream.videoId === loaded && quality === loadedQuality) return;
  // A quality change reloads the same picture, so it picks up where it was.
  // Its surface stays on screen through the swap: dropping it would send the
  // full-screen player back to the artwork and in again.
  const resumeAt = wanted!.audio.currentTime;
  await unload(stream.videoId === loaded);
  loaded = stream.videoId;
  loadedQuality = quality;
  const video = getVideoElement();
  try {
    // SabrStreamingAdapter.dispose() unregisters Shaka's http/https schemes
    // globally; ensure they are registered before loading the video DASH manifest.
    for (const scheme of ['http', 'https']) {
      shaka.net.NetworkingEngine.registerScheme(
        scheme,
        shaka.net.HttpFetchPlugin.parse,
        shaka.net.NetworkingEngine.PluginPriority.FALLBACK,
      );
    }
    const shakaPlayer = await ensurePlayer();
    configureQuality(shakaPlayer, quality);
    await shakaPlayer.load(`data:application/dash+xml;base64,${btoa(stream.manifest)}`, resumeAt, 'application/dash+xml');
    if (quality !== 'auto') {
      const variants = shakaPlayer.getVariantTracks().slice().sort((a, b) => {
        const hDiff = (b.height ?? 0) - (a.height ?? 0);
        if (hDiff !== 0) return hDiff;
        const fpsDiff = (b.frameRate ?? 0) - (a.frameRate ?? 0);
        if (fpsDiff !== 0) return fpsDiff;
        return (b.bandwidth ?? 0) - (a.bandwidth ?? 0);
      });
      if (variants[0]) {
        shakaPlayer.selectVariantTrack(variants[0], true);
      }
    }
    if (run !== generation) return;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          video.removeEventListener('loadeddata', onData);
          reject(new Error('Timed out waiting for decoded video frame'));
        }, 15_000);
        const onData = () => {
          clearTimeout(timeout);
          resolve();
        };
        video.addEventListener('loadeddata', onData, { once: true });
      });
    }
    if (run !== generation) return;
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error('Video decoder produced empty frame');
    }
    const active = shakaPlayer.getVariantTracks().find((t) => t.active);
    trackLog.i(`video: ${active?.height ?? '?'}p ${active?.videoCodec ?? ''} (${quality === 'auto' ? 'auto' : qualityLabel(quality)})`, stream.videoId);
    useVideo.setState({ videoId: stream.videoId, aspect: stream.aspect, heights: stream.heights, activeHeight: active?.height ?? null });
    sync();
    timer ??= setInterval(sync, SYNC_EVERY_MS);
  } catch (error) {
    if (run !== generation) return;
    trackLog.w(`video: couldn't load the picture: ${error instanceof Error ? error.message : String(error)}`, stream.videoId);
    loaded = null;
    loadedQuality = null;
    useVideo.setState({ videoId: null });
    // A height this machine can't decode shouldn't cost the picture: back to Auto.
    if (quality !== 'auto') {
      trackLog.w(`video: ${qualityLabel(quality)} wouldn't play; back to Auto`, stream.videoId);
      setVideoQuality('auto');
    } else if (retriedVideoId !== stream.videoId) {
      retriedVideoId = stream.videoId;
      setTimeout(() => {
        if (run === generation && source && useVideo.getState().surfaces > 0) void refresh();
      }, 1500);
    }
  }
}

/** Stops the picture player; [keepPicture] leaves the surface showing, for a reload of the same video. */
async function unload(keepPicture = false): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  loaded = null;
  loadedQuality = null;
  if (!keepPicture) useVideo.setState({ videoId: null, heights: [], activeHeight: null });
  await player?.unload().catch(() => {});
}

function listen(audio: HTMLAudioElement) {
  if (listening === audio) return;
  for (const type of ['play', 'pause', 'seeked', 'ratechange', 'timeupdate'] as const) {
    listening?.removeEventListener(type, sync);
    audio.addEventListener(type, sync);
  }
  listening = audio;
}

/** Holds the picture to the audio: same play state, same rate, the same moment. */
function sync() {
  const audio = source?.audio;
  const video = getVideoElement();
  if (!audio || !loaded || useVideo.getState().videoId !== loaded) return;
  if (!audio.paused && video.paused) void video.play().catch(() => {});
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) return;
  const drift = video.currentTime - audio.currentTime;
  // Don't repeatedly hard-seek while the video decoder is still buffering unless drift is large.
  if (!audio.paused && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA && Math.abs(drift) < 4.0) {
    return;
  }
  if (Math.abs(drift) > SEEK_DRIFT_SEC && (audio.paused || video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA || Math.abs(drift) > 4.0)) {
    if (Math.abs(drift) > IGNORE_DRIFT_SEC) video.currentTime = audio.currentTime;
    video.playbackRate = audio.playbackRate;
  } else if (audio.paused) {
    if (Math.abs(drift) > IGNORE_DRIFT_SEC) video.currentTime = audio.currentTime;
    video.playbackRate = audio.playbackRate;
  } else {
    // Catch up (or wait) smoothly rather than jumping and flushing the buffer.
    const nudge = Math.abs(drift) > IGNORE_DRIFT_SEC ? Math.max(-0.15, Math.min(0.15, -drift)) : 0;
    video.playbackRate = audio.playbackRate * (1 + nudge);
  }
  if (audio.paused && !video.paused) video.pause();
  else if (!audio.paused && video.paused) void video.play().catch(() => {});
}
