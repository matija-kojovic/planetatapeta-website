import { cookies } from "next/headers";
import { SESSION_COOKIE, createAuthClient, isAdminConfigured, isSameOrigin, nextCookieStore } from "@/lib/auth";

export async function POST(request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Zahtev nije dozvoljen." }, { status: 403 });
  if (isAdminConfigured()) {
    // Ends this session in Supabase; other devices stay signed in.
    const { error } = await createAuthClient(await nextCookieStore()).auth.signOut({ scope: "local" });
    if (error) console.error("Admin logout failed:", error.message);
  }
  // Clear the cookies even when Supabase could not be reached.
  const jar = await cookies();
  for (const { name } of jar.getAll()) if (name.startsWith(SESSION_COOKIE)) jar.delete(name);
  return Response.json({ ok: true });
}
