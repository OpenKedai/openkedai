import { AgeDecryptor, generateKeyFile, type Identity, parseIdentityFile } from "./age";

/** The owner's key pair: the hub gets the recipient; the test keeps the identity and its file. */
export function ownerKey(): { recipient: string; identity: Identity; file: string } {
  const { file, recipient } = generateKeyFile();
  return { recipient, identity: parseIdentityFile(file)[0] as Identity, file };
}

/** Decrypts an age file in memory. */
export function ageDecrypt(file: Buffer, identity: Identity): Buffer {
  const out: Buffer[] = [];
  const decryptor = new AgeDecryptor([identity]);
  decryptor.write(file, (b) => out.push(b));
  decryptor.end((b) => out.push(b));
  return Buffer.concat(out);
}
