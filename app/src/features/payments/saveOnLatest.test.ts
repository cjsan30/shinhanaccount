import { describe, expect, it } from 'vitest';
import { saveOnLatest } from './saveOnLatest';

describe('saving a notice result on the latest ledger (error catalog E17)', () => {
  it('builds again from a ledger the user changed while the first save was running', async () => {
    let latest = ['saved'];
    const saved: string[][] = [];
    const result = await saveOnLatest(() => latest, (base) => [...base, 'notice'], async (next) => {
      saved.push(next);
      if (saved.length === 1) latest = ['saved', 'classified by user'];
    });
    expect(result).toEqual(['saved', 'classified by user', 'notice']);
    expect(saved).toEqual([['saved', 'notice'], ['saved', 'classified by user', 'notice']]);
  });

  it('saves once when nothing changes meanwhile', async () => {
    const latest = ['saved'];
    let saves = 0;
    expect(await saveOnLatest(() => latest, (base) => [...base, 'notice'], async () => { saves++; })).toEqual(['saved', 'notice']);
    expect(saves).toBe(1);
  });

  it('stops re-building after the given number of rounds', async () => {
    let latest = [0];
    let saves = 0;
    await saveOnLatest(() => latest, (base) => base, async () => { saves++; latest = [saves]; }, 3);
    expect(saves).toBe(3);
  });
});
