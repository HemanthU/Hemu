export const EQ_BANDS_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type ParametricFilterType = 'peaking' | 'lowshelf' | 'highshelf';

export interface ParametricFilter {
  type: ParametricFilterType;
  frequency: number;
  gain: number;
  q: number;
  enabled: boolean;
}

export interface AutoEqProfile {
  name: string;
  preampDb: number;
  filters: ParametricFilter[];
}

export interface DspSettings {
  eqEnabled: boolean;
  /** 10-band graphic EQ gains in dB (-12 to +12), matching EQ_BANDS_HZ. */
  eqGains: number[];
  eqPreset: string;
  /** Optional imported AutoEQ parametric profile; applied when active. */
  autoEq: AutoEqProfile | null;
  compressorEnabled: boolean;
  /** Real-time 3-band Mid/Side vocal reduction for sing-along karaoke. */
  karaokeEnabled?: boolean;
}

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [5.5, 4.5, 3, 1.5, 0, 0, 0, 0, 0, 0],
  'Vocal Clarity': [-2, -1.5, -1, 1, 3, 4, 3.5, 2, 0.5, 0],
  'Treble Sparkle': [0, 0, 0, 0, 0, 1, 2.5, 4, 5, 5.5],
  Warm: [3, 2.5, 1.5, 0.5, 0, -0.5, -1, -1.5, -2, -2],
  'Studio Reference': [1, 0.5, 0, -0.5, 0, 0.5, 1, 1.5, 1, 0.5],
  'Late Night': [3.5, 2.5, 1, 0, -1, 0, 1.5, 2.5, 2, 1],
};

export const DEFAULT_DSP_SETTINGS: DspSettings = {
  eqEnabled: false,
  eqGains: [...EQ_PRESETS.Flat!],
  eqPreset: 'Flat',
  autoEq: null,
  compressorEnabled: false,
  karaokeEnabled: false,
};

const clampDb = (db: number) => Math.max(-18, Math.min(18, db));
const clampFreq = (hz: number) => Math.max(20, Math.min(20000, hz));
const clampQ = (q: number) => Math.max(0.1, Math.min(18, q));

const FILTER_MAP: Record<string, ParametricFilterType> = {
  PK: 'peaking',
  PEQ: 'peaking',
  LSC: 'lowshelf',
  LS: 'lowshelf',
  HSC: 'highshelf',
  HS: 'highshelf',
};

/**
 * Parses EqualizerAPO / AutoEQ `ParametricEQ.txt` profiles.
 * Example lines:
 *   Preamp: -6.2 dB
 *   Filter 1: ON PK Fc 105 Hz Gain -2.1 dB Q 0.70
 */
export function parseAutoEqProfile(text: string, name = 'Imported AutoEQ'): AutoEqProfile {
  let preampDb = 0;
  const filters: ParametricFilter[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const preampMatch = /^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i.exec(line);
    if (preampMatch) {
      preampDb = clampDb(Number(preampMatch[1]));
      continue;
    }

    const filterMatch =
      /^Filter\s+\d+:\s+(ON|OFF)\s+(PK|PEQ|LSC|LS|HSC|HS)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+Q\s+(\d+(?:\.\d+)?))?/i.exec(
        line,
      );
    if (filterMatch) {
      const enabled = filterMatch[1]!.toUpperCase() === 'ON';
      const type = FILTER_MAP[filterMatch[2]!.toUpperCase()] ?? 'peaking';
      const frequency = clampFreq(Number(filterMatch[3]));
      const gain = clampDb(Number(filterMatch[4]));
      const q = clampQ(filterMatch[5] ? Number(filterMatch[5]) : 0.707);
      filters.push({ type, frequency, gain, q, enabled });
    }
  }

  return { name, preampDb, filters };
}

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Real-time Web Audio DSP chain: Preamp -> 10-band EQ / AutoEQ Parametric Filters -> DynamicsCompressor -> Makeup Gain.
 */
export class AudioDspChain {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly ctx: AudioContext;
  private readonly preamp: GainNode;
  private readonly graphicBands: BiquadFilterNode[];
  private parametricNodes: BiquadFilterNode[] = [];
  private readonly compressor: DynamicsCompressorNode;
  private readonly makeupGain: GainNode;
  private readonly eqOut: GainNode;
  private readonly karaokeIn: GainNode;
  private readonly karaokeOut: GainNode;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = new GainNode(ctx, { gain: 1 });
    this.preamp = new GainNode(ctx, { gain: 1 });
    this.eqOut = new GainNode(ctx, { gain: 1 });
    this.karaokeIn = new GainNode(ctx, { gain: 1 });
    this.karaokeOut = new GainNode(ctx, { gain: 1 });
    this.buildKaraokeStage();
    this.compressor = new DynamicsCompressorNode(ctx, {
      threshold: -22,
      knee: 18,
      ratio: 4,
      attack: 0.005,
      release: 0.25,
    });
    this.makeupGain = new GainNode(ctx, { gain: 1 });
    this.output = new GainNode(ctx, { gain: 1 });

    this.graphicBands = EQ_BANDS_HZ.map((freq, idx) => {
      const filter = new BiquadFilterNode(ctx, {
        type: idx === 0 ? 'lowshelf' : idx === EQ_BANDS_HZ.length - 1 ? 'highshelf' : 'peaking',
        frequency: freq,
        Q: 1.4,
        gain: 0,
      });
      return filter;
    });

