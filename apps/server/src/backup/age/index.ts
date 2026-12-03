/**
 * Just enough of age (https://age-encryption.org/v1) to encrypt backups to an owner's X25519
 * public key, and to decrypt them with the private key at restore time (ADR 0031). Files are
 * standard age files: `age -d -i key.txt` opens them too. Built on node:crypto, no dependencies.
 */
export { AgeError, type AgeErrorKind } from "./header";
export {
  generateKeyFile,
  type Identity,
  parseIdentity,
  parseIdentityFile,
  parseRecipient,
  recipientOf,
} from "./keys";
export { AgeDecryptor, AgeEncryptor, CHUNK, decryptStream, encryptStream } from "./stream";
