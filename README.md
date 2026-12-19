# BlastRadius

**See what a Pull Request could break before you hit Merge.**

BlastRadius is a deterministic, archival-cartographic code-review workbench that turns a GitHub Pull Request into an **interactive dependency blast map**, an **auditable 0–100 risk score**, and **3 checkable human review assertions**—no chat clutter, no black-box LLM vibes, and no repo install required.

**Live Demo:** https://pr-blast-radius-reviewer.vercel.app/

---

## Why BlastRadius vs. AI PR Bots (e.g., CodeRabbit)

| Dimension | CodeRabbit & AI PR Bots | **BlastRadius** |
| :--- | :--- | :--- |
| **Output format** | Long inline comment threads inside a linear diff | **Spatial dependency map** showing downstream blast paths in seconds |
| **Why it's flagged** | Black-box LLM opinion | **Deterministic 0–100 score** with auditable point breakdown per file |
| **Noise level** | High — dozens of style/nitpick comments | **Capped at 3 checkable human assertions** tied to specific files |
| **Setup & privacy** | GitHub App install, OAuth, repo permissions, paid seat | **Zero install, zero login, zero LLM required** — works offline or on any public PR URL |

---

## Core Features

- **Interactive Blast-Radius Map** — Deterministic tiered schematic (Tier 1 impacted callers → Tier 0 modified epicenter → Tier 2 verification tests) with horizontal intra-tier edge routing, click-to-trace highlighting, pan/zoom, and `ALL` / `MODIFIED` / `HIGH RISK` / `MISSING TESTS` filters.
- **Instant Demo Mode (3 Built-In Fixtures)** — Zero setup, immune to rate limits or Wi-Fi drops:
  - **PR #142** (`auth/jwt-session-refactor`) — `84/100 · HIGH RISK` (2 modified, 4 impacted, 1 missing test)
  - **PR #187** (`api/rate-limit-middleware`) — `58/100 · REVIEW REQUIRED` (2 modified, 2 impacted)
  - **PR #203** (`ui/csv-export-formatter`) — `19/100 · SAFE TO MERGE` (1 modified, 1 impacted)
- **Live Public GitHub PR Analysis** — Paste `owner/repo#123`, `owner/repo/pull/123`, or a public GitHub PR URL to analyze up to the 18 highest-risk files via `POST /api/analyze` with graceful fallback.
- **Auditable File Inspector & Checklist Export** — Key-value metrics, risk factor breakdown, unified diff excerpt, clickable `IMPORTS` / `REFERENCED BY` jumps, per-PR `localStorage` checklist persistence, and one-click **Copy as Markdown** export.
- **Keyboard & Responsive Ready** — `/` focuses file search, `Escape` resets selection/filters, and `<1024px` viewports switch cleanly via `TREE` / `MAP` / `INSPECTOR` tabs.

---

## Deterministic Risk Rubric (0–100)

| Signal | Rule | Max Points |
| :--- | :--- | :--- |
| **Critical Path Touched** | Matches `auth`, `security`, `token`, `jwt`, `payment`, `billing`, `checkout`, `schema`, `migration`, `env`, `config`, `middleware` | `+25` |
| **Downstream Fan-In** | `+6` pts per direct caller (`inDegree`) | `+25` |
| **Missing Test Coverage** | Source file modified without a matching `*.test.*` / `*.spec.*` update | `+20` |
| **Churn Magnitude** | `>100` LOC (`+8`), `>250` LOC (`+15`) | `+15` |
| **Interface / Signature Drift** | Modified exported symbols, types, or throw behavior in patch | `+15` |

Verdicts: **`0–34`** `SAFE TO MERGE` · **`35–69`** `REVIEW REQUIRED` · **`70–100`** `HIGH RISK`

---

## Local Setup

```bash
npm install
npm run typecheck
npm run lint
npm run build
npm run dev
```

*(On Windows PowerShell, use `npm.cmd` if `npm.ps1` is blocked by execution policy.)*

### Optional Environment Variables
Copy `.env.example` to `.env.local` if you want to raise GitHub REST API rate limits:
- `GITHUB_TOKEN=` — Optional PAT (lifts limit from `60` to `5,000` req/hr on live PR analysis).
- `GEMINI_API_KEY=` — Strictly optional; BlastRadius runs 100% deterministically without it.

---

## Tech Stack
- **Next.js 15** (App Router) + **React 19** + **TypeScript** (`strict: true`, `noUncheckedIndexedAccess: true`)
- **Tailwind CSS v4** + `Geist Mono` archival-cartographic design tokens
- **Custom SVG/HTML schematic canvas** (zero `@xyflow/react`, zero shadows/gradients/blur)
- **Native `fetch` GitHub REST API route** (`src/app/api/analyze/route.ts`)

Full specification: [PRD.md](./PRD.md)
