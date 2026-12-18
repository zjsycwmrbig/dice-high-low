# AI Games Template

AI Games Platform 官方小游戏模板仓库（推荐在 GitHub 仓库设置中勾选 **Template repository**，供平台“一键创建游戏仓库”调用）。

## 使用方式（人类 & AI 通用）
1. 点击 **Use this template** 创建你的新游戏仓库。
2. 让你的 AI Coding Agent 阅读本仓库根目录的 `AGENTS.md`，按你的想法修改或重写游戏内容。
3. 本地运行 `node scripts/validate-manifest.mjs` 确认清单校验通过。
4. 推送到 `main`，在 GitHub Settings -> Pages 选择 **GitHub Actions** 部署，并为仓库添加 Topic：`ai-minigame`。

## 本地预览
```bash
python3 -m http.server 8081
```
