# AGENTS.md — AI Mini-Game Template Instructions

> **READ FIRST (For AI Coding Agents)**: You are working inside a game repository created from `ai-games-template`. Follow this contract so the game is automatically validated, deployed to GitHub Pages, and indexed by the AI Games Platform.

## 1. Mandatory Checklist (`MUST`)
1. **Update `game.manifest.json`**:
   - Set `id` to the exact `<owner>/<repo>` of this repository.
   - Fill `locales` with at least `zh-CN` and `en-US` (`name` and `summary`).
   - Provide a valid `logo` file (default `./assets/logo.svg`).
   - Declare `modes`: `"singleplayer"`, `"lan"`, or both.
   - Provide 1–8 lowercase `kebab-case` `tags`.
2. **Relative Paths Only**:
   - All URLs in HTML/CSS/JS MUST be relative (`./...`), never root-absolute (`/...`), because GitHub Pages serves project repos under `/<repo>/`.
3. **Run Local Validation Before Finishing**:
   - Execute `node scripts/validate-manifest.mjs` and confirm `[OK]`.

## 2. Recommended Guidelines (`SHOULD` — Advisory, Not Platform-Enforced)
1. **Multi-Repo Storage Isolation (CRITICAL on GitHub Pages)**:
   - One GitHub user can host many games under the same `https://<owner>.github.io` origin.
   - ALWAYS bind `localStorage` keys, `IndexedDB` database names, and cloud save filenames to `<owner>/<repo>`.
   - Prefer reusing `src/lib/repo-storage.js` (already wired to read `game.manifest.json -> id`).
2. **Save Import / Export**:
   - If the game has persistent progress, provide JSON export/import so players can back up or transfer saves across devices without a backend.
3. **LAN Multiplayer (Optional — Dual-Track)**:
   - If `"lan"` is declared in `modes`, reuse `src/lib/lan-webrtc.js` (Host-Authoritative Star Topology) with a **short room key of at most 4 characters** (default: 4-digit numeric code, e.g. `4827`), unless the game author explicitly customizes `maxCodeLength`.
   - Keep `scripts/lan-host.mjs` intact so players can also run `node scripts/lan-host.mjs` for **100% offline LAN hosting, signaling, and room discovery** without any public server.
4. **Cloud Persistence (Optional)**:
   - See `docs/AI_DEV_GUIDE.md` for Private Gist / GitHub Issue patterns. Never hardcode API tokens or secrets.

## 3. Publishing Steps (Remind the User if Needed)
1. Push to `main` (GitHub Actions will run `validate-manifest.yml` and `deploy-pages.yml`).
2. In GitHub Repository Settings -> **Pages**, set Source to **GitHub Actions**.
3. Add the GitHub Topic `ai-minigame` to the repository so the platform indexer discovers it automatically.
