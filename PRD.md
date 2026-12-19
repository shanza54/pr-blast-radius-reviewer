# Product Requirements Document (PRD): BlastRadius

**Document Version:** 2.0 (Master Specification — Single Source of Truth)
**Status:** Locked & Ready for MVP Build
**Project Scope:** Hackathon MVP (V1) → Production Roadmap (V2)
**Design Aesthetic:** Archival-Cartographic Workbench (Warm Parchment Blueprint)

---

## 1. Core Purpose & Vision

**BlastRadius** is a precision code-review workbench that visualizes the **downstream impact** of a Pull Request before an engineer hits **Merge**.

Instead of reading a flat line-by-line diff—or chatting with another generic AI code summarizer—a reviewer pastes a Pull Request identifier (or selects a realistic fixture) and immediately sees an **interactive Blast-Radius Dependency Map**, a deterministic **Risk Score (0–100)**, and a **3-Bullet Human Review Checklist** highlighting silent assumptions, broken callers, and architectural drift.

### What BlastRadius IS
- A **deterministic + AI-assisted impact analyzer** that maps *what changed* to *what could break*.
- A **calm, archival-cartographic engineering workbench** designed for rapid, high-confidence human judgment.
- A **3-minute demoable MVP** that works reliably both offline (curated fixtures) and online (public GitHub PRs).

### What BlastRadius IS NOT
- **Not a generic AI chatbot.** There is no free-form chat sidebar, prompt box, or conversational filler.
- **Not a full IDE or code editor.** It is strictly read-only inspection, triage, and review checklist export.
- **Not a generic purple/blue dark-mode SaaS dashboard.** Every surface, line, font, and risk token obeys Section 6 (Design System).

---

## 2. Why We Are Building This (Market Problem)

Across developer communities in 2026, engineering teams face a rapidly worsening bottleneck:

1. **AI writes code faster than humans can understand it.** Engineers and tech leads report "vibe-coded" PRs slipping into main branches with plausible-looking diffs that silently introduce unguarded assumptions, missing validation, or architectural drift.
2. **Line-by-line diffs hide system-wide risk.** A 12-line refactor in `auth/token.ts` looks harmless in isolation—until it silently breaks `checkout/route.ts`, `billing/webhook.ts`, and `middleware.ts` three directories away.
3. **Review fatigue kills quality.** Teams drowning in PR volume skim AI-generated boilerplate and miss the 2–3 lines that actually cause a production outage.
4. **Generic LLM summaries fail on trust.** Asking a chatbot "is this PR safe?" produces vague, verbose prose with no verifiable proof. Engineers need **exact dependency paths, deterministic metrics, and checkable assertions**.

**Our Thesis:** If a tool maps the exact blast radius of a PR visually and forces the reviewer to verify just 3 high-signal human checks, teams catch real production bugs in under 2 minutes without slowing down delivery.

---

## 3. Who We Are Building For (Target Users & Jobs-to-be-Done)

### Primary Persona: The Overloaded Tech Lead / Senior Engineer
- **Context:** Reviews 8–15 PRs a day (many written with AI coding assistants) while trying to ship their own work.
- **Pain:** Doesn't have time to mentally trace every import/export across the codebase to see what a small diff breaks.
- **Job-to-be-Done:** *"Show me in 10 seconds which files are actually at risk, why they're flagged, and give me 3 specific things to verify before I approve."*

### Secondary Persona: Indie Developer / Hackathon Judge / Open-Source Maintainer
- **Context:** Auditing unfamiliar code or reviewing contributor PRs quickly.
- **Pain:** Needs immediate spatial clarity on repo structure and change severity without cloning the repo locally.
- **Job-to-be-Done:** *"Let me click through a PR visually and immediately understand whether this change is contained or dangerous."*

---

## 4. Core Functionality & Feature Specifications

### 4.1 Feature Matrix (Strict V1 Scope Guardrail)

