---
name: verify-wordsfunny
description: 在隔离的本地 D1/R2 环境下验收 WordsFunny Serverless（预检、构建、/atlas Range 切片、tRPC 校验与乐观锁、SSR 与 390×844 移动闪卡视口）
---

# WordsFunny Serverless 隔离验收

仅在本地 `mktemp -d` 隔离目录中验收 `serverless` 分支。**硬禁令：允许 `pnpm run check` 中的 `wrangler deploy --dry-run`，但严禁运行真实 `wrangler deploy` 或 `pnpm deploy`；线上发布只能通过 `git push origin serverless` 触发 Cloudflare Workers Builds（Worker 名 `wordsfunny-single`）。** 全程禁止对 D1/R2 使用 `--remote`。

## 1. Doctor

1. 导出非 root 工具路径并核对版本（推荐 Node 22 LTS；实测 25.2 可构建）：
   ```bash
   export PATH="$HOME/.local/bin:$PATH" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
   node -v && pnpm -v
   [ "$(pnpm -v)" = "11.16.0" ]
   ```
   （若 `$HOME/.local/bin/pnpm` 尚未初始化，先按 `.agents/environment.json` 的 `install` 命令安装激活；无 `corepack` 的 Node 25+ 环境会自动改用 `npm install -g --prefix "$HOME/.local" pnpm@11.16.0`。）
2. 运行非上线预检（`package.json`：`pnpm typecheck && pnpm build:app && wrangler deploy --dry-run`）：
   ```bash
   pnpm run check
   ```
3. 线上非破坏探活（外网状态与下方本地隔离验收分开报告）：
   ```bash
   HDR=$(curl -sI --max-time 10 https://words.guoyingwei.top)
   echo "$HDR" | grep -qiE '^HTTP/[0-9.]+ 302' && echo "$HDR" | grep -qi 'cloudflareaccess\.com'
   ```
   返回 `302` 并跳转 `cloudflareaccess.com` 为 Cloudflare Access 正常保护，勿误报宕机。

## 2. Launch & Isolate & Drive（同 shell 会话执行）

在单一 shell 中建隔离目录、迁移并写入合成数据、启动 `./node_modules/.bin/wrangler dev --local`（直接跟踪 PID，避免 `pnpm` 包装进程）、执行探针并在 `trap` 中清理：

