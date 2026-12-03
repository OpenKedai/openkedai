import { getRandomValues } from "expo-crypto";

// Hermes has no Web Crypto; ULIDs and PIN salts need secure random bytes.
const target = globalThis as { crypto?: { getRandomValues?: unknown } };
target.crypto ??= {};
target.crypto.getRandomValues ??= getRandomValues;
