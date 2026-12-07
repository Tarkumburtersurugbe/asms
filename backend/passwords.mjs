import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);

export function validatePassword(password) {
  return typeof password === "string" && password.length >= 12 && password.length <= 128;
}

export function validateFarmerPassword(password) {
  return typeof password === "string" && password.length >= 6 && password.length <= 8;
}

async function hash(password) {
  const salt = randomBytes(16);
  const hashedPassword = await scrypt(password, salt, 64);
  return { salt: salt.toString("hex"), hash: Buffer.from(hashedPassword).toString("hex") };
}

export async function hashPassword(password) {
  if (!validatePassword(password)) {
    throw new Error("Password must be between 12 and 128 characters.");
  }
  return hash(password);
}

export async function hashFarmerPassword(password) {
  if (!validateFarmerPassword(password)) {
    throw new Error("Farmer password must be between 6 and 8 characters.");
  }
  return hash(password);
}

export async function verifyPassword(password, saltHex, hashHex) {
  if (typeof password !== "string" || password.length > 128) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, "hex"), expected.length));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
