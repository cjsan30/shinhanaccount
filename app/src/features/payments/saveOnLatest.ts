/**
 * Builds a result from the latest value and saves it. When the value changed while saving (the user
 * classified, edited or deleted a payment as a notice was being recorded), it builds again from that
 * value and saves again, so the user's change is kept instead of being overwritten (error catalog E17).
 * Gives up re-building after `maxRounds` and keeps the last result.
 */
export async function saveOnLatest<T, R>(readLatest: () => T, build: (base: T) => R, save: (result: R) => Promise<void>, maxRounds = 5): Promise<R> {
  let base = readLatest();
  let result = build(base);
  await save(result);
  for (let round = 1; round < maxRounds && readLatest() !== base; round++) {
    base = readLatest();
    result = build(base);
    await save(result);
  }
  return result;
}