| Priority | Feature | Included in V1 (MVP) | Deferred to V2 |
| :--- | :--- | :--- | :--- |
| **P0** | Archival-Cartographic 3-Column Workbench | Yes | — |
| **P0** | Built-in Demo Mode (3 Realistic PR Fixtures) | Yes | — |
| **P0** | Interactive 2D Blast-Radius Dependency Map | Yes | 3D / WebGL Mode |
| **P0** | Deterministic Static Import & Risk Scoring Engine | Yes | Full AST Multi-Repo Tracing |
| **P0** | Right-Side File Inspector & Diff Excerpt Viewer | Yes | Inline PR Comment Threading |
| **P0** | 3-Bullet Human Review Checklist + Markdown Export | Yes | Auto-post via GitHub App |
| **P1** | Live Public GitHub PR URL Ingestion (REST API) | Yes (with graceful fallback) | Private Repo OAuth / SSO |
| **P1** | Optional LLM Deep-Assumption Pass (Structured JSON) | Yes (strictly optional, never blocks app) | Fine-tuned Custom Models |
| **P2** | Risk Layer Filters (All / Modified / Critical / Tests) | Yes | Team Policy-as-Code Builder |
| **Out** | Free-form Chat, Auth/Login, Database, Billing | No | V2 |

### 4.2 Detailed User Flows

#### Flow A: Instant Demo Mode (Zero Setup, Zero Network Risk)
1. User opens BlastRadius.
2. App loads immediately into **Fixture #1: `auth-jwt-refactor` (PR #142 — High Risk, Score 84/100)**—no empty landing page, no onboarding modal, no login wall.
3. User can switch between 3 curated, deeply realistic PR fixtures from the left sidebar switcher:
   - **PR #142 · `auth/jwt-session-refactor`** — *High Risk (84/100)*: Innocent-looking refactor of token expiry validation silently breaks `checkout/route.ts`, `billing/webhook.ts`, and `session.ts`; zero test updates.
   - **PR #187 · `api/rate-limit-middleware`** — *Caution (58/100)*: AI-generated rate limiter switches from shared Redis key to in-memory Map, creating silent multi-instance drift across edge routes.
   - **PR #203 · `ui/csv-export-formatter`** — *Safe (19/100)*: Contained utility change with matching unit test coverage and zero downstream breaking imports.

#### Flow B: Live Public GitHub PR Ingestion
1. User pastes a public PR reference (e.g., `owner/repo/pull/123` or a full PR link) into the recessed input in the left sidebar and presses **Enter** (or clicks **Analyze**).
2. Client validates the format locally before calling the backend route `/api/analyze`.
3. Backend fetches PR metadata, changed files list, and patch diffs via the GitHub REST API (with optional `GITHUB_TOKEN` env var for higher rate limits).
4. Static analyzer parses `import`/`require`/`export` relationships from changed patches and constructs the dependency graph (`nodes[]`, `edges[]`), deterministic `riskScore`, and 3-bullet `checklist[]`.
5. **Graceful Degradation (Critical Anti-Break Rule):**
   - If GitHub API returns `403` (rate limit), `404` (private/invalid PR), network error, or timeout (>8s), the UI displays a crisp, inline archival notice banner inside the canvas header (never a crash or blank screen) and lets the user keep exploring the active fixture with one click.
   - If no LLM API key is configured, the deterministic static engine **still computes 100% of the score, graph, diagnosis, and 3-bullet checklist**. AI is purely an enhancement layer, never a single point of failure.

#### Flow C: Interactive Graph Inspection
1. Center viewport displays the **Blast-Radius Dependency Map**:
   - **Tier 0 (Epicenter):** Directly modified files (outlined in bold `#33301F` `1.5px` stroke, subtle `#F6F1E0` highlight fill).
   - **Tier 1 (Direct Callers / Downstream Impact):** Files that import or depend on modified files.
   - **Tier 2 (Tests / Verification Nodes):** Matching unit/integration test files—highlighted in `#7A5580` (plum) or dashed outline if *missing / untouched*.
