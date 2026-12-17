import express from "express";
import { pool } from "./db.js";
import { requireAdmin } from "./auth.js";

export const chargesRouter = express.Router();

chargesRouter.use(requireAdmin);

function parseInteger(value) {
  if (Number.isInteger(value)) {
    return value;
  }

  if (typeof value === "string" && /^\d+$/.test(value)) {
    return Number(value);
  }

  return null;
}

function parseOptionalDate(value) {
  if (value === undefined || value === null || value === "") {
    return { valid: true, value: null };
  }

  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { valid: false, value: null };
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return { valid: false, value: null };
  }

  return { valid: true, value };
}

function parsePositiveMoney(value) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(value)) {
    return false;
  }

  return Number(value) > 0;
}

chargesRouter.get("/", async (_request, response, next) => {
  try {
    const result = await pool.query(
      `SELECT c.id_cargo, c.tipo_cargo, c.concepto, c.periodo_mes, c.periodo_anio,
              c.monto_total::text AS monto_total,
              c.monto_pagado::text AS monto_pagado,
              c.saldo_pendiente::text AS saldo_pendiente,
              c.estatus, c.fecha_emision, c.fecha_vencimiento,
              u.id_usuario, u.numero_socio, u.nombre_completo
       FROM cargos c
       JOIN usuarios u ON u.id_usuario = c.id_usuario
       ORDER BY c.fecha_emision DESC, c.id_cargo DESC
       LIMIT 100`
    );

    response.status(200).json({
      charges: result.rows.map((charge) => ({
        id: charge.id_cargo,
        type: charge.tipo_cargo,
        concept: charge.concepto,
        month: charge.periodo_mes,
        year: charge.periodo_anio,
        amount: charge.monto_total,
        paid: charge.monto_pagado,
        balance: charge.saldo_pendiente,
        status: charge.estatus,
        issuedAt: charge.fecha_emision,
        dueAt: charge.fecha_vencimiento,
        member: {
          id: charge.id_usuario,
          number: charge.numero_socio,
          name: charge.nombre_completo
        }
      }))
    });
  } catch (error) {
    next(error);
  }
});

chargesRouter.post("/monthly", async (request, response, next) => {
  const month = parseInteger(request.body?.month);
  const year = parseInteger(request.body?.year);
  const dueDate = parseOptionalDate(request.body?.dueDate);

  if (!month || month < 1 || month > 12 || !year || year < 1 || year > 9999) {
    response.status(400).json({ error: "Selecciona un mes y un año válidos." });
    return;
  }

  if (!dueDate.valid) {
    response.status(400).json({ error: "La fecha de vencimiento no es válida." });
    return;
  }

  const months = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
  ];
  const concept = `Cuota ordinaria ${months[month - 1]} ${year}`;

  try {
    const result = await pool.query(
      `WITH eligible AS MATERIALIZED (
         SELECT id_usuario, cuota_mensual_base
         FROM usuarios
         WHERE rol = 'MIEMBRO'
           AND activo = TRUE
           AND cuota_mensual_base > 0
       ),
       inserted AS (
         INSERT INTO cargos (
           id_usuario, tipo_cargo, concepto, periodo_mes, periodo_anio,
           monto_total, monto_pagado, saldo_pendiente, estatus,
           fecha_emision, fecha_vencimiento
         )
         SELECT id_usuario, 'CUOTA_MENSUAL', $1, $2, $3,
                cuota_mensual_base, 0, cuota_mensual_base, 'PENDIENTE',
                CURRENT_DATE, $4
         FROM eligible
         ON CONFLICT (id_usuario, periodo_anio, periodo_mes)
           WHERE tipo_cargo = 'CUOTA_MENSUAL'
         DO NOTHING
         RETURNING id_cargo
       )
       SELECT (SELECT COUNT(*)::int FROM eligible) AS eligible_count,
              (SELECT COUNT(*)::int FROM inserted) AS created_count`,
      [concept, month, year, dueDate.value]
    );
    const { eligible_count: eligible, created_count: created } = result.rows[0];

    response.status(201).json({
      eligible,
      created,
      skipped: eligible - created
    });
  } catch (error) {
    next(error);
  }
});

chargesRouter.post("/extraordinary", async (request, response, next) => {
  const concept = typeof request.body?.concept === "string"
    ? request.body.concept.trim()
    : "";
  const amount = typeof request.body?.amount === "string"
    ? request.body.amount.trim()
    : "";
  const memberValue = request.body?.memberId;
  const memberId = memberValue === "all" ? "all" : parseInteger(memberValue);
  const dueDate = parseOptionalDate(request.body?.dueDate);

  if (!concept || concept.length > 150) {
    response.status(400).json({ error: "El concepto es obligatorio y admite hasta 150 caracteres." });
    return;
  }

  if (!parsePositiveMoney(amount)) {
    response.status(400).json({ error: "Ingresa un monto mayor a cero con hasta dos decimales." });
    return;
  }

  if (memberId !== "all" && (!memberId || memberId < 1 || memberId > 2147483647)) {
    response.status(400).json({ error: "Selecciona un socio válido." });
    return;
  }

  if (!dueDate.valid) {
    response.status(400).json({ error: "La fecha de vencimiento no es válida." });
    return;
  }

  try {
    const result = memberId === "all"
      ? await pool.query(
        `INSERT INTO cargos (
           id_usuario, tipo_cargo, concepto, monto_total, monto_pagado,
           saldo_pendiente, estatus, fecha_emision, fecha_vencimiento
         )
         SELECT id_usuario, 'EXTRAORDINARIO', $1, $2, 0,
                $2, 'PENDIENTE', CURRENT_DATE, $3
         FROM usuarios
         WHERE rol = 'MIEMBRO' AND activo = TRUE
         RETURNING id_cargo`,
        [concept, amount, dueDate.value]
      )
      : await pool.query(
        `INSERT INTO cargos (
           id_usuario, tipo_cargo, concepto, monto_total, monto_pagado,
           saldo_pendiente, estatus, fecha_emision, fecha_vencimiento
         )
         SELECT id_usuario, 'EXTRAORDINARIO', $2, $3, 0,
                $3, 'PENDIENTE', CURRENT_DATE, $4
         FROM usuarios
         WHERE id_usuario = $1 AND rol = 'MIEMBRO' AND activo = TRUE
         RETURNING id_cargo`,
        [memberId, concept, amount, dueDate.value]
      );

    if (memberId !== "all" && result.rowCount === 0) {
      response.status(404).json({ error: "No se encontró un socio activo con ese número." });
      return;
    }

    if (memberId === "all" && result.rowCount === 0) {
      response.status(409).json({ error: "No hay socios activos para asignar el cargo." });
      return;
    }

    response.status(201).json({ created: result.rowCount });
  } catch (error) {
    next(error);
  }
});
