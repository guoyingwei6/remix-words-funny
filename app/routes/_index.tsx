import { href, redirect } from "react-router";
import { getBooksCatalog, getFirstStarredBookSlug } from "~/.server/queries";
import { LAST_BOOK_COOKIE } from "~/common/constants";
import type { Route } from "./+types/_index";

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      try {
        return decodeURIComponent(trimmed.slice(name.length + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export const loader = async ({ request, context }: Route.LoaderArgs) => {
  const db = context.cloudflare.env.DB;
  const catalog = await getBooksCatalog(db, context.cloudflare.ctx);
  if (catalog.length === 0) {
    throw new Response(null, {
      status: 503,
      statusText: "词库尚未导入，请先导入 D1 数据。",
    });
  }

  const lastSlug = readCookie(request.headers.get("Cookie"), LAST_BOOK_COOKIE);
  if (lastSlug && catalog.some((b) => b.slug === lastSlug)) {
    return redirect(href("/:bookSlug/words", { bookSlug: lastSlug }));
  }

  const starred = await getFirstStarredBookSlug(db);
  if (starred && catalog.some((b) => b.slug === starred)) {
    return redirect(href("/:bookSlug/words", { bookSlug: starred }));
  }

  return redirect(href("/:bookSlug/words", { bookSlug: catalog[0].slug }));
};
