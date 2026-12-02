# 放送簿

日本新番放送日历和个人追番清单。首页显示今天，日期范围为同步当天前后各 7 天。

[打开线上放送簿](https://anime-tracker.divingingz.workers.dev/)

- 放送范围以 [Bangumi 周播日历](https://bgm.tv/calendar) 和 [bangumi-data](https://github.com/bangumi-data/bangumi-data) 共同识别的日语 TV／网络连载为准。分集日期来自 Bangumi，日期精度不足时沿用日本日历日期。能按常规放送时刻换算时，在北京时间对应的一天显示。后续分集日期待定的番剧才显示周播排期，排期条目没有猜测集数。
- B 站直达入口来自 bangumi-data 的平台映射，可能受地区、会员或下架影响。日历始终提供 B 站搜索，也可把找到的单集投稿、官方番剧或 B 站分享地址保存下来。
- 追番状态、观看进度和自填地址可同步到 Cloudflare D1。打开「我的追番 → 云同步」，生成并复制密钥，再点「连接」。现有本机记录会一并同步。其他设备输入同一密钥即可恢复。每次编辑会自动上传，暂时离线时会保留本机改动，在恢复连接时重试。遇到两端独立改动会请你选择保留哪份记录。
- 同步密钥相当于这份记录的读写凭证，可以存在密码管理器。数据库只保存密钥的 SHA-256 摘要。密钥遗失时可以从仍有记录的设备导出 JSON 备份，再导入并连接新密钥。导入会合并番剧，同一番剧的状态和进度以备份为准。

## 本地运行

需要 Node.js 24+。项目带一份真实的放送快照。

```sh
npm ci
npm run db:local
npm run dev
```

访问 <http://127.0.0.1:8787>（由 Vite + `@cloudflare/vite-plugin` 同时提供 Preact 前端热更新与本地 Worker / D1）。可通过 `npm run typecheck` 运行前后端 TypeScript 类型检查，`npm run build` 生成生产构建产物。执行 `npm run update` 更新 `public/schedule.json`。刷新脚本限制并发，遇到短暂网络错误会重试，分集源大范围故障时保留上次发布。

## 代码入口

- **前端（Preact + TypeScript）**：[src/client/App.tsx](src/client/App.tsx) 管理视图切换、追番记录与导入导出；[CalendarView.tsx](src/client/components/CalendarView.tsx)、[LibraryView.tsx](src/client/components/LibraryView.tsx)、[ShowCard.tsx](src/client/components/ShowCard.tsx)、[LinkDialog.tsx](src/client/components/LinkDialog.tsx)、[SyncDialog.tsx](src/client/components/SyncDialog.tsx) 分别承载对应声明式 UI 组件；[useCloudSync.ts](src/client/hooks/useCloudSync.ts) 封装 D1 云同步状态机与冲突处理。
- **共享层**：[src/shared/types.ts](src/shared/types.ts) 与 [src/shared/records.ts](src/shared/records.ts) 由浏览器端与 Cloudflare Worker 共用，负责统一数据结构与校验规则。
- **后端（Hono + TypeScript）**：[src/worker/index.ts](src/worker/index.ts) 注册 Hono 路由；[src/worker/schedule.ts](src/worker/schedule.ts) 读取远程放送数据并在失败时回退到内置快照；[src/worker/progress.ts](src/worker/progress.ts) 通过中间件校验同步密钥并读写 D1（使用版本号做乐观并发控制）。

## Cloudflare Workers Free

静态页面和放送 JSON 由 Workers Static Assets 托管，追番接口由 Worker 读写 D1。Cloudflare Free 的 D1 Time Travel 提供最近 7 天的时间点恢复，应用也保留 JSON 导出。

[静态资源计费](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) · [D1 恢复和备份](https://developers.cloudflare.com/d1/reference/time-travel/)

部署自己的副本时，登录 Wrangler 并确认该账号启用了 `workers.dev` 子域名。创建 D1 后，把返回的 `database_id` 填入 `wrangler.jsonc` 的 `DB` 绑定。部署同一账号中已有的副本时可复用数据库。

```sh
npx wrangler login --scopes account:read workers:write workers_scripts:write d1:write
npx wrangler d1 create anime-tracker
npm run db:remote
npm run deploy
```

每日放送数据刷新由 GitHub Actions 负责。默认分支每天北京时间 08:17 运行 **Refresh anime schedule**，也可在 Actions 手动触发。工作流只更新默认分支的 `public/schedule.json`。Worker 经同源接口读取公开快照，GitHub 暂时无法访问时使用随站点发布的快照。这个工作流使用 GitHub 自动提供的 `GITHUB_TOKEN`，无需把 Cloudflare 凭据或个人记录交给 GitHub。

若自行维护公开快照，把 `wrangler.jsonc` 的 `SCHEDULE_URL` 改为自己的 JSON 地址。执行更新 Worker 之前，如有新 SQL 迁移，先运行 `npm run db:remote`。

[GitHub 定时触发文档](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
