// Checks a code typed into the shop's code box. There are two codes: the chip
// code (add any amount of chips) and the items code (every item in the item
// shop is yours, Paul asked Jan 1 2027). The codes themselves are not stored in
// the app: only a salted, slow hash of each (PBKDF2-SHA256), so reading the
// site's JavaScript doesn't show them. Uses the browser's Web Crypto (also in
// Node 20+). Tests can swap in their own hashes with the chipCode and itemsCode
// test overrides.
import { testOverrides } from '../engine/testOverrides.js';

const CODE = {
  salt: 'd6573fd22c05e77f70615351d594b4bd',
  hash: '5db7e4e920e2068b2e393936cd2a54de65e5ae64e3b2bb8a2ed64875b89fa61a',
  iterations: 200_000,
};

const ITEMS_CODE = {
  salt: '8cb2b8b19d7d246d9f9f5e705a4a201c',
  hash: '0ca0db2d7547033a12c9acb4805c010baa7a54e38cee3204244b44dcfce127b1',
  iterations: 200_000,
};

const hexToBytes = (hex) => new Uint8Array(hex.match(/../g).map(b => parseInt(b, 16)));
const bytesToHex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export function normalizeCode(text) {
  return String(text ?? '').trim().toLowerCase();
}

export async function hashCode(text, saltHex, iterations) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto is not available');
  const key = await subtle.importKey('raw', new TextEncoder().encode(normalizeCode(text)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(saltHex), iterations }, key, 256);
  return bytesToHex(bits);
}

async function matches(text, code) {
  if (!normalizeCode(text)) return false;
  try {
    return (await hashCode(text, code.salt, code.iterations)) === code.hash;
  } catch {
    return false;
  }
}

// true when the typed code is the free-chips code.
export async function checkChipCode(text, code = testOverrides().chipCode || CODE) {
  return matches(text, code);
}

// true when the typed code is the every-item code.
export async function checkItemsCode(text, code = testOverrides().itemsCode || ITEMS_CODE) {
  return matches(text, code);
}

// Which code was typed: 'chips', 'items' or null.
export async function whichCode(text) {
  if (await checkChipCode(text)) return 'chips';
  if (await checkItemsCode(text)) return 'items';
  return null;
}
