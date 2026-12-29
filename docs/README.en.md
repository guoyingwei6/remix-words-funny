<div align="center">
  <img src="../public/favicon.svg" width="68" height="68" alt="WordsFunny Logo" />
  <h1>WordsFunny Serverless</h1>
  <p><strong>A zero-cost, self-hosted personal English vocabulary &amp; FSRS flashcard workspace on Cloudflare Workers + D1 + R2</strong></p>
  <p>
    <a href="../README.md">简体中文</a> · <strong>English</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Cloudflare-Workers%20%C2%B7%20D1%20%C2%B7%20R2-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Workers · D1 · R2" />
    <img src="https://img.shields.io/badge/React%20Router-v7%20SSR-CA4245?style=flat-square&logo=reactrouter&logoColor=white" alt="React Router v7 SSR" />
    <img src="https://img.shields.io/badge/Algorithm-FSRS%20Spaced%20Repetition-2E6F40?style=flat-square" alt="FSRS Spaced Repetition" />
    <img src="https://img.shields.io/badge/Vocabulary-81%20Books%20%C2%B7%20153%2C009%20Words-3B6EA5?style=flat-square" alt="81 Books · 153,009 Words" />
    <a href="../LICENSE"><img src="https://img.shields.io/badge/License-PolyForm--Noncommercial--1.0.0-6B7280?style=flat-square" alt="License: PolyForm-Noncommercial-1.0.0" /></a>
  </p>
  <p>
    <a href="#preview">Preview</a> ·
    <a href="#why">Why Serverless</a> ·
    <a href="#features">Features</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#self-host">Self-Host</a> ·
    <a href="#shortcuts">Shortcuts</a> ·
    <a href="#license">License &amp; Credits</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/desktop-workspace-dark.webp" />
  <img src="./assets/desktop-workspace-light.webp" alt="WordsFunny desktop dual-pane dictionary and vocabulary workspace" width="100%" />
</picture>

<a id="preview"></a>

## 📸 Preview (Warm Paper & Deep Ink Themes)

### Desktop Dual-Pane Dictionary & FSRS Workspace

| Warm Paper (Day) | Deep Ink (Night) |
| :---: | :---: |
| ![WordsFunny desktop dual-pane dictionary and FSRS workspace (Warm Paper)](./assets/desktop-workspace-light.webp) | ![WordsFunny desktop dual-pane dictionary and FSRS workspace (Deep Ink)](./assets/desktop-workspace-dark.webp) |

### Mobile "1-Second-Per-Word" Focus Mode Flashcards

| Warm Paper (Day) | Deep Ink (Night) |
| :---: | :---: |
| <img src="./assets/mobile-flashcard-light.webp" alt="WordsFunny mobile focus mode flashcard (Warm Paper)" width="280" /> | <img src="./assets/mobile-flashcard-dark.webp" alt="WordsFunny mobile focus mode flashcard (Deep Ink)" width="280" /> |

### 26-Week Study Heatmap & All-Time Cumulative Curve

| Warm Paper (Day) | Deep Ink (Night) |
| :---: | :---: |
| ![WordsFunny 26-week study heatmap and all-time cumulative curve (Warm Paper)](./assets/stats-heatmap-light.webp) | ![WordsFunny 26-week study heatmap and all-time cumulative curve (Deep Ink)](./assets/stats-heatmap-dark.webp) |

<a id="why"></a>

## 💡 Why a Serverless Personal Edition?

Most vocabulary apps come wrapped in paywalls, ads, and social streak noise, while multi-user open-source dictionary apps ask you to run a VPS, Docker, PostgreSQL, and SMTP just to review words on your own. Maintaining a server 24/7 for personal study felt like overkill — so I rebuilt [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) into a single-user Cloudflare Serverless edition.

All in-app account and community modules are gone. Your data lives directly inside Cloudflare D1 and R2 on the free tier (`$0`/month hosting), an optional Cloudflare Access one-time email PIN locks the site to you alone, and desktop and mobile stay synced at the edge wherever you open it.

I also kept the feature set intentionally restrained — no spelling mini-games, cluttered menus, or web CSV/print export buttons. Your study data already lives in your own Cloudflare D1 SQLite database with built-in 30-day Time Travel recovery and one-line `wrangler d1 export` backups, leaving all screen space and shortcuts for the dual-pane dictionary and "1-second-per-word" Focus Mode flashcards.

