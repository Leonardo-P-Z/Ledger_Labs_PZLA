import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { authRouter, getAuthenticatedUser } from "./auth.js";
import { cashCutsRouter } from "./cash-cuts.js";
import { chargesRouter } from "./charges.js";
import { dashboardRouter } from "./dashboard.js";
import { pool } from "./db.js";
import { expensesRouter } from "./expenses.js";
import { membersRouter } from "./members.js";
import { memberPortalRouter } from "./member-portal.js";
import { paymentsRouter } from "./payments.js";
import { sessionMiddleware } from "./session.js";

const app = express();
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const publicRoot = path.join(projectRoot, "public");
const assetsRoot = path.join(publicRoot, "assets");

app.disable("x-powered-by");
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}
app.use(express.json({ limit: "16kb" }));
app.use("/assets", express.static(assetsRoot, { dotfiles: "deny", index: false }));

app.get("/api/health", async (_request, response) => {
  try {
    const result = await pool.query(`
      SELECT
        to_regclass('public.usuarios') IS NOT NULL
        AND to_regclass('public.cargos') IS NOT NULL
        AND to_regclass('public.pagos') IS NOT NULL
        AND to_regclass('public.detalle_pagos') IS NOT NULL
        AND to_regclass('public.egresos') IS NOT NULL AS schema_ready
    `);

    if (!result.rows[0].schema_ready) {
      console.error("PostgreSQL is reachable, but the finance schema is missing.");
      response.status(503).json({
        status: "error",
        database: "connected",
        schema: "missing"
      });
      return;
    }

    response.status(200).json({
      status: "ok",
      database: "connected",
      schema: "ready"
    });
  } catch (error) {
    console.error("Health check could not reach PostgreSQL:", error);
    response.status(503).json({
      status: "error",
      database: "unavailable"
    });
  }
});

app.use(sessionMiddleware);
app.use("/api/auth", authRouter);
app.use("/api/members", membersRouter);
app.use("/api/member", memberPortalRouter);
app.use("/api/charges", chargesRouter);
app.use("/api/cash-cuts", cashCutsRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/expenses", expensesRouter);
app.use("/api/payments", paymentsRouter);

app.get("/login", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (user) {
      response.redirect(user.rol === "ADMIN" ? "/" : "/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "login.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol !== "ADMIN") {
      response.redirect("/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "index.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/member", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol === "ADMIN") {
      response.redirect("/");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "member.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/socios", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol !== "ADMIN") {
      response.redirect("/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "members.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/cargos", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol !== "ADMIN") {
      response.redirect("/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "charges.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/cortes", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol !== "ADMIN") {
      response.redirect("/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "cash-cuts.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/pagos", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol !== "ADMIN") {
      response.redirect("/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "payments.html"));
  } catch (error) {
    next(error);
  }
});

app.get("/egresos", async (request, response, next) => {
  try {
    const user = await getAuthenticatedUser(request);

    if (!user) {
      response.redirect("/login");
      return;
    }

    if (user.rol !== "ADMIN") {
      response.redirect("/member");
      return;
    }

    response.set("Cache-Control", "no-store");
    response.sendFile(path.join(publicRoot, "expenses.html"));
  } catch (error) {
    next(error);
  }
});

app.use((_request, response) => {
  response.status(404).json({ error: "Route not found" });
});

app.use((error, _request, response, next) => {
  console.error("Unhandled API error:", error);

  if (response.headersSent) {
    next(error);
    return;
  }

  response.status(500).json({ error: "Ocurrió un error interno." });
});

export default app;
