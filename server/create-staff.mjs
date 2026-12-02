import "dotenv/config";
import { randomUUID } from "node:crypto";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { db } from "./database.mjs";
import { hashPassword, validatePassword } from "./passwords.mjs";

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run npm run create-staff from an interactive terminal.");
  }
  return new Promise((resolve, reject) => {
    let value = "";
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    const onData = (chunk) => {
      for (const character of chunk.toString()) {
        if (character === "\u0003") {
          stdin.setRawMode(false);
          stdin.removeListener("data", onData);
          reject(new Error("Staff setup cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          stdin.setRawMode(false);
          stdin.removeListener("data", onData);
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (character >= " " && character <= "~" && value.length < 128) value += character;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const prompt = readline.createInterface({ input: stdin, output: stdout });
  const email = (await prompt.question("Staff email: ")).trim().toLowerCase();
  const role = (await prompt.question("Role (staff or admin) [staff]: ")).trim().toLowerCase() || "staff";
  prompt.close();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error("Enter a valid email address.");
  }
  if (!["staff", "admin"].includes(role)) {
    throw new Error("Role must be 'staff' or 'admin'.");
  }
  if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    throw new Error("No administrator exists yet. Run npm run create-admin first.");
  }
  if (db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE").get(email)) {
    throw new Error("An account already uses that email address.");
  }
  const password = await readHidden("Temporary password (12-128 characters): ");
  if (!validatePassword(password)) throw new Error("Password must be between 12 and 128 characters.");
  const credentials = await hashPassword(password);
  db.prepare(`
    INSERT INTO users (id, role, email, password_salt, password_hash, must_change_password)
    VALUES (?, ?, ?, ?, ?, 1)
  `).run(randomUUID(), role, email, credentials.salt, credentials.hash);
  stdout.write("Staff account created. The user must change this password at first sign-in.\n");
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
