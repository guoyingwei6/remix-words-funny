<div align="center">
  <img src="./public/favicon.svg" width="68" height="68" alt="WordsFunny Logo" />
  <h1>WordsFunny Serverless</h1>
  <p><strong>基于 Cloudflare Workers + D1 + R2 的零成本个人英语背词与词典工作台</strong></p>
  <p>
    <strong>简体中文</strong> · <a href="./docs/README.en.md">English</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Cloudflare-Workers%20%C2%B7%20D1%20%C2%B7%20R2-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Workers · D1 · R2" />
    <img src="https://img.shields.io/badge/React%20Router-v7%20SSR-CA4245?style=flat-square&logo=reactrouter&logoColor=white" alt="React Router v7 SSR" />
    <img src="https://img.shields.io/badge/Algorithm-FSRS%20Spaced%20Repetition-2E6F40?style=flat-square" alt="FSRS Spaced Repetition" />
    <img src="https://img.shields.io/badge/%E8%AF%8D%E5%BA%93-81%20%E8%AF%8D%E4%B9%A6%20%C2%B7%20153%2C009%20%E8%AF%8D-3B6EA5?style=flat-square" alt="81 词书 · 153,009 词" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-PolyForm--Noncommercial--1.0.0-6B7280?style=flat-square" alt="License: PolyForm-Noncommercial-1.0.0" /></a>
  </p>
  <p>
    <a href="#preview">界面预览</a> ·
    <a href="#why">为什么做个人版</a> ·
    <a href="#features">核心特性</a> ·
    <a href="#architecture">技术架构</a> ·
    <a href="#self-host">5 分钟自托管</a> ·
    <a href="#shortcuts">快捷键</a> ·
    <a href="#license">许可与致谢</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/desktop-workspace-dark.webp" />
  <img src="./docs/assets/desktop-workspace-light.webp" alt="WordsFunny 桌面端双栏背词与词典工作台" width="100%" />
</picture>

<a id="preview"></a>

## 📸 界面预览（暖纸白 & 深墨蓝双主题）

### 桌面端双栏词典与 FSRS 工作台

| 暖纸白（日间阅读） | 深墨蓝（夜读护眼） |
| :---: | :---: |
| ![WordsFunny 桌面端双栏词典与 FSRS 工作台（暖纸白）](./docs/assets/desktop-workspace-light.webp) | ![WordsFunny 桌面端双栏词典与 FSRS 工作台（深墨蓝）](./docs/assets/desktop-workspace-dark.webp) |

### 移动端「一秒一词」沉浸专注闪卡（一屏免手划）

| 暖纸白（日间阅读） | 深墨蓝（夜读护眼） |
| :---: | :---: |
| <img src="./docs/assets/mobile-flashcard-light.webp" alt="WordsFunny 移动端沉浸专注闪卡（暖纸白）" width="280" /> | <img src="./docs/assets/mobile-flashcard-dark.webp" alt="WordsFunny 移动端沉浸专注闪卡（深墨蓝）" width="280" /> |

### 26 周永久打卡热力图与全周期累计曲线

| 暖纸白（日间阅读） | 深墨蓝（夜读护眼） |
| :---: | :---: |
| ![WordsFunny 26 周永久打卡热力图与全周期累计曲线（暖纸白）](./docs/assets/stats-heatmap-light.webp) | ![WordsFunny 26 周永久打卡热力图与全周期累计曲线（深墨蓝）](./docs/assets/stats-heatmap-dark.webp) |

<a id="why"></a>

## 💡 为什么做 Serverless 个人版？

市面上的背词 App 大多绕不开会员墙、广告和各种打卡社交；而很多开源词典站为了支持多用户，又得配齐 VPS、Docker、PostgreSQL 和发信服务——如果只是我自己每天背个单词，专门养一台服务器显然太重了。

所以我基于 [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) 改出了这个 Cloudflare Serverless 个人版：砍掉所有站内账号与社区模块，数据直接落在 Cloudflare D1 + R2 免费额度里（`0` 服务器月租），入口套一层 Cloudflare Access 邮箱一次性验证码就能私密独享，电脑和手机随时打开都是最新进度。

功能取舍上我也刻意保持克制——不往里塞低频拼写小游戏、花哨菜单，也不做网页端 CSV/打印导出按钮（学习数据本来就在你自己账号的 Cloudflare D1 SQLite 里，自带 30 天 Time Travel 时光回溯，一行 `wrangler d1 export` 就能整库备份），把界面空间和快捷键全部留给「双栏快查词典」与「一秒一词专注闪卡」。

