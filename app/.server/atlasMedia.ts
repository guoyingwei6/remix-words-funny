type MediaKind = "img" | "ex" | "ex2";

interface MediaRoute {
  kind: MediaKind;
  atlasId: string;
  contentType: string;
  packCol: string;
  offsetCol: string;
  lengthCol: string;
}

interface PackRow {
  pack: number;
  offset: number;
  length: number;
}

const IMG_RE = /^\/atlas\/img\/([a-zA-Z0-9._-]+)\.webp$/;
const EX1_RE = /^\/atlas\/audio\/ex\/([a-zA-Z0-9._-]+)\.mp3$/;
const EX2_RE = /^\/atlas\/audio\/ex2\/([a-zA-Z0-9._-]+)\.mp3$/;
const BYTE_RANGE_RE = /^bytes=(\d*)-(\d*)$/i;

const CACHE_CONTROL = "public, max-age=31536000, immutable";

function matchMediaRoute(pathname: string): MediaRoute | null {
  const imgMatch = IMG_RE.exec(pathname);
  if (imgMatch) {
    return {
      kind: "img",
      atlasId: imgMatch[1],
      contentType: "image/webp",
      packCol: "imgPack",
      offsetCol: "imgOffset",
      lengthCol: "imgLength",
    };
  }
  const ex1Match = EX1_RE.exec(pathname);
  if (ex1Match) {
    return {
      kind: "ex",
      atlasId: ex1Match[1],
      contentType: "audio/mpeg",
      packCol: "ex1Pack",
      offsetCol: "ex1Offset",
      lengthCol: "ex1Length",
    };
  }
  const ex2Match = EX2_RE.exec(pathname);
  if (ex2Match) {
    return {
      kind: "ex2",
      atlasId: ex2Match[1],
      contentType: "audio/mpeg",
      packCol: "ex2Pack",
      offsetCol: "ex2Offset",
      lengthCol: "ex2Length",
    };
  }
  return null;
}

function buildHeaders(contentType: string, contentLength: number): Headers {
  return new Headers({
    "Content-Type": contentType,
    "Content-Length": String(contentLength),
    "Accept-Ranges": "bytes",
    "Cache-Control": CACHE_CONTROL,
  });
}

function parseByteRange(
  rangeHeader: string,
  total: number,
): { start: number; end: number } | "unsatisfiable" | "ignore" {
  const trimmed = rangeHeader.trim();
  if (trimmed.includes(",")) {
    return "ignore";
  }

  const match = BYTE_RANGE_RE.exec(trimmed);
  if (!match) {
    return trimmed.toLowerCase().startsWith("bytes=")
      ? "unsatisfiable"
      : "ignore";
  }

  const [, startStr, endStr] = match;
  if ((!startStr && !endStr) || total <= 0) {
    return "unsatisfiable";
  }

  const totalBig = BigInt(total);
  if (!startStr) {
    const suffix = BigInt(endStr);
    if (suffix <= 0n) {
      return "unsatisfiable";
    }
    const startBig = suffix >= totalBig ? 0n : totalBig - suffix;
    return {
      start: Number(startBig),
      end: total - 1,
    };
  }

  const startBig = BigInt(startStr);
  if (startBig >= totalBig) {
    return "unsatisfiable";
  }

  if (!endStr) {
    return { start: Number(startBig), end: total - 1 };
  }

  const rawEndBig = BigInt(endStr);
  if (rawEndBig < startBig) {
    return "unsatisfiable";
  }

  const endBig = rawEndBig >= totalBig ? totalBig - 1n : rawEndBig;
  return { start: Number(startBig), end: Number(endBig) };
}

function buildRangeResponse(
  data: ArrayBuffer,
  contentType: string,
  rangeHeader: string,
): Response {
  const total = data.byteLength;
  const parsed = parseByteRange(rangeHeader, total);

  if (parsed === "ignore") {
    return new Response(data, {
      status: 200,
      headers: buildHeaders(contentType, total),
    });
  }

  if (parsed === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Range": `bytes */${total}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      },
    });
  }

  const { start, end } = parsed;
  const sliceLength = end - start + 1;
  const headers = buildHeaders(contentType, sliceLength);
  headers.set("Content-Range", `bytes ${start}-${end}/${total}`);

  return new Response(data.slice(start, end + 1), {
    status: 206,
    headers,
  });
}

export async function handleAtlasMediaRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const route = matchMediaRoute(new URL(request.url).pathname);
  if (!route) {
    return new Response("Not Found", { status: 404 });
  }

  const isHead = request.method === "HEAD";
  const rangeHeader = request.headers.get("Range");
  const useRange =
    !isHead && rangeHeader !== null && !request.headers.has("If-Range");
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(
    `https://wordsfunny.internal/cache/atlas-media-v1/${route.kind}/${route.atlasId}`,
    { method: "GET" },
  );

  const cached = await cache.match(cacheKey);
  if (cached) {
    if (useRange) {
      const data = await cached.arrayBuffer();
      return buildRangeResponse(data, route.contentType, rangeHeader);
    }

    const contentLength = cached.headers.get("Content-Length");
    const headers = new Headers({
      "Content-Type": route.contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": CACHE_CONTROL,
    });
    if (contentLength !== null) {
      headers.set("Content-Length", contentLength);
    }
    return new Response(isHead ? null : cached.body, { status: 200, headers });
  }

  const row = await env.DB.prepare(
    `SELECT "${route.packCol}" AS pack, "${route.offsetCol}" AS offset, "${route.lengthCol}" AS length FROM "WordAtlas" WHERE "atlasId" = ?`,
  )
    .bind(route.atlasId)
    .first<PackRow>();

  if (!row || row.pack < 0 || row.offset < 0 || row.length <= 0) {
    return new Response("Not Found", { status: 404 });
  }

  const packKey = `packs/pack-${String(row.pack).padStart(2, "0")}.bin`;
  const object = await env.ATLAS_BUCKET.get(packKey, {
    range: { offset: row.offset, length: row.length },
  });
  if (!object) {
    return new Response("Not Found", { status: 404 });
  }

  const data = await object.arrayBuffer();
  if (data.byteLength !== row.length) {
    return new Response("Upstream media slice mismatch", { status: 502 });
  }

  ctx.waitUntil(
    cache.put(
      cacheKey,
      new Response(data.slice(0), {
        status: 200,
        headers: buildHeaders(route.contentType, data.byteLength),
      }),
    ),
  );

  if (useRange) {
    return buildRangeResponse(data, route.contentType, rangeHeader);
  }

  return new Response(isHead ? null : data, {
    status: 200,
    headers: buildHeaders(route.contentType, data.byteLength),
  });
}
