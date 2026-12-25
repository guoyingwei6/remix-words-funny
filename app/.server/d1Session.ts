const D1_BOOKMARK_COOKIE = "wf_d1_bookmark";
const D1_BOOKMARK_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const D1_SESSION_CONSTRAINTS = new Set([
  "first-primary",
  "first-unconstrained",
]);

function isValidBookmark(value: string | null | undefined): value is string {
  return (
    typeof value === "string" &&
    D1_BOOKMARK_RE.test(value) &&
    !D1_SESSION_CONSTRAINTS.has(value)
  );
}

export function readD1Bookmark(request: Request): string | undefined {
  const header = request.headers.get("Cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${D1_BOOKMARK_COOKIE}=`)) continue;
    const value = trimmed.slice(D1_BOOKMARK_COOKIE.length + 1);
    return isValidBookmark(value) ? value : undefined;
  }
  return undefined;
}

export function createD1Session(
  env: Env,
  request: Request,
): { db: D1DatabaseSession; inputBookmark?: string } {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return { db: env.DB.withSession("first-primary") };
  }
  const inputBookmark = readD1Bookmark(request);
  if (inputBookmark) {
    try {
      return { db: env.DB.withSession(inputBookmark), inputBookmark };
    } catch {
      return { db: env.DB.withSession("first-unconstrained") };
    }
  }
  return { db: env.DB.withSession("first-unconstrained") };
}

export function attachD1BookmarkCookie(
  request: Request,
  response: Response,
  session: D1DatabaseSession,
  inputBookmark?: string,
): Response {
  const next = session.getBookmark();
  if (!isValidBookmark(next) || next === inputBookmark) {
    return response;
  }
  const isReadOnly = request.method === "GET" || request.method === "HEAD";
  if (isReadOnly && inputBookmark) {
    return response;
  }

  const isHttps = new URL(request.url).protocol === "https:";
  const cookie = `${D1_BOOKMARK_COOKIE}=${next}; Path=/; Max-Age=86400; SameSite=Lax; HttpOnly${isHttps ? "; Secure" : ""}`;
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", cookie);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
