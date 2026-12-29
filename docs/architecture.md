[← 返回中文 README](../README.md) · [English README](./README.en.md)

# 架构设计与上游差异

本分支在上游 [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) 基础上改造为 Cloudflare Serverless 单用户版本，去掉了 PostgreSQL、Docker、PM2、SMTP 邮件与站内账号系统，面向个人零运维低成本使用。

## 1. 与上游版本差异

| 方面 | 上游版本 | 本 Serverless 版本 |
| --- | --- | --- |
| 部署方式 | Node.js（Docker / PM2） | Cloudflare Workers + Static Assets，支持绑定 GitHub 分支自动部署（Workers Builds） |
| 数据库 | PostgreSQL | Cloudflare D1（SQLite），无需独立维护数据库服务 |
| 使用定位 | 多用户社区网站 | 单用户共享一份学习进度 |
| 访问保护 | 邮箱验证码、JWT 与站内用户系统 | 应用内无账号；可选 Cloudflare Access 邮箱一次性 PIN |
| 词库初始化 | 手工下载 PikPak CSV 导入 PostgreSQL | 脚本直接拉取 `kajweb/dict` 生成 D1 SQL，支持缓存与分片 |
| 词库范围 | 校验目标 152,543 词 | 支持 `all`（实测 81 本 / 153,009 词）与 `ielts` 模式 |
| 核心学习功能 | 词书、搜索、详情、发音、收藏、掌握、日历 | 新增 14 分类词书管理、跨词书 FSRS 与顽固词优先队列、详情页 `#主题`/`CEFR`/助记词根反查、插画灯箱、例句整句朗读、一屏沉浸专注闪卡、单步乐观撤销、中英双语检索、快捷键、26 周永久热力图与自适应全周期累计曲线 |
| 社区功能 | 头像、评论、回复、投票 | 为简化个人部署而删除 |
| 主题与 HTTPS | 浅/深色；HTTP 发音可能被拦截 | 跟随系统 / 暖纸白 / 深墨蓝三态主题；7,298 核心词走 R2 真人音，其余自动回退有道 HTTPS |

> 这不是上游多用户系统的等价替代品：所有访问者默认共享同一份收藏与学习进度。若需多用户数据隔离，须为状态表增加用户维度。
>
> 功能取舍上我也刻意保持克制：网页端不堆砌低频拼写小游戏或冗余导出/打印菜单，词库与学习进度本来就存在你自己的 D1 SQLite 里，配合自带的 30 天 Time Travel 与一条 `wrangler d1 export` 就能完成备份恢复。

## 2. 技术栈

- **运行时与框架**：React Router 7 SSR + Cloudflare Workers + Static Assets（开启 `observability` 日志与链路追踪）
- **数据层**：Cloudflare D1（SQLite，原生参数化 SQL 运行时查询；Drizzle ORM 仅用于 schema 与迁移定义）+ 可选私有 R2（`ATLAS_BUCKET`）
- **接口与状态**：tRPC v11 + TanStack React Query v5 + Jotai
- **样式与字体**：Tailwind CSS 4 + 自托管 WOFF2（`Merriweather` 英文词头、`Schibsted Grotesk` 界面与音标；已移除 HeroUI 与 Framer Motion 运行时依赖）

## 3. 全栈性能优化要点

### SSR 与边缘缓存

- **首屏直出**：SSR 阶段同时输出词书目录、首屏词表与首词详情，并用 Cookie 记忆上次在学词书，减少首屏往返与闪烁。
- **分级缓存**：结合 Worker 实例 LRU 与 Cloudflare Cache API 缓存只读词典聚合数据；字体与静态资源通过 Static Assets 自托管直出。

### D1 查询与读副本一致性

- **全球读副本会话**：配合 D1 Global Read Replication（`read_replication.mode = "auto"`），在 `app/.server/d1Session.ts` 中通过 `D1Database.withSession()` 与 `wf_d1_bookmark` Cookie 路由读请求并保障写后立即可读（写请求走 `first-primary`，`GET`/`HEAD` 不覆盖已有书签）。
- **无 `OFFSET` 游标与待复习复合游标**：常规词表按主键 `id` 游标分页；`DUE`（含单书与 `WITH due_rep` 全库跨书去重）按 `lapses DESC, id ASC` 优先返回反复遗忘词，并将 `(Math.min(lapses, 99_999) + 1) * 10_000_000 + id`（`DUE_MAX_LAPSES = 99_999`、`DUE_CURSOR_STRIDE = 10_000_000`）编码为单整数复合游标（安全处于 JS `MAX_SAFE_INTEGER` 内），实现零 `OFFSET` 跨页不重不漏。
- **多维检索与跨书去重反查**：`searchWords` 统一承载中文释义检索、英文前缀优先 + 稀疏结果自动回退包含匹配（通过 `GLOBAL_CONTAINS_CURSOR_BASE = 1_000_000` 区分两阶段分页游标），以及 `CEFR:A1..C2` / `#A1..C2` 与 `#主题` / `主题:` / `topic:`（`TOPIC_ZH_MAP` 19 类中英主题双向映射）结构化反查；解析时先匹配 CEFR 再匹配主题避免 `#C1` 冲突，单书范围走 `WordAtlas` 关联，全库范围走 `WITH atlas_rep` 按规范化词头去重并优先选取当前在学词书代表词条。
- **低往返查询**：词条详情使用单次 `DB.batch()`；`reviewWordState` 将原本串行的查询合并为 `LEFT JOIN`。

