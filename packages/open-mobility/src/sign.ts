import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

/**
 * Beckn message signing: a BLAKE2b-512 digest of the body, signed with Ed25519 and sent in the
 * Authorization header. Keys are raw 32-byte values in base64, as network registries list them.
 */
export interface Signer {
  subscriberId: string;
  /** The key's id in the network's registry. */
  keyId: string;
  /** Raw 32-byte private key (seed), base64. Comes from the environment, never from a file. */
  privateKey: string;
}

const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');

function raw(b64: string, what: string): Buffer {
  const b = Buffer.from(b64, 'base64');
  if (b.length !== 32) throw new Error(`${what} must be 32 bytes in base64`);
  return b;
}
const privateKeyOf = (seed: string) =>
  createPrivateKey({
    key: Buffer.concat([PKCS8, raw(seed, 'Private key')]),
    format: 'der',
    type: 'pkcs8',
  });
const publicKeyOf = (pub: string) =>
  createPublicKey({
    key: Buffer.concat([SPKI, raw(pub, 'Public key')]),
    format: 'der',
    type: 'spki',
  });

/** The public half of a private key, for the registry entry. */
export function publicKeyFor(seed: string): string {
  const der = createPublicKey(privateKeyOf(seed)).export({ format: 'der', type: 'spki' });
  return der.subarray(-32).toString('base64');
}

const signingString = (body: string, created: number, expires: number) =>
  `(created): ${created}\n(expires): ${expires}\ndigest: BLAKE-512=${createHash('blake2b512')
    .update(body)
    .digest('base64')}`;

/** Signs the exact text that will be sent. `nowSec` is for tests. */
export function authorization(
  body: string,
  s: Signer,
  nowSec = Math.floor(Date.now() / 1000),
  ttlSec = 60,
): string {
  const expires = nowSec + ttlSec;
  const signature = sign(
    null,
    Buffer.from(signingString(body, nowSec, expires)),
    privateKeyOf(s.privateKey),
  ).toString('base64');
  return (
    `Signature keyId="${s.subscriberId}|${s.keyId}|ed25519",algorithm="ed25519",` +
    `created="${nowSec}",expires="${expires}",headers="(created) (expires) digest",` +
    `signature="${signature}"`
  );
}

/** Finds a sender's public key, e.g. in the network's registry. */
export type KeyLookup = (
  subscriberId: string,
  keyId: string,
) => Promise<string | undefined> | string | undefined;

export type Checked = { ok: true; subscriberId: string } | { ok: false; reason: string };

/** Checks who sent a message and that it wasn't changed. Never throws on bad input. */
export async function checkAuthorization(
  header: string | undefined,
  body: string,
  keyOf: KeyLookup,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<Checked> {
  if (!header?.startsWith('Signature ')) return { ok: false, reason: 'not signed' };
  const part = (k: string) => new RegExp(`(?:^|[ ,])${k}="([^"]*)"`).exec(header)?.[1];
  const [subscriberId, keyId, alg] = (part('keyId') ?? '').split('|');
  const created = Number(part('created'));
  const expires = Number(part('expires'));
  const signature = part('signature');
  if (!subscriberId || !keyId || alg !== 'ed25519' || !signature)
    return { ok: false, reason: 'incomplete signature' };
  if (!Number.isInteger(created) || !Number.isInteger(expires))
    return { ok: false, reason: 'incomplete signature' };
  // A little clock difference is normal between two companies.
  if (created > nowSec + 5 || expires < nowSec - 5) return { ok: false, reason: 'expired' };
  const pub = await keyOf(subscriberId, keyId);
  if (!pub) return { ok: false, reason: 'unknown sender' };
  try {
    const good = verify(
      null,
      Buffer.from(signingString(body, created, expires)),
      publicKeyOf(pub),
      Buffer.from(signature, 'base64'),
    );
    return good ? { ok: true, subscriberId } : { ok: false, reason: 'signature does not match' };
  } catch {
    return { ok: false, reason: 'signature does not match' };
  }
}
