[简体中文](README.zh-CN.md) | [English](README.md)

<sub>LeBrew × Loched · Coffee Roast Journal & AI MCP</sub>

<h1>RoastLoch</h1>

**An editorial coffee roast journal in your browser: live RoastSee NEXT curves, bean-color replay, batch comparison, cross-device GitHub sync, and a zero-dependency MCP server for AI assistants.**

[![Open RoastLoch](https://img.shields.io/badge/Open%20RoastLoch-lebrew--tech.github.io-c65d2e?style=for-the-badge&logo=googlechrome&logoColor=white)](https://lebrew-tech.github.io/RoastLoch/?lang=en)
[![Open NEXT Web Console](https://img.shields.io/badge/Open%20NEXT%20Console-lebrew--tech.github.io-6b45dd?style=for-the-badge&logo=googlechrome&logoColor=white)](https://lebrew-tech.github.io/RoastSee-NEXT-Console/?lang=en)
[![Open Roast Dataset](https://img.shields.io/badge/Open%20Roast%20Dataset-Loched12%2Froastlab--data-2b6f66?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Loched12/roastlab-data)

<p>
  <img alt="ZH / EN" src="https://img.shields.io/badge/UI-Bilingual%20ZH%20%2F%20EN-c65d2e?style=flat-square">
  <img alt="RoastSee NEXT" src="https://img.shields.io/badge/RoastSee%20NEXT-BroadcastChannel%20Live-6b45dd?style=flat-square">
  <img alt="GitHub Sync" src="https://img.shields.io/badge/GitHub%20Sync-Desktop%20%E2%86%94%20Android-2b6f66?style=flat-square">
  <img alt="MCP Server" src="https://img.shields.io/badge/MCP-roastloch--mcp%20(7%20Tools)-181717?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-green?style=flat-square">
</p>

<img src="assets/roastloch-hero.jpg" width="100%" alt="RoastLoch · LeBrew × Loched Coffee Roast Journal" />

RoastLoch runs completely in the browser with no backend required. Even without hardware connected, you can explore the **two bundled real RoastSee NEXT roasts** (Ethiopia Guji Natural and Colombia Finca La Florida Washed Papayo). Paired with the **RoastSee NEXT Web Console**, every roast turns into a structured log with Agtron, RoR, crack audio, Yellow / FC / SC / Drop markers, green & roasted weights, weight loss, DTR, cupping scores, and brew notes.

Switch between **EN** and **中文** at any time in the header; the choice persists in your browser, while `?lang=en` or `?lang=zh` in the URL takes precedence. Bean names, flavor notes, and brew notes remain in their original language.

## Interface

| 中文记录本 (Chinese UI) | English Logbook |
|---|---|
| ![RoastLoch Chinese UI](screenshots/roastloch-zh.png) | ![RoastLoch English UI](screenshots/roastloch-en.png) |

### Dual-Batch Comparison

![RoastLoch Compare View](screenshots/compare-zh.png)

## Ecosystem: RoastSee NEXT Console ⇄ RoastLoch

The **RoastSee NEXT Web Console** handles live hardware communication, while **RoastLoch** preserves roast history, overlays curves, syncs across devices, and exposes data to AI clients:

```mermaid
flowchart LR
  NEXT["RoastSee NEXT\nBLE / UART0"] --> Console["NEXT Web Console\nLive Curve / Markers / History"]
  Console -->|"Open & Sync\nBroadcastChannel / postMessage"| RoastLoch["RoastLoch Logbook\nArchive / Compare / Color Replay"]
  RoastLoch <-->|"Two-way Sync (Optional)\nroastlab-sync/"| GH["Your GitHub Data Repo\nDesktop ↔ Android Tablet"]
  GH --> MCP["roastloch-mcp\nAI Roast Review & Notes"]
  Archive["Bundled Static Archive\npublic/data/roasts/"] --> MCP
```

| Layer | Repository | What it handles | Quick Launch |
|---|---|---|---|
| **1. Hardware Telemetry** | [RoastSee-NEXT-Console](https://github.com/lebrew-tech/RoastSee-NEXT-Console) | Connects via Web Bluetooth / Web Serial, plots 4 live channels, pulls calibrated `NEXT-HISTORY-2` records, and offers top-bar **Open RoastLoch** / **Sync to RoastLoch** buttons | [Open NEXT Console](https://lebrew-tech.github.io/RoastSee-NEXT-Console/?lang=en) |
| **2. Roast Logbook** | **RoastLoch** (this repo) | Saves live/finalized batches locally, computes weight loss & DTR, replays bean color at 1×/4×/12×, compares batches, and stores cupping & brew logs | [Open RoastLoch](https://lebrew-tech.github.io/RoastLoch/?lang=en) |
| **3. Cross-Device & AI** | GitHub Sync + `roastloch-mcp` | Optionally syncs roasts to your private or open-source GitHub repo (e.g. [Loched12/roastlab-data](https://github.com/Loched12/roastlab-data)) and serves them to MCP-capable AI assistants | See [GitHub Sync](#optional-github-sync-computer--android-tablet-or-phone) & [MCP Guide](#connect-an-ai-client-via-mcp) |

## Follow a live roast

1. In RoastLoch’s **Connect & Import** tab, click **Open NEXT Console** — or click **Open RoastLoch** directly inside the console toolbar. Keep both pages open in the same browser profile.
2. Connect to RoastSee NEXT in the console and start roasting. Click the live timer in RoastLoch’s header to follow the active batch; samples and milestones save automatically when the roast finishes. Verified `NEXT-HISTORY-2` device records read in the console also stream straight into RoastLoch.
3. To catch up mid-roast, choose **Fetch current roast** in RoastLoch or **Sync to RoastLoch** in the console.

On an **Android tablet**, open the HTTPS console in a version of Chrome or Edge that supports [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth), grant Bluetooth permission, and ideally run the console and RoastLoch in split screen. If a background tab pauses during capture, tap **Sync to RoastLoch** in the console once the batch drops.

Both GitHub Pages apps share the `https://lebrew-tech.github.io` origin and talk over `BroadcastChannel`. When testing across different local ports, enter your console URL (for example `http://127.0.0.1:8000/next_upper_computer.html`) **before** clicking **Open NEXT Console** so the two windows pair cleanly for validated `postMessage` delivery (allow pop-ups if prompted).

By default, batches and manual edits stay in this browser’s IndexedDB. Export **Back up all (JSON)** before clearing site data, switching browsers, or changing origins. Browser edits never alter the bundled static archive. Following the rebrand from RoastLab to RoastLoch, internal storage identifiers and sync paths remain backward-compatible: existing batches, settings, and existing GitHub data repositories continue working with zero migration.

## Optional GitHub sync (computer ↔ Android tablet or phone)

> **In short:** RoastLoch **has no central backend and collects no user telemetry**. Each user stores their own roast archive in **their own GitHub repository** (private or public). Your browser talks directly to the GitHub REST Contents API over HTTPS with your repo-scoped token, keeping desktop, Android tablet/phone, and optional AI (MCP) clients seamlessly in sync.

### 1. How it works (serverless architecture)

```text
Desktop browser (RoastLoch)                Android tablet / phone (RoastLoch)
  └─ Local IndexedDB store                   └─ Local IndexedDB store
        │                                          ▲
        │  HTTPS + personal Fine-grained Token     │  Same origin + same Token
        ▼  (direct GitHub REST Contents API)       │
   Your own GitHub data repo (e.g. yourname/roastlab-data)
     └─ roastlab-sync/
         ├─ manifest.json          ← Batch index, updatedAt timestamps, deletions
         └─ roasts/<id>.json       ← Full per-batch JSON (curves, markers, cupping, brews)
```

- **App repo and user data stay strictly separated**: `lebrew-tech/RoastLoch` serves only static frontend assets; your roast records live exclusively inside **your own GitHub repository**.
- **Zero servers to run**: Static hosting such as GitHub Pages is enough for two-way cross-device sync.

### 2. Step-by-step setup (configure once)

#### Step 1: Create your own data repository
1. Open [Create a new GitHub repository](https://github.com/new).
2. Name it something clear such as `roastlab-data` (making `yourname/roastlab-data`).
3. Choose visibility:
   - Personal desktop ↔ tablet sync only: select **Private**.
   - Share your roasts as an open dataset (like the author’s [Loched12/roastlab-data](https://github.com/Loched12/roastlab-data)): select **Public**.
4. **Check `Add a README file`**, then click `Create repository` (ensuring `main` has an initial commit so the Contents API can read/write immediately).

#### Step 2: Create a single-repo Fine-grained Token
1. Open [GitHub Fine-grained personal access token creation](https://github.com/settings/personal-access-tokens/new).
2. Fill in:
   - **Token name**: any label, e.g. `roastloch-sync`.
   - **Expiration**: pick **90 days** or **1 year** — **you generate one token once, not per roast or per session**.
   - **Repository access**: select **`Only select repositories`** and pick **only** the data repository you created in Step 1.
   - **Permissions → Repository permissions**: click **`+ Add permissions`**, choose **`Contents`**, and set it to **`Read and write`** (leave every other permission unset).
3. Click **`Generate token`**, copy the token immediately, and save it in your password manager (GitHub displays it once only).

#### Step 3: Configure once on your computer
1. Open the live site <https://lebrew-tech.github.io/RoastLoch/?lang=en> (**use the permanent URL**, not temporary `127.0.0.1` ports, because browser storage is scoped per origin).
2. Go to **Connect & Import → Cross-device sync via GitHub** and fill in:
   - **Repository (`owner/repo`)**: e.g. `yourname/roastlab-data` (**omit `https://github.com/`**).
   - **Branch**: `main`.
   - **Token**: paste the Fine-grained Token generated in Step 2.
3. Check **Sync automatically when you save or finish a roast**.
4. Click **Test connection**, then **Save & sync**.

#### Step 4: Configure once on your Android tablet or phone
1. Open the **exact same URL** (<https://lebrew-tech.github.io/RoastLoch/?lang=en>) on your Android device.
2. Enter the **same repository, same branch, and the exact same token** (no need to generate a second token), check auto-sync, and tap **Test connection → Save & sync**.
3. Your tablet pulls existing synced batches immediately, and both devices stay synchronized from then on.

### 3. Daily sync behavior & FAQ

- **Q: Do I need to generate or re-enter a token every time?**
  **No.** The token is stored in your browser’s `localStorage`. As long as the token has not expired, you keep using the same URL, and you do not clear site data or click **Disconnect & clear token**, RoastLoch syncs automatically without prompting again.
- **When does auto-sync run?**
  With auto-sync enabled, RoastLoch syncs on **page load, network reconnect, saving or deleting a batch, NEXT roast drop, and incoming device history** (live telemetry frames stay local during capture so GitHub API limits are never hammered). Wait for **Cloud sync** in the header to show success before switching devices, or tap **Cloud sync** on an already-open tab to pull updates.
- **File layout & conflict rule:**
  Synced batches are written under `roastlab-sync/` (untouched bundled demo records are never uploaded). **Latest edit wins per whole batch**, with local edits winning exact ties; deletions sync as well (a newer edit with the same ID can restore a deleted batch). Avoid editing the same batch on two devices simultaneously.
- **Security & revocation:**
  The token stays strictly inside your local browser’s `localStorage` and is excluded from **Back up all (JSON)** exports. Clicking **Disconnect & clear token** removes credentials locally while keeping all local batches; revoke compromised or expired tokens anytime in GitHub Settings.

## Connect an AI client via MCP

RoastLoch ships with a zero-dependency **MCP (Model Context Protocol) stdio server** (`mcp/server.mjs` / `roastloch-mcp`) so AI clients such as **Claude Desktop, Cursor, Codex, and Antigravity** can inspect your roast curves, compare batches, analyze first-crack density, and optionally append cupping or brew notes.

### 1. Client configuration

Requires **Node.js 22+** (no `npm install` needed to run `mcp/server.mjs`; optionally run `npm link` once in the repo root to expose the global `roastloch-mcp` command).

**Mode A: Direct GitHub data repository (recommended — reads your synced cloud archive)**

This example connects read-only to the public dataset `Loched12/roastlab-data`. For private repos or write access, point to your own repo and add `ROASTLOCH_GITHUB_TOKEN` (and `ROASTLOCH_ALLOW_WRITE: "1"` if allowing writes):

```json
{
  "mcpServers": {
    "roastloch": {
      "command": "node",
      "args": ["/absolute/path/to/RoastLoch/mcp/server.mjs"],
      "env": {
        "ROASTLOCH_GITHUB_REPO": "Loched12/roastlab-data",
        "ROASTLOCH_GITHUB_BRANCH": "main"
      }
    }
  }
}
```

**Mode B: Local static archive (`public/data/roasts/` by default, read-only)**

```json
{
  "mcpServers": {
    "roastloch": {
      "command": "roastloch-mcp"
    }
  }
}
```

> Copy-ready setup instructions are also available inside the web app under **Connect & Import → AI / MCP Integration**, or run `npm run --silent mcp` in the repo root.

### 2. Tools & Resources

| Kind | Name | Purpose |
| --- | --- | --- |
| **Read Tool** | `list_roasts` | Search roast summaries sorted newest first (`query`, `limit`) |
| **Read Tool** | `get_roast` | Read full batch metrics and milestones; opt-in samples via `includeSamples: true` (`maxSamples`: 2–400, default 80) |
| **Read Tool** | `compare_roasts` | Compute B − A deltas across milestones, Agtron, DTR, weight loss, and cupping scores |
| **Read Tool** | `analyze_roast` | Summarize roast phases, Agtron decline, RoR, and the densest 15 s first-crack window (inferences never alter stored data) |
| **Write Tool** | `update_roast_notes` | Append or replace cupping score, flavor tags, 6-axis ratings, and notes (defaults to `notesMode: "append"`) |
| **Write Tool** | `add_brew_log` | Append a brew log by days post-roast (`day`, `method`, `ratio`, `temp`, `tds`, `ey`, `notes`) |
| **Write Tool** | `update_roast_profile` | Update bean metadata, weights, roast date, drop Agtron, or milestone seconds |
| **Resource** | `roastloch://roasts` | Compact summary index of available batches |
| **Resource** | `roastloch://roast/{id}` | Markdown roast card for a specific batch |

- **Safety guards**: Local mode defaults to read-only `public/data/roasts` unless `ROASTLOCH_ALLOW_WRITE=1` or `--allow-write` is explicitly enabled. GitHub mode reads public repositories without a token and requires a repo-scoped **Contents: Read and write** token for private reads or any writes (prefer client `env` secrets over `--token` CLI flags). After AI writes to GitHub, click **Cloud sync** in the browser to refresh the UI.
- **Backward compatibility**: Legacy `roastlab-mcp`, `roastlab://` URIs, and `ROASTLAB_*` environment variables continue working as fallbacks when `ROASTLOCH_*` counterparts are unset.

## Explore the archive

- Replay Agtron color, RoR, and crack audio at 1×, 4×, or 12×, paired with an OKLab-interpolated bean color strip; double-click milestone pills to zoom phases.
- Compare any two batches from roast start or aligned at first crack (`FC`).
- Track origin, estate, variety, process, green/roasted weights, weight loss, DTR, 6-axis cupping scores, TDS, and extraction yield.
- Import NEXT Live, Curve, or history files, overlay Artisan temperatures, or enter records manually; export Markdown cards, single-roast JSON, or full JSON backups.

## Develop locally

Requires Node.js 22.12+ and npm. On Windows, double-click `START_ROASTLOCH.cmd` to start the app, or run manually:

```sh
npm ci
npm run dev
```

Run offline tests, production build, and preview from a second terminal:

```sh
npm test
npm run build
npm run preview
```

Set GitHub Pages source to **GitHub Actions**. Pushes to `main` or manual workflow dispatches test, build, and deploy `dist/` under `/RoastLoch/`.

## Import with the CLI

```sh
node tools/ingest_roast.mjs batch.roast-record.json
node tools/ingest_roast.mjs next-live.csv --packets next-packets.csv --infer --meta meta.json
node tools/ingest_roast.mjs next-curve.csv --roast 2 --artisan temperatures.csv
node tools/ingest_roast.mjs --refresh
node tools/ingest_roast.mjs --help
```

- Multi-batch files import every batch by default; pass `--roast` when pairing a single temperature log or packet file.
- `--meta` accepts a JSON object (explicit milestones take precedence); `--infer` estimates missing milestones from distance, Agtron, and audio and documents the reasoning in notes.
- Existing IDs abort cleanly unless `--replace` is passed.
- `--refresh` regenerates `index.json`, Markdown cards, and indexes under `markdown/` (use `--markdown-dir ./cards` or `ROASTLOCH_MARKDOWN_DIR` for an extra mirror).

> **Check before publishing.** Anything committed under `public/data/roasts/` and `markdown/` is public alongside GitHub Pages. Keep private logs in browser IndexedDB or a private GitHub sync repository.

## Project structure

| Path | Contents |
| --- | --- |
| `src/` | Browser UI, bilingual switcher, multi-track charts, NEXT live bridge, GitHub sync, and IndexedDB storage |
| `shared/` | Record schema, parsers, inference, GitHub sync, i18n dictionary, and MCP core handler |
| `mcp/` | Zero-dependency Node stdio MCP server (`roastloch-mcp`) |
| `public/data/roasts/` | Static real roast JSON records and index |
| `markdown/` | CLI-generated [batch index](markdown/index.md) and Markdown cards |
| `assets/` | Editorial hero artwork (`roastloch-hero.jpg`) |
| `screenshots/` | Verified ZH/EN logbook and compare screenshots |
| `tools/ingest_roast.mjs` | Command-line roast importer and card generator |
| `tests/` | Offline Node.js regression suite (93 passing checks) |

## License

RoastLoch is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for artwork, screenshot, dependency, and font attributions.