2. Interactions:
   - **Click any node:** Highlights that node and all its direct incoming/outgoing blast edges (dims unrelated nodes to 35% opacity), updates the active row in the left tree, and populates the right Inspector Panel.
   - **Hover any node:** Shows a minimal inline status cue (file name + degree + risk score) without floating blurred tooltips.
   - **Pan & Zoom:** Mouse wheel zoom, click-drag pan, plus crisp `+`, `-`, and `Reset` square buttons pinned in the bottom-right corner of the canvas.
   - **Filter chips (top-left of canvas):** `ALL`, `MODIFIED`, `HIGH RISK`, `MISSING TESTS`.
   - **Keyboard navigation:** `/` focuses search input; `Escape` resets active selection / filters.

#### Flow D: Right Inspector & Review Checklist Export
1. Shows **PR Overview** when no specific file is selected (overall verdict, score breakdown bar, full 3-bullet checklist, and **Copy Markdown PR Comment** button).
2. Shows **File Inspector** when a node or tree item is selected:
   - Uppercase directory breadcrumb (e.g., `SRC / AUTH /`)
   - File name heading + concise 1–2 sentence risk diagnosis
   - Hairline key-value stats table: `Lines changed`, `Out-degree · imports`, `In-degree · dependents`, `Blast share`, `Test status`
   - Compact **Unified Diff Excerpt** (additions in soft sage wash, deletions in soft terracotta wash, monospace)
   - **`IMPORTS`** & **`REFERENCED BY`** clickable lists (clicking jumps focus directly to that node on the map and in the tree)
   - **3-Bullet Human Review Checklist** pinned at the bottom with interactive checkboxes + **Copy as Markdown** button (shows `Copied` state for 2s).

---

## 5. Deterministic Risk Scoring Rubric (0–100)

The static engine calculates a transparent, reproducible score so judges can verify *why* a PR is flagged—never a black-box guess:

| Signal | Weight / Rule | Max Points |
| :--- | :--- | :--- |
| **Critical Path Touched** | File matches `auth`, `security`, `token`, `jwt`, `payment`, `billing`, `checkout`, `schema`, `migration`, `env`, `config`, `middleware` | `+25` |
| **Downstream Fan-In (In-Degree)** | `+6` pts per directly impacted caller file (capped) | `+25` |
| **Missing Test Coverage** | Source file modified with no corresponding `*.test.*` / `*.spec.*` file updated in the PR | `+20` |
| **Change Magnitude (Churn)** | `> 100` LOC changed (`+8`), `> 250` LOC changed (`+15`) | `+15` |
| **Interface / Signature Drift** | Exported function/type signature, return shape, or error-throw behavior modified in patch | `+15` |

**Verdict Thresholds:**
- **`0–34` · SAFE (`#3F6B52` Sage Green):** Contained change, minimal downstream fan-in, tests updated.
- **`35–69` · CAUTION (`#8A7A2A` Ochre):** Moderate coupling or missing tests; targeted human check advised.
- **`70–100` · HIGH RISK (`#8A4B2A` Terracotta):** Critical path modified, high blast radius, or broken downstream contract.

*Score is clamped to `[0, 100]`. Every point contributed is surfaced inside the File Inspector's risk breakdown so the score is 100% auditable.*

---

## 6. Design System (Archival-Cartographic Workbench)

Inspired by vintage printed architectural blueprints and field-survey ledgers. **Absolute rule: zero purple/blue SaaS gradients, zero dark-mode clichés, zero drop shadows, zero glassmorphism blur.**

### 6.1 Exact Color Palette

