import argon2 from "argon2";
import express from "express";
import { pool } from "./db.js";
import { requireAdmin } from "./auth.js";

export const membersRouter = express.Router();

membersRouter.use(requireAdmin);

const memberNumberLockKey = 4816195;

function parseMemberId(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return null;
  }

  const memberId = Number(value);
  return Number.isInteger(memberId) && memberId > 0 && memberId <= 2147483647
    ? memberId
    : null;
}

async function getNextMemberNumber(queryable) {
  const result = await queryable.query(
    `SELECT COALESCE(
              MAX(SUBSTRING(numero_socio FROM '^ISC-([0-9]+)$')::bigint),
              0
            )::text AS last_number
     FROM usuarios
     WHERE rol = 'MIEMBRO'
       AND numero_socio ~ '^ISC-[0-9]+$'`
  );
  const nextNumber = BigInt(result.rows[0].last_number) + 1n;
  return `ISC-${nextNumber.toString().padStart(3, "0")}`;
}

membersRouter.get("/next-number", async (_request, response, next) => {
  try {
    response.status(200).json({ number: await getNextMemberNumber(pool) });
  } catch (error) {
    next(error);
  }
});

membersRouter.get("/", async (_request, response, next) => {
  try {
    const result = await pool.query(
      `SELECT id_usuario, numero_socio, nombre_completo, correo,
              cuota_mensual_base, activo, fecha_registro
       FROM usuarios
       WHERE rol = 'MIEMBRO'
       ORDER BY nombre_completo, id_usuario`
    );

    response.status(200).json({
      members: result.rows.map((member) => ({
        id: member.id_usuario,
        number: member.numero_socio,
        name: member.nombre_completo,
        email: member.correo,
        monthlyFee: member.cuota_mensual_base,
        active: member.activo,
        registeredAt: member.fecha_registro
      }))
    });
  } catch (error) {
    next(error);
  }
});

membersRouter.post("/", async (request, response, next) => {
  const body = request.body ?? {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const monthlyFee = typeof body.monthlyFee === "string" ? body.monthlyFee.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!name || name.length > 120) {
    response.status(400).json({ error: "El nombre es obligatorio y admite hasta 120 caracteres." });
    return;
  }

  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    response.status(400).json({ error: "Ingresa un correo válido de hasta 100 caracteres." });
    return;
  }

  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(monthlyFee)) {
    response.status(400).json({ error: "La cuota debe ser un monto no negativo con hasta dos decimales." });
    return;
  }

  if (password.length < 12 || password.length > 1024) {
    response.status(400).json({ error: "La contraseña inicial debe tener entre 12 y 1024 caracteres." });
    return;
  }

  try {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const client = await pool.connect();
    let transactionStarted = false;
    let result;

    try {
      await client.query("BEGIN");
      transactionStarted = true;
      await client.query("SELECT pg_advisory_xact_lock($1::integer, 1)", [memberNumberLockKey]);
      const number = await getNextMemberNumber(client);
      result = await client.query(
        `INSERT INTO usuarios (
           numero_socio, nombre_completo, correo, password_hash, rol, cuota_mensual_base
         )
         VALUES ($1, $2, $3, $4, 'MIEMBRO', $5)
         RETURNING id_usuario, numero_socio, nombre_completo, correo,
                   cuota_mensual_base, activo, fecha_registro`,
        [number, name, email, passwordHash, monthlyFee]
      );
      await client.query("COMMIT");
      transactionStarted = false;
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Could not roll back member creation:", rollbackError);
        }
      }
      throw error;
    } finally {
      client.release();
    }

    const member = result.rows[0];

    response.status(201).json({
      member: {
        id: member.id_usuario,
        number: member.numero_socio,
        name: member.nombre_completo,
        email: member.correo,
        monthlyFee: member.cuota_mensual_base,
        active: member.activo,
        registeredAt: member.fecha_registro
      }
    });

  } catch (error) {
    if (error.code === "23505" && error.constraint === "usuarios_numero_socio_key") {
      response.status(409).json({ error: "Ese número de socio ya está registrado." });
      return;
    }

    if (error.code === "23505" && error.constraint === "usuarios_correo_key") {
      response.status(409).json({ error: "Ese correo ya está registrado." });
      return;
    }

    next(error);
  }
});

membersRouter.put("/:memberId", async (request, response, next) => {
  const memberId = parseMemberId(request.params.memberId);
  const body = request.body ?? {};
  const number = typeof body.number === "string" ? body.number.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const monthlyFee = typeof body.monthlyFee === "string" ? body.monthlyFee.trim() : "";
  const password = body.password;

  if (!memberId) {
    response.status(400).json({ error: "El socio seleccionado no es válido." });
    return;
  }

  if (!number || number.length > 20) {
    response.status(400).json({ error: "El número de socio no es válido." });
    return;
  }

  if (!name || name.length > 120) {
    response.status(400).json({ error: "El nombre es obligatorio y admite hasta 120 caracteres." });
    return;
  }

  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    response.status(400).json({ error: "Ingresa un correo válido de hasta 100 caracteres." });
    return;
  }

  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(monthlyFee)) {
    response.status(400).json({ error: "La cuota debe ser un monto no negativo con hasta dos decimales." });
    return;
  }

  if (password !== undefined && typeof password !== "string") {
    response.status(400).json({ error: "La contraseña debe ser texto." });
    return;
  }

  if (typeof password === "string" && password.length > 0 && (password.length < 12 || password.length > 1024)) {
    response.status(400).json({ error: "La nueva contraseña debe tener entre 12 y 1024 caracteres." });
    return;
  }

  try {
    const passwordHash = typeof password === "string" && password.length > 0
      ? await argon2.hash(password, { type: argon2.argon2id })
      : null;
    const result = await pool.query(
      `UPDATE usuarios
       SET nombre_completo = $1,
           correo = $2,
           cuota_mensual_base = $3,
           password_hash = COALESCE($4, password_hash)
       WHERE id_usuario = $5
         AND rol = 'MIEMBRO'
         AND numero_socio = $6
       RETURNING id_usuario, numero_socio, nombre_completo, correo,
                 cuota_mensual_base, activo, fecha_registro`,
      [name, email, monthlyFee, passwordHash, memberId, number]
    );

    if (result.rowCount === 0) {
      response.status(409).json({
        error: "No se encontró el socio o su número cambió. Actualiza la lista e inténtalo de nuevo."
      });
      return;
    }

    const member = result.rows[0];
    response.status(200).json({
      member: {
        id: member.id_usuario,
        number: member.numero_socio,
        name: member.nombre_completo,
        email: member.correo,
        monthlyFee: member.cuota_mensual_base,
        active: member.activo,
        registeredAt: member.fecha_registro
      }
    });
  } catch (error) {
    if (error.code === "23505" && error.constraint === "usuarios_correo_key") {
      response.status(409).json({ error: "Ese correo ya está registrado." });
      return;
    }

    next(error);
  }
});
