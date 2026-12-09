import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from './base64';

describe('bytesToBase64', () => {
  it('encodes bytes', () => expect(bytesToBase64(new Uint8Array([0, 255, 12, 64]))).toBe('AP8MQA=='));
  it('encodes arrays larger than the call stack allows to spread', () => {
    const bytes = new Uint8Array(500_000).map((_, index) => index % 256);
    const decoded = Uint8Array.from(atob(bytesToBase64(bytes)), (character) => character.charCodeAt(0));
    expect(decoded).toEqual(bytes);
  });
});
