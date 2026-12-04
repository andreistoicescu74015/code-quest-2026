// Byte and text encodings used by every part of the application.
// Nothing here depends on Node, on the browser or on React Native.

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Decodes UTF-8 and refuses anything that is not well formed.
 * Written by hand because the JavaScript engine of the phone is not guaranteed to have TextDecoder.
 */
export function fromUtf8(bytes: Uint8Array): string {
  let text = '';
  let i = 0;
  while (i < bytes.length) {
    const first = bytes[i++];
    let codePoint: number;
    let more: number;
    let smallest: number;
    if (first < 0x80) {
      codePoint = first;
      more = 0;
      smallest = 0;
    } else if (first >= 0xc2 && first < 0xe0) {
      codePoint = first & 0x1f;
      more = 1;
      smallest = 0x80;
    } else if (first >= 0xe0 && first < 0xf0) {
      codePoint = first & 0x0f;
      more = 2;
      smallest = 0x800;
    } else if (first >= 0xf0 && first < 0xf5) {
      codePoint = first & 0x07;
      more = 3;
      smallest = 0x10000;
    } else {
      throw new Error('invalid UTF-8');
    }
    for (; more > 0; more--) {
      const next = bytes[i++];
      if (next === undefined || (next & 0xc0) !== 0x80) throw new Error('invalid UTF-8');
      codePoint = (codePoint << 6) | (next & 0x3f);
    }
    const isSurrogate = codePoint >= 0xd800 && codePoint <= 0xdfff;
    if (codePoint < smallest || codePoint > 0x10ffff || isSurrogate) throw new Error('invalid UTF-8');
    text += String.fromCodePoint(codePoint);
  }
  return text;
}

/** base64url without padding, the form every byte value takes in JSON. */
export function toB64u(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    text += BASE64URL[a >> 2] + BASE64URL[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) text += BASE64URL[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) text += BASE64URL[c & 63];
  }
  return text;
}

/** Accepts only the one spelling that toB64u produces, so equal bytes always mean equal text. */
export function fromB64u(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new Error('invalid base64url');
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let at = 0;
  for (const char of text) {
    buffer = ((buffer << 6) | BASE64URL.indexOf(char)) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (buffer >> bits) & 0xff;
    }
  }
  if (toB64u(bytes) !== text) throw new Error('invalid base64url');
  return bytes;
}

export function toHex(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += HEX[byte >> 4] + HEX[byte & 15];
  return text;
}

export function fromHex(text: string): Uint8Array {
  if (!/^([0-9a-f]{2})*$/.test(text)) throw new Error('invalid hex');
  const bytes = new Uint8Array(text.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.slice(2 * i, 2 * i + 2), 16);
  return bytes;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export type SigningField = string | number | SigningField[];

/**
 * The bytes that get signed or hashed: a JSON array that starts with a label saying what it is.
 * It holds only strings, integers and lists of these, so every platform writes the same bytes.
 */
export function signingInput(label: string, ...fields: SigningField[]): Uint8Array {
  const check = (field: SigningField): void => {
    if (Array.isArray(field)) field.forEach(check);
    else if (typeof field === 'number' && !Number.isSafeInteger(field)) throw new Error('signing input holds a number that is not an integer');
    else if (typeof field !== 'number' && typeof field !== 'string') throw new Error('signing input holds a value that is not a string or an integer');
  };
  fields.forEach(check);
  return utf8(JSON.stringify([label, ...fields]));
}
