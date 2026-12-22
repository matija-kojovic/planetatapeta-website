// Admin authentication with Supabase Auth. Runs only on the server (proxy.js,
// route handlers, the admin layout): the browser never gets a Supabase client,
// and the session lives in HttpOnly cookies.
//
// An account alone is not enough. Access needs `role: "admin"` in the user's
// app_metadata, which users cannot change themselves (unlike user_metadata).
// The user is read from Supabase on every check, so removing the role or the
// account locks that person out at once. If Supabase is not configured or
// cannot be reached, the admin stays locked (fail closed).
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers.js";

export const SESSION_COOKIE = "pt_admin_auth";
export const SESSION_MAX_AGE = 60 * 60 * 8; // 8 hours after the last sign-in or token refresh

export const isAdminConfigured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY);

const timedFetch = (input, init = {}) => fetch(input, { ...init, signal: init.signal ?? AbortSignal.timeout(5000) });

/** Supabase client for one request. `store` reads and writes that request's cookies. */
export function createAuthClient(store) {
  return createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: timedFetch },
    cookieOptions: {
      name: SESSION_COOKIE,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
    },
    cookies: {
      getAll: () => store.getAll(),
      // The library asks for 400 days; keep admin sessions short. maxAge 0 deletes a cookie.
      setAll: (list, headers) =>
        store.setAll(
          list.map(({ name, value, options }) => ({ name, value, options: options.maxAge === 0 ? options : { ...options, maxAge: SESSION_MAX_AGE } })),
          headers,
        ),
    },
  });
}

export const isAdminUser = (user) => user?.app_metadata?.role === "admin";

/** The signed-in admin, or null. Refreshes an expired access token through `store`. */
export async function getAdmin(store) {
  if (!isAdminConfigured()) return null;
  // Signed-out visitors do not need a request to Supabase.
  if (!store.getAll().some(({ name }) => name.startsWith(SESSION_COOKIE))) return null;
  try {
    const { data, error } = await createAuthClient(store).auth.getUser();
    return !error && isAdminUser(data.user) ? data.user : null;
  } catch (error) {
    console.error("Admin session check failed:", error);
    return null;
  }
}

/** Cookie store for route handlers and server components. */
export async function nextCookieStore() {
  const jar = await cookies();
  return {
    getAll: () => jar.getAll(),
    setAll: (list) => {
      try {
        for (const { name, value, options } of list) jar.set(name, value, options);
      } catch {
        // Server components cannot set cookies; proxy.js has already refreshed the session.
      }
    },
  };
}

/**
 * Guard for admin API handlers. Returns a Response to send back when the
 * request is not allowed, or null when it may proceed. Write requests must
 * also come from this site's own origin (CSRF defence on top of SameSite).
 */
export async function requireAdmin(request, store) {
  if (request.method !== "GET" && !isSameOrigin(request)) {
    return Response.json({ error: "Zahtev nije dozvoljen." }, { status: 403 });
  }
  if (!(await getAdmin(store ?? (await nextCookieStore())))) {
    return Response.json({ error: "Potrebna je prijava." }, { status: 401 });
  }
  return null;
}

export function isSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === (request.headers.get("x-forwarded-host") || request.headers.get("host"));
  } catch {
    return false;
  }
}
