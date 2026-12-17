import "dotenv/config";
import app from "./app.js";
import { pool } from "./db.js";

const port = Number(process.env.PORT ?? 3000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

const server = app.listen(port, () => {
  console.info(`API listening on port ${port}`);
});

server.on("error", (error) => {
  console.error("Could not start the API server:", error);
  process.exitCode = 1;
});

const shutdown = (signal) => {
  console.info(`${signal} received; shutting down.`);
  server.close((error) => {
    if (error) {
      console.error("Error while closing the HTTP server:", error);
      process.exitCode = 1;
    }

    pool.end().catch((poolError) => {
      console.error("Error while closing the PostgreSQL pool:", poolError);
      process.exitCode = 1;
    });
  });
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
