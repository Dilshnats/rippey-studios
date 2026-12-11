import { describe, expect, it } from 'vitest';
import {
  countDecisions,
  fenBoard,
  fileUrl,
  fmtTime,
  secondsByDecision,
  secondsByKind,
  segmentAt,
  thumbFor,
  type CutSegment,
  type Shot,
} from './production';

const shots: Shot[] = [
  { id: 'S01', start: 0, end: 3.8, what: 'wide', decision: 'keep', fixes: [] },
  { id: 'S02', start: 3.8, end: 6.5, what: 'scratch', decision: 'replace', fixes: ['scratch'] },
  { id: 'S03', start: 6.5, end: 9.5, what: 'brain', decision: 'fix', fixes: ['brain-mouth'] },
  { id: 'S13', start: 35.3, end: 38.4, what: 'repeat', decision: 'cut', fixes: ['repeat'] },
];

describe('productions', () => {
  it('counts shots and seconds by decision', () => {
    expect(countDecisions(shots)).toEqual({ keep: 1, fix: 1, replace: 1, move: 0, cut: 1 });
    const sec = secondsByDecision(shots);
    expect(sec.keep).toBeCloseTo(3.8);
    expect(sec.cut).toBeCloseTo(3.1);
  });

  it('reads a FEN into 64 squares from a8', () => {
    const b = fenBoard('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    expect(b).toHaveLength(64);
    expect(b[0]).toBe('r'); // a8
    expect(b[4]).toBe('k'); // e8
    expect(b[36]).toBe('P'); // e4
    expect(b[52]).toBe(''); // e2 is empty after 1.e4
    expect(b[60]).toBe('K'); // e1
    expect(() => fenBoard('8/8/8 w - - 0 1')).toThrow();
  });

  it('finds the cut piece playing at a time and sums seconds by kind', () => {
    const seg = (id: string, kind: CutSegment['kind'], start: number, end: number): CutSegment => ({
      id,
      kind,
      start,
      end,
      src: kind === '3d' ? `renders/${id}/frames` : 'original',
      in: 0,
      out: end - start,
    });
    const cut = { segments: [seg('S01', 'original', 0, 3.8), seg('C1', '3d', 3.8, 14.9), seg('S07', 'fixed', 14.9, 17.5)] };
    expect(segmentAt(cut, 0)?.id).toBe('S01');
    expect(segmentAt(cut, 3.8)?.id).toBe('C1');
    expect(segmentAt(cut, 17.49)?.id).toBe('S07');
    expect(segmentAt(cut, 17.5)).toBeNull();
    const sec = secondsByKind(cut);
    expect(sec['3d']).toBeCloseTo(11.1);
    expect(sec.fixed).toBeCloseTo(2.6);
    expect(sec.physics).toBe(0);
  });

  it('builds safe file urls and thumbs', () => {
    expect(fileUrl('oobie vs brain', 'tests/T1 a/x.mp4')).toBe('/__rippey/productions/oobie%20vs%20brain/tests/T1%20a/x.mp4');
    expect(thumbFor({}, { id: 'S07' })).toBe('analysis/shots/S07.jpg');
    expect(fmtTime(83.77)).toBe('1:23.8');
  });
});
