[← 返回中文 README](../README.md) · [English README](./README.en.md)

# 部署与数据初始化指南

本文档覆盖首次在自己账号下部署 WordsFunny Serverless 版、导入词库与音画资源、配置 GitHub 自动部署以及启用 Cloudflare Access 保护的完整步骤。

## 1. 环境准备

- Node.js 22 LTS（推荐；实测 Wrangler 4.51 在 Node 22 / 25 下均可正常构建）
- `pnpm 10+`（仓库 `pnpm-workspace.yaml` 使用 `allowBuilds` 等 pnpm 10/11 字段，实测 `pnpm@11.16.0`）
- Cloudflare 账号并完成 CLI 登录：`pnpm exec wrangler login`

克隆本仓库的 `serverless` 分支：

```bash
git clone --branch serverless https://github.com/guoyingwei6/remix-words-funny.git
cd remix-words-funny
pnpm install
```

## 2. 修改 `wrangler.jsonc`

> **不要直接使用仓库现有的 `wrangler.jsonc` 部署。** 其中的 D1 ID 与自定义域名属于维护者的生产环境，其他 Cloudflare 账号无权使用。

| 配置项 | 是否必改 | 说明 |
| --- | --- | --- |
| `d1_databases[0].database_id` | **必改** | 执行 `wrangler d1 create` 后填入自己账号返回的 ID |
| `routes[0].pattern` | **必改或删除** | 改成托管在同一 Cloudflare 账号的域名；无域名则删除整个 `routes` 字段 |
| `name` | 建议修改 | 改为账号内唯一的 Worker 名称，如 `wordsfunny-yourname` |
| `database_name` | 建议保持 | 默认为 `wordsfunny`；如改名需同步修改 `package.json` 中的 D1 脚本 |
| `binding` | **勿改** | 必须保持为 `DB`，应用通过该绑定访问 D1 |
| `r2_buckets`（`ATLAS_BUCKET`） | 可选 | 存放插画与发音分片 pack；未绑定时词典与 FSRS 仍可正常运行 |
| `main`、`compatibility_date`、`migrations_dir` | 勿改 | 保持仓库默认值 |

有自定义域名时的最小配置示例：

```jsonc
{
  "name": "wordsfunny-yourname",
  "main": "./workers/app.ts",
  "compatibility_date": "2025-11-25",
  "compatibility_flags": ["nodejs_compat"],
  "routes": [
    {
      "pattern": "words.example.com",
      "custom_domain": true,
    },
  ],
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "wordsfunny",
      "database_id": "替换为自己创建的 D1 ID",
      "migrations_dir": "migrations",
    },
  ],
  "r2_buckets": [
    {
      "binding": "ATLAS_BUCKET",
      "bucket_name": "wordsfunny-atlas",
    },
  ],
}
```

若暂时没有自定义域名，删除整个 `routes` 字段即可，部署后使用账号默认的 `workers.dev` 地址。

以下生产配置**不会随 Git 仓库复制**，需在自己的 Cloudflare 控制台单独配置：

- 自定义域名须归属自己账号，`custom_domain` 部署后自动创建 DNS 绑定；
- Cloudflare Access 应用、邮箱白名单、One-time PIN 与会话时长需自行创建；
- 启用 Access 后，建议关闭默认 `workers.dev` 入口防止绕过验证。

## 3. 初始化 D1 与导入词库

创建远程 D1 数据库并把返回的 `database_id` 写入 `wrangler.jsonc`：

```bash
pnpm exec wrangler d1 create wordsfunny
```

执行表结构迁移（含 `WordAtlas`、`WordMemory`、`StudyLog` 与 `StudyDaily`）：

```bash
pnpm db:migrate:remote
```

可选：在 Cloudflare 控制台的 D1 设置中开启 **Read Replication**（`mode: "auto"`）。应用已内置 `D1Database.withSession()` 与 `wf_d1_bookmark` Cookie 会话一致性，可将读请求路由至就近副本并保持写后立即可读。

### 已有部署升级至含 `0005` 迁移版本

`migrations/0005_study_stats_and_duration.sql` 会为 `StudyLog` 新增 `isNew` 列（按历史首次学习日回填）并新建 `StudyDaily` 表。已有生产环境升级须严格按以下顺序执行：

1. 建议在东八区凌晨 `04:00` 学习日换日后短暂停写，避免旧版本与新统计口径跨日混写；
2. 先执行 `pnpm db:migrate:remote` 应用 `0005` 迁移；
3. 再推送或部署新版本 Worker；
4. 上线后打开统计面板确认读数正常，并完成一次学习写入以验证「今日 N」与专注时长正常递增。

> 勿先部署新代码再执行迁移（缺列/缺表会导致读写报错）；迁移完成后也不要继续使用旧 Worker 写入（旧语句未写 `isNew`，会导致新学词被记为 `isNew = 0`）。

### 生成词库 SQL

