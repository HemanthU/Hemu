import * as ort from 'onnxruntime-web/wasm';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { createHannWindow, istftChannel, STFT_BINS, STFT_FFT, stftChannel } from './stft';

ort.env.wasm.wasmPaths = { wasm: ortWasmUrl };
ort.env.wasm.numThreads = 1;

const VOCAL_SR = 44100;
const VOCAL_FRAMES = 960;
const CHUNK_SAMPLES = VOCAL_SR * 20; // 20s (~862 frames < 960)
const OVERLAP_SAMPLES = VOCAL_SR * 1; // 1s crossfade overlap
const SUB_BASS_BIN = Math.floor((85 * STFT_FFT) / VOCAL_SR);

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function getSession(): Promise<ort.InferenceSession> {
  sessionPromise ??= ort.InferenceSession.create('/models/vocals_umxhq_int8.onnx', {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return sessionPromise;
}

export interface SeparateRequest {
  id: number;
  videoId: string;
  left: Float32Array;
  right: Float32Array;
}

export interface SeparateResponse {
  id: number;
  videoId: string;
  left?: Float32Array;
  right?: Float32Array;
  error?: string;
}

async function separateChunk(
  session: ort.InferenceSession,
  left: Float32Array,
  right: Float32Array,
  window: Float64Array,
): Promise<{ left: Float32Array; right: Float32Array }> {
  const stftL = stftChannel(left, window);
  const stftR = stftChannel(right, window);
  const frames = Math.min(VOCAL_FRAMES, stftL.frames);

  const input = new Float32Array(2 * STFT_BINS * VOCAL_FRAMES);
  for (let b = 0; b < STFT_BINS; b++) {
    for (let f = 0; f < frames; f++) {
      input[b * VOCAL_FRAMES + f] = stftL.mag[b * stftL.frames + f]!;
      input[(STFT_BINS + b) * VOCAL_FRAMES + f] = stftR.mag[b * stftR.frames + f]!;
    }
  }

  const out = await session.run({
    [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 2, STFT_BINS, VOCAL_FRAMES]),
  });
  const target = out[session.outputNames[0]!]!.data as Float32Array;

  const maskL = new Float32Array(STFT_BINS * stftL.frames).fill(1);
  const maskR = new Float32Array(STFT_BINS * stftR.frames).fill(1);

  for (let b = SUB_BASS_BIN; b < STFT_BINS; b++) {
    for (let f = 0; f < frames; f++) {
      const inIdxL = b * VOCAL_FRAMES + f;
      const inIdxR = (STFT_BINS + b) * VOCAL_FRAMES + f;
      const outIdx = b * stftL.frames + f;

      const mixL = input[inIdxL]!;
      const mixR = input[inIdxR]!;
      const ratioL = mixL > 1e-6 ? Math.min(1, Math.max(0, target[inIdxL]! / mixL)) : 0;
      const ratioR = mixR > 1e-6 ? Math.min(1, Math.max(0, target[inIdxR]! / mixR)) : 0;
      // Open-Unmix int8 outputs conservative vocal magnitudes (~0.35-0.65 on active vocals).
      // Scale ratio by 2.2x with quadratic roll-off so active vocal bins drop by >28 dB
      // while non-vocal instrumental bins (ratio < 0.10) stay full.
      const cleanL = Math.max(0.02, Math.pow(Math.max(0, 1 - Math.max(0, ratioL - 0.08) * 2.4), 2));
      const cleanR = Math.max(0.02, Math.pow(Math.max(0, 1 - Math.max(0, ratioR - 0.08) * 2.4), 2));

      // Also cancel dead-center vocal energy in the 180 Hz - 5 kHz vocal band by suppressing
      // the Mid component (L+R)/2 when it dominates Side (L-R)/2.
      const reL = stftL.reFrames[outIdx]!;
      const imL = stftL.imFrames[outIdx]!;
      const reR = stftR.reFrames[outIdx]!;
      const imR = stftR.imFrames[outIdx]!;
      const midMag = Math.hypot(reL + reR, imL + imR) * 0.5;
      const sideMag = Math.hypot(reL - reR, imL - imR) * 0.5;
      const centerDominant = b >= 16 && b <= 465 && midMag > sideMag * 1.5 ? 0.15 : 1;

      maskL[outIdx] = Math.min(cleanL, centerDominant);
      maskR[outIdx] = Math.min(cleanR, centerDominant);
    }
  }

  return {
    left: istftChannel(stftL.reFrames, stftL.imFrames, stftL.frames, left.length, window, maskL),
    right: istftChannel(stftR.reFrames, stftR.imFrames, stftR.frames, right.length, window, maskR),
  };
}

self.onmessage = async (event: MessageEvent<SeparateRequest>) => {
  const { id, videoId, left, right } = event.data;
  try {
    const session = await getSession();
    const window = createHannWindow();
    const total = left.length;
    const outL = new Float32Array(total);
    const outR = new Float32Array(total);
    const step = CHUNK_SAMPLES - OVERLAP_SAMPLES;

    let offset = 0;
    while (offset < total) {
      const end = Math.min(total, offset + CHUNK_SAMPLES);
      const chunkL = left.subarray(offset, end);
      const chunkR = right.subarray(offset, end);
      const sep = await separateChunk(session, chunkL, chunkR, window);

      if (offset === 0) {
        outL.set(sep.left, 0);
        outR.set(sep.right, 0);
      } else {
        const xfade = Math.min(OVERLAP_SAMPLES, sep.left.length);
        for (let i = 0; i < xfade; i++) {
          const alpha = i / xfade;
          outL[offset + i] = outL[offset + i]! * (1 - alpha) + sep.left[i]! * alpha;
          outR[offset + i] = outR[offset + i]! * (1 - alpha) + sep.right[i]! * alpha;
        }
        if (xfade < sep.left.length) {
          outL.set(sep.left.subarray(xfade), offset + xfade);
          outR.set(sep.right.subarray(xfade), offset + xfade);
        }
      }
      if (end >= total) break;
      offset += step;
    }

    const res: SeparateResponse = { id, videoId, left: outL, right: outR };
    (self as unknown as Worker).postMessage(res, [outL.buffer, outR.buffer]);
  } catch (err) {
    const res: SeparateResponse = {
      id,
      videoId,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(res);
  }
};
