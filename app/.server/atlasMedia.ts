type MediaKind = "img" | "ex" | "ex2" | "uk" | "us";

interface MediaRoute {
  kind: MediaKind;
  atlasId: string;
  contentType: string;
  slot: number;
}

interface AtlasIndex {
  v: number;
  packs: string[];
  items: Record<string, number[]>;
}

const IMG_RE = /^\/atlas\/img\/([a-zA-Z0-9._-]+)\.webp$/;
const EX1_RE = /^\/atlas\/audio\/ex\/([a-zA-Z0-9._-]+)\.mp3$/;
const EX2_RE = /^\/atlas\/audio\/ex2\/([a-zA-Z0-9._-]+)\.mp3$/;
const UK_RE = /^\/atlas\/audio\/uk\/([a-zA-Z0-9._-]+)\.mp3$/;
const US_RE = /^\/atlas\/audio\/us\/([a-zA-Z0-9._-]+)\.mp3$/;
const BYTE_RANGE_RE = /^bytes=(\d*)-(\d*)$/i;

const CACHE_CONTROL = "public, max-age=31536000, immutable";
const INDEX_CACHE_KEY = "https://wordsfunny.internal/cache/atlas-index-v1";
const INDEX_CACHE_CONTROL = "public, max-age=86400";
const INDEX_R2_KEY = "packs/atlas-index.json";
const INDEX_MEMORY_TTL_MS = 60 * 60 * 1000;
const SAFE_PACK_NAME_RE = /^[a-zA-Z0-9._-]+$/;

let atlasIndexCache: AtlasIndex | null = null;
let atlasIndexExpiresAt = 0;
let atlasIndexLoading: Promise<AtlasIndex | null> | null = null;

function matchMediaRoute(pathname: string): MediaRoute | null {
  const imgMatch = IMG_RE.exec(pathname);
  if (imgMatch) {
    return {
      kind: "img",
      atlasId: imgMatch[1],
      contentType: "image/webp",
      slot: 0,
    };
  }
  const ex1Match = EX1_RE.exec(pathname);
  if (ex1Match) {
    return {
      kind: "ex",
      atlasId: ex1Match[1],
      contentType: "audio/mpeg",
      slot: 1,
    };
  }
  const ex2Match = EX2_RE.exec(pathname);
  if (ex2Match) {
    return {
      kind: "ex2",
      atlasId: ex2Match[1],
      contentType: "audio/mpeg",
      slot: 2,
    };
  }
  const ukMatch = UK_RE.exec(pathname);
  if (ukMatch) {
    return {
      kind: "uk",
      atlasId: ukMatch[1],
      contentType: "audio/mpeg",
      slot: 3,
    };
  }
  const usMatch = US_RE.exec(pathname);
  if (usMatch) {
    return {
      kind: "us",
      atlasId: usMatch[1],
      contentType: "audio/mpeg",
      slot: 4,
    };
  }
  return null;
}

function isSafePackName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    !name.includes("..") &&
    SAFE_PACK_NAME_RE.test(name)
  );
}

function isValidAtlasIndex(value: unknown): value is AtlasIndex {
  if (!value || typeof value !== "object") {
    return false;
  }
  const obj = value as Partial<AtlasIndex>;
  return (
    obj.v === 1 &&
    Array.isArray(obj.packs) &&
    obj.packs.length > 0 &&
    obj.packs.every(isSafePackName) &&
    obj.items !== null &&
    typeof obj.items === "object" &&
    !Array.isArray(obj.items)
  );
}

async function loadAtlasIndex(
  env: Env,
  ctx: ExecutionContext,
): Promise<AtlasIndex | null> {
  if (atlasIndexCache && Date.now() < atlasIndexExpiresAt) {
    return atlasIndexCache;
  }
  if (!atlasIndexLoading) {
    let loaded: AtlasIndex | null = null;
    atlasIndexLoading = (async () => {
      const cache = (caches as unknown as { default: Cache }).default;
      const cacheKey = new Request(INDEX_CACHE_KEY, { method: "GET" });

      const cached = await cache.match(cacheKey);
      if (cached) {
        const parsed: unknown = await cached.json();
        if (isValidAtlasIndex(parsed)) {
          loaded = parsed;
          atlasIndexCache = parsed;
          atlasIndexExpiresAt = Date.now() + INDEX_MEMORY_TTL_MS;
          return parsed;
        }
      }

      const object = await env.ATLAS_BUCKET.get(INDEX_R2_KEY);
      if (!object) {
        return null;
      }

      const text = await object.text();
      const parsed: unknown = JSON.parse(text);
      if (!isValidAtlasIndex(parsed)) {
        throw new Error("Invalid atlas-index.json format");
      }

      ctx.waitUntil(
        cache.put(
          cacheKey,
          new Response(text, {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": INDEX_CACHE_CONTROL,
            },
          }),
        ),
      );

      loaded = parsed;
      atlasIndexCache = parsed;
      atlasIndexExpiresAt = Date.now() + INDEX_MEMORY_TTL_MS;
      return parsed;
    })().finally(() => {
      atlasIndexLoading = null;
      if (!loaded) {
        atlasIndexCache = null;
        atlasIndexExpiresAt = 0;
      }
    });
  }
  return atlasIndexLoading;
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

  const rowIndex = await loadAtlasIndex(env, ctx);
  if (!rowIndex) {
    return new Response("Atlas index not found", { status: 503 });
  }

  const tuple = Object.prototype.hasOwnProperty.call(
    rowIndex.items,
    route.atlasId,
  )
    ? rowIndex.items[route.atlasId]
    : undefined;
  const base = route.slot * 3;
  if (!Array.isArray(tuple) || tuple.length !== 15) {
    return new Response("Not Found", { status: 404 });
  }

  const packIdx = tuple[base];
  const offset = tuple[base + 1];
  const length = tuple[base + 2];

  if (
    !Number.isSafeInteger(packIdx) ||
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    packIdx < 0 ||
    packIdx >= rowIndex.packs.length ||
    offset < 0 ||
    length <= 0
  ) {
    return new Response("Not Found", { status: 404 });
  }

  const packName = rowIndex.packs[packIdx];
  if (!isSafePackName(packName)) {
    return new Response("Not Found", { status: 404 });
  }

  const packKey = `packs/${packName}`;
  const object = await env.ATLAS_BUCKET.get(packKey, {
    range: { offset, length },
  });
  if (!object) {
    return new Response("Not Found", { status: 404 });
  }

  const data = await object.arrayBuffer();
  if (data.byteLength !== length) {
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
