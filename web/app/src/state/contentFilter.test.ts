import { describe, expect, it } from 'vitest';
import { isItemAllowed, isTrackAllowed, looksAiGenerated } from './contentFilter';

describe('contentFilter', () => {
  it('detects common AI-generated music markers', () => {
    expect(looksAiGenerated('Bohemian Rhapsody (AI Cover)')).toBe(true);
    expect(looksAiGenerated('Chill Beats [AI]')).toBe(true);
    expect(looksAiGenerated('Midnight Drive - Suno AI')).toBe(true);
    expect(looksAiGenerated('Artificial Intelligence')).toBe(false);
    expect(looksAiGenerated('Midnight City')).toBe(false);
  });

  it('filters explicit and AI tracks when toggles are enabled', () => {
    const base = { autoSkipDuplicates: false, autoSkipDisliked: false, dislikedIds: [] as string[] };
    const explicitTrack = { videoId: 'v1', title: 'Song', artists: [{ id: null, name: 'Artist' }], explicit: true };
    const aiTrack = { videoId: 'v2', title: 'Song (AI Cover)', artists: [{ id: null, name: 'Artist' }], explicit: false };
    const cleanTrack = { videoId: 'v3', title: 'Song', artists: [{ id: null, name: 'Artist' }], explicit: false };

    expect(isTrackAllowed(explicitTrack, { ...base, hideExplicit: false, hideAiGenerated: false })).toBe(true);
    expect(isTrackAllowed(explicitTrack, { ...base, hideExplicit: true, hideAiGenerated: false })).toBe(false);
    expect(isTrackAllowed(aiTrack, { ...base, hideExplicit: false, hideAiGenerated: true })).toBe(false);
    expect(isTrackAllowed(cleanTrack, { ...base, hideExplicit: true, hideAiGenerated: true })).toBe(true);
  });

  it('filters music items uniformly', () => {
    const base = { autoSkipDuplicates: false, autoSkipDisliked: false, dislikedIds: [] as string[] };
    expect(isItemAllowed({ title: 'Track [AI]', subtitle: 'Bot', explicit: false }, { ...base, hideExplicit: false, hideAiGenerated: true })).toBe(false);
    expect(isItemAllowed({ title: 'Track', subtitle: 'Artist', explicit: true }, { ...base, hideExplicit: true, hideAiGenerated: false })).toBe(false);
  });
});
