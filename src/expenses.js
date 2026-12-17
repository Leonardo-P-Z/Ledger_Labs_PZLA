import express from "express";
import { pool } from "./db.js";
import { requireAdmin } from "./auth.js";

export const expensesRouter = express.Router();

expensesRouter.use(requireAdmin);

const moneyPattern = /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/;
const maximumExpenseCents = 9999999999n;

function parseMoney(value) {
  if (typeof value !== "string" || !moneyPattern.test(value)) {
    return null;
  }

  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

expensesRouter.get("/", async (_request, response, next) => {
  try {
    const result = await pool.query(
      `SELECT e.id_egreso, e.concepto, e.categoria, e.monto::text AS monto,
              e.fecha_egreso::date::text AS fecha_egreso, e.comprobante_ref
       FROM egresos e
       ORDER BY e.fecha_egreso DESC, e.id_egreso DESC
       LIMIT 100`
    );

    response.status(200).json({
      expenses: result.rows.map((expense) => ({
        id: expense.id_egreso,
        concept: expense.concepto,
        category: expense.categoria,
        amount: expense.monto,
        date: expense.fecha_egreso,
        reference: expense.comprobante_ref
      }))
    });
  } catch (error) {
    next(error);
  }
});

expensesRouter.post("/", async (request, response, next) => {
  const concept = typeof request.body?.concept === "string"
    ? request.body.concept.trim()
    : "";
  const category = typeof request.body?.category === "string"
    ? request.body.category.trim()
    : "";
  const date = request.body?.date;
  const amount = request.body?.amount;
  const referenceValue = request.body?.reference;
  const reference = typeof referenceValue === "string" ? referenceValue.trim() : "";

  if (!concept || concept.length > 150) {
    response.status(400).json({ error: "El concepto es obligatorio y admite hasta 150 caracteres." });
    return;
  }

  if (!category || category.length > 60) {
    response.status(400).json({ error: "La categoría es obligatoria y admite hasta 60 caracteres." });
    return;
  }

  if (!isValidDate(date)) {
    response.status(400).json({ error: "Selecciona una fecha de egreso válida." });
    return;
  }

  const amountCents = parseMoney(amount);
  if (amountCents === null || amountCents <= 0n || amountCents > maximumExpenseCents) {
    response.status(400).json({ error: "Ingresa un monto mayor a cero y hasta $99,999,999.99." });
    return;
  }

  if (referenceValue !== undefined && referenceValue !== null && typeof referenceValue !== "string") {
    response.status(400).json({ error: "La referencia debe ser texto." });
    return;
  }

  if (reference.length > 100) {
    response.status(400).json({ error: "La referencia admite hasta 100 caracteres." });
    return;
  }

  try {
    const todayResult = await pool.query("SELECT CURRENT_DATE::text AS today");
    if (date > todayResult.rows[0].today) {
      response.status(400).json({ error: "La fecha del egreso no puede ser posterior a hoy." });
      return;
    }

    const result = await pool.query(
      `INSERT INTO egresos (
         registrado_por, concepto, categoria, monto, fecha_egreso, comprobante_ref
       )
       VALUES ($1, $2, $3, $4, $5::date::timestamptz, $6)
       RETURNING id_egreso, concepto, categoria, monto::text AS monto,
                 fecha_egreso::date::text AS fecha_egreso, comprobante_ref`,
      [
        request.authenticatedUser.id_usuario,
        concept,
        category,
        amount,
        date,
        reference || null
      ]
    );
    const expense = result.rows[0];

    response.status(201).json({
      expense: {
        id: expense.id_egreso,
        concept: expense.concepto,
        category: expense.categoria,
        amount: expense.monto,
        date: expense.fecha_egreso,
        reference: expense.comprobante_ref
      }
    });
  } catch (error) {
    next(error);
  }
});