| Aspect | Traditional Multi-User Self-Hosting | WordsFunny Serverless Personal Edition |
| --- | --- | --- |
| Hosting Cost | Ongoing VPS fees + database maintenance | Runs on Cloudflare's free tier (`$0`/month) |
| Moving Parts | Node.js + Docker + PostgreSQL + PM2 + SMTP | Cloudflare Workers + D1 (+ optional private R2) |
| Auth & Privacy | Custom sign-up, login, verification codes, JWT, password resets | No in-app accounts; optional Cloudflare Access email PIN |
| Edge Sync | Single-origin server + manual backups | D1 Global Read Replication session consistency across devices |
| Distractions | Comments, avatars, voting, upsells, and streak spam | Focused personal dictionary & flashcard flow — zero ads, zero popups, zero mini-game clutter |

<a id="features"></a>

## ✨ Key Features

- **📚 14 Categories, 81 Books (153,009 Words)**: Covers IELTS, TOEFL, GRE, CET-4/6, KaoYan, TEM-4/8, BEC, New Concept English, Gaokao, and more. Manage active books, browse in sequential or shuffled order, and search in both English and Chinese (prefix, substring/affix, and Chinese glosses).
- **🔗 One-Click Reverse Lookup for Topics, CEFR & Roots**: Click any `CEFR` level (e.g. `CEFR C1`), `#topic` (19 high-frequency contexts such as `#环境`), English root/affix inside the mnemonic notes, or English word in definitions/examples to find related words immediately. Lookups default to the current book, with a one-tap toggle to deduplicated global search (`#环境` and `CEFR:C1` work directly in the search bar too) or Flashcard mode to drill the entire group.
- **🧠 Cross-Book FSRS & Stubborn-Word Priority Queue**: Review state is keyed by normalized headword and synced automatically across all 81 books. Grade words with **Again (`10m`) / Hard (`2d`) / Good (`4d`)** or mark them mastered directly; mature cards graduate automatically, and daily due dates roll over at `04:00` UTC+8. There's no redundant "Mistakes" tab — **Due** automatically floats frequently missed words to the top (sorted by lapses descending) and quietly notes `曾忘 N 次` only in the detail metadata row and flashcard header when `lapses >= 2`, keeping the word list clean.
- **⚡ "1-Second-Per-Word" Immersive Focus Mode Flashcards**: Both List and Flashcard views share a global **All / Unlearned / Due / Mastered** filter bar with locked round progress (`1/N → N/N`) and one-tap jump to global due cards once a book is cleared. Revealing or grading a card collapses the header and filter bar automatically (`Esc`, `/`, or the top-right icon restores them) into a high-density revealed layout — **headword + compact IPA on one row, meanings beside a `104px` illustration** — fitting meanings, illustration, usage tips, and examples on one mobile screen with no scrolling. Includes single-step Undo (`Z` / `⌘Z` / `↶`) with zero toast interruptions.
- **🎨 7,298 Illustrated Core Words & Native Dual-Accent Audio**: Private R2 packs stream WebP memory illustrations (tap to open a full-res lightbox), native UK/US word audio, and full-sentence bilingual examples via HTTP Range requests. Words without R2 packs fall back seamlessly to Youdao HTTPS audio and browser speech synthesis.
- **📊 Permanent Study Heatmap, All-Time Cumulative Curve & Anti-Idle Timer**: Both the **Today N** pill and the right-side settings button open the two-tab **Stats & Preferences** modal (no redundant theme button in the top bar), featuring a 26-week study heatmap, a cumulative curve (default tab) plus daily new/review bar charts and daily duration (`14d / 30d / 90d / All`, dynamically anchored to your earliest study date), and an active focus timer (`<= 60s` interaction window, auto-paused in background tabs). System, Warm Paper, and Deep Ink themes live inside the modal's Preferences & Shortcuts tab.

<a id="architecture"></a>

## 🏗️ Architecture

```mermaid
flowchart LR
  Client["Client (Desktop Dual-Pane / Mobile Focus Flashcard)"] --> Access["Cloudflare Access (Optional · Email PIN)"]
  Access --> Worker["Cloudflare Worker (React Router 7 SSR + tRPC v11)"]
  Worker --> D1["Cloudflare D1 (withSession Replicas · Dict / FSRS / Stats)"]
  Worker --> R2["Cloudflare R2 (atlas Media Packs · HTTP Range Direct)"]
```

