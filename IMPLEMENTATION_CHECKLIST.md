# WordsFunny Cloudflare 单用户版实施清单

目标：在原项目基础上，改造成可免费自部署的单用户 Cloudflare 应用。优先尝试完整词库；若 D1 免费版 500 MB 无法容纳，则交付雅思词库构建模式。

## 产品范围

- [x] 保留全部词书列表与封面
- [x] 保留“全部 / 未掌握 / 已掌握”三个列表
- [x] 保留单词搜索
- [x] 保留单词详情：音标、记忆法、释义、词组、例句、同义词、同根词
- [x] 保留单词发音，并修复 HTTPS 混合内容问题
- [x] 保留掌握 / 取消掌握
- [x] 保留词书收藏与排序
- [x] 保留学习日历和累计进度
- [x] 删除注册、登录、找回密码、邮件验证码
- [x] 删除头像、评论、评论投票和多用户数据
- [x] 默认匿名单用户；文档提供可选 Cloudflare Access 邮箱保护

## Cloudflare 架构

- [x] React Router SSR 入口迁移到 Cloudflare Workers
- [x] 使用 Cloudflare Vite 插件和 Wrangler
- [x] 静态资源随 Worker Assets 部署
- [x] PostgreSQL/Drizzle PG 迁移为 D1/Drizzle SQLite
- [x] 数据库通过请求级 Cloudflare binding 获取
- [x] 去除 `localhost:3001` 生产地址依赖
- [x] 去除 Node HTTP Server、Docker、PM2、SMTP 依赖
- [x] 添加 `wrangler.jsonc`、D1 migration 和类型声明
- [x] 保证 Worker bundle 满足免费版限制，最终 dry-run 为 2717.99 KiB / gzip 541.05 KiB

## 数据与导入

- [x] 核对原始 ZIP/JSON Lines 的表名、字段、行数和压缩大小
- [x] 编写数据规范化脚本，将原项目词库 JSON Lines 转成 D1 可导入 SQL
- [x] 支持 `DATASET=all` 完整词库模式
- [x] 支持 `DATASET=ielts` 雅思回退模式
- [x] 为书、单词、搜索、详情和进度查询建立索引
- [x] 实测完整 D1 数据库大小：81 本、153009 词、308977664 bytes
- [x] 完整库低于 500 MB；同时验证雅思模式约 6.2 MB 可作轻量回退
- [x] 数据下载可缓存复用，完整词库可按 50000 条语句生成有序分片

## 前端

- [x] 清理所有多用户 UI
- [x] 词书列表和收藏交互可用
- [x] 单词无限滚动或分页可用
- [x] 搜索可用
- [x] 单词详情面板可用
- [x] 已掌握/未掌握切换可用
- [x] 学习日历可用
- [x] 桌面与移动端布局可用
- [x] 跟随设备 / 浅色 / 深色三态主题可用，首次访问默认跟随设备

## 后端/API

- [x] 精简 tRPC context 为单用户
- [x] 词书、列表、搜索和详情查询可用
- [x] 掌握状态写入和撤销可用
- [x] 收藏写入和撤销可用
- [x] 学习日历聚合查询可用
- [x] 删除用户、验证码、评论和投票路由
- [x] 对写操作增加单用户共享状态与 Cloudflare Access 使用说明

## 验证与交付

- [x] TypeScript 类型检查通过
- [x] 生产构建通过
- [x] Wrangler dry-run 通过
- [x] Python 词库导入脚本语法检查通过
- [x] `git diff --check`、未合并冲突检查和凭据特征扫描通过
- [x] D1 migration 可在本地执行
- [x] 使用 3 本雅思词书完成真实 Wrangler D1 migration 与 177538 条命令导入
- [x] 验证全部核心页面和写入操作
- [x] README 包含从零部署、导入、Access 可选配置和故障排查
- [x] 不提交真实密钥、账号、Cookie 或下载令牌
- [x] 根代理完成代码审查、差异审查和最终验收

## 生产上线

- [x] 推送到 `guoyingwei6/remix-words-funny` 的 `serverless` 分支
- [x] 创建并迁移生产 D1 数据库 `wordsfunny`
- [x] 导入完整 81 本词书、153,009 个单词，远程 D1 约 308.49 MB
- [x] 部署 Cloudflare Worker 并绑定 `words.guoyingwei.top`
- [x] 禁用默认 `workers.dev` 入口，实测返回 404
- [x] 在线验证词书列表、雅思词表、单词详情、设置弹窗和学习日历，控制台无错误
- [x] 配置 Cloudflare Access：仅允许 `guoyingwei6@outlook.com`，未登录访问实测跳转到 Access 登录页
- [ ] 将 Access 应用级 Session Duration 从当前 `24 hours` 改为 `1 month`

## 分工

- [x] Luna 前端代理：组件与交互精简，负责 `app/components/`、`app/routes/` 的页面部分和样式
- [x] Luna 后端代理：Workers、D1、Drizzle、tRPC 单用户化与生产构建验证
- [x] Luna 数据代理：参与词库核验和迁移；连续网络失败后由根代理完成完整数据实测
- [x] 根代理：架构约束、共享文件协调、集成、构建、测试、审查和最终交付