| Role | Token | Hex | RGB |
| :--- | :--- | :--- | :--- |
| **Main Canvas & Recessed Inputs** | `--bg-canvas` | `#DDD3B4` | `rgb(221, 211, 180)` |
| **Left & Right Sidebar Surfaces** | `--bg-panel` | `#E9E1C8` | `rgb(233, 225, 200)` |
| **Highlight / Selected Card Fill** | `--bg-highlight` | `#F6F1E0` | `rgb(246, 241, 224)` |
| **Selected Tree Row Wash** | `--bg-selected-row` | `#CFC4A1` | `rgb(207, 196, 161)` |
| **Hairline Borders & Dividers** | `--border-hairline` | `#BFB493` | `rgb(191, 180, 147)` |
| **Strong Active Outline / Ink Stroke** | `--border-strong` | `#33301F` | `rgb(51, 48, 31)` |
| **Primary Ink** | `--ink-primary` | `#33301F` | `rgb(51, 48, 31)` |
| **Secondary Ink** | `--ink-secondary` | `#6B6448` | `rgb(107, 100, 72)` |
| **Tertiary Ink (Micro-Labels / Counts)** | `--ink-tertiary` | `#9A9270` | `rgb(154, 146, 112)` |

**Earth-Tone Semantic & Category Swatches (`7×7px`, `1px` radius):**
- **Critical / High Blast (`src/auth`, `billing`):** `#8A4B2A` (Terracotta / Burnt Sienna)
- **Safe / Low Risk (`server/`, utilities):** `#3F6B52` (Forest / Sage Green)
- **Caution / Drift (`middleware/`, `config`):** `#8A7A2A` (Ochre / Antique Olive-Gold)
- **Shared / Core Infrastructure (`lib/`, `types`):** `#4A5F88` (Slate Blue — tiny marker only, never background/theme)
- **Tests & Specs (`tests/`, `*.spec.*`):** `#7A5580` (Muted Plum / Mauve)

**Diff Line Washes (Subtle, Parchment-Compatible):**
- Addition background: `rgba(63, 107, 82, 0.12)` · prefix ink `#2F533E`
- Deletion background: `rgba(138, 75, 42, 0.12)` · prefix ink `#723A1E`

### 6.2 Typography
- **Font Family (Entire App Shell):** `"Geist Mono", "Geist Mono Variable", ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace`
  - Loaded cleanly via Google Fonts or `next/font/google` (`Geist_Mono`), with immediate system monospace fallback so zero layout shift occurs offline.
- **Scale & Weight:**
  - App Title (`BlastRadius`): `13.5px`, weight `600`, letter-spacing `0.01em`
  - KPI Numerals (`FILES`, `IMPACTED`, `RISK`): `15px`, weight `500`, `tabular-nums`
  - Body / Descriptions: `12px`, weight `400`, line-height `1.55`
  - Tree Items & Search Input: `11.5px` (weight `600` for directories, `400` for files)
  - Metadata / Code Diffs: `10.5px`, line-height `1.5`
  - Uppercase Micro-Labels (`FILES`, `IMPACTED`, `RISK SCORE`, `IMPORTS`, `REFERENCED BY`, `CHECKLIST`): `9px`, weight `600`, letter-spacing `0.08em`, color `#9A9270`

### 6.3 Geometry, Borders & Elevation
- **Elevation:** `box-shadow: none` everywhere. Zero blur filters. Zero gradients.
- **Border Radius:**
  - Panels, containers, dividers, inspector cards: `0px`
  - `7×7px` category/risk swatch squares: `1px`
  - Buttons, inputs, graph node cards: `2px–3px`
- **Grid Background on Center Canvas:** Subtle `1px` architectural dot/crosshair drafting grid (`rgba(154, 146, 112, 0.22)`) on `#DDD3B4` so the map genuinely feels like drafting paper.
- **Scrollbars:** Custom `6px` slim vertical scrollbar with `#BFB493` thumb and transparent track inside left/right panels only.

### 6.4 Layout Wireframe (`100vw × 100vh`, Zero Page Scroll)

