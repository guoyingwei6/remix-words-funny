# WordsFunny Cloudflare Serverless 单用户版

这是在上游项目 [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) 基础上改造的 [Cloudflare Serverless 分支](https://github.com/guoyingwei6/remix-words-funny/tree/serverless)。目标是在尽量保留核心背单词体验的同时，把部署成本和个人维护成本降到最低：应用运行在 Cloudflare Workers，词典和学习进度保存在 Cloudflare D1，不再需要 PostgreSQL、Docker、VPS、PM2、SMTP 邮件服务或应用内账号系统。

## 相较上游版本的特点

| 方面         | 上游版本                                         | 本 Serverless 版本                                                             |
| ------------ | ------------------------------------------------ | ------------------------------------------------------------------------------ |
| 部署方式     | Node.js 服务，通过 Docker 或 PM2 部署            | Cloudflare Workers + Static Assets，支持绑定 GitHub 分支自动构建部署（Workers Builds）或 Wrangler 部署 |
| 数据库       | PostgreSQL                                       | Cloudflare D1（SQLite），无需单独维护数据库服务                                |
| 使用定位     | 带账号和社区互动的多用户网站                     | 一套部署共享一份进度，优先服务个人使用                                         |
| 访问保护     | 站内邮箱验证码、JWT 和用户系统，需要邮件服务     | 应用内部无账号；可选 Cloudflare Access 邮箱一次性 PIN，无需保存密码或配置 SMTP |
| 词库初始化   | 手工下载 PikPak CSV，并按表导入 PostgreSQL       | 脚本直接下载公开词库、规范化并生成 D1 SQL，支持自动缓存和分片                  |
| 词库范围     | 上游校验目标为 152,543 个单词                    | 支持 `all` 完整模式和 `ielts` 雅思模式；完整模式实测 81 本、153,009 个单词     |
| 核心学习功能 | 词书、搜索、详情、发音、收藏、掌握状态、学习日历 | 14 分类词书管理、双栏词典/专注闪卡、插画灯箱、例句整句朗读、跨词书 FSRS 间隔复习、遮罩自测、中英双语检索、英/美自动播音、快捷键、东八区热力图与单实例共享进度 |
| 数据查询与首屏加载 | 常规分页与客户端加载，详情按关联表多次请求 | SSR 首屏直出（含首屏词表与首词详情）、主键游标分页、词条详情单次 `DB.batch()`、`reviewWordState` `LEFT JOIN` 合并查询、D1 Global Read Replication + Sessions API（`wf_d1_bookmark` Cookie）、实例 LRU 与边缘缓存、下 3 词批量预加载池、1.5 秒防抖合并进度同步、列表 `React.memo`、自托管 WOFF2 字体 |
| 社区功能     | 用户头像、评论、回复、投票                       | 为简化个人部署而删除                                                           |
| 显示模式     | 浅色 / 深色                                      | 跟随系统 / 暖纸白浅色 / 深墨蓝夜读三态主题，首次访问默认跟随设备               |
| HTTPS 兼容   | 发音资源使用 HTTP，HTTPS 页面可能被浏览器拦截    | 7,298 核心词走 R2 真人英/美发音，未覆盖词及播放异常自动回退有道 HTTPS，并补充播放、暂停及错误状态处理 |
| 免费自部署   | 需要自行承担服务器和 PostgreSQL 资源             | 面向 Cloudflare 免费额度设计；个人低频使用通常无需 VPS                         |

这不是上游多用户系统的等价替代品：所有访问者默认共享同一份收藏和学习进度。如果要让不同用户拥有彼此隔离的进度，需要进一步为状态表增加用户维度；仅在 Cloudflare Access 中放行多个邮箱并不会自动实现数据隔离。

## 核心功能

- **14 分类在学词书管理**：「我的词书」抽屉平时集中展示在学词书与当前浏览词书，支持打开「管理词书」按 14 个考试/学段分类（雅思、托福、考研、六级、四级、GRE、GMAT、SAT、专八、专四、商务、高中、初中、小学）批量勾选保存，也可直接跨全部 81 本词书实时检索
- **双栏词典与移动底部抽屉**：桌面端（`>=960px`）左侧单词列表与右侧详情常驻同屏，移动端（`<960px`）单栏列表点击词条弹出底部详情抽屉；全站适配 `100dvh` 动态视口、`viewport-fit=cover` 与底部安全区留白，闪卡未揭晓底栏在手机端精简为单行全宽「揭晓释义」按钮（隐藏桌面 `<kbd>` 键帽）；详情与移动抽屉顶部吸顶固定 4 等宽评分栏（防鼠标错位），`A/S/D/F`（兼容 `1/2/3/4/M`）评完自动推进下一词并滚动跟随；列表行内联音标、复习排期状态与一行中文释义预览，右侧提供加入/记录复习与直接掌握双按钮
- **跨词书 FSRS 间隔复习**：词条记忆状态按规范化英文词头跨全部 81 本词书共享同步；支持在列表、详情与闪卡中按「忘了（10 分钟） / 模糊（2 天） / 记得（4 天）」排期复习并自动计算下次间隔（按天到期统一对齐东八区凌晨 `04:00` 学习日换日线，稳定性达标后自动毕业归入已掌握），已掌握词点「记得」保持已掌握，点「忘了 / 模糊」退回待复习队列，首次新词点「忘了」不计入遗忘次数；左侧列表提供「全部 / 未学 / 待复习 / 已掌握」四页签，待复习视图支持切换当前词书或全库去重队列并锚定翻页截止时间
- **记忆插画与灯箱**：覆盖词条展示 CEFR 等级、话题、用法辨析与 `512×512` 记忆插画缩略图，点击可在灯箱中放大查看；闪卡正面默认隐藏插画，揭晓释义后自动展示插画
- **遮罩自测与专注闪卡**：顶栏支持一键切换「遮罩自测」（默认隐藏中文释义，悬停、点击遮罩或按 `Space` 揭晓）以及「列表 / 闪卡」专注背词模式；闪卡正面支持直接按 `A/S/D/F` 盲评秒切下一张，按 `K / ↑` 回翻本轮已评词自动展开背面；列表页尾评分后自动续页衔接
- **中英双语检索与联动查词**：支持在当前词书或全库范围内按英文前缀索引、词根/后缀包含匹配（全库完整游标分页）或中文释义检索；详情与例句中的英文单词支持点击直接发起全库检索
- **完整词典详情与真人例句朗读**：展示音标、英/美真人发音（7,298 核心词直出 R2 真人音，其余词及异常自动回退有道 HTTPS，支持切词自动播音）、用法辨析、助记、中英文释义、常用短语、分层双语例句（日常语境 / 雅思学术）与普通词典例句（所有例句统一在句首提供小喇叭按钮，有 R2 录音播真人 MP3，无录音或加载失败自动回退浏览器英文语音），同义词与同根词；切词自动批预取下 3 词详情与插画、预热下 2 词当前口音音频；连续评分实时更新本地计数，停手 1.5 秒后合并同步全库统计，后台页签标脏待切回再刷新，失败局部回滚
- **永久学习打卡与三态主题**：使用独立 `StudyLog` 表按东八区日期永久记录学习打卡（「今日已学」同日同词去重记 1 词，取消掌握不删历史日期，连续学习天数无 186 天截断）；提供跟随系统、暖纸白浅色与深墨蓝夜读三态主题，并通过首屏内联脚本与服务端时钟同步避免闪烁与水合差异

### 键盘快捷键

| 按键 | 作用 |
| --- | --- |
| `J` / `↓` | 下一个单词 |
| `K` / `↑` | 上一个单词 |
| `Space` | 播放发音 / 揭晓当前释义 |
| `A` / `S` / `D` | 记忆评分：忘了 / 模糊 / 记得（兼容 `1` / `2` / `3`，评完自动切下一词） |
| `F` | 标记或取消已掌握（兼容 `4` / `M`，操作后自动切下一词） |
| `H` | 切换列表释义遮罩 |
| `/` | 打开并聚焦搜索框 |
| `Esc` | 关闭当前灯箱、弹窗、抽屉或搜索栏 |

本版本删除了注册、登录、站内验证码、密码、头像、评论和投票。默认情况下，知道网址的人都能访问并修改同一份学习进度；需要限制访问时，可以在 Cloudflare 控制台启用 Access 邮箱保护。Access 只负责保护入口，应用内部仍然是一份单用户共享状态。

## 技术架构

- React Router 7 SSR（首屏直出词书目录、首屏词表与首词详情，Cookie 记忆上次在学词书）
- Cloudflare Workers + Static Assets + 可选私有 R2（`ATLAS_BUCKET` 存放 32 个图文例句分片 + 10 个英/美单词音频分片共约 551 MiB，以及 `packs/atlas-index.json` 紧凑索引；Worker `/atlas/*` 边缘路由脱离 D1 查询，通过模块级内存索引缓存、`caches.default` 与 R2 字节 Range 切片直出插画、英/美单词发音与例句音频；启用 `observability` 日志与链路追踪）
- Cloudflare D1（SQLite；支持开启 Global Read Replication 与 `D1Database.withSession()` + `wf_d1_bookmark` Cookie 读写一致；运行时使用原生参数化 SQL、`DB.batch()`、`reviewWordState` `LEFT JOIN` 合并查询、主键游标分页、Worker 实例 LRU 与 Cloudflare Cache API 边缘缓存；Drizzle ORM 仅用于 schema 与迁移定义）
- Tailwind CSS 4 + 自托管 WOFF2 字体（`Merriweather` 英文词头 + `Schibsted Grotesk` 界面与音标；无 HeroUI / Framer Motion 运行时依赖）
- tRPC v11 + TanStack React Query v5 + Jotai
- 词库来源：[kajweb/dict](https://github.com/kajweb/dict)（完整模式 81 本、153,009 词）
- 记忆插画、核心词英/美真人发音与精选分层例句朗读来源：[Word Atlas contributors](https://github.com/designfuchen/word-atlas)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）

## 准备工作

需要：

- Node.js 22 LTS（推荐；实测 Wrangler 4.51 在 Node 22 / 25 下均可正常构建部署）
- pnpm 10+（仓库 `pnpm-workspace.yaml` 使用 pnpm 10/11 字段，实测 `pnpm@11.16.0`）
- 一个 Cloudflare 账号
- Wrangler 登录状态：`pnpm exec wrangler login`

直接克隆本仓库的 `serverless` 分支；如果已经 fork，也要切换到同名分支：

```bash
git clone --branch serverless https://github.com/guoyingwei6/remix-words-funny.git
cd remix-words-funny
pnpm install
```

## 部署前必须修改的配置

> **不要直接使用仓库当前的 `wrangler.jsonc` 部署。** 其中的 D1 ID 和 `words.guoyingwei.top` 属于维护者的生产环境，其他 Cloudflare 账号无权使用。新部署至少必须替换数据库 ID，并修改或删除自定义域名路由。

| `wrangler.jsonc` 配置                          | 是否需要修改       | 应该怎么处理                                                                                   |
| ---------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------- |
| `d1_databases[0].database_id`                  | **必须修改**       | 执行 `wrangler d1 create` 后，填入自己账号返回的 ID                                            |
| `routes[0].pattern`                            | **必须修改或删除** | 有托管在同一 Cloudflare 账号中的域名，就改成自己的完整主机名；没有域名就删除整个 `routes` 字段 |
| `name`                                         | 建议修改           | Worker 名称只需在自己的账号内可用，例如 `wordsfunny-yourname`                                  |
| `database_name`                                | 建议保持不变       | 默认命令都使用 `wordsfunny`；如果改名，还要同步修改 `package.json` 中的 D1 命令                |
| `binding`                                      | **不要修改**       | 必须保持为 `DB`，应用代码通过这个名称访问 D1                                                   |
| `r2_buckets`（`ATLAS_BUCKET`）                 | **可选**           | 存放插画与例句音频分片 pack；未导入或未绑定时词典与 FSRS 功能仍可运行，不加载媒体资源            |
| `main`、`compatibility_date`、`migrations_dir` | 不需要修改         | 保持仓库默认值即可                                                                             |

使用自定义域名时，配置应类似：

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

如果暂时没有自定义域名，删除 `routes` 字段，部署后使用自己的 `workers.dev` 地址：

```jsonc
{
  "name": "wordsfunny-yourname",
  "main": "./workers/app.ts",
  "compatibility_date": "2025-11-25",
  "compatibility_flags": ["nodejs_compat"],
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

下面这些生产设置**不会随 Git 仓库复制**，需要部署者在自己的 Cloudflare 控制台另外配置：

- 自定义域名必须属于部署者自己的 Cloudflare 账号；`custom_domain` 部署成功后通常会自动建立 DNS 绑定。
- Cloudflare Access 应用、允许登录的邮箱、One-time PIN 和 1 个月会话时长需要重新创建。
- 如果使用 Access 保护自定义域名，验证成功后还应关闭自己的默认 `workers.dev` 地址，防止绕过 Access。
- 不配置 Access 也可以使用，但网站将公开访问，所有访问者会共享并修改同一份学习进度。

## 创建 D1 数据库

```bash
pnpm exec wrangler d1 create wordsfunny
```

命令会返回一个 `database_id`。按照上一节的清单，把它写入 `wrangler.jsonc`；不要直接复用仓库中的生产 ID：

```jsonc
"database_id": "这里填写 Cloudflare 返回的 database_id"
```

然后创建远程数据表：

```bash
pnpm db:migrate:remote
```

可选：在 Cloudflare 控制台的 D1 设置中开启 **Read Replication**（`mode: "auto"`），应用已内置 `D1Database.withSession()` 与 `wf_d1_bookmark` Cookie 会话一致性，可将读请求路由至就近副本并保持写后立即可读。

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

## 可选：导入词光（Word Atlas）插画、英/美发音与例句朗读

执行 `pnpm db:migrate:remote` 创建 `WordAtlas`、`WordMemory` 与 `StudyLog` 增量表后，如希望启用 `512×512` 记忆插画、7,298 核心词英/美真人发音、分层双语例句/用法辨析与例句整句真人朗读，可运行：

```bash
python3 scripts/sync-word-atlas.py
```

脚本会拉取 [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas)（`CC BY 4.0`）素材至 `.cache/word-atlas-src`，校验英/美音全覆盖后，生成 32 个图文例句分片（约 430 MiB）、10 个英/美单词音频分片（约 120 MiB）和 `packs/atlas-index.json` 紧凑索引（总计约 551 MiB），并按两阶段顺序上传到 R2 桶 `wordsfunny-atlas`（先传全部 `.bin` 分片，成功后再上传索引）；同时在 `data/word-atlas/sql/` 生成 `atlas-part-*.sql` 分片供导入远端 D1。运行时 `/atlas/*` 直接读 R2 索引与分片，不占用 D1 查询（跳过 `--skip-upload` 仅本地打包；若未绑定 `ATLAS_BUCKET` 或未导入 `WordAtlas`，词典与 FSRS 功能仍可正常运行）。

```bash
for part in data/word-atlas/sql/atlas-part-*.sql; do
  pnpm exec wrangler d1 execute wordsfunny --remote --file="$part"
done
```

## 本地开发

创建本地数据库并导入词库：

```bash
pnpm db:migrate:local
pnpm exec wrangler d1 execute wordsfunny --local --file=data/ielts.sql
pnpm dev
```

打开终端显示的本地地址即可使用。应用没有本地账号，收藏与学习进度写入本地 D1。

## 构建和部署

本地提交前可运行完整非上线检查（类型检查、SSR/前端构建与 Wrangler 打包预检，不会改动线上环境）：

```bash
pnpm check
```

### 方式一：绑定 GitHub 自动构建部署（Cloudflare Workers Builds，推荐）

首次按上文替换好自己账号的 `wrangler.jsonc`（`database_id`、自定义域名 `routes` 等）并完成 D1 建表与词库导入后，推荐接入 Cloudflare 原生 Git 自动构建，以 GitHub 分支作为唯一事实源：

1. 在 Cloudflare 控制台打开对应 Worker（或新建 Worker 时直接选择导入 Git 仓库）→ **Settings → Builds → Connect**，关联 GitHub 仓库并将生产分支设为 `serverless`。
2. 构建与环境变量按如下填写：
   - **Build command**：`pnpm run build`
   - **Deploy command**：`pnpm exec wrangler deploy`
   - **Build variables**：添加 `PNPM_VERSION = 11.16.0`（Workers Builds 默认镜像自带 `pnpm@9.x`，无法解析本仓库 `pnpm-workspace.yaml` 中的 `allowBuilds` 等 pnpm 10/11 字段）
   - **Previews**（非生产分支预览）：单人共用同一个生产 D1 时建议关闭，避免其他分支误触发构建
3. 绑定完成后，后续日常修改无需再在本机执行 `wrangler deploy`，只需提交并推送到 GitHub `serverless` 分支：

```bash
git push origin serverless
```

Cloudflare Workers Builds 会自动拉取最新提交、执行类型检查与构建并更新线上 Worker 版本；除非数据库表结构或词库本身发生变化，自动部署不会触碰既有 D1 学习进度与 R2 媒体分片，也无需重复执行数据库迁移和词库导入。

### 方式二：命令行手动部署（仅首次建站或未绑定 Git 时）

若尚未配置 GitHub 自动构建，可在确认 `wrangler.jsonc` 中的 `database_id` 与域名配置已替换为自有资源后，执行：

```bash
pnpm deploy
```

注：一旦已启用方式一的 GitHub 自动构建，请统一通过 `git push` 发布，不要混用本机 `pnpm deploy` / `wrangler deploy` 绕过 GitHub 直推线上，以免两端版本不一致。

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

截至本次改造时，原项目的 `package.json` 标注为 MIT，但仓库根目录未附独立的 `LICENSE` 文本；`kajweb/dict` 词库仓库也没有发现清晰的授权说明。个人自用部署与公开再发布不是同一风险等级。在公开发布镜像、预构建数据库或提供公开服务前，建议先确认原作者和词库权利方的授权范围。

插画、核心词英/美真人发音与精选例句朗读源自 [Word Atlas contributors](https://github.com/designfuchen/word-atlas)，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可。

本项目不会提交 Cloudflare Token、Cookie、密码或其他认证凭据。Wrangler 配置中的账号资源 ID 不是密钥，但自行部署时必须替换为自己账号下创建的资源。
