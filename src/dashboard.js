import express from "express";
import { pool } from "./db.js";
import { requireAdmin } from "./auth.js";

export const dashboardRouter = express.Router();

dashboardRouter.use(requireAdmin);

dashboardRouter.get("/", async (_request, response, next) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionStarted = true;

    const summaryResult = await client.query(
      `SELECT
         (
           COALESCE((SELECT SUM(monto_total_recibido) FROM pagos), 0)
           - COALESCE((SELECT SUM(monto) FROM egresos), 0)
         )::text AS available_funds,
         COALESCE((
           SELECT SUM(monto_total_recibido)
           FROM pagos
           WHERE fecha_pago >= date_trunc('month', CURRENT_DATE)
             AND fecha_pago < date_trunc('month', CURRENT_DATE) + INTERVAL '1 month'
         ), 0)::text AS income_this_month,
         COALESCE((
           SELECT SUM(monto_total_recibido)
           FROM pagos
           WHERE fecha_pago >= date_trunc('month', CURRENT_DATE) - INTERVAL '1 month'
             AND fecha_pago < date_trunc('month', CURRENT_DATE)
         ), 0)::text AS income_last_month,
         COALESCE((
           SELECT SUM(monto)
           FROM egresos
           WHERE fecha_egreso >= date_trunc('month', CURRENT_DATE)
             AND fecha_egreso < date_trunc('month', CURRENT_DATE) + INTERVAL '1 month'
         ), 0)::text AS expenses_this_month,
         COALESCE((
           SELECT SUM(monto)
           FROM egresos
           WHERE fecha_egreso >= date_trunc('month', CURRENT_DATE) - INTERVAL '1 month'
             AND fecha_egreso < date_trunc('month', CURRENT_DATE)
         ), 0)::text AS expenses_last_month,
         (
           SELECT COUNT(*)::int
           FROM usuarios
           WHERE rol = 'MIEMBRO' AND activo = TRUE
         ) AS active_members,
         (
           SELECT COUNT(*)::int
           FROM usuarios
           WHERE rol = 'MIEMBRO'
             AND activo = TRUE
             AND fecha_registro >= date_trunc('year', CURRENT_DATE)
               + CASE
                   WHEN EXTRACT(MONTH FROM CURRENT_DATE) >= 7 THEN INTERVAL '6 months'
                   ELSE INTERVAL '0 months'
                 END
         ) AS new_members_this_semester`
    );

    const cashflowResult = await client.query(
      `WITH months AS (
         SELECT generate_series(
           date_trunc('year', CURRENT_DATE)::date,
           (date_trunc('year', CURRENT_DATE) + INTERVAL '11 months')::date,
           INTERVAL '1 month'
         )::date AS month_start
       ),
       income AS (
         SELECT date_trunc('month', fecha_pago)::date AS month_start,
                SUM(monto_total_recibido) AS amount
         FROM pagos
         WHERE fecha_pago >= date_trunc('year', CURRENT_DATE)
           AND fecha_pago < date_trunc('year', CURRENT_DATE) + INTERVAL '1 year'
         GROUP BY 1
       ),
       expenses AS (
         SELECT date_trunc('month', fecha_egreso)::date AS month_start,
                SUM(monto) AS amount
         FROM egresos
         WHERE fecha_egreso >= date_trunc('year', CURRENT_DATE)
           AND fecha_egreso < date_trunc('year', CURRENT_DATE) + INTERVAL '1 year'
         GROUP BY 1
       )
       SELECT EXTRACT(MONTH FROM months.month_start)::int AS month,
              COALESCE(income.amount, 0)::text AS income,
              COALESCE(expenses.amount, 0)::text AS expenses
       FROM months
       LEFT JOIN income USING (month_start)
       LEFT JOIN expenses USING (month_start)
       ORDER BY months.month_start`
    );

    const duesResult = await client.query(
      `SELECT EXTRACT(MONTH FROM CURRENT_DATE)::int AS current_month,
              EXTRACT(YEAR FROM CURRENT_DATE)::int AS current_year,
              COALESCE(SUM(c.monto_total), 0)::text AS expected,
              COALESCE(SUM(c.monto_pagado), 0)::text AS collected,
              COUNT(*) FILTER (WHERE c.estatus = 'LIQUIDADO')::int AS paid_members,
              COUNT(*) FILTER (WHERE c.estatus = 'PARCIAL')::int AS partial_members,
              COUNT(*) FILTER (WHERE c.estatus = 'PENDIENTE')::int AS pending_members
       FROM cargos c
       JOIN usuarios u ON u.id_usuario = c.id_usuario
       WHERE c.tipo_cargo = 'CUOTA_MENSUAL'
         AND c.periodo_mes = EXTRACT(MONTH FROM CURRENT_DATE)::int
         AND c.periodo_anio = EXTRACT(YEAR FROM CURRENT_DATE)::int
         AND u.rol = 'MIEMBRO'
         AND u.activo = TRUE`
    );

    const movementsResult = await client.query(
      `SELECT movement.id, movement.type, movement.concept, movement.detail,
             movement.category, movement.happened_at, movement.calendar_date,
             movement.method,
              movement.amount
       FROM (
         SELECT p.id_pago AS id,
                'INGRESO'::text AS type,
                COALESCE(payment_concepts.concepts, 'Pago recibido') AS concept,
                u.nombre_completo AS detail,
                'Ingreso'::text AS category,
                p.fecha_pago AS happened_at,
                NULL::text AS calendar_date,
                p.metodo_pago AS method,
                p.monto_total_recibido::text AS amount,
                p.id_pago AS sequence_id
         FROM pagos p
         JOIN usuarios u ON u.id_usuario = p.id_usuario
         LEFT JOIN LATERAL (
           SELECT string_agg(DISTINCT c.concepto, ', ' ORDER BY c.concepto) AS concepts
           FROM detalle_pagos d
           JOIN cargos c ON c.id_cargo = d.id_cargo
           WHERE d.id_pago = p.id_pago
         ) payment_concepts ON TRUE

         UNION ALL

         SELECT e.id_egreso AS id,
                'EGRESO'::text AS type,
                e.concepto,
                CASE
                  WHEN e.comprobante_ref IS NOT NULL AND e.comprobante_ref <> ''
                    THEN 'Referencia: ' || e.comprobante_ref
                  ELSE 'Registrado por ' || u.nombre_completo
                END AS detail,
                e.categoria,
                e.fecha_egreso AS happened_at,
                to_char(e.fecha_egreso::date, 'YYYY-MM-DD') AS calendar_date,
                NULL::text AS method,
                e.monto::text AS amount,
                e.id_egreso AS sequence_id
         FROM egresos e
         JOIN usuarios u ON u.id_usuario = e.registrado_por
       ) AS movement
       ORDER BY movement.happened_at DESC, movement.sequence_id DESC
       LIMIT 8`
    );

    await client.query("COMMIT");
    transactionStarted = false;

    const summary = summaryResult.rows[0];
    const dues = duesResult.rows[0];
    const currentDate = new Date();

    response.status(200).json({
      generatedAt: currentDate.toISOString(),
      summary: {
        availableFunds: summary.available_funds,
        incomeThisMonth: summary.income_this_month,
        incomeLastMonth: summary.income_last_month,
        expensesThisMonth: summary.expenses_this_month,
        expensesLastMonth: summary.expenses_last_month,
        activeMembers: summary.active_members,
        newMembersThisSemester: summary.new_members_this_semester
      },
      cashflow: cashflowResult.rows.map((month) => ({
        month: month.month,
        income: month.income,
        expenses: month.expenses
      })),
      dues: {
        month: dues.current_month,
        year: dues.current_year,
        expected: dues.expected,
        collected: dues.collected,
        paidMembers: dues.paid_members,
        partialMembers: dues.partial_members,
        pendingMembers: dues.pending_members
      },
      movements: movementsResult.rows.map((movement) => ({
        id: movement.id,
        type: movement.type,
        concept: movement.concept,
        detail: movement.detail,
        category: movement.category,
        date: movement.calendar_date || movement.happened_at,
        method: movement.method,
        amount: movement.amount
      }))
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Could not roll back dashboard read transaction:", rollbackError);
      }
    }

    next(error);
  } finally {
    client.release();
  }
});