### R2 无 D1 边缘媒体直出

- 私有 R2 桶 `wordsfunny-atlas` 存放 32 个图文例句分片、10 个英/美单词音频分片（合计约 551 MiB）以及紧凑索引 `packs/atlas-index.json`。
- Worker `/atlas/*` 路由绕过 React Router 与 D1，通过模块级内存索引缓存（1 小时 TTL）、`caches.default` 与 R2 字节 Range 切片直接响应 `200`/`206` 插画 WebP、英/美单词 MP3 与例句 MP3，支持并发防抖与失败回退（单词音异常自动回退有道 HTTPS，例句无录音或失败自动回退浏览器 `speechSynthesis`）。

### 构建期与边缘运行稳定性

- `vite.config.ts` 中的 `wf-disable-ssr-dep-discovery-on-build` 插件用于规避 `@cloudflare/vite-plugin` 在构建期的 WebSocket 断言失败：`@react-router/dev` 执行 `react-router build` 时会通过 `createServer({ cacheDir: "node_modules/.vite-child-compiler" })` 启动内部 `viteChildCompiler`（因此 `env.command` 仍为 `"serve"`）并剥离 `configureServer`；插件改为按 `cacheDir` 匹配并禁用 `ssr.optimizeDeps.noDiscovery`，再配合 `pnpm build` 启动前清理 `node_modules/.vite-child-compiler`，避免 Cloudflare Workers Builds 复用缓存时报错。

### 前端交互与记忆调度

- **跨词书 FSRS、低调顽固词提示与单步乐观撤销**：`WordMemory` 以规范化英文词头为主键跨 81 本词书共享状态，新词评分间隔为「忘了 10 分钟 / 模糊 2 天 / 记得 4 天」，按天到期统一对齐东八区凌晨 `04:00` 学习日换日线；首次新词点「忘了」不计入遗忘次数，稳定性达标后自动毕业归入已掌握，已掌握词点「忘了 / 模糊」退回待复习。不设独立错词本页签，`lapses >= 2` 仅在详情元信息行与闪卡顶栏低调显示 `曾忘 N 次`（左侧列表保持无角标）。评分与掌握变更均记录前态快照，`undoWordAction`（`Z` / `Ctrl+Z` / `⌘Z` / `↶`）在 D1 侧比对当前状态与预期后态一致后才回滚 `WordMemory` 与 `StudyLog`，避免多端并发误覆盖；已移除逐词复习 Toast 弹窗。
- **详情页同类词串记闭环**：`WordDetailView` 将 `CEFR`、`#主题`、`Word.remember` 助记中 `>= 3` 字母的英文词根片段（排除当前词头与 `REMEMBER_STOPWORDS` 常见虚词）以及 `LinkWord` 英文词统一接入搜索状态，默认限定当前词书（`searchScope = "book"`），支持顶栏一键切全库或切闪卡整组连刷。
- **全局四态筛选、轮次锁定与一屏专注闪卡**：列表与闪卡共享「全部 / 未学 / 待复习 / 已掌握」及「当前词书 / 全库」筛选栏；闪卡按轮次快照锁定进度（`1/N → N/N`），当前词书无待复习时可一键直切全库待复习；揭晓或评分自动收起顶栏与筛选通栏进入专注模式（`Esc` / `/` / 右上角图标恢复），揭晓态采用词头与紧凑音标同行 + 左释义右 `104×104` 插画高密度布局，手机端一屏免手划。
- **永久学习打卡、自适应全周期趋势与专注统计**：独立 `StudyLog` 表按东八区凌晨 `04:00` 学习日记录每日学习（同日同词去重计 1 词），`StudyLog.isNew` 区分首学新词与复习词并按历史首次学习日回填；`StudyDaily` 表累计防挂机活跃专注时长（仅计入 `<= 60s` 的有效交互间隔，切后台自动暂停，单次提交上限 `300s`），取消掌握不删历史日期。`StatsModal`（「学习统计与偏好」）默认置顶「累计曲线」（其次为「每日背词」新学/复习柱状图与「每日时长」），时间范围支持 `14天 / 30天 / 90天 / 全部`（默认 `30天`；`全部` 从 `StudyLog` / `StudyDaily` 动态提取最早有效学习日 `firstStudyDate` 且无天数截断，空库时后端默认返回 186 天空序列、前端 `全部` 视图展示 `暂无学习记录`）；顶栏不放冗余主题切换按钮，三态主题统一收拢在该弹窗的「偏好与快捷键」页签内（由顶栏「今日 N」胶囊或右侧设置图标打开）。
- **流畅刷词体验与移动端适配**：连续 `A/S/D/F` 按键实时更新本地计数，停手 `1.5s` 后合并同步一次全库统计，后台页签标脏待切回再刷新；切词自动批预取下 3 词详情与插画、预热下 2 词当前口音音频；列表行使用 `React.memo` 减少无效重渲染。全站使用 `100dvh`、`viewport-fit=cover` 与底部安全区留白，`<960px` 自动切换为单栏列表 + 底部详情抽屉；闪卡正面隐藏插画，揭晓后自动展示。