    this.input.connect(this.preamp);
    this.wireChain(false, false);
  }

  private buildKaraokeStage() {
    // 4th-order (24 dB/oct) Linkwitz-Riley Mid/Side vocal cancellation:
    // Side = 0.5*(L-R) cancels 100% of center-panned vocals across all frequencies.
    // Mid = 0.5*(L+R) is kept only below 140 Hz (bass/kick, 24 dB/oct) and lightly above 7.5 kHz (air/hi-hats),
    // leaving 140 Hz - 7.5 kHz center vocals attenuated by > 30 dB while preserving mono audibility.
    const splitter = new ChannelSplitterNode(this.ctx, { numberOfOutputs: 2 });
    const merger = new ChannelMergerNode(this.ctx, { numberOfInputs: 2 });
    const midSum = new GainNode(this.ctx, { gain: 1 });
    const midL = new GainNode(this.ctx, { gain: 0.5 });
    const midR = new GainNode(this.ctx, { gain: 0.5 });

    const sideDiff = new GainNode(this.ctx, { gain: 1.4 });
    const sideL = new GainNode(this.ctx, { gain: 0.5 });
    const sideR = new GainNode(this.ctx, { gain: -0.5 });
    const sideInvert = new GainNode(this.ctx, { gain: -1 });

    const lowPass1 = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 140, Q: 0.7071 });
    const lowPass2 = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 140, Q: 0.7071 });
    const lowGain = new GainNode(this.ctx, { gain: 0.95 });

    const vocalFloor = new GainNode(this.ctx, { gain: 0.025 });

    const highPass1 = new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 7500, Q: 0.7071 });
    const highPass2 = new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 7500, Q: 0.7071 });
    const highGain = new GainNode(this.ctx, { gain: 0.35 });

    const midProcessed = new GainNode(this.ctx, { gain: 1 });

    this.karaokeIn.connect(splitter);
    splitter.connect(midL, 0);
    splitter.connect(midR, 1);
    midL.connect(midSum);
    midR.connect(midSum);

    splitter.connect(sideL, 0);
    splitter.connect(sideR, 1);
    sideL.connect(sideDiff);
    sideR.connect(sideDiff);

    midSum.connect(lowPass1);
    lowPass1.connect(lowPass2);
    lowPass2.connect(lowGain);
    lowGain.connect(midProcessed);

    midSum.connect(vocalFloor);
    vocalFloor.connect(midProcessed);

    midSum.connect(highPass1);
    highPass1.connect(highPass2);
    highPass2.connect(highGain);
    highGain.connect(midProcessed);

    midProcessed.connect(merger, 0, 0);
    midProcessed.connect(merger, 0, 1);
    sideDiff.connect(merger, 0, 0);
    sideDiff.connect(sideInvert);
    sideInvert.connect(merger, 0, 1);

    merger.connect(this.karaokeOut);
  }

  private wireChain(compressorEnabled: boolean, karaokeEnabled: boolean) {
    this.preamp.disconnect();
    this.karaokeOut.disconnect();
    for (const node of this.graphicBands) node.disconnect();
    for (const node of this.parametricNodes) node.disconnect();
    this.eqOut.disconnect();
    this.compressor.disconnect();
    this.makeupGain.disconnect();

    let prev: AudioNode = this.preamp;
    if (karaokeEnabled) {
      prev.connect(this.karaokeIn);
      prev = this.karaokeOut;
    }

    const activeFilters = this.parametricNodes.length > 0 ? this.parametricNodes : this.graphicBands;
    for (const node of activeFilters) {
      prev.connect(node);
      prev = node;
    }
    prev.connect(this.eqOut);

    if (compressorEnabled) {
      this.eqOut.connect(this.compressor);
      this.compressor.connect(this.makeupGain);
      this.makeupGain.connect(this.output);
    } else {
      this.eqOut.connect(this.output);
    }
  }

  applySettings(settings: DspSettings) {
    const now = this.ctx.currentTime;
    const useAutoEq = settings.eqEnabled && settings.autoEq && settings.autoEq.filters.length > 0;

    // Rebuild parametric nodes if AutoEQ is active
    for (const node of this.parametricNodes) node.disconnect();
    this.parametricNodes = [];

    if (useAutoEq && settings.autoEq) {
      this.preamp.gain.setTargetAtTime(dbToGain(settings.autoEq.preampDb), now, 0.015);
      this.parametricNodes = settings.autoEq.filters
        .filter((f) => f.enabled)
        .map(
          (f) =>
            new BiquadFilterNode(this.ctx, {
              type: f.type,
              frequency: clampFreq(f.frequency),
              Q: clampQ(f.q),
              gain: clampDb(f.gain),
            }),
        );
    } else {
      this.preamp.gain.setTargetAtTime(1, now, 0.015);
      this.graphicBands.forEach((band, i) => {
        const gain = settings.eqEnabled ? clampDb(settings.eqGains[i] ?? 0) : 0;
        band.gain.setTargetAtTime(gain, now, 0.015);
      });
    }

    this.makeupGain.gain.setTargetAtTime(settings.compressorEnabled ? 1.35 : 1, now, 0.02);
    this.wireChain(settings.compressorEnabled, Boolean(settings.karaokeEnabled));
  }
}
