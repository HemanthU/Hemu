import * as ort from 'onnxruntime-web/wasm';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import {
  createHannWindow,
  fft6144,
  ifft6144,
  MDX_BINS,
  MDX_FFT,
  MDX_FRAMES,
  MDX_HOP,
  reflectPad,
} from './stft';

ort.env.wasm.wasmPaths = { wasm: ortWasmUrl };
ort.env.wasm.numThreads = 1;

const VOCAL_SR = 44100;
const CHUNK_SAMPLES = (MDX_FRAMES - 1) * MDX_HOP; // 261,120 samples (~5.92s)
const OVERLAP_SAMPLES = Math.floor(VOCAL_SR * 0.5); // 0.5s crossfade overlap
const PAD = MDX_FFT / 2;

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function getSession(): Promise<ort.InferenceSession> {
  sessionPromise ??= ort.InferenceSession.create('/models/Kim_Vocal_2.onnx', {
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

async function separateMdxChunk(
  session: ort.InferenceSession,
  left: Float32Array,
  right: Float32Array,
  window: Float64Array,
): Promise<{ left: Float32Array; right: Float32Array }> {
  const padL = reflectPad(left, PAD);
  const padR = reflectPad(right, PAD);
  const actualFrames = Math.min(MDX_FRAMES, Math.floor((padL.length - MDX_FFT) / MDX_HOP) + 1);

  const input = new Float32Array(4 * MDX_BINS * MDX_FRAMES);
  const nyquistLRe = new Float32Array(MDX_FRAMES);
  const nyquistLIm = new Float32Array(MDX_FRAMES);
  const nyquistRRe = new Float32Array(MDX_FRAMES);
  const nyquistRIm = new Float32Array(MDX_FRAMES);

  const re = new Float64Array(MDX_FFT);
  const im = new Float64Array(MDX_FFT);

  for (let f = 0; f < actualFrames; f++) {
    const start = f * MDX_HOP;
    for (let i = 0; i < MDX_FFT; i++) {
      re[i] = padL[start + i]! * window[i]!;
      im[i] = 0;
    }
    fft6144(re, im);
    for (let b = 0; b < MDX_BINS; b++) {
      input[b * MDX_FRAMES + f] = re[b]!;
      input[(MDX_BINS + b) * MDX_FRAMES + f] = im[b]!;
    }
    nyquistLRe[f] = re[MDX_BINS]!;
    nyquistLIm[f] = im[MDX_BINS]!;

    for (let i = 0; i < MDX_FFT; i++) {
      re[i] = padR[start + i]! * window[i]!;
      im[i] = 0;
    }
    fft6144(re, im);
    for (let b = 0; b < MDX_BINS; b++) {
      input[(2 * MDX_BINS + b) * MDX_FRAMES + f] = re[b]!;
      input[(3 * MDX_BINS + b) * MDX_FRAMES + f] = im[b]!;
    }
    nyquistRRe[f] = re[MDX_BINS]!;
    nyquistRIm[f] = im[MDX_BINS]!;
  }

  const out = await session.run({
    [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 4, MDX_BINS, MDX_FRAMES]),
  });
  const vocal = out[session.outputNames[0]!]!.data as Float32Array;

  const paddedLen = (actualFrames - 1) * MDX_HOP + MDX_FFT;
  const accumL = new Float64Array(paddedLen);
  const accumR = new Float64Array(paddedLen);
  const winSq = new Float64Array(paddedLen);

  for (let f = 0; f < actualFrames; f++) {
    const start = f * MDX_HOP;
    // Reconstruct Left Instrumental = Mix - Predicted Vocal
    for (let b = 0; b < MDX_BINS; b++) {
      const iRe = b * MDX_FRAMES + f;
      const iIm = (MDX_BINS + b) * MDX_FRAMES + f;
      const rv = input[iRe]! - vocal[iRe]!;
      const iv = input[iIm]! - vocal[iIm]!;
      re[b] = rv;
      im[b] = iv;
      if (b > 0) {
        re[MDX_FFT - b] = rv;
        im[MDX_FFT - b] = -iv;
      }
    }
    re[MDX_BINS] = nyquistLRe[f]!;
    im[MDX_BINS] = nyquistLIm[f]!;
    ifft6144(re, im);
    for (let i = 0; i < MDX_FFT; i++) {
      const w = window[i]!;
      accumL[start + i] = accumL[start + i]! + re[i]! * w;
      winSq[start + i] = winSq[start + i]! + w * w;
    }

    // Reconstruct Right Instrumental = Mix - Predicted Vocal
    for (let b = 0; b < MDX_BINS; b++) {
      const iRe = (2 * MDX_BINS + b) * MDX_FRAMES + f;
      const iIm = (3 * MDX_BINS + b) * MDX_FRAMES + f;
      const rv = input[iRe]! - vocal[iRe]!;
      const iv = input[iIm]! - vocal[iIm]!;
      re[b] = rv;
      im[b] = iv;
      if (b > 0) {
        re[MDX_FFT - b] = rv;
        im[MDX_FFT - b] = -iv;
      }
    }
    re[MDX_BINS] = nyquistRRe[f]!;
    im[MDX_BINS] = nyquistRIm[f]!;
    ifft6144(re, im);
    for (let i = 0; i < MDX_FFT; i++) {
      accumR[start + i] = accumR[start + i]! + re[i]! * window[i]!;
    }
  }

  const outL = new Float32Array(left.length);
  const outR = new Float32Array(right.length);
  for (let i = 0; i < left.length; i++) {
    const p = i + PAD;
    const d = winSq[p]!;
    if (d > 1e-8) {
      outL[i] = accumL[p]! / d;
      outR[i] = accumR[p]! / d;
    }
  }
  return { left: outL, right: outR };
}

self.onmessage = async (event: MessageEvent<SeparateRequest>) => {
  const { id, videoId, left, right } = event.data;
  try {
    const session = await getSession();
    const window = createHannWindow(MDX_FFT);
    const total = left.length;
    const outL = new Float32Array(total);
    const outR = new Float32Array(total);
    const step = CHUNK_SAMPLES - OVERLAP_SAMPLES;

    let offset = 0;
    while (offset < total) {
      const end = Math.min(total, offset + CHUNK_SAMPLES);
      const sep = await separateMdxChunk(session, left.subarray(offset, end), right.subarray(offset, end), window);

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