```bash
set -eu
STATE=$(mktemp -d)
DEV_PID=""
cleanup() {
  if [ -n "$DEV_PID" ]; then kill "$DEV_PID" 2>/dev/null || true; wait "$DEV_PID" 2>/dev/null || true; fi
  rm -rf "$STATE"
}
trap cleanup EXIT

CI=true ./node_modules/.bin/wrangler d1 migrations apply wordsfunny --local --persist-to "$STATE"
./node_modules/.bin/wrangler d1 execute wordsfunny --local --persist-to "$STATE" --command \
  "INSERT OR IGNORE INTO \"Book\" (slug, name, cover) VALUES ('demo-book', 'Demo Book', ''); INSERT OR IGNORE INTO \"Word\" (bookSlug, slug, word, usPronounce, ukPronounce, remember) VALUES ('demo-book', 'demo-apple', 'apple', 'ˈæpl', 'ˈæpl', 'a+pple'); INSERT OR IGNORE INTO \"Translation\" (wordSlug, pos, transCn, transEn) VALUES ('demo-apple', 'n.', '苹果', 'a round fruit');"
python3 -c 'import json,pathlib,sys; d=pathlib.Path(sys.argv[1]); (d/"pack0.bin").write_bytes(b"RIFF\x18\x00\x00\x00WEBPVP8 \x0c\x00\x00\x000123456789ab"); (d/"atlas-index.json").write_text(json.dumps({"v":1,"packs":["pack0.bin"],"items":{"demo1":[0,0,32,-1,0,0,-1,0,0,-1,0,0,-1,0,0]}}),encoding="utf-8")' "$STATE"
./node_modules/.bin/wrangler r2 object put wordsfunny-atlas/packs/pack0.bin --local --persist-to "$STATE" --file "$STATE/pack0.bin" --content-type application/octet-stream
./node_modules/.bin/wrangler r2 object put wordsfunny-atlas/packs/atlas-index.json --local --persist-to "$STATE" --file "$STATE/atlas-index.json" --content-type application/json

./node_modules/.bin/wrangler dev --local --port 18787 --ip 127.0.0.1 --persist-to "$STATE" > "$STATE/dev.log" 2>&1 &
DEV_PID=$!
ready=0
for _ in $(seq 1 40); do
  kill -0 "$DEV_PID" 2>/dev/null || { echo "wrangler exited early"; tail -n 20 "$STATE/dev.log"; exit 1; }
  if curl -s --max-time 2 -o /dev/null http://127.0.0.1:18787/atlas/img/demo1.webp; then ready=1; break; fi
  sleep 0.5
done
[ "$ready" -eq 1 ] || { echo "wrangler readiness timeout"; tail -n 20 "$STATE/dev.log"; exit 1; }

# 1) /atlas/* Range 切片（32B 伪 WebP 仅验证字节切片，不验证图片解码）
[ "$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:18787/atlas/img/demo1.webp)" = "200" ]
R206=$(curl -s --max-time 10 -D - -o /dev/null -H 'Range: bytes=0-15' http://127.0.0.1:18787/atlas/img/demo1.webp)
echo "$R206" | grep -qiE '^HTTP/[0-9.]+ 206' && echo "$R206" | grep -qi 'Content-Range: bytes 0-15/32'
R416=$(curl -s --max-time 10 -D - -o /dev/null -H 'Range: bytes=99-120' http://127.0.0.1:18787/atlas/img/demo1.webp)
echo "$R416" | grep -qiE '^HTTP/[0-9.]+ 416' && echo "$R416" | grep -qi 'Content-Range: bytes \*/32'

# 2) tRPC 非法/空 bookSlug 返回 400（勿加 -f）
[ "$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"bookSlugs":["__nonexistent__"]}' http://127.0.0.1:18787/trpc/action.setStarBooks)" = "400" ]
[ "$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' 'http://127.0.0.1:18787/trpc/loader.getWordsPage?input=%7B%22bookSlug%22%3A%22%22%7D')" = "400" ]

# 3) SSR 状态码检查
[ "$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:18787/)" = "302" ]
[ "$(curl -s --max-time 10 -o "$STATE/ssr.html" -w '%{http_code}' http://127.0.0.1:18787/demo-book/words)" = "200" ]
grep -q 'apple' "$STATE/ssr.html"

# 4) 乐观锁：确定性必选过期 undoWord -> 409 CONFLICT；8 路并发 reviewWord 为补充观察
node -e '
(async () => {
  const base = "http://127.0.0.1:18787/trpc/action.";
  const body = JSON.stringify({ word: "apple", wordSlug: "demo-apple", grade: "good" });
  const req = (p, b) => fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: b, signal: AbortSignal.timeout(10000) });
  const r1 = await req("reviewWord", body); if (r1.status !== 200) process.exit(1);
  const undo = (await r1.json()).result.data.undo;
  const r2 = await req("reviewWord", body); if (r2.status !== 200) process.exit(1);
  const u = await req("undoWord", JSON.stringify(undo));
  if (u.status !== 409) { console.error("expected 409 got", u.status); process.exit(1); }
  const burst = await Promise.all(Array.from({ length: 8 }, () => req("reviewWord", body).then(r => r.status)));
  console.log("undoWord stale=409 OK; reviewWord burst(8) observe:", JSON.stringify(burst));
})().catch(e => { console.error(e); process.exit(1); });
'
```

- **浏览器目检（按需另启）**：确认 SSR 零水合报错，按 `390×844` 视口检查闪卡（揭晓前/后、专注模式收起顶栏、全局筛选通栏、`lapses >= 2` 顽固词提示与同类词反查）无裁切与横向溢出。

## 3. Teardown

上述脚本退出时 `trap cleanup EXIT` 自动终止本次 `$DEV_PID` 并删除 `$STATE`（严禁按端口号盲杀无关进程）。最后仅核对工作区无新增未跟踪产物：`git status --short`。
