import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";

// Keeps /admin pages behind the login and refreshes the Supabase session, which
// pages cannot do themselves. The admin layout and every admin API handler
// check the session again on the server; this is the first gate.
export async function proxy(request) {
  const { pathname, search } = request.nextUrl;
  if (pathname === "/admin/login") return NextResponse.next();

  let refreshed = [];
  let refreshedHeaders = {};
  const admin = await getAdmin({
    getAll: () => request.cookies.getAll(),
    setAll: (list, headers = {}) => {
      // The page rendered after this must see the new tokens too.
      for (const { name, value } of list) request.cookies.set(name, value);
      refreshed = list;
      refreshedHeaders = headers;
    },
  });

  let response;
  if (admin) {
    response = NextResponse.next({ request });
  } else {
    const login = new URL("/admin/login", request.url);
    login.searchParams.set("next", pathname + search);
    response = NextResponse.redirect(login);
  }
  for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
  for (const [name, value] of Object.entries(refreshedHeaders)) response.headers.set(name, value);
  return response;
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
