[← 返回 README](../README.md)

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
| 核心学习功能 | 词书、搜索、详情、发音、收藏、掌握、日历 | 新增 14 分类词书管理、跨词书 FSRS 复习、插画灯箱、例句整句朗读、专注闪卡、遮罩自测、中英双语检索、快捷键与永久热力图 |
| 社区功能 | 头像、评论、回复、投票 | 为简化个人部署而删除 |
| 主题与 HTTPS | 浅/深色；HTTP 发音可能被拦截 | 跟随系统 / 暖纸白 / 深墨蓝三态主题；7,298 核心词走 R2 真人音，其余自动回退有道 HTTPS |

> 这不是上游多用户系统的等价替代品：所有访问者默认共享同一份收藏与学习进度。若需多用户数据隔离，须为状态表增加用户维度。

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
- **低往返查询**：词表采用主键游标分页（零 `OFFSET`）；词条详情使用单次 `DB.batch()`；`reviewWordState` 将原本串行的查询合并为 `LEFT JOIN`。

### R2 无 D1 边缘媒体直出

- 私有 R2 桶 `wordsfunny-atlas` 存放 32 个图文例句分片、10 个英/美单词音频分片（合计约 551 MiB）以及紧凑索引 `packs/atlas-index.json`。
- Worker `/atlas/*` 路由绕过 React Router 与 D1，通过模块级内存索引缓存（1 小时 TTL）、`caches.default` 与 R2 字节 Range 切片直接响应 `200`/`206` 插画 WebP、英/美单词 MP3 与例句 MP3，支持并发防抖与失败回退（单词音异常自动回退有道 HTTPS，例句无录音或失败自动回退浏览器 `speechSynthesis`）。

### 前端交互与记忆调度

- **跨词书 FSRS 调度**：`WordMemory` 以规范化英文词头为主键跨 81 本词书共享状态。新词评分间隔为「忘了 10 分钟 / 模糊 2 天 / 记得 4 天」，按天到期统一对齐东八区凌晨 `04:00` 学习日换日线；首次新词点「忘了」不计入遗忘次数；稳定性达标后自动毕业归入已掌握，已掌握词点「忘了 / 模糊」退回待复习。
- **永久学习打卡与专注统计**：独立 `StudyLog` 表按东八区凌晨 `04:00` 学习日记录每日学习（同日同词去重计 1 词），`StudyLog.isNew` 区分首学新词与复习词并按历史首次学习日回填；`StudyDaily` 表累计防挂机活跃专注时长（仅计入 `<= 60s` 的有效交互间隔，切后台自动暂停，单次提交上限 `300s`），与顶栏「今日 N」计数、待复习刷新及双页签统计面板统一采用 `04:00` 换日口径；取消掌握不删历史日期，连续学习天数无 186 天截断。趋势图默认展示 `累计曲线`，并提供 `14天 / 30天 / 90天 / 全部` 范围切换；其中 `全部` 从当前 D1 库（`StudyLog` / `StudyDaily`，对齐东八区 `04:00` 换日线）动态提取最早有效学习日 `firstStudyDate` 作为起点，不硬编码上线日期，Fork 部署后自动从各自首条学习记录日起算。
- **流畅刷词体验**：连续 `A/S/D/F` 按键实时更新本地计数，停手 `1.5s` 后合并同步一次全库统计，后台页签标脏待切回再刷新；切词自动批预取下 3 词详情与插画、预热下 2 词当前口音音频；列表行使用 `React.memo` 减少无效重渲染。
- **移动端适配**：全站使用 `100dvh`、`viewport-fit=cover` 与底部安全区留白，`<960px` 自动切换为单栏列表 + 底部详情抽屉；闪卡正面隐藏插画，揭晓后自动展示。
