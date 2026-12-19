import {
  extractImportsFromPatch,
  isTestFilePath,
  parseDiffExcerpt,
  resolveRelativeImport,
  splitFilePath,
} from "@/lib/parser";
import type { RawGithubFile } from "@/lib/parser";
import type {
  ChecklistItem,
  DomainTag,
  FileChangeStatus,
  GraphEdge,
  GraphNode,
  PRAnalysis,
  RiskFactor,
  RiskLevel,
  TruncationMeta,
  Verdict,
} from "@/types/blast-radius";

export interface LivePrMeta {
  number: number;
  title: string;
  body: string | null;
  userLogin: string;
  headRef: string;
  headSha: string;
  repoSlug: string;
}

export interface BuildBlastGraphOptions {
  maxNodes?: number;
  includeAll?: boolean;
}

const DEFAULT_MAX_NODES = 35;

const GENERATED_PATTERN =
  /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|composer\.lock|dist\/|build\/|\.next\/|out\/|__snapshots__\/)|(?:\.min\.(?:js|css)|\.snap|\.map|\.generated\.[a-z]+)$/i;

const DOMAIN_PATTERNS: readonly { tag: DomainTag; pattern: RegExp }[] = [
  { tag: "auth", pattern: /(?:auth|jwt|token|session|oauth|rbac|security|middleware)/i },
  { tag: "billing", pattern: /(?:billing|payment|stripe|invoice|checkout|subscription)/i },
  { tag: "db", pattern: /(?:schema|migration|prisma|drizzle|sql|models?|repository)/i },
  { tag: "api", pattern: /(?:\/api\/|route\.ts|controller|handler|webhook|graphql)/i },
  { tag: "config", pattern: /(?:config|env|tsconfig|next\.config|package\.json|\.github\/)/i },
  { tag: "ui", pattern: /(?:components?\/|\.tsx$|\.jsx$|\.css$|styles?\/)/i },
];

const PYTHON_IMPORT_PATTERN =
  /^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/;

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeStatus(raw: string): FileChangeStatus {
  if (raw === "added" || raw === "removed" || raw === "renamed") {
    return raw;
  }
  return "modified";
}

function getDomainTags(filePath: string): DomainTag[] {
  const tags: DomainTag[] = [];
  if (isTestFilePath(filePath)) {
    tags.push("test");
  }
  for (const entry of DOMAIN_PATTERNS) {
    if (entry.pattern.test(filePath)) {
      tags.push(entry.tag);
    }
  }
  return tags.length > 0 ? tags : ["api"];
}

function extractPythonImports(patch?: string): string[] {
  if (!patch || patch.trim().length === 0) {
    return [];
  }
  const specs = new Set<string>();
  for (const rawLine of patch.split(/\r?\n/)) {
    if (
      rawLine.startsWith("@@") ||
      rawLine.startsWith("+++") ||
      rawLine.startsWith("---")
    ) {
      continue;
    }
    const content =
      rawLine.startsWith("+") || rawLine.startsWith("-") || rawLine.startsWith(" ")
        ? rawLine.slice(1)
        : rawLine;
    const match = content.match(PYTHON_IMPORT_PATTERN);
    const mod = match?.[1] ?? match?.[2];
    if (mod && mod.length > 0) {
      const normalized = mod.replace(/^\.+/, "").replace(/\./g, "/");
      if (normalized.length > 0) {
        specs.add(`${normalized}.py`);
      }
    }
  }
  return Array.from(specs);
}

function getVerdict(score: number): Verdict {
  if (score >= 70) return "HIGH RISK";
  if (score >= 35) return "REVIEW REQUIRED";
  return "SAFE TO MERGE";
}

function getRiskLevel(
  score: number,
  isTest: boolean,
  tags: readonly DomainTag[]
): RiskLevel {
  if (isTest) return "test";
  if (score >= 70) return "critical";
  if (score >= 35) return "caution";
  if (tags.includes("config") || tags.includes("db")) return "infra";
  return "safe";
}