```
+-----------------------+----------------------------------------+-------------------------+
| LEFT SIDEBAR (260px)  | CENTER VIEWPORT (flex-1, #DDD3B4)      | RIGHT INSPECTOR (340px) |
| bg: #E9E1C8           | Subtle drafting grid                   | bg: #E9E1C8             |
| border-r: #BFB493     |                                        | border-l: #BFB493       |
+-----------------------+----------------------------------------+-------------------------+
| BlastRadius           | [ALL] [MODIFIED] [HIGH RISK] [TESTS]   | SRC / AUTH /            |
| PR #142 · acme/app    |                                        | token.ts                |
| [Paste PR URL / Go ]  |      (checkout/route.ts)               | Concise risk diagnosis  |
| [Sample PR Switcher]  |            |                           | ----------------------- |
+-----------------------+            | (terracotta hairline)     | Lines changed     +42/-18 |
| 06     05      84/100 |            v                           | Out-degree            3 |
| FILES  IMPACT  RISK   |   [[ auth/token.ts ]] ---> (session)   | In-degree             4 |
+-----------------------+            |                           | Blast share         68% |
| [Search files...   /] |            v                           | ----------------------- |
+-----------------------+    (token.test.ts - missing)           | DIFF EXCERPT            |
| ▾ src/                |                                        | - if (exp < now) ...    |
|   ■ auth/token.ts  84 |                                        | + if (exp <= now)...    |
|   ■ session.ts     62 |                                        | ----------------------- |
| ▾ checkout/           |                                        | IMPORTS (3)             |
|   ■ route.ts       78 |                                        | REFERENCED BY (4)       |
| ▾ tests/              |                                        | ----------------------- |
|   ■ token.test.ts  -- |                          [+] [-] [RST] | REVIEW CHECKLIST (3)    |
|                       |                                        | [ ] Check expired JWT   |
|                       |                                        | [Copy as Markdown]      |
+-----------------------+----------------------------------------+-------------------------+
```

### 6.5 Responsive & Accessibility Guardrails
- Minimum contrast ratio >= `4.5:1` for primary text (`#33301F` on `#E9E1C8` and `#DDD3B4` exceeds `9:1` contrast).
- Semantic colors are **always paired with text labels or icons** (`HIGH`, `CAUTION`, `SAFE`, `MISSING`), never color alone.
- On narrow viewports (`< 1024px`), sidebars collapse into crisp tab toggles (`Tree` / `Map` / `Inspector`) so nothing overlaps or clips.

---

## 7. Technical Architecture & How We Will Build It

### 7.1 Chosen Stack (Optimized for Reliability & Zero Breakage)
- **Framework:** Next.js 15 (App Router) + TypeScript (strict mode)
- **Styling:** Tailwind CSS + CSS Custom Properties (`globals.css` design tokens)
- **Interactive Graph:** Custom **SVG Schematic Graph Engine** (with React state for pan/zoom/highlight/focus) OR `@xyflow/react` — **Decision:** Use **`@xyflow/react` only if installed cleanly; otherwise prefer a lightweight deterministic SVG+HTML schematic canvas** with zero third-party layout bugs, crisp vector hairlines, instant pan/zoom, and guaranteed archival styling. *(For maximum hackathon reliability and zero library CSS fighting, we recommend starting with a clean, purpose-built SVG/HTML interactive schematic canvas inside Next.js — or installing `@xyflow/react` strictly with custom parchment node components.)*
- **Icons:** `lucide-react` (thin `1.25px` stroke width to match hairline drafting ink)
- **API & Parsing:** Next.js Route Handler (`/api/analyze`) calling GitHub REST API with `fetch` (zero heavy SDK bloat) + deterministic import/risk parser
- **Persistence:** None needed for V1 (fixtures bundled locally in TypeScript; live PR results held in React state + optional `localStorage` for checklist ticks).

### 7.2 Project File Structure (`blast-radius/`)

