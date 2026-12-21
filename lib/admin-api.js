// Shared error handling for admin API routes.
import "server-only";
import { StorageUnavailableError } from "./db.js";
import { AdminInputError } from "./designs-admin.js";

export const READ_ONLY_MESSAGE = "Izmene nisu moguće: baza nije podešena na ovom serveru (SUPABASE_SECRET_KEY).";

/** Runs an admin write and turns known errors into JSON responses. */
export async function adminWrite(action) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AdminInputError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof StorageUnavailableError) return Response.json({ error: READ_ONLY_MESSAGE }, { status: 503 });
    console.error("Admin write failed:", error);
    return Response.json({ error: "Čuvanje nije uspelo. Pokušajte ponovo." }, { status: 500 });
  }
}
