import "dotenv/config";
import pg from "pg";

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required. Copy .env.example to .env and configure it.");
}

const sslSetting = process.env.DATABASE_SSL ?? "false";

if (sslSetting !== "true" && sslSetting !== "false") {
  throw new Error("DATABASE_SSL must be either 'true' or 'false'.");
}

export const pool = new Pool({
  connectionString,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  max: 10,
  ssl: sslSetting === "true" ? { rejectUnauthorized: true } : false
});

pool.on("error", (error) => {
  console.error("Unexpected error from an idle PostgreSQL client:", error);
});