```text
Hackathon/
├── PRD.md                           # This master specification
├── package.json
├── next.config.ts
├── tsconfig.json
├── tailwind.config.ts
└── src/
    ├── app/
    │   ├── layout.tsx               # Loads Geist Mono + metadata
    │   ├── globals.css              # Exact parchment CSS tokens & scrollbars
    │   ├── page.tsx                 # Full-viewport 3-column Workbench shell
    │   └── api/
    │       └── analyze/
    │           └── route.ts         # GitHub PR fetcher + analyzer endpoint
    ├── types/
    │   └── blast-radius.ts          # Shared TypeScript interfaces & contracts
    ├── data/
    │   └── fixtures.ts              # 3 curated realistic PR fixtures
    ├── lib/
    │   ├── parser.ts                # PR URL parser + import/export extractor
    │   ├── risk-engine.ts           # Deterministic 0–100 rubric + checklist builder
    │   ├── layout-engine.ts         # Deterministic tiered X/Y node positioning
    │   └── markdown-export.ts       # Formats PR review comment for clipboard
    └── components/
        ├── Workbench.tsx            # Client state coordinator (selected node, filter, PR)
        ├── LeftSidebar.tsx          # Header, PR input/switcher, KPI strip, search, tree
        ├── BlastMap.tsx             # Interactive #DDD3B4 schematic SVG/HTML graph canvas
        ├── RightInspector.tsx       # File details, risk breakdown, diff, imports, checklist
        └── RiskSwatch.tsx           # 7x7px earth-tone category square component
```

### 7.3 Core TypeScript Data Models (`src/types/blast-radius.ts`)

```ts
export type RiskLevel = 'safe' | 'caution' | 'critical' | 'test' | 'infra';

export interface DiffLine {
  type: 'context' | 'add' | 'del';
  content: string;
  lineNo?: number;
}

export interface RiskFactor {
  label: string;
  points: number;
  reason: string;
}

export interface GraphNode {
  id: string;                 // Relative file path, e.g., "src/auth/token.ts"
  name: string;               // Filename, e.g., "token.ts"
  directory: string;          // e.g., "src/auth"
  tier: 0 | 1 | 2;            // 0 = modified, 1 = impacted caller, 2 = test/spec
  role: 'modified' | 'impacted' | 'test-present' | 'test-missing';
  riskLevel: RiskLevel;
  riskScore: number;          // 0–100 per file
  linesAdded: number;
  linesDeleted: number;
  totalLines: number;
  inDegree: number;           // Count of files referencing this node
  outDegree: number;          // Count of files imported by this node
  blastShare: number;         // % of PR impact touching this file
  summary: string;            // 1–2 sentence diagnosis
  riskFactors: RiskFactor[];  // Auditable score breakdown
  diff: DiffLine[];           // Compact excerpt (max 24 lines)
  imports: string[];          // IDs of outgoing dependencies
  referencedBy: string[];     // IDs of incoming dependents
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'import' | 'breaks' | 'tests' | 'missing-test';
  riskLevel: RiskLevel;
  label?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  fileId: string;
  severity: 'critical' | 'caution' | 'safe';
  checked: boolean;
}

export interface PRAnalysis {
  id: string;
  repoSlug: string;           // e.g., "acme/commerce-api"
  prNumber: number;
  title: string;
  author: string;
  branch: string;
  source: 'fixture' | 'github';
  overallScore: number;       // 0–100
  verdict: 'SAFE TO MERGE' | 'REVIEW REQUIRED' | 'HIGH RISK';
  estimatedReviewMins: number;
  filesModified: number;
  filesImpacted: number;
  summary: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  checklist: ChecklistItem[];
}
```

### 7.4 API Contract (`POST /api/analyze`)
- **Request Body:** `{ prInput: string }` (e.g., `"vercel/next.js/pull/12345"` or `"owner/repo#123"` or full PR URL).
- **Success Response (`200 OK`):** `{ ok: true, data: PRAnalysis }`
- **Handled Failure Response (`400` / `404` / `429` / `502`):**
  ```json
  {
    "ok": false,
    "code": "RATE_LIMITED | NOT_FOUND | INVALID_INPUT | UPSTREAM_ERROR",
    "message": "Human-readable archival error message explaining what happened."
  }
  ```
- **Environment Variables (All Optional for V1):**
  - `GITHUB_TOKEN` — Optional PAT to lift GitHub REST API rate limit from 60 to 5,000 req/hr.
  - `GEMINI_API_KEY` — Optional key for future structured JSON assumption pass; **app must run 100% cleanly without it**.

