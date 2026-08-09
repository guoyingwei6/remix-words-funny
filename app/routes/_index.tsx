import { asc } from "drizzle-orm";
import { href, redirect } from "react-router";
import { getDb } from "~/.server/db";
import { Book } from "~/.server/db/schema";
import type { Route } from "./+types/_index";

export const loader = async ({ context }: Route.LoaderArgs) => {
  const [firstBook] = await getDb(context.cloudflare.env.DB)
    .select({ slug: Book.slug })
    .from(Book)
    .orderBy(asc(Book.id))
    .limit(1);

  if (!firstBook) {
    throw new Response(null, {
      status: 503,
      statusText: "词库尚未导入，请先按照 README 导入词库。",
    });
  }

  return redirect(href("/:bookSlug/words", { bookSlug: firstBook.slug }));
};
