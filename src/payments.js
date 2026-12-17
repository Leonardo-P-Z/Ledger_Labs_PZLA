import express from "express";
import { pool } from "./db.js";
import { requireAdmin } from "./auth.js";

export const paymentsRouter = express.Router();

paymentsRouter.use(requireAdmin);

const moneyPattern = /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/;
const maximumPaymentCents = 9999999999n;
const paymentMethods = new Set(["EFECTIVO", "TRANSFERENCIA", "TARJETA"]);

function parseId(value) {
  const id = typeof value === "number"
    ? value
    : typeof value === "string" && /^\d+$/.test(value)
      ? Number(value)
      : null;

  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

function parseMoney(value) {
  if (typeof value !== "string" || !moneyPattern.test(value)) {
    return null;
  }

  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function formatCents(cents) {
  const whole = cents / 100n;
  const fraction = String(cents % 100n).padStart(2, "0");
  return `${whole}.${fraction}`;
}

function requestError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

paymentsRouter.get("/", async (_request, response, next) => {
  try {
    const result = await pool.query(
      `SELECT p.id_pago, p.fecha_pago,
              p.monto_total_recibido::text AS monto_total_recibido,
              p.metodo_pago, p.referencia,
              u.numero_socio, u.nombre_completo
       FROM pagos p
       JOIN usuarios u ON u.id_usuario = p.id_usuario
       ORDER BY p.fecha_pago DESC, p.id_pago DESC
       LIMIT 100`
    );

    response.status(200).json({
      payments: result.rows.map((payment) => ({
        id: payment.id_pago,
        date: payment.fecha_pago,
        amount: payment.monto_total_recibido,
        method: payment.metodo_pago,
        reference: payment.referencia,
        member: {
          number: payment.numero_socio,
          name: payment.nombre_completo
        }
      }))
    });
  } catch (error) {
    next(error);
  }
});

paymentsRouter.get("/open-charges", async (request, response, next) => {
  const memberId = parseId(request.query.memberId);

  if (!memberId) {
    response.status(400).json({ error: "Selecciona un socio válido." });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT c.id_cargo, c.concepto, c.tipo_cargo, c.fecha_emision,
              c.saldo_pendiente::text AS saldo_pendiente, c.estatus
       FROM cargos c
       JOIN usuarios u ON u.id_usuario = c.id_usuario
       WHERE c.id_usuario = $1
         AND u.rol = 'MIEMBRO'
         AND c.saldo_pendiente > 0
       ORDER BY c.fecha_emision, c.id_cargo`,
      [memberId]
    );

    response.status(200).json({
      charges: result.rows.map((charge) => ({
        id: charge.id_cargo,
        concept: charge.concepto,
        type: charge.tipo_cargo,
        issuedAt: charge.fecha_emision,
        balance: charge.saldo_pendiente,
        status: charge.estatus
      }))
    });
  } catch (error) {
    next(error);
  }
});

paymentsRouter.post("/", async (request, response, next) => {
  const memberId = parseId(request.body?.memberId);
  const method = request.body?.method;
  const reference = typeof request.body?.reference === "string"
    ? request.body.reference.trim()
    : "";
  const rawAllocations = request.body?.allocations;

  if (!memberId) {
    response.status(400).json({ error: "Selecciona un socio válido." });
    return;
  }

  if (!paymentMethods.has(method)) {
    response.status(400).json({ error: "Selecciona un método de pago válido." });
    return;
  }

  if (reference.length > 80) {
    response.status(400).json({ error: "La referencia admite hasta 80 caracteres." });
    return;
  }

  if (!Array.isArray(rawAllocations) || rawAllocations.length < 1 || rawAllocations.length > 50) {
    response.status(400).json({ error: "Selecciona entre uno y 50 cargos para aplicar el pago." });
    return;
  }

  const allocations = [];
  const seenChargeIds = new Set();
  let totalCents = 0n;

  for (const allocation of rawAllocations) {
    const chargeId = parseId(allocation?.chargeId);
    const amountCents = parseMoney(allocation?.amount);

    if (!chargeId || seenChargeIds.has(chargeId)) {
      response.status(400).json({ error: "Cada cargo debe ser válido y aparecer una sola vez." });
      return;
    }

    if (amountCents === null || amountCents <= 0n) {
      response.status(400).json({ error: "Cada abono debe ser mayor a cero y tener hasta dos decimales." });
      return;
    }

    seenChargeIds.add(chargeId);
    totalCents += amountCents;
    allocations.push({ chargeId, amountCents });
  }

  if (totalCents > maximumPaymentCents) {
    response.status(400).json({ error: "El total del recibo excede el máximo permitido." });
    return;
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const memberResult = await client.query(
      `SELECT id_usuario
       FROM usuarios
       WHERE id_usuario = $1 AND rol = 'MIEMBRO'
       FOR SHARE`,
      [memberId]
    );

    if (memberResult.rowCount === 0) {
      throw requestError(404, "No se encontró el socio seleccionado.");
    }

    const chargeIds = allocations
      .map((allocation) => allocation.chargeId)
      .sort((left, right) => left - right);
    const chargesResult = await client.query(
      `SELECT id_cargo, saldo_pendiente::text AS saldo_pendiente
       FROM cargos
       WHERE id_cargo = ANY($1::int[])
         AND id_usuario = $2
         AND saldo_pendiente > 0
       ORDER BY id_cargo
       FOR UPDATE`,
      [chargeIds, memberId]
    );

    if (chargesResult.rowCount !== allocations.length) {
      throw requestError(409, "Uno o más cargos no pertenecen al socio o ya fueron liquidados.");
    }

    const balances = new Map(
      chargesResult.rows.map((charge) => [charge.id_cargo, parseMoney(charge.saldo_pendiente)])
    );

    for (const allocation of allocations) {
      const balanceCents = balances.get(allocation.chargeId);
      if (balanceCents === null || balanceCents === undefined) {
        throw new Error("A cargo has an invalid outstanding balance.");
      }

      if (allocation.amountCents > balanceCents) {
        throw requestError(409, "Un abono no puede exceder el saldo pendiente del cargo.");
      }
    }

    const paymentResult = await client.query(
      `INSERT INTO pagos (
         id_usuario, registrado_por, monto_total_recibido, metodo_pago, referencia
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id_pago, fecha_pago`,
      [
        memberId,
        request.authenticatedUser.id_usuario,
        formatCents(totalCents),
        method,
        reference || null
      ]
    );
    const payment = paymentResult.rows[0];
    const updatedCharges = [];

    for (const allocation of allocations) {
      const amount = formatCents(allocation.amountCents);
      await client.query(
        `INSERT INTO detalle_pagos (id_pago, id_cargo, monto_abonado)
         VALUES ($1, $2, $3)`,
        [payment.id_pago, allocation.chargeId, amount]
      );

      const updateResult = await client.query(
        `UPDATE cargos
         SET monto_pagado = monto_pagado + $1::numeric,
             saldo_pendiente = saldo_pendiente - $1::numeric,
             estatus = CASE
               WHEN saldo_pendiente = $1::numeric THEN 'LIQUIDADO'
               ELSE 'PARCIAL'
             END
         WHERE id_cargo = $2
           AND id_usuario = $3
           AND saldo_pendiente >= $1::numeric
         RETURNING id_cargo, saldo_pendiente::text AS saldo_pendiente, estatus`,
        [amount, allocation.chargeId, memberId]
      );

      if (updateResult.rowCount !== 1) {
        throw requestError(409, "El saldo del cargo cambió. Actualiza la página e inténtalo de nuevo.");
      }

      updatedCharges.push({
        chargeId: updateResult.rows[0].id_cargo,
        balance: updateResult.rows[0].saldo_pendiente,
        status: updateResult.rows[0].estatus
      });
    }

    await client.query("COMMIT");
    transactionStarted = false;

    response.status(201).json({
      payment: {
        id: payment.id_pago,
        date: payment.fecha_pago,
        amount: formatCents(totalCents),
        method,
        appliedTo: updatedCharges
      }
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Could not roll back payment transaction:", rollbackError);
      }
    }

    if (error.statusCode) {
      response.status(error.statusCode).json({ error: error.message });
      return;
    }

    next(error);
  } finally {
    client.release();
  }
});
