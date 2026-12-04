import { analyzer } from '../automix';
import type { SeparateRequest, SeparateResponse } from './karaoke.worker';

const VOCAL_SR = 44100;
const MAX_CACHED_STEMS = 3;
const DEMUCS_URL = 'http://127.0.0.1:5174';

const stemCache = new Map<string, AudioBuffer>();
const inflight = new Map<string, Promise<AudioBuffer | null>>();

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: SeparateResponse) => void; reject: (e: Error) => void }>();

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./karaoke.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<SeparateResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) return;
    pending.delete(event.data.id);
    entry.resolve(event.data);
  };
  worker.onerror = (event) => {
    for (const [, entry] of pending) {
      entry.reject(new Error(event.message || 'Karaoke AI worker error'));
    }
    pending.clear();
  };
  return worker;
}

async function decodeAt44100(ctx: AudioContext, compressed: ArrayBuffer): Promise<AudioBuffer> {
  const decoded = await ctx.decodeAudioData(compressed.slice(0));
  if (decoded.sampleRate === VOCAL_SR && decoded.numberOfChannels >= 2) return decoded;
  const targetLen = Math.max(1, Math.round(decoded.duration * VOCAL_SR));
  const offline = new OfflineAudioContext(2, targetLen, VOCAL_SR);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

async function tryDemucsServer(videoId: string, compressed: ArrayBuffer, ctx: AudioContext): Promise<AudioBuffer | null> {
  try {
    const health = await fetch(`${DEMUCS_URL}/health`, { signal: AbortSignal.timeout(1200) });
    if (!health.ok) return null;
    const res = await fetch(`${DEMUCS_URL}/separate?videoId=${encodeURIComponent(videoId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: compressed.slice(0),
    });
    if (!res.ok) return null;
    const wavBytes = await res.arrayBuffer();
    return await ctx.decodeAudioData(wavBytes);
  } catch {
    return null;
  }
}

export function getCachedInstrumental(videoId: string): AudioBuffer | null {
  return stemCache.get(videoId) ?? null;
}

export function separateInstrumental(videoId: string, ctx: AudioContext): Promise<AudioBuffer | null> {
  const cached = stemCache.get(videoId);
  if (cached) return Promise.resolve(cached);

  const active = inflight.get(videoId);
  if (active) return active;

  const job = (async (): Promise<AudioBuffer | null> => {
    try {
      const compressed = await analyzer.audioBytes(videoId);

      // 1. Primary: Local Demucs (htdemucs) server for studio-grade separation
      const demucsBuffer = await tryDemucsServer(videoId, compressed, ctx);
      if (demucsBuffer) {
        cacheStem(videoId, demucsBuffer);
        return demucsBuffer;
      }

      // 2. Fallback: Browser MDX-Net (Kim_Vocal_2.onnx) in Web Worker
      const stereo = await decodeAt44100(ctx, compressed);
      const left = new Float32Array(stereo.getChannelData(0));
      const right = new Float32Array(stereo.numberOfChannels > 1 ? stereo.getChannelData(1) : stereo.getChannelData(0));

      const id = nextId++;
      const w = ensureWorker();
      const response = await new Promise<SeparateResponse>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        const req: SeparateRequest = { id, videoId, left, right };
        w.postMessage(req, [left.buffer, right.buffer]);
      });

      if (response.error || !response.left || !response.right) return null;
      const outBuffer = ctx.createBuffer(2, response.left.length, VOCAL_SR);
      outBuffer.copyToChannel(new Float32Array(response.left), 0);
      outBuffer.copyToChannel(new Float32Array(response.right), 1);
      cacheStem(videoId, outBuffer);
      return outBuffer;
    } catch {
      return null;
    } finally {
      inflight.delete(videoId);
    }
  })();

  inflight.set(videoId, job);
  return job;
}

function cacheStem(videoId: string, buffer: AudioBuffer) {
  if (stemCache.size >= MAX_CACHED_STEMS) {
    const oldest = stemCache.keys().next().value;
    if (oldest) stemCache.delete(oldest);
  }
  stemCache.set(videoId, buffer);
}
