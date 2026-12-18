# Template AI Development Guide

本指南供接手此模板仓库的 AI Coding Agent 快速查阅。

## 1. 必做项（平台索引强校验）
- 修改 `game.manifest.json`：
  - `id`: 必须为 `<owner>/<repo>`
  - `locales`: 至少包含 `defaultLocale` 对应的 `name` 与 `summary`
  - `logo`: 相对路径图标文件必须真实存在
  - `modes`: 必须声明 `"singleplayer"` 和/或 `"lan"`
  - `tags`: 1–8 个小写 `kebab-case` 标签
- 本地运行 `node scripts/validate-manifest.mjs` 验证通过。

## 2. 多仓库本地存储隔离（强烈建议）
同一 GitHub 账号下的多个游戏仓库共享 `https://<owner>.github.io` 域名，浏览器存储必须与 `<owner>/<repo>` 绑定：
- 直接使用内置的 `src/lib/repo-storage.js`（已自动读取 `game.manifest.json -> id` 构造 `aigame:<owner>/<repo>:` 前缀）。
- 若自行使用 `IndexedDB`，数据库名请命名为 `aigame__<owner>__<repo>`。

## 3. 存档导入导出与云存档（可选）
- `src/lib/repo-storage.js` 已内置 `exportJSON` / `parseImportJSON`，导入时会自动核对 `repoId` 防止误导入其他游戏的存档。
- 若需云存档，建议写入玩家自己的 **Private Gist**（文件名：`aigame-save__<owner>__<repo>.json`），避免污染游戏仓库。

## 4. 局域网联机（可选）
- 仅支持单机时，将 `game.manifest.json -> modes` 改为 `["singleplayer"]` 并可删除 `src/lib/lan-webrtc.js`。
- 需要局域网联机时，直接复用 `src/lib/lan-webrtc.js`：默认采用 **最多 4 位房间密钥**（默认 4 位数字房间码，如 `4827`，除非作者明确自行更改），自动完成 WebRTC P2P 握手（并在校园网/隔离 Wi-Fi 下自动兜底中继），无需玩家手动复制超长 SDP 文本。