### 7.5 Anti-Breakage Engineering Rules
1. **Strict TypeScript:** Zero `any` types on core data models so UI and engine never fall out of sync.
2. **Fixture-First Boot:** Initial render uses pure bundled TypeScript fixtures (`fixtures.ts`) — guaranteed instant paint, zero hydration mismatch, zero blank screens.
3. **Deterministic Graph Layout:** `layout-engine.ts` computes non-overlapping `(x, y)` coordinates strictly by tier (`0 = center`, `1 = outer ring / flanking columns`, `2 = bottom/right verification tier`) — never random force physics that jitter or overlap nodes on screen.
4. **Input Validation & Bounds:** Truncate overly large PRs gracefully (analyze top 18 highest-risk files and show a crisp `"+N lower-risk files truncated"` notice) so giant PRs never freeze the browser.
5. **Clipboard Fallback:** Provide a clean fallback copy method if `navigator.clipboard` is restricted in non-HTTPS environments.

---

## 8. Build Phases & Execution Checklist

We will build sequentially, verifying each milestone before moving to the next:

- **Phase 1 — Scaffold & Design Tokens:** Initialize Next.js/TS project (or zero-setup standalone prototype if requested first), configure `Geist Mono`, write exact parchment CSS tokens in `globals.css`.
- **Phase 2 — Data Models & Fixtures:** Implement `blast-radius.ts` types + 3 rich, realistic PR fixtures in `fixtures.ts` (`PR #142`, `PR #187`, `PR #203`).
- **Phase 3 — Layout & Core 3-Column Workbench:** Build `LeftSidebar`, `BlastMap` (with deterministic tiered layout, pan/zoom, click/hover highlight, filter chips), and `RightInspector` (metrics, diff excerpt, `IMPORTS`/`REFERENCED BY`, checklist, Markdown export).
- **Phase 4 — Static Analyzer & Live GitHub API Route:** Implement `parser.ts`, `risk-engine.ts`, and `/api/analyze/route.ts` with full error handling and graceful fallback banner.
- **Phase 5 — Polish & End-to-End QA:** Verify keyboard shortcuts (`/` search, `Esc` reset), responsive tablet/mobile tabs, zero console errors, contrast checks, and rehearse the 3-minute demo script.

---

## 9. 3-Minute Hackathon Demo Script

1. **The Hook (20s):** *"AI coding tools let teams ship PRs 5× faster—but line-by-line diffs hide what breaks downstream. BlastRadius replaces generic chat summaries with an instant impact map."*
2. **The Epicenter (45s):** Point to the **archival-cartographic workbench** on `PR #142 (auth/jwt-session-refactor)`—call out the `84/100 HIGH RISK` score, `06` modified files, `05` impacted downstream files, and zero missing-test blind spots.
3. **The Reveal (65s):** Click `auth/token.ts` → watch the terracotta hairline edges trace directly to `checkout/route.ts` and the missing `token.test.ts`. Click `checkout/route.ts` in `REFERENCED BY` to show the exact broken assumption in the diff.
4. **The Action & Payoff (50s):** Tick the **3-Bullet Human Review Checklist**, click **Copy as Markdown** (ready to paste directly into GitHub), switch to `PR #203` to contrast a clean `19/100 SAFE` PR, and close with the V2 roadmap (GitHub Action merge-gate).

---

## 10. V2 Post-Hackathon Roadmap
- **GitHub App & Webhook:** Automatically posts the Blast-Radius summary + 3-bullet checklist on every new PR.
- **True AST Cross-File Call Graph:** Tree-sitter parsing across full TypeScript, Python, and Go repositories (not just PR patches).
- **Policy-as-Code Gates:** Team rules (e.g., auto-block merge if `billing/` changes with no test update).
- **Optional LLM Assumption Audit:** Structured JSON verification pass flagging subtle business-logic flaws.
- **Historical Drift Analytics:** Track PR risk trends and AI-assisted churn over time.