- **Runtime & Framework**: React Router 7 SSR on Cloudflare Workers + Static Assets (with `observability` logs and tracing enabled)
- **Data & Media**: Cloudflare D1 (SQLite with parameterized SQL at runtime; Drizzle ORM for schema and migrations) + optional private R2 (`ATLAS_BUCKET` serving `200`/`206` media chunks directly without touching D1)
- **API & State**: tRPC v11 + TanStack React Query v5 + Jotai
- **Styling & Fonts**: Tailwind CSS 4 + self-hosted WOFF2 (`Merriweather` for headwords, `Schibsted Grotesk` for UI and phonetics)

<a id="self-host"></a>

## 🚀 5-Minute Self-Hosting Overview

1. **Clone and install**: Run `git clone https://github.com/guoyingwei6/remix-words-funny.git` and `pnpm install`.
2. **Create D1 and configure `wrangler.jsonc`**: Run `pnpm exec wrangler d1 create wordsfunny`, paste your `database_id` into `wrangler.jsonc`, and replace the custom domain route with your own (or remove `routes` to use `workers.dev`).
3. **Migrate and seed data**: Run `pnpm db:migrate:remote`, then use `scripts/build-d1-dataset.py` to generate and import either the IELTS subset or all 81 books. Optionally run `scripts/sync-word-atlas.py` to upload the R2 illustration and native-audio packs.
4. **Auto-deploy and lock down**: Connect your GitHub `serverless` branch in Cloudflare Workers Builds with `PNPM_VERSION = 11.16.0`. If you want the instance private, put Cloudflare Access (One-time PIN) in front of it.

> [!IMPORTANT]
> `wrangler.jsonc` in this repo points to my own D1 database ID and custom domain route — make sure to replace them with yours before deploying. If you're upgrading an existing deployment to the `0005` migration, run `pnpm db:migrate:remote` before pushing the new build.

### Daily Development & Release

```bash
# Local dev server (initialize local D1 first — see deployment guide)
pnpm dev

# Pre-push check (typecheck + build + wrangler --dry-run)
pnpm check

# Push to serverless to trigger Cloudflare Workers Builds
git push origin serverless

# Optional: export full remote D1 backup locally (D1 also includes 30-day Time Travel)
pnpm exec wrangler d1 export wordsfunny --remote --output=backup.sql
```

### Further Reading

- [Deployment & Data Setup Guide](./deployment.md) (Chinese): prerequisites, `wrangler.jsonc` setup, D1 dictionary & R2 media pack imports, D1 export backups & Time Travel, Workers Builds, and Cloudflare Access
- [Architecture & Upstream Differences](./architecture.md) (Chinese): side-by-side comparison with upstream, D1 read-replica consistency, `DUE` composite cursor & reverse-lookup queries, build stability fix, D1-free R2 streaming, and Focus Mode flashcard optimizations

<a id="shortcuts"></a>

## ⌨️ Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `J` / `↓` | Next word |
| `K` / `↑` | Previous word |
| `Space` | Play pronunciation / reveal meaning |
| `A` / `S` / `D` | Again / Hard / Good (also `1` / `2` / `3`, auto-advances) |
| `F` | Toggle mastered (also `4` / `M`) |
| `Z` / `Ctrl+Z` (`⌘Z`) | Undo last grade or mastered toggle |
| `H` | Toggle list definition blur mask |
| `/` | Open and focus search bar |
| `Esc` | Close modal / drawer / search, or expand top bars in flashcard focus mode |

<a id="license"></a>

## 📄 License & Credits

Licensed under [`PolyForm-Noncommercial-1.0.0`](../LICENSE) for personal study, customization, and non-commercial self-hosting. **Commercial websites, paid services, and commercial monetization are strictly prohibited.**

Thanks to the open-source projects and creators that made this possible:

- [SteveSuv/remix-words-funny](https://github.com/SteveSuv/remix-words-funny) (MIT): the original upstream app and foundation this edition builds on.
- [kajweb/dict](https://github.com/kajweb/dict): source for the 81 raw dictionary datasets (converted locally via script; dictionary files are not redistributed in this repo).
- [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)): memory illustrations, bilingual example sentences, and native pronunciation audio for core words.
