import "dotenv/config";
import { randomUUID } from "node:crypto";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { db } from "./database.mjs";
import { hashPassword, validatePassword } from "./passwords.mjs";

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run npm run create-admin from an interactive terminal.");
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
          reject(new Error("Admin setup cancelled."));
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
  const email = (await prompt.question("Admin email: ")).trim().toLowerCase();
  prompt.close();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error("Enter a valid email address.");
  }
  if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    throw new Error("An administrator already exists. Use the existing administrator account.");
  }
  const password = await readHidden("Admin password (12-128 characters): ");
  if (!validatePassword(password)) throw new Error("Password must be between 12 and 128 characters.");
  const credentials = await hashPassword(password);
  db.prepare(`
    INSERT INTO users (id, role, email, password_salt, password_hash)
    VALUES (?, 'admin', ?, ?, ?)
  `).run(randomUUID(), email, credentials.salt, credentials.hash);
  stdout.write("Administrator account created. Keep the credentials private.\n");
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
