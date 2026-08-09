# WordsFunny Cloudflare 单用户版

这是基于 [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) 改造的单用户自部署版本。应用运行在 Cloudflare Workers，词典和学习进度保存在 Cloudflare D1，不再需要 PostgreSQL、Docker、独立服务器、邮件服务或应用内账号系统。

## 保留的功能

- 浏览和收藏词书
- 全部、未掌握、已掌握单词列表
- 搜索单词
- 音标、发音、记忆法、释义、词组、例句、同义词和同根词
- 标记掌握或取消掌握
- 学习日历和累计学习进度
- 暗色模式和移动端布局

本版本删除了注册、登录、验证码、密码、头像、评论和投票。默认情况下，知道网址的人都能访问并修改同一份学习进度；需要限制访问时，可以在 Cloudflare 控制台免费启用 Access 邮箱保护。

## 技术架构

- React Router 7 SSR
- Cloudflare Workers + Static Assets
- Cloudflare D1（SQLite）
- tRPC、Drizzle ORM、React Query
- 词库来源：[kajweb/dict](https://github.com/kajweb/dict)

## 准备工作

需要：

- Node.js 22 LTS（推荐；不要使用尚未被当前 Wrangler 支持的 Node 25）
- pnpm
- 一个 Cloudflare 账号
- Wrangler 登录状态：`pnpm exec wrangler login`

先克隆你自己的 fork，或者直接克隆本仓库：

```bash
git clone https://github.com/你的用户名/remix-words-funny.git
cd remix-words-funny
pnpm install
```

## 创建 D1 数据库

```bash
pnpm exec wrangler d1 create wordsfunny
```

命令会返回一个 `database_id`。把 `wrangler.jsonc` 中的全零占位 ID 替换为真实 ID：

```jsonc
"database_id": "这里填写 Cloudflare 返回的 database_id"
```

然后创建远程数据表：

```bash
pnpm db:migrate:remote
```

## 生成词库

导入程序会直接从 `kajweb/dict` 下载词书文件并生成 D1 SQL，不需要原项目的 PikPak CSV。

雅思词库：

```bash
python3 scripts/build-d1-dataset.py --dataset ielts --output data/ielts.sql
```

全部词库建议直接生成分片，避免一次导入 400 MB 以上的 SQL：

```bash
python3 scripts/build-d1-dataset.py \
  --dataset all \
  --output data/all-parts \
  --split-statements 50000
```

下载文件会缓存到 `.cache/dict/`，重复执行时不会重新下载。生成的 SQL 和缓存均已被 Git 忽略。

> 警告：重新导入词库会先清空词典、收藏和已掌握记录。已经开始学习后，请不要随意重新执行导入；如有重要进度，应先备份 D1。

## 导入 D1

导入雅思词库：

```bash
pnpm exec wrangler d1 execute wordsfunny --remote --file=data/ielts.sql
```

完整词库按文件名顺序分批导入：

```bash
for part in data/all-parts/*.sql; do
  pnpm exec wrangler d1 execute wordsfunny --remote --file="$part"
done
```

第一片会先清空旧词库和学习状态。如果中途失败，排除网络问题后从第一片重新开始最稳妥；不要跳过失败分片。实测完整库共 81 本、153,009 个单词，导入精确 D1/SQLite schema 后约 295 MiB，低于 500 MB 容量线。

## 本地开发

创建本地数据库并导入词库：

```bash
pnpm db:migrate:local
pnpm exec wrangler d1 execute wordsfunny --local --file=data/ielts.sql
pnpm dev
```

打开终端显示的本地地址即可使用。应用没有本地账号，收藏与学习进度写入本地 D1。

## 构建和部署

先运行完整检查：

```bash
pnpm typecheck
pnpm build:app
pnpm exec wrangler deploy --dry-run
```

正式部署：

```bash
pnpm deploy
```

部署完成后，Wrangler 会输出一个 `*.workers.dev` 地址。以后更新代码，只需要重新执行 `pnpm deploy`；除非数据库结构或词库改变，不必重复迁移和导入。

## 可选：只允许自己的邮箱访问

Cloudflare Access 不需要修改本项目代码，也不需要在应用中重新实现登录。

1. 在 Cloudflare Zero Trust 控制台打开 **Access → Applications**。
2. 新建 **Self-hosted** 应用，填写部署后的自定义域名。建议先给 Worker 绑定自己的域名；Access 通常用于受 Cloudflare 代理的域名，而不是直接保护 `workers.dev` 地址。
3. 新建 Allow policy，在 Include 中选择 **Emails**，只填写自己的邮箱。
4. 选择 **One-time PIN** 作为登录方式；Cloudflare 会向该邮箱发送验证码，不需要 GitHub OAuth。
5. 把应用的 **Session Duration** 设为 **1 month**。同一浏览器验证一次后，通常一个月内无需再次登录；清除 Cookie、换浏览器或会话到期后才需要重新验证。
6. 保存后用无痕窗口访问，确认未登录时会先进入 Access 验证页面。
7. 确认自定义域名和 Access 都正常后，在 Worker 的 **Settings → Domains & Routes** 中禁用默认 `workers.dev` 地址。否则别人仍可能绕过自定义域名，直接访问未被 Access 保护的 `workers.dev` 地址。

禁用默认地址前务必先验证自定义域名可用，避免暂时失去网站入口。完成以上 7 步后，网站才是“只允许指定邮箱访问”；Access 保护的是入口，应用内部仍保持无账号的单用户设计。

如果网站地址不会分享，也可以不配置 Access。此时部署最简单，但任何知道网址的人都可以查看并修改学习状态。

## 免费额度说明

这个版本不需要 VPS。静态资源、SSR 和 API 都由 Worker 提供，D1 保存词库和单人状态。能否长期完全免费取决于词库体积、每日访问量以及 Cloudflare 当期免费套餐限制；个人低频使用通常不会产生明显的请求压力。

仓库同时支持 `all` 和 `ielts` 两种构建模式：优先使用完整词库；如果完整数据库超过 D1 免费容量，则使用雅思模式。

## 数据与许可证提醒

截至本次改造时，原项目及 `kajweb/dict` 词库仓库没有发现清晰的开源许可证。个人自用部署与公开再发布不是同一风险等级。建议将 fork 设为私有，仅作个人学习；在公开发布源码、镜像、预构建数据库或提供公开服务前，应先取得原作者和词库权利方许可。

本项目不会提交 Cloudflare Token、账号、Cookie、真实数据库 ID 或其他凭据。
