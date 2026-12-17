import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool } from "./db.js";

const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error("SESSION_SECRET must contain at least 32 characters.");
}

const PgSessionStore = connectPgSimple(session);

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/"
};

export const sessionMiddleware = session({
  name: "asociacion.sid",
  store: new PgSessionStore({
    pool,
    createTableIfMissing: true
  }),
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    ...sessionCookieOptions,
    maxAge: 8 * 60 * 60 * 1000
  }
});