脚本直接从 [kajweb/dict](https://github.com/kajweb/dict) 下载公开词库并缓存到 `.cache/dict/`（已加入 `.gitignore`）。

雅思模式：

```bash
python3 scripts/build-d1-dataset.py --dataset ielts --output data/ielts.sql
```

完整模式（81 本、153,009 词，建议分片避免单文件超过 400 MB）：

```bash
python3 scripts/build-d1-dataset.py \
  --dataset all \
  --output data/all-parts \
  --split-statements 50000
```

> **警告**：重新导入词库会先清空词典、收藏与已掌握记录。开始学习后请勿随意重新导入；如需覆盖请先备份 D1。

### 导入远端 D1

雅思词库：

```bash
pnpm exec wrangler d1 execute wordsfunny --remote --file=data/ielts.sql
```

完整词库按文件名顺序逐片导入（失败时排查网络后从第一片重来，勿跳过失败分片）：

```bash
for part in data/all-parts/*.sql; do
  pnpm exec wrangler d1 execute wordsfunny --remote --file="$part"
done
```

实测完整库导入精确 schema 后约 295 MiB，低于 D1 免费版 500 MB 上限；若需更低占用，可使用 `ielts` 模式。

### 数据库备份与时光回溯（可选）

所有词库与学习进度都存在你自己账号的 Cloudflare D1 里，D1 本身自带 30 天 Time Travel 时光回溯恢复能力，所以网页端没有塞进低频的 CSV/打印导出按钮。平时如果想额外留一份本地快照，一条命令就能把远端库完整导出：

```bash
pnpm exec wrangler d1 export wordsfunny --remote --output=backup.sql
```

## 4. 可选：导入 Word Atlas 插画与真人语音包（R2 + D1）

执行完 `pnpm db:migrate:remote` 后，如需启用 `512×512` 记忆插画、7,298 核心词英/美真人发音、分层双语例句/用法辨析及例句整句朗读，可运行：

```bash
python3 scripts/sync-word-atlas.py
```

脚本会拉取 [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas)（`CC BY 4.0`）素材至 `.cache/word-atlas-src`，校验英/美音覆盖后打包 32 个图文例句分片（约 430 MiB）、10 个英/美单词音频分片（约 120 MiB）与 `packs/atlas-index.json` 紧凑索引（合计约 551 MiB），并按两阶段上传至 R2 桶 `wordsfunny-atlas`（先传全部 `.bin` 分片，成功后再传索引）。加 `--skip-upload` 可仅做本地打包。

随后按序导入脚本生成的 `WordAtlas` SQL 分片：

```bash
for part in data/word-atlas/sql/atlas-part-*.sql; do
  pnpm exec wrangler d1 execute wordsfunny --remote --file="$part"
done
```

## 5. 构建与上线

提交前先运行本地非上线预检（类型检查、SSR/前端构建与 Wrangler 打包检查，不会改动线上）：

```bash
pnpm check
```

### 方式一：Cloudflare Workers Builds 自动部署（推荐）

完成首次 `wrangler.jsonc` 修改、D1 建表与词库导入后，推荐将 Worker 绑定到 GitHub 分支，以 GitHub 作为唯一发布基准：

1. 在 Cloudflare 控制台打开对应 Worker（或新建 Worker 时选择导入 Git 仓库）→ **Settings → Builds → Connect**，关联 GitHub 仓库并将生产分支设为 `serverless`。
2. 按以下参数配置：
   - **Build command**：`pnpm run build`
   - **Deploy command**：`pnpm exec wrangler deploy`
   - **Build variables**：添加 `PNPM_VERSION = 11.16.0`（Workers Builds 默认镜像自带 `pnpm@9.x`，无法解析本仓库 `pnpm-workspace.yaml` 中的 pnpm 10/11 字段）
   - **Previews**（非生产分支预览）：单人共用同一个生产 D1 时建议关闭，避免其他分支误触发构建
3. 绑定完成后，后续只需推送到 GitHub：

```bash
git push origin serverless
```

Cloudflare Workers Builds 会自动拉取提交、编译并更新线上 Worker 版本；除非数据库结构或词库本身有变更，自动部署不会触碰既有 D1 学习进度与 R2 媒体分片。

> 启用自动部署后，请统一通过 `git push` 发布，不要混用本机 `pnpm deploy` / `wrangler deploy` 绕过 GitHub 直推线上，以免两端版本不一致。

### 方式二：命令行手动部署

仅适用于首次建站或尚未绑定 Git 自动构建的环境（确认 `wrangler.jsonc` 已替换为自有资源）：

```bash
pnpm deploy
```

## 6. 可选：配置 Cloudflare Access 邮箱单人鉴权

应用内部不含账号系统；需要限制仅自己访问时，可在 Cloudflare Zero Trust 控制台配置入口保护（无需改动代码）：

1. 打开 **Access → Applications**，新建 **Self-hosted** 应用并填写自定义域名。
2. 新建 Allow 策略，在 Include 中选择 **Emails**，填入允许访问的邮箱。
3. 登录方式选择 **One-time PIN**（邮箱验证码登录，无需配置 SMTP 或 OAuth）。
4. 将 **Session Duration** 设为 **1 month**，同一浏览器通常一个月内无需重复验证。
5. 无痕窗口访问确认已跳转 Access 登录页后，在 Worker 的 **Settings → Domains & Routes** 中禁用默认 `workers.dev` 地址，防止绕过保护。

注：仅在 Access 放行多个邮箱不会实现用户间数据隔离，应用内部仍是单一共享学习进度。

## 7. 本地开发

```bash
pnpm db:migrate:local
pnpm exec wrangler d1 execute wordsfunny --local --file=data/ielts.sql
pnpm dev
```

## 8. 免费额度与安全说明

- 静态资源、SSR 与 API 均由 Cloudflare Workers 提供，D1 保存词库与单人进度，个人低频使用通常在免费额度内。
- 仓库不提交任何 Token、Cookie、密码或认证凭据；`wrangler.jsonc` 中的资源 ID 不是密钥，但自行部署时必须替换。
