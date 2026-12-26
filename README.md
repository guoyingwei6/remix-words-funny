# WordsFunny（Cloudflare Serverless 版）

基于 [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) 改造的个人英语词汇工作台，运行在 Cloudflare Workers + D1 + R2 上，无需 VPS、PostgreSQL、Docker 或站内账号系统。默认共享一份学习进度；如需限制仅本人访问，可在入口启用 Cloudflare Access。

## 核心特性

- **14 分类词库**：覆盖 81 本词书、153,009 个词条，支持在学词书管理、正/乱序筛选与跨全库检索。
- **跨词书 FSRS 复习**：按「忘了（10 分钟）/ 模糊（2 天）/ 记得（4 天）」排期，按天到期对齐东八区 `04:00` 换日线，词条记忆跨书同步。
- **插画与真人朗读**：7,298 核心词提供记忆插画灯箱与 R2 英/美真人音；全部例句句首内置小喇叭按钮，无录音或异常自动回退有道 HTTPS / 浏览器语音。
- **双栏词典与专注闪卡**：桌面双栏同屏、移动 `100dvh` 底部抽屉与安全区适配；支持遮罩自测、闪卡盲评秒切与页尾自动续页。
- **中英双语检索**：支持前缀、词根/后缀包含匹配与中文释义检索，详情内英文词支持点击联动查词。
- **永久打卡与三态主题**：顶栏「今日 N」胶囊直达双页签统计面板（学习热力图，以及默认置首的趋势图：累计曲线、每日新学/复习柱状图与防挂机专注时长），支持 `14天 / 30天 / 90天 / 全部`（`全部` 自动从当前 D1 库首条学习记录日起算，Fork 部署零硬编码），按东八区 `04:00` 换日；支持跟随系统、暖纸白与深墨蓝夜读主题。

## 快捷键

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
| `Esc` | 关闭灯箱、弹窗、抽屉或搜索栏 |

## 日常开发与发布

```bash
# 本地开发（先按部署指南初始化本地 D1）
pnpm dev

# 提交前非上线预检（typecheck + build + wrangler --dry-run）
pnpm check

# 推送至 serverless 分支，自动触发 Cloudflare Workers Builds 上线
git push origin serverless
```

> 首次自行部署前请勿直接使用仓库现有的 `wrangler.jsonc`，须替换其中的 D1 ID 与域名。已有生产部署升级至含 `0005` 迁移版本时，须先执行 `pnpm db:migrate:remote`，再推送上线。

## 详细文档

- [部署与数据初始化指南](docs/deployment.md)：环境准备、`wrangler.jsonc` 配置、D1 词库与 R2 音画包导入、Cloudflare Workers Builds 自动部署、Cloudflare Access 鉴权
- [架构设计与上游差异](docs/architecture.md)：与上游多用户版差异对照、D1 读副本会话一致性、R2 无 D1 媒体直出与前端性能优化细节

## 致谢与许可

- 本仓库许可：`PolyForm-Noncommercial-1.0.0`：本仓库应用源码与构建脚本仅限个人学习、修改与非商业自部署，禁止任何商业化网站、收费服务或商业成果转化；详见根目录 [LICENSE](LICENSE)
- 上游项目：[SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny)（`package.json` 标注 MIT，根目录无独立 `LICENSE`）
- 词库数据：[kajweb/dict](https://github.com/kajweb/dict)（未见明确授权声明；公开再发布前请自行确认权利范围）
- 记忆插画与真人音频：[Word Atlas contributors](https://github.com/designfuchen/word-atlas)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）