function getStem(filePath: string): string {
  const { name } = splitFilePath(filePath);
  return name
    .replace(/\.(?:test|spec)\.[a-z0-9]+$/i, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .toLowerCase();
}

function normalizeTestOwnerDir(testDir: string): string {
  return testDir.replace(/\/?(?:__tests__|tests|spec)$/i, "") || ".";
}

function buildSourceTestMatches(
  rawFiles: readonly RawGithubFile[]
): Map<string, string[]> {
  const sourceFiles = rawFiles.filter(
    (f) => !isTestFilePath(f.filename) && !GENERATED_PATTERN.test(f.filename)
  );
  const testFiles = rawFiles.filter((f) => isTestFilePath(f.filename));

  const sourcesByStem = new Map<string, RawGithubFile[]>();
  for (const source of sourceFiles) {
    const stem = getStem(source.filename);
    const bucket = sourcesByStem.get(stem);
    if (bucket) {
      bucket.push(source);
    } else {
      sourcesByStem.set(stem, [source]);
    }
  }

  const matchedTestsBySource = new Map<string, string[]>();

  for (const testFile of testFiles) {
    const testStem = getStem(testFile.filename);
    const candidates = sourcesByStem.get(testStem);
    if (!candidates || candidates.length === 0) continue;

    const { directory: rawTestDir } = splitFilePath(testFile.filename);
    const ownerDir = normalizeTestOwnerDir(rawTestDir);

    // Prefer same-directory stem match first to avoid monorepo collisions
    const sameDirMatches = candidates.filter((candidate) => {
      const { directory: sourceDir } = splitFilePath(candidate.filename);
      return sourceDir === rawTestDir || sourceDir === ownerDir;
    });

    const chosen: RawGithubFile[] =
      sameDirMatches.length > 0
        ? sameDirMatches
        : candidates.length === 1
        ? candidates
        : [];

    for (const target of chosen) {
      const existing = matchedTestsBySource.get(target.filename);
      if (existing) {
        existing.push(testFile.filename);
      } else {
        matchedTestsBySource.set(target.filename, [testFile.filename]);
      }
    }
  }

  return matchedTestsBySource;
}

export function buildBlastGraph(
  prMeta: LivePrMeta,
  rawFiles: readonly RawGithubFile[],
  options: BuildBlastGraphOptions = {}
): PRAnalysis {
  const maxNodes = options.includeAll
    ? rawFiles.length
    : options.maxNodes ?? DEFAULT_MAX_NODES;
  const candidateIds = new Set<string>(rawFiles.map((f) => f.filename));

  const collapsedGenerated = rawFiles.filter((f) =>
    GENERATED_PATTERN.test(f.filename)
  ).length;

  const importsById = new Map<string, Set<string>>();
  const refsById = new Map<string, Set<string>>();
  const edgeEvidence = new Map<string, string>();

  for (const file of rawFiles) {
    importsById.set(file.filename, new Set<string>());
    refsById.set(file.filename, new Set<string>());
  }

  // 1. Direct import/reference edges extracted from patch lines (TS/JS + Python)
  for (const file of rawFiles) {
    if (GENERATED_PATTERN.test(file.filename)) continue;
    const specs = [
      ...extractImportsFromPatch(file.patch),
      ...extractPythonImports(file.patch),
    ];
    for (const spec of specs) {
      const target = resolveRelativeImport(file.filename, spec, candidateIds);
      if (!target || target === file.filename) continue;
      importsById.get(file.filename)?.add(target);
      refsById.get(target)?.add(file.filename);
      edgeEvidence.set(
        `${file.filename}->${target}`,
        `Patch imports "${spec}"`
      );
    }
  }

  // 2. Same-directory-first source ↔ test matching (global only when unambiguous)
  const matchedTestsBySource = buildSourceTestMatches(rawFiles);
  for (const [sourceId, testIds] of matchedTestsBySource.entries()) {
    for (const testId of testIds) {
      const key = `${testId}->${sourceId}`;
      if (!edgeEvidence.has(key)) {
        importsById.get(testId)?.add(sourceId);
        refsById.get(sourceId)?.add(testId);
        const { directory: sourceDir } = splitFilePath(sourceId);
        const { directory: testDir } = splitFilePath(testId);
        const matchKind =
          sourceDir === testDir || sourceDir === normalizeTestOwnerDir(testDir)
            ? "Same-directory stem match"
            : "Unambiguous stem match";
        edgeEvidence.set(key, `${matchKind} (${getStem(sourceId)})`);
      }
    }
  }

  // 3. Deterministic 0–100 risk scoring (generated/lockfiles down-weighted to 5)
  const scored = rawFiles.map((file) => {
    const changeStatus = normalizeStatus(file.status);
    const isGenerated = GENERATED_PATTERN.test(file.filename);
    const isTest = isTestFilePath(file.filename);
    const domainTags = getDomainTags(file.filename);
    const refs = Array.from(refsById.get(file.filename) ?? []);
    const hasMatchedTest =
      (matchedTestsBySource.get(file.filename)?.length ?? 0) > 0 ||
      refs.some((id) => isTestFilePath(id));
    const missingTest = !isTest && !isGenerated && !hasMatchedTest;

    const factors: RiskFactor[] = [];
    let score = 0;

    if (isGenerated) {
      score = 5;
      factors.push({
        label: "Generated / lockfile",
        points: 5,
        reason:
          "Down-weighted to prevent generated churn from masking code risk.",
      });
    } else {
      const highValueDomain = domainTags.some(
        (tag) =>
          tag === "auth" ||
          tag === "billing" ||
          tag === "db" ||
          tag === "config"
      );
      if (highValueDomain) {
        score += 25;
        factors.push({
          label: `Sensitive domain (${domainTags.join(", ")})`,
          points: 25,
          reason: `Touches critical domain path in ${file.filename}.`,
        });
      }
      if (refs.length > 0) {
        const fanIn = Math.min(25, refs.length * 6);
        score += fanIn;
        factors.push({
          label: `Downstream fan-in (${refs.length})`,
          points: fanIn,
          reason: `Referenced by ${refs.length} other file(s) in this PR.`,
        });
      }
      if (missingTest) {
        score += 20;
        factors.push({
          label: "Missing test coverage",
          points: 20,
          reason:
            "No matching *.test.* / *.spec.* / __tests__ update in PR.",
        });
      }
      const churn = file.additions + file.deletions;
      if (churn > 250) {
        score += 15;
        factors.push({
          label: "High churn",
          points: 15,
          reason: `${churn} lines changed (>250).`,
        });
      } else if (churn > 100) {
        score += 8;
        factors.push({
          label: "Moderate churn",
          points: 8,
          reason: `${churn} lines changed (>100).`,
        });
      }
      if (changeStatus === "removed" || changeStatus === "renamed") {
        score += 15;
        factors.push({
          label: `File ${changeStatus}`,
          points: 15,
          reason: "Removed or renamed paths frequently break callers.",
        });
      }
    }

    return {
      file,
      changeStatus,
      score: clamp(score),
      factors,
      isTest,
      isGenerated,
      domainTags,
      missingTest,
    };
  });

  scored.sort(
    (a, b) => b.score - a.score || a.file.filename.localeCompare(b.file.filename)
  );

  // 4. Cap rendered nodes (top 35 non-generated by default unless includeAll is true)
  const eligible = options.includeAll
    ? scored
    : scored.filter((entry) => !entry.isGenerated);
  const kept = eligible.slice(0, maxNodes);
  const keptIds = new Set<string>(kept.map((entry) => entry.file.filename));
  const totalScoreSum = kept.reduce((sum, entry) => sum + entry.score, 0);

  const nodes: GraphNode[] = kept.map((entry) => {
    const { directory, name } = splitFilePath(entry.file.filename);
    const scopedImports = Array.from(importsById.get(entry.file.filename) ?? [])
      .filter((id) => keptIds.has(id))
      .sort();
    const scopedRefs = Array.from(refsById.get(entry.file.filename) ?? [])
      .filter((id) => keptIds.has(id))
      .sort();

    return {
      id: entry.file.filename,
      name,
      directory,
      tier: entry.isTest
        ? 2
        : entry.file.additions === 0 && entry.file.deletions === 0
        ? 1
        : 0,
      role: entry.isTest ? "test-present" : "modified",
      riskLevel: getRiskLevel(entry.score, entry.isTest, entry.domainTags),
      riskScore: entry.score,
      linesAdded: entry.file.additions,
      linesDeleted: entry.file.deletions,
      totalLines: entry.file.changes,
      inDegree: scopedRefs.length,
      outDegree: scopedImports.length,
      blastShare:
        totalScoreSum > 0 ? Math.round((entry.score / totalScoreSum) * 100) : 0,
      summary: `${entry.changeStatus} file [${entry.domainTags.join(", ")}] with ${entry.file.additions + entry.file.deletions} lines changed${entry.missingTest ? " and no matching test update" : ""}.`,
      riskFactors: entry.factors,
      diff: parseDiffExcerpt(entry.file.patch, 24),
      imports: scopedImports,
      referencedBy: scopedRefs,
      changeStatus: entry.changeStatus,
      domainTags: entry.domainTags,
      isGenerated: entry.isGenerated,
      missingTest: entry.missingTest,
    };
  });

  const nodeById = new Map<string, GraphNode>(
    nodes.map((node) => [node.id, node])
  );
  const edges: GraphEdge[] = [];

  for (const node of nodes) {
    for (const targetId of node.imports) {
      const target = nodeById.get(targetId);
      if (!target) continue;
      const isTestEdge = node.role === "test-present";
      const isBreaks = !isTestEdge && target.riskScore >= 70;
      const evidence =
        edgeEvidence.get(`${node.id}->${targetId}`) ?? "Relative import edge";

      edges.push({
        id: `edge-${node.id}->${targetId}`,
        source: node.id,
        target: targetId,
        kind: isTestEdge ? "tests" : isBreaks ? "breaks" : "import",
        riskLevel: isTestEdge
          ? "test"
          : isBreaks
          ? "critical"
          : target.riskLevel,
        evidence,
      });
    }
  }

  const peak = nodes.reduce((max, node) => Math.max(max, node.riskScore), 0);
  const topThree = nodes.slice(0, Math.min(3, nodes.length));
  const avgTop =
    topThree.length > 0
      ? topThree.reduce((sum, node) => sum + node.riskScore, 0) / topThree.length
      : 0;
  const overallScore = clamp(peak * 0.65 + avgTop * 0.35);

  const truncation: TruncationMeta = {
    totalFiles: rawFiles.length,
    shownNodes: nodes.length,
    truncated: nodes.length < rawFiles.length,
    collapsedGenerated,
  };

  const checklist: ChecklistItem[] = nodes.slice(0, 3).map((node, index) => ({
    id: `chk-${prMeta.number}-${index + 1}`,
    text: `Verify ${node.id} (${node.riskScore}/100): confirm callers and edge cases before merge.`,
    fileId: node.id,
    severity:
      node.riskScore >= 70
        ? "critical"
        : node.riskScore >= 35
        ? "caution"
        : "safe",
    checked: false,
  }));

  const filesModified = nodes.filter((n) => n.role === "modified").length;
  const filesImpacted = nodes.filter((n) => n.role === "impacted").length;

  return {
    id: `gh-${prMeta.repoSlug.replace("/", "-")}-${prMeta.number}`,
    repoSlug: prMeta.repoSlug,
    prNumber: prMeta.number,
    title: prMeta.title,
    author: prMeta.userLogin,
    branch: prMeta.headRef,
    source: "github",
    overallScore,
    verdict: getVerdict(overallScore),
    estimatedReviewMins: Math.max(
      1,
      Math.min(
        45,
        Math.ceil(
          nodes.reduce((sum, n) => sum + n.linesAdded + n.linesDeleted, 0) / 35
        )
      )
    ),
    filesModified,
    filesImpacted,
    summary: truncation.truncated
      ? `Showing top ${truncation.shownNodes} of ${truncation.totalFiles} files (${truncation.collapsedGenerated} generated/lockfiles collapsed).`
      : `Analyzed all ${truncation.totalFiles} changed files from PR #${prMeta.number}.`,
    nodes,
    edges,
    checklist,
    headSha: prMeta.headSha,
    truncation,
  };
}
