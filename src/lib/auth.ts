import { getSettings, setSetting } from '../db';

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function pbkdf2(secret: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, key, 256);
  return toHex(bits);
}

function randomHex(bytes: number) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return toHex(a.buffer);
}

export function makeRecoveryCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  const s = [...a].map((n) => chars[n % chars.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export async function hasPin() {
  return !!(await getSettings()).pinHash;
}

export async function setPin(pin: string, recovery?: string) {
  const salt = randomHex(16);
  await setSetting('pinSalt', salt);
  await setSetting('pinHash', await pbkdf2(pin, salt));
  if (recovery) await setSetting('recoveryHash', await pbkdf2(recovery.toUpperCase().replace(/[^A-Z0-9]/g, ''), salt + 'r'));
}

export async function checkPin(pin: string) {
  const s = await getSettings();
  if (!s.pinHash || !s.pinSalt) return true;
  return (await pbkdf2(pin, s.pinSalt)) === s.pinHash;
}

export async function checkRecovery(code: string) {
  const s = await getSettings();
  if (!s.recoveryHash || !s.pinSalt) return false;
  return (await pbkdf2(code.toUpperCase().replace(/[^A-Z0-9]/g, ''), s.pinSalt + 'r')) === s.recoveryHash;
}

/** Đổi PIN nhưng giữ mã khôi phục: cần tính lại hash khôi phục theo salt mới -> yêu cầu tạo mã mới. */
export async function changePin(pin: string) {
  const code = makeRecoveryCode();
  await setPin(pin, code);
  return code;
}
