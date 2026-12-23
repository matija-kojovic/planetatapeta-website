// Shared error handling for admin API routes.
import "server-only";
import { StorageUnavailableError } from "./db.js";
import { AdminInputError } from "./designs-admin.js";
import { syncStore } from "./store.js";

export const READ_ONLY_MESSAGE = "Izmene nisu moguće: baza nije podešena na ovom serveru (SUPABASE_SECRET_KEY).";

class DatabaseDownError extends Error {}

/** Current collections before a write; refuses while the database does not answer. */
export async function syncForWrite() {
  const { source } = await syncStore({ fresh: true });
  if (source === "json-fallback") throw new DatabaseDownError("Database unavailable");
}

/** Runs an admin write and turns known errors into JSON responses. */
export async function adminWrite(action) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AdminInputError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof StorageUnavailableError) return Response.json({ error: READ_ONLY_MESSAGE }, { status: 503 });
    if (error instanceof DatabaseDownError) return Response.json({ error: "Baza trenutno nije dostupna. Izmena nije sačuvana, pokušajte ponovo." }, { status: 503 });
    console.error("Admin write failed:", error);
    return Response.json({ error: "Čuvanje nije uspelo. Pokušajte ponovo." }, { status: 500 });
  }
}
