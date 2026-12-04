/**
 * Radix-2 FFT / IFFT and overlap-add STFT helpers for AI vocal separation.
 * Matches open-unmix (umxhq) parameters: N = 4096, hop = 1024 (75% overlap), Hann window.
 */

export const STFT_FFT = 4096;
export const STFT_HOP = 1024;
export const STFT_BINS = STFT_FFT / 2 + 1;
export const STFT_PAD = STFT_FFT / 2;

export function createHannWindow(size: number = STFT_FFT): Float64Array {
  const w = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / size));
  }
  return w;
}

export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let start = 0; start < n; start += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = start + k;
        const b = a + len / 2;
        const or = re[b]! * cr - im[b]! * ci;
        const oi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - or;
        im[b] = im[a]! - oi;
        re[a] = re[a]! + or;
        im[a] = im[a]! + oi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export function ifftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i]!;
  fftInPlace(re, im);
  const invN = 1 / n;
  for (let i = 0; i < n; i++) {
    re[i] = re[i]! * invN;
    im[i] = -im[i]! * invN;
  }
}

export function reflectPad(signal: Float32Array, pad: number = STFT_PAD): Float32Array {
  const n = signal.length;
  const out = new Float32Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) {
    const idx = Math.min(n - 1, Math.abs(pad - i));
    out[i] = signal[idx]!;
  }
  out.set(signal, pad);
  for (let i = 0; i < pad; i++) {
    const idx = Math.max(0, n - 2 - i);
    out[pad + n + i] = signal[idx]!;
  }
  return out;
}

/**
 * Computes STFT frames for one channel and optionally applies a per-bin mask
 * [0..1] during inverse overlap-add reconstruction.
 */
export function stftChannel(
  signal: Float32Array,
  window: Float64Array,
): { mag: Float32Array; reFrames: Float32Array; imFrames: Float32Array; frames: number } {
  const padded = reflectPad(signal, STFT_PAD);
  const frames = Math.floor((padded.length - STFT_FFT) / STFT_HOP) + 1;
  const mag = new Float32Array(STFT_BINS * frames);
  const reFrames = new Float32Array(STFT_BINS * frames);
  const imFrames = new Float32Array(STFT_BINS * frames);
  const re = new Float64Array(STFT_FFT);
  const im = new Float64Array(STFT_FFT);

  for (let f = 0; f < frames; f++) {
    const start = f * STFT_HOP;
    for (let i = 0; i < STFT_FFT; i++) {
      re[i] = padded[start + i]! * window[i]!;
      im[i] = 0;
    }
    fftInPlace(re, im);
    for (let b = 0; b < STFT_BINS; b++) {
      const rv = re[b]!;
      const iv = im[b]!;
      const idx = b * frames + f;
      reFrames[idx] = rv;
      imFrames[idx] = iv;
      mag[idx] = Math.hypot(rv, iv);
    }
  }
  return { mag, reFrames, imFrames, frames };
}

export function istftChannel(
  reFrames: Float32Array,
  imFrames: Float32Array,
  frames: number,
  outLength: number,
  window: Float64Array,
  mask?: Float32Array,
): Float32Array {
  const paddedLen = (frames - 1) * STFT_HOP + STFT_FFT;
  const accum = new Float64Array(paddedLen);
  const winSq = new Float64Array(paddedLen);
  const re = new Float64Array(STFT_FFT);
  const im = new Float64Array(STFT_FFT);

  for (let f = 0; f < frames; f++) {
    for (let b = 0; b < STFT_BINS; b++) {
      const idx = b * frames + f;
      const m = mask ? mask[idx]! : 1;
      const rv = reFrames[idx]! * m;
      const iv = imFrames[idx]! * m;
      re[b] = rv;
      im[b] = iv;
      if (b > 0 && b < STFT_BINS - 1) {
        re[STFT_FFT - b] = rv;
        im[STFT_FFT - b] = -iv;
      }
    }
    ifftInPlace(re, im);
    const start = f * STFT_HOP;
    for (let i = 0; i < STFT_FFT; i++) {
      const w = window[i]!;
      accum[start + i] = accum[start + i]! + re[i]! * w;
      winSq[start + i] = winSq[start + i]! + w * w;
    }
  }

  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const p = i + STFT_PAD;
    const denom = winSq[p]!;
    out[i] = denom > 1e-8 ? accum[p]! / denom : 0;
  }
  return out;
}

// ---- 6144-point STFT/ISTFT for UVR MDX-Net (Kim_Vocal_2.onnx: [1, 4, 3072, 256]) ----

export const MDX_FFT = 6144;
export const MDX_HOP = 1024;
export const MDX_BINS = 3072; // first 3072 of 3073 Nyquist bins
export const MDX_FRAMES = 256;

const COS_2PI_3 = -0.5;
const SIN_2PI_3 = Math.sqrt(3) / 2;

/** Mixed-radix FFT for N = 3 * 2048 = 6144 using 3 radix-2 2048-point FFTs. */
export function fft6144(re: Float64Array, im: Float64Array): void {
  const M = 2048;
  const r0 = new Float64Array(M);
  const i0 = new Float64Array(M);
  const r1 = new Float64Array(M);
  const i1 = new Float64Array(M);
  const r2 = new Float64Array(M);
  const i2 = new Float64Array(M);

  for (let m = 0; m < M; m++) {
    r0[m] = re[3 * m]!;
    i0[m] = im[3 * m]!;
    r1[m] = re[3 * m + 1]!;
    i1[m] = im[3 * m + 1]!;
    r2[m] = re[3 * m + 2]!;
    i2[m] = im[3 * m + 2]!;
  }
  fftInPlace(r0, i0);
  fftInPlace(r1, i1);
  fftInPlace(r2, i2);

  for (let k = 0; k < M; k++) {
    const ang1 = (-2 * Math.PI * k) / MDX_FFT;
    const w1r = Math.cos(ang1);
    const w1i = Math.sin(ang1);
    const ang2 = 2 * ang1;
    const w2r = Math.cos(ang2);
    const w2i = Math.sin(ang2);

    const a0r = r0[k]!;
    const a0i = i0[k]!;
    const a1r = r1[k]! * w1r - i1[k]! * w1i;
    const a1i = r1[k]! * w1i + i1[k]! * w1r;
    const a2r = r2[k]! * w2r - i2[k]! * w2i;
    const a2i = r2[k]! * w2i + i2[k]! * w2r;

    const sum12r = a1r + a2r;
    const sum12i = a1i + a2i;
    const diff12r = a1r - a2r;
    const diff12i = a1i - a2i;

    re[k] = a0r + sum12r;
    im[k] = a0i + sum12i;

    const baseR = a0r + COS_2PI_3 * sum12r;
    const baseI = a0i + COS_2PI_3 * sum12i;
    const rotR = SIN_2PI_3 * diff12i;
    const rotI = -SIN_2PI_3 * diff12r;

    re[k + M] = baseR + rotR;
    im[k + M] = baseI + rotI;
    re[k + 2 * M] = baseR - rotR;
    im[k + 2 * M] = baseI - rotI;
  }
}

export function ifft6144(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < MDX_FFT; i++) im[i] = -im[i]!;
  fft6144(re, im);
  const invN = 1 / MDX_FFT;
  for (let i = 0; i < MDX_FFT; i++) {
    re[i] = re[i]! * invN;
    im[i] = -im[i]! * invN;
  }
}
