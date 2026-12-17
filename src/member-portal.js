import express from "express";
import { pool } from "./db.js";
import { requireMember } from "./auth.js";

export const memberPortalRouter = express.Router();

memberPortalRouter.get("/statement", requireMember, async (request, response, next) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionStarted = true;

    const userId = request.authenticatedUser.id_usuario;
    const summaryResult = await client.query(
      `SELECT COUNT(*)::int AS charge_count,
              COUNT(*) FILTER (WHERE estatus = 'PENDIENTE')::int AS pending_count,
              COUNT(*) FILTER (WHERE estatus = 'PARCIAL')::int AS partial_count,
              COUNT(*) FILTER (WHERE estatus = 'LIQUIDADO')::int AS paid_count,
              COALESCE(SUM(monto_pagado), 0)::text AS total_paid,
              COALESCE(SUM(saldo_pendiente), 0)::text AS outstanding_balance
       FROM cargos
       WHERE id_usuario = $1`,
      [userId]
    );
    const chargesResult = await client.query(
      `SELECT id_cargo, tipo_cargo, concepto, periodo_mes, periodo_anio,
              monto_total::text AS monto_total,
              monto_pagado::text AS monto_pagado,
              saldo_pendiente::text AS saldo_pendiente,
              estatus, fecha_emision, fecha_vencimiento
       FROM cargos
       WHERE id_usuario = $1
       ORDER BY fecha_emision DESC, id_cargo DESC`,
      [userId]
    );
    const paymentsResult = await client.query(
      `SELECT p.id_pago, p.fecha_pago,
              p.monto_total_recibido::text AS monto_total_recibido,
              p.metodo_pago, p.referencia,
              COALESCE(
                json_agg(
                  json_build_object(
                    'concepto', c.concepto,
                    'monto_abonado', d.monto_abonado::text
                  )
                  ORDER BY d.id_detalle
                ) FILTER (WHERE d.id_detalle IS NOT NULL),
                '[]'::json
              ) AS aplicaciones
       FROM pagos p
       LEFT JOIN detalle_pagos d
         ON d.id_pago = p.id_pago
        AND EXISTS (
          SELECT 1
          FROM cargos cargo_del_socio
          WHERE cargo_del_socio.id_cargo = d.id_cargo
            AND cargo_del_socio.id_usuario = p.id_usuario
        )
       LEFT JOIN cargos c ON c.id_cargo = d.id_cargo
       WHERE p.id_usuario = $1
       GROUP BY p.id_pago
       ORDER BY p.fecha_pago DESC, p.id_pago DESC`,
      [userId]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    response.status(200).json({
      member: {
        name: request.authenticatedUser.nombre_completo,
        number: request.authenticatedUser.numero_socio
      },
      summary: summaryResult.rows[0],
      charges: chargesResult.rows,
      payments: paymentsResult.rows
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Could not roll back member statement transaction:", rollbackError);
      }
    }

    next(error);
  } finally {
    client.release();
  }
});
