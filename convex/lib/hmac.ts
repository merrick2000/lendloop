/**
 * Request signing shared by both directions.
 * Header: X-LendLoop-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256>
 */
export const SIGNATURE_HEADER = "X-LendLoop-Signature";
const TOLERANCE_SECONDS = 300;
const encoder = new TextEncoder();

const importKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

export async function sign(secret: string, message: string, now = Date.now()) {
  const t = Math.floor(now / 1000);
  const mac = await crypto.subtle.sign("HMAC", await importKey(secret), encoder.encode(`${t}.${message}`));
  const hex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${t},v1=${hex}`;
}

export async function verify(
  secret: string,
  message: string,
  header: string | null,
  now = Date.now(),
): Promise<boolean> {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!match) return false;
  const [, t, hex] = match;
  if (Math.abs(now / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const mac = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
  // subtle.verify compares in constant time.
  return await crypto.subtle.verify("HMAC", await importKey(secret), mac, encoder.encode(`${t}.${message}`));
}
