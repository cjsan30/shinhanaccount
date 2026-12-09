// Spreading a whole byte array into String.fromCharCode overflows the call stack
// past roughly 125KB, so convert in 32KB chunks.
export function bytesToBase64(bytes: Uint8Array) {
  let value = '';
  for (let index = 0; index < bytes.length; index += 0x8000) value += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(value);
}
