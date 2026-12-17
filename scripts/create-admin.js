import "dotenv/config";
import argon2 from "argon2";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { pool } from "../src/db.js";

function askHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    return Promise.reject(new Error("Run this command from an interactive terminal."));
  }

  emitKeypressEvents(stdin);
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = "";

    const finish = (error) => {
      stdin.off("keypress", onKeypress);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");

      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };

    const onKeypress = (character, key) => {
      if (key?.ctrl && key.name === "c") {
        finish(new Error("Admin setup cancelled."));
      } else if (key?.name === "return" || key?.name === "enter") {
        finish();
      } else if (key?.name === "backspace") {
        value = value.slice(0, -1);
        stdout.write("\b \b");
      } else if (!key?.ctrl && character) {
        value += character;
        stdout.write("*");
      }
    };

    stdin.on("keypress", onKeypress);
  });
}

async function createAdmin() {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run this command from an interactive terminal.");
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  let name;
  let email;

  try {
    name = (await prompt.question("Nombre completo: ")).trim();
    email = (await prompt.question("Correo electrónico: ")).trim().toLowerCase();
  } finally {
    prompt.close();
  }

  if (!name || name.length > 120) {
    throw new Error("Name must contain between 1 and 120 characters.");
  }

  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address (maximum 100 characters).");
  }

  const password = await askHidden("Contraseña (mínimo 12 caracteres): ");
  const confirmation = await askHidden("Confirma la contraseña: ");

  if (password.length < 12 || password.length > 1024) {
    throw new Error("Password must contain between 12 and 1024 characters.");
  }

  if (password !== confirmation) {
    throw new Error("Passwords do not match.");
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO usuarios (nombre_completo, correo, password_hash, rol)
     VALUES ($1, $2, $3, 'ADMIN')`,
    [name, email, passwordHash]
  );

  console.info(`Administrator account created for ${email}.`);
}

try {
  await createAdmin();
} catch (error) {
  if (error.code === "23505") {
    console.error("An account already uses that email address.");
  } else {
    console.error("Could not create administrator:", error.message);
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