| 对比维度 | 传统多用户自建方案 | WordsFunny Serverless 个人版 |
| --- | --- | --- |
| 托管成本 | 需持续付费 VPS + 数据库运维 | Cloudflare 免费额度即可运行（`0` 月租） |
| 依赖组件 | Node.js + Docker + PostgreSQL + PM2 + SMTP | Cloudflare Workers + D1（+ 可选私有 R2） |
| 鉴权与隐私 | 自建注册、登录、验证码、JWT 与找回密码 | 无站内账号；可选 Cloudflare Access 邮箱一次性 PIN |
| 数据同步 | 依赖单机服务器与自配备份 | D1 全球读副本会话一致性，手机/电脑边缘实时同步 |
| 干扰因素 | 社区评论、头像、投票、商业化会员与推送 | 纯粹个人词典与闪卡专注流：零广告、零逐词弹窗、零冗余小游戏与花哨菜单 |

<a id="features"></a>

## ✨ 核心特性

- **📚 14 大分类、81 本词书（153,009 词）**：覆盖雅思、托福、GRE、四六级、考研、专四专八、BEC、新概念、中高考等；支持在学词书管理、正/乱序浏览与中英双语检索（前缀 / 词根后缀包含 / 中文释义）。
- **🔗 详情页「主题 / CEFR / 助记词根」一键反查串记**：详情页中的 `CEFR` 等级（如 `CEFR C1`）、`#主题`（覆盖 19 类高频语境，如 `#环境`）、`助记` 栏里的英文词根词缀，以及释义例句中的任意英文词均可直接点击反查；默认筛选当前词书，顶栏可一键切至「全库」跨书去重检索（搜索框亦支持直接输入 `#环境`、`CEFR:C1`），或切回「闪卡」整组连刷同类词。
- **🧠 跨词书 FSRS 记忆调度与顽固词优先复习**：词条记忆以规范化英文词头跨 81 本词书自动同步，按「忘了（`10 分钟`）/ 模糊（`2 天`）/ 记得（`4 天`）」动态排期与直接掌握，稳定性达标自动毕业，按天到期对齐东八区凌晨 `04:00` 学习日换日线。不另设冗余「错词本」页签，「待复习」队列自动将高遗忘词排在最前（按遗忘次数降序），并仅对曾忘 `>= 2` 次的单词在详情元信息行与闪卡顶栏低调标注 `曾忘 N 次`，左侧列表保持清爽。
- **⚡「一秒一词」沉浸专注闪卡**：列表与闪卡共享「全部 / 未学 / 待复习 / 已掌握」全局状态通栏与轮次锁定进度（`1/N → N/N`），当前词书刷完可一键直切全库待复习；开刷（揭晓或评分）即自动收起顶栏与筛选通栏（按 `Esc`、`/` 或右上角图标随时展开），揭晓后采用**词头与紧凑音标同行 + 左释义右 `104px` 插画**高密度排版，手机端无需上下滑动即可一屏看全释义、插画、辨析与例句；内置单步撤销（`Z` / `⌘Z` / `↶`），无逐词复习弹窗打扰。
- **🎨 7,298 核心词记忆插画与真人双音**：私有 R2 分片直出记忆插画 WebP（点击放大高清灯箱）、英/美真人单词录音与日常/雅思双语例句整句朗读；其余词条自动无缝回退有道 HTTPS 发音与浏览器语音。
- **📊 永久热力图、全周期累计曲线与防挂机时长**：顶栏「今日 N」胶囊与右侧设置按钮统一打开「学习统计与偏好」双页签弹窗（顶栏不留多余主题切换按钮），提供 26 周学习热力图、默认置顶的累计曲线与每日背词柱状图/每日时长（支持 `14天 / 30天 / 90天 / 全部` 自适应首日历史跨度）及活跃专注时长统计（`<= 60s` 交互窗口，切后台自动暂停）；三态主题（跟随系统 / 暖纸白 / 深墨蓝）收拢在弹窗的「偏好与快捷键」页签内。

<a id="architecture"></a>

## 🏗️ 技术架构

```mermaid
flowchart LR
  Client["客户端（桌面双栏 / 手机沉浸闪卡）"] --> Access["Cloudflare Access（可选 · Email PIN）"]
  Access --> Worker["Cloudflare Worker（React Router 7 SSR + tRPC v11）"]
  Worker --> D1["Cloudflare D1（withSession 读副本 · 词库 / FSRS / 学习统计）"]
  Worker --> R2["Cloudflare R2（atlas 音画分片 · HTTP Range 直出）"]
```

