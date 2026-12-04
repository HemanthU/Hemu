import { describe, expect, it } from 'vitest';
import { createHannWindow, istftChannel, STFT_BINS, stftChannel } from './stft';

describe('STFT / ISTFT vocal mask reconstruction', () => {
  it('reconstructs a stereo-like signal accurately when mask is 1', () => {
    const sr = 44100;
    const len = sr; // 1 second
    const input = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      input[i] = 0.5 * Math.sin(2 * Math.PI * 440 * t) + 0.3 * Math.sin(2 * Math.PI * 1200 * t);
    }

    const window = createHannWindow();
    const { reFrames, imFrames, frames } = stftChannel(input, window);
    const output = istftChannel(reFrames, imFrames, frames, len, window);

    let maxErr = 0;
    for (let i = 2048; i < len - 2048; i++) {
      maxErr = Math.max(maxErr, Math.abs(output[i]! - input[i]!));
    }
    expect(maxErr).toBeLessThan(1e-4);
  });

  it('attenuates masked vocal frequencies by > 25 dB', () => {
    const sr = 44100;
    const len = sr;
    const input = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      input[i] = 0.6 * Math.sin((2 * Math.PI * 1000 * i) / sr);
    }

    const window = createHannWindow();
    const { reFrames, imFrames, frames } = stftChannel(input, window);
    const mask = new Float32Array(STFT_BINS * frames).fill(0.03);
    const output = istftChannel(reFrames, imFrames, frames, len, window, mask);

    let inSq = 0;
    let outSq = 0;
    for (let i = 4096; i < len - 4096; i++) {
      inSq += input[i]! * input[i]!;
      outSq += output[i]! * output[i]!;
    }
    const db = 10 * Math.log10(outSq / inSq);
    expect(db).toBeLessThan(-25);
  });
});
