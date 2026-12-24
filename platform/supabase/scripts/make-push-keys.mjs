// Makes the two keys for phone notifications. Run it once, on your own computer:  node make-push-keys.mjs
// Public key: into the web page (A360_CONFIG.vapidPublicKey or VITE_VAPID_PUBLIC_KEY) and the secret VAPID_PUBLIC_KEY.
// Private key: only the secret VAPID_PRIVATE_KEY. Changing the keys later turns notifications off on every phone.
import { generateKeyPairSync } from 'node:crypto';

const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
console.log(`VAPID_PUBLIC_KEY=${point.toString('base64url')}\nVAPID_PRIVATE_KEY=${d}`);
