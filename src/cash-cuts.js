import express from "express";
import { pool } from "./db.js";
import { requireAdmin } from "./auth.js";

export const cashCutsRouter = express.Router();

cashCutsRouter.use(requireAdmin);

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

cashCutsRouter.get("/", async (request, response, next) => {
  const startDate = request.query.startDate;
  const endDate = request.query.endDate;

  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    response.status(400).json({ error: "Selecciona un rango de fechas válido." });
    return;
  }

  if (startDate > endDate) {
    response.status(400).json({ error: "La fecha inicial no puede ser posterior a la fecha final." });
    return;
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionStarted = true;

    const todayResult = await client.query("SELECT CURRENT_DATE::text AS today");
    if (endDate > todayResult.rows[0].today) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      response.status(400).json({ error: "La fecha final no puede ser posterior a hoy." });
      return;
    }

    const summaryResult = await client.query(
      `WITH totals AS (
         SELECT
           COALESCE((
             SELECT SUM(monto_total_recibido)
             FROM pagos
             WHERE fecha_pago < $1::date
           ), 0) AS income_before,
           COALESCE((
             SELECT SUM(monto)
             FROM egresos
             WHERE fecha_egreso < $1::date
           ), 0) AS expenses_before,
           COALESCE((
             SELECT SUM(monto_total_recibido)
             FROM pagos
             WHERE fecha_pago >= $1::date
               AND fecha_pago < $2::date + INTERVAL '1 day'
           ), 0) AS period_income,
           COALESCE((
             SELECT SUM(monto)
             FROM egresos
             WHERE fecha_egreso >= $1::date
               AND fecha_egreso < $2::date + INTERVAL '1 day'
           ), 0) AS period_expenses
       )
       SELECT (income_before - expenses_before)::text AS opening_balance,
              period_income::text AS income,
              period_expenses::text AS expenses,
              (period_income - period_expenses)::text AS net_change,
              (income_before - expenses_before + period_income - period_expenses)::text AS closing_balance
       FROM totals`,
      [startDate, endDate]
    );

    const incomeResult = await client.query(
      `SELECT p.id_pago, p.fecha_pago,
              u.numero_socio, u.nombre_completo,
              p.metodo_pago, c.concepto,
              COALESCE(d.monto_abonado, p.monto_total_recibido)::text AS monto
       FROM pagos p
       JOIN usuarios u ON u.id_usuario = p.id_usuario
       LEFT JOIN detalle_pagos d ON d.id_pago = p.id_pago
       LEFT JOIN cargos c
         ON c.id_cargo = d.id_cargo
        AND c.id_usuario = p.id_usuario
       WHERE p.fecha_pago >= $1::date
         AND p.fecha_pago < $2::date + INTERVAL '1 day'
       ORDER BY p.fecha_pago, p.id_pago, d.id_detalle`,
      [startDate, endDate]
    );

    const expensesResult = await client.query(
      `SELECT e.id_egreso, e.concepto, e.categoria,
              e.monto::text AS monto,
              e.fecha_egreso::date::text AS fecha_egreso,
              e.comprobante_ref,
              u.nombre_completo AS registrado_por
       FROM egresos e
       JOIN usuarios u ON u.id_usuario = e.registrado_por
       WHERE e.fecha_egreso >= $1::date
         AND e.fecha_egreso < $2::date + INTERVAL '1 day'
       ORDER BY e.fecha_egreso, e.id_egreso`,
      [startDate, endDate]
    );

    const methodsResult = await client.query(
      `SELECT metodo_pago,
              SUM(monto_total_recibido)::text AS monto,
              COUNT(*)::int AS recibos
       FROM pagos
       WHERE fecha_pago >= $1::date
         AND fecha_pago < $2::date + INTERVAL '1 day'
       GROUP BY metodo_pago
       ORDER BY metodo_pago`,
      [startDate, endDate]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    const summary = summaryResult.rows[0];
    response.status(200).json({
      period: { startDate, endDate },
      summary: {
        openingBalance: summary.opening_balance,
        income: summary.income,
        expenses: summary.expenses,
        netChange: summary.net_change,
        closingBalance: summary.closing_balance
      },
      incomeByMethod: methodsResult.rows.map((method) => ({
        method: method.metodo_pago,
        amount: method.monto,
        receipts: method.recibos
      })),
      incomes: incomeResult.rows.map((income) => ({
        receiptId: income.id_pago,
        date: income.fecha_pago,
        memberNumber: income.numero_socio,
        memberName: income.nombre_completo,
        concept: income.concepto || "Pago recibido",
        method: income.metodo_pago,
        amount: income.monto
      })),
      expenses: expensesResult.rows.map((expense) => ({
        id: expense.id_egreso,
        concept: expense.concepto,
        category: expense.categoria,
        amount: expense.monto,
        date: expense.fecha_egreso,
        reference: expense.comprobante_ref,
        registeredBy: expense.registrado_por
      }))
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Could not roll back cash-cut report transaction:", rollbackError);
      }
    }

    next(error);
  } finally {
    client.release();
  }
});