- **运行时与框架**：React Router 7 SSR + Cloudflare Workers + Static Assets（开启 `observability` 日志与链路追踪）
- **数据与媒体层**：Cloudflare D1（SQLite，原生参数化 SQL 运行时查询；Drizzle ORM 仅用于 schema 与迁移）+ 可选私有 R2（`ATLAS_BUCKET` 绕过 D1 直出 `200`/`206` 音画分片）
- **接口与状态**：tRPC v11 + TanStack React Query v5 + Jotai
- **样式与字体**：Tailwind CSS 4 + 自托管 WOFF2（`Merriweather` 英文词头、`Schibsted Grotesk` 界面与音标）

<a id="self-host"></a>

## 🚀 5 分钟自托管概览

1. **克隆仓库并安装依赖**：`git clone https://github.com/guoyingwei6/remix-words-funny.git` 后执行 `pnpm install`。
2. **创建 D1 并修改配置**：执行 `pnpm exec wrangler d1 create wordsfunny`，将返回的 `database_id` 填入 `wrangler.jsonc`，并替换为自己的域名（无自定义域名则删除 `routes` 字段）。
3. **建表并导入词库**：执行 `pnpm db:migrate:remote`，运行 `scripts/build-d1-dataset.py` 生成并导入雅思或全量 81 本词库；如需插画与真人双音，再运行 `scripts/sync-word-atlas.py` 同步 R2 音画分片包。
4. **自动部署与访问保护**：在 Cloudflare Workers Builds 关联自己的 GitHub `serverless` 分支并设置 `PNPM_VERSION = 11.16.0`；如需仅限本人访问，在入口开启 Cloudflare Access（One-time PIN）。

> [!IMPORTANT]
> 仓库里的 `wrangler.jsonc` 填的是我自用的 D1 ID 与域名路由，Fork 部署前请务必替换成你自己账号下的配置（详见下方部署指南）。如果从旧版本升级到含 `0005` 迁移的版本，请先执行 `pnpm db:migrate:remote` 再推送新代码。

### 日常开发与发布

```bash
# 本地开发（先按部署指南初始化本地 D1）
pnpm dev

# 提交前非上线预检（typecheck + build + wrangler --dry-run）
pnpm check

# 推送至 serverless 分支，自动触发 Cloudflare Workers Builds 上线
git push origin serverless

# 可选：整库导出远端 D1 本地备份（D1 亦自带 30 天 Time Travel）
pnpm exec wrangler d1 export wordsfunny --remote --output=backup.sql
```

### 详细文档

- [部署与数据初始化指南](docs/deployment.md)：环境准备、`wrangler.jsonc` 配置、D1 词库与 R2 音画包导入、D1 整库备份与 Time Travel、Cloudflare Workers Builds 自动部署、Cloudflare Access 鉴权
- [架构设计与上游差异](docs/architecture.md)：与上游多用户版差异对照、D1 读副本一致性、`DUE` 复合游标与多维反查检索、构建期稳定性修复、R2 无 D1 媒体直出与一屏专注闪卡优化

<a id="shortcuts"></a>

## ⌨️ 快捷键

| 按键 | 作用 |
| --- | --- |
| `J` / `↓` | 下一个单词 |
| `K` / `↑` | 上一个单词 |
| `Space` | 播放发音 / 揭晓当前释义 |
| `A` / `S` / `D` | 忘了 / 模糊 / 记得（兼容 `1` / `2` / `3`，评完切下一词） |
| `F` | 标记或取消已掌握（兼容 `4` / `M`） |
| `Z` / `Ctrl+Z`（`⌘Z`） | 撤销上一步评分或掌握 |
| `H` | 切换列表释义遮罩 |
| `/` | 打开并聚焦搜索框 |
| `Esc` | 关闭弹窗 / 抽屉 / 搜索栏，或在闪卡专注模式下展开顶栏 |

<a id="license"></a>

## 📄 许可协议与致谢

本项目采用 [`PolyForm-Noncommercial-1.0.0`](LICENSE) 非商用许可协议开源：欢迎拿去个人学习、二次修改，或部署在自己的 Cloudflare 账号下自用；**禁止用于任何商业化网站、付费服务或商业引流变现**。

致谢以下开源项目与内容创作者：

- [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny)（MIT）：本项目的上游原版，感谢原作者打下的词典与前端基础。
- [kajweb/dict](https://github.com/kajweb/dict)：81 本词书的原始词典数据来源（本仓库仅提供本地转换脚本，不直接分发词库文件）。
- [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）：核心词的记忆插画、双语例句与真人发音资源。
