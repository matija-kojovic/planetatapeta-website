import { createAuthClient, isAdminConfigured, isAdminUser, isSameOrigin, nextCookieStore } from "@/lib/auth";
import { clientIp, rateLimit, readJsonBody, tooManyRequests } from "@/lib/security";

export async function POST(request) {
  if (!isAdminConfigured()) {
    return Response.json({ error: "Administracija nije podešena na ovom serveru." }, { status: 503 });
  }
  if (!isSameOrigin(request)) return Response.json({ error: "Zahtev nije dozvoljen." }, { status: 403 });
  if (!rateLimit(`login:${clientIp(request)}`, { limit: 5, windowMs: 15 * 60_000 })) return tooManyRequests();

  const body = await readJsonBody(request, 2_000);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const wrong = () => Response.json({ error: "E-mail ili lozinka nisu tačni." }, { status: 401 });
  if (!email || !password) return wrong();

  // Hold the session cookies back until the account turns out to be an admin.
  let pending = [];
  const client = createAuthClient({ getAll: () => [], setAll: (list) => void (pending = list) });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.status === 429) return tooManyRequests();
    if (!error.status || error.status >= 500) {
      console.error("Admin login failed:", error.message);
      return Response.json({ error: "Prijava trenutno nije moguća. Pokušajte ponovo." }, { status: 503 });
    }
    return wrong();
  }
  if (!isAdminUser(data.user)) {
    await client.auth.signOut({ scope: "local" });
    return wrong(); // same answer, so it does not reveal which accounts exist
  }

  (await nextCookieStore()).setAll(pending);
  return Response.json({ ok: true });
}
