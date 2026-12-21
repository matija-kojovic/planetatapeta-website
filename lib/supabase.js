// Supabase clients. Server-only: the secret key must never reach the browser.
//
//   SUPABASE_URL              https://<project>.supabase.co
//   SUPABASE_PUBLISHABLE_KEY  sb_publishable_… — reads the public catalogue (RLS allows select)
//   SUPABASE_SECRET_KEY       sb_secret_…      — every write, and orders (bypasses RLS)
//
// Without SUPABASE_URL the site falls back to the JSON files in data/ (local
// development, tests, builds without network access).
import "server-only";
import { createClient } from "@supabase/supabase-js";

// A request that hangs must not hold a page: give up after 5 s (the caller falls back to JSON).
const timedFetch = (input, init = {}) => fetch(input, { ...init, signal: init.signal ?? AbortSignal.timeout(5000) });
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: timedFetch } };

export const STORAGE_BUCKET = "images";

/** True when the catalogue, prices and texts come from Supabase. */
export const isSupabaseConfigured = () => Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_SECRET_KEY));

/** True when this server can write to Supabase (admin edits, orders, uploads). */
export const canWriteSupabase = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);

let readClient;
let writeClient;

/** Client for public reads: the secret key when present, else the publishable key. */
export function supabaseRead() {
  readClient ??= createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_PUBLISHABLE_KEY, options);
  return readClient;
}

/** Client with the secret key, for writes and orders. Throws if the key is missing. */
export function supabaseAdmin() {
  if (!canWriteSupabase()) throw new Error("SUPABASE_SECRET_KEY is not set");
  writeClient ??= createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, options);
  return writeClient;
}

/** Throws the Supabase error, if any, with the operation named; returns data otherwise. */
export function unwrap({ data, error }, operation) {
  if (error) {
    const wrapped = new Error(`Supabase ${operation} failed: ${error.message}`);
    wrapped.code = error.code;
    throw wrapped;
  }
  return data;
}
