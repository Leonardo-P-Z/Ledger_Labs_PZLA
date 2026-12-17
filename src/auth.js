import argon2 from "argon2";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { pool } from "./db.js";
import { sessionCookieOptions } from "./session.js";

export const authRouter = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_request, response) => {
    response.status(429).json({
      error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo."
    });
  }
});

export async function getAuthenticatedUser(request) {
  const userId = request.session?.userId;

  if (!Number.isInteger(userId)) {
    return null;
  }

  const result = await pool.query(
    `SELECT id_usuario, numero_socio, nombre_completo, correo, rol
     FROM usuarios
     WHERE id_usuario = $1 AND activo = TRUE`,
    [userId]
  );

  return result.rows[0] ?? null;
}

export async function requireAdmin(request, response, next) {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.status(401).json({ error: "Inicia sesión para continuar." });
      return;
    }

    if (user.rol !== "ADMIN") {
      response.status(403).json({ error: "No tienes permiso para realizar esta acción." });
      return;
    }

    request.authenticatedUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireMember(request, response, next) {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.status(401).json({ error: "Inicia sesión para continuar." });
      return;
    }

    if (user.rol !== "MIEMBRO") {
      response.status(403).json({ error: "Este recurso es exclusivo para socios." });
      return;
    }

    request.authenticatedUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

function regenerateSession(request) {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

function saveSession(request) {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

function destroySession(request) {
  return new Promise((resolve, reject) => {
    if (!request.session) {
      resolve();
      return;
    }

    request.session.destroy((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

function publicUser(user) {
  return {
    id: user.id_usuario,
    name: user.nombre_completo,
    email: user.correo,
    role: user.rol
  };
}

authRouter.post("/login", loginLimiter, async (request, response, next) => {
  const email = typeof request.body?.email === "string"
    ? request.body.email.trim().toLowerCase()
    : "";
  const password = typeof request.body?.password === "string"
    ? request.body.password
    : "";

  if (!email || !password || email.length > 100 || password.length > 1024) {
    response.status(400).json({ error: "Ingresa un correo y una contraseña válidos." });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT id_usuario, nombre_completo, correo, password_hash, rol
       FROM usuarios
       WHERE LOWER(correo) = $1 AND activo = TRUE`,
      [email]
    );
    const user = result.rows[0];

    if (!user || !(await argon2.verify(user.password_hash, password))) {
      response.status(401).json({ error: "Correo o contraseña incorrectos." });
      return;
    }

    await regenerateSession(request);
    request.session.userId = user.id_usuario;
    await saveSession(request);

    response.status(200).json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

authRouter.get("/me", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.status(401).json({ error: "Inicia sesión para continuar." });
      return;
    }

    response.status(200).json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/logout", async (request, response, next) => {
  try {
    await destroySession(request);
    response.clearCookie("asociacion.sid", sessionCookieOptions);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});
