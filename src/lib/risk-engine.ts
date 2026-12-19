import {
  buildDependencyMaps,
  detectSignatureDrift,
  isTestFilePath,
  parseDiffExcerpt,
  splitFilePath,
} from "@/lib/parser";
import type { RawGithubFile } from "@/lib/parser";
import type {
  ChecklistItem,
  GraphEdge,
  GraphNode,
  NodeRole,
  NodeTier,
  PRAnalysis,
  RiskFactor,
  RiskLevel,
  Verdict,
} from "@/types/blast-radius";

export interface RawGithubPrMeta {
  number: number;
  title: string;
  body: string | null;
  userLogin: string;
  headRef: string;
  repoSlug: string;
}

const MAX_ANALYZED_FILES = 18;

const CRITICAL_PATH_PATTERN =
  /(?:auth|security|token|jwt|payment|billing|checkout|schema|migration|env|config|middleware)/i;

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getVerdict(score: number): Verdict {
  if (score >= 70) return "HIGH RISK";
  if (score >= 35) return "REVIEW REQUIRED";
  return "SAFE TO MERGE";
}

function getRiskLevel(
  score: number,
  isTest: boolean,
  isInfra: boolean
): RiskLevel {
  if (isTest) return "test";
  if (score >= 70) return "critical";
  if (score >= 35) return "caution";
  if (isInfra) return "infra";
  return "safe";
}

function isInfraPath(filePath: string): boolean {
  return /(?:^|\/)(?:types|config|lib\/env|constants|schemas?)(?:\/|\.)/i.test(
    filePath
  );
}

function getStem(fileName: string): string {
  return fileName
    .replace(/\.(?:test|spec)\.[a-z0-9]+$/i, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .toLowerCase();
}

function hasMatchingTestFile(
  sourceFile: RawGithubFile,
  allTestStems: ReadonlySet<string>,
  referencedBy: readonly string[]
): boolean {
  if (isTestFilePath(sourceFile.filename)) return true;

  const { name } = splitFilePath(sourceFile.filename);
  const stem = getStem(name);
  if (allTestStems.has(stem)) return true;

  return referencedBy.some((refId) => isTestFilePath(refId));
}

function computeFileScore(
  file: RawGithubFile,
  inDegree: number,
  missingTest: boolean,
  hasDrift: boolean
): { score: number; factors: RiskFactor[] } {
  const factors: RiskFactor[] = [];
  let score = 0;

  if (CRITICAL_PATH_PATTERN.test(file.filename)) {
    score += 25;
    factors.push({
      label: "Critical path touched",
      points: 25,
      reason: `Matches sensitive path pattern in ${file.filename}.`,
    });
  }

  if (inDegree > 0) {
    const fanInPoints = Math.min(25, inDegree * 6);
    score += fanInPoints;
    factors.push({
      label: `Downstream fan-in (${inDegree})`,
      points: fanInPoints,
      reason: `Referenced directly by ${inDegree} file${inDegree === 1 ? "" : "s"} inside this PR graph.`,
    });
  }

  if (missingTest && !isTestFilePath(file.filename)) {
    score += 20;
    factors.push({
      label: "Missing test coverage",
      points: 20,
      reason: "No corresponding *.test.* or *.spec.* file was updated in this PR.",
    });
  }

  const churn = file.additions + file.deletions;
  if (churn > 250) {
    score += 15;
    factors.push({
      label: "Churn magnitude",
      points: 15,
      reason: `${churn} lines changed (>250 LOC threshold).`,
    });
  } else if (churn > 100) {
    score += 8;
    factors.push({
      label: "Churn magnitude",
      points: 8,
      reason: `${churn} lines changed (>100 LOC threshold).`,
    });
  }

  if (hasDrift) {
    score += 15;
    factors.push({
      label: "Interface / signature drift",
      points: 15,
      reason: "Patch modifies exported symbols, types, or throw behavior.",
    });
  }

  return { score: clampScore(score), factors };
}

function buildNodeSummary(
  file: RawGithubFile,
  inDegree: number,
  missingTest: boolean,
  hasDrift: boolean
): string {
  const parts: string[] = [];
  if (CRITICAL_PATH_PATTERN.test(file.filename)) {
    parts.push("Touches a critical runtime path");
  } else if (isTestFilePath(file.filename)) {
    parts.push("Verification test suite file");
  } else {
    parts.push(`Modified ${file.status} module`);
  }

  if (hasDrift) {
    parts.push("with exported signature or error-path changes");
  }
  if (inDegree > 0) {
    parts.push(`and ${inDegree} direct downstream dependent${inDegree === 1 ? "" : "s"}`);
  }
  if (missingTest && !isTestFilePath(file.filename)) {
    parts.push("without an accompanying test update");
  }

  return `${parts.join(" ")}.`;
}

function buildChecklist(nodes: readonly GraphNode[]): ChecklistItem[] {
  const ranked = [...nodes].sort((a, b) => b.riskScore - a.riskScore);
  const items: ChecklistItem[] = [];

  for (let i = 0; i < ranked.length && items.length < 3; i += 1) {
    const node = ranked[i];
    if (!node) continue;

    const severity: ChecklistItem["severity"] =
      node.riskScore >= 70
        ? "critical"
        : node.riskScore >= 35
        ? "caution"
        : "safe";

    let text: string;
    if (node.role === "test-present") {
      text = `Confirm updated assertions in ${node.id} cover boundary cases and new behavior.`;
    } else if (node.riskFactors.some((f) => f.label === "Interface / signature drift")) {
      text = `Verify all callers of ${node.id} remain compatible with changed exports or throw behavior.`;
    } else if (node.riskFactors.some((f) => f.label === "Missing test coverage")) {
      text = `Add or confirm unit test coverage for ${node.id} before merging (+${node.linesAdded}/-${node.linesDeleted} LOC).`;
    } else {
      text = `Review diff and runtime assumptions in ${node.id} (risk ${node.riskScore}/100).`;
    }

    items.push({
      id: `chk-live-${i + 1}`,
      text,
      fileId: node.id,
      severity,
      checked: false,
    });
  }

  return items;
}

export function analyzeGithubPr(
  meta: RawGithubPrMeta,
  rawFiles: readonly RawGithubFile[]
): PRAnalysis {
  const { importsById, referencedById } = buildDependencyMaps(rawFiles);

  const testStems = new Set<string>();
  for (const file of rawFiles) {
    if (isTestFilePath(file.filename)) {
      const { name } = splitFilePath(file.filename);
      testStems.add(getStem(name));
    }
  }

  // Score all files first so truncation keeps the highest-risk files
  const scoredEntries = rawFiles.map((file) => {
    const imports = importsById.get(file.filename) ?? [];
    const referencedBy = referencedById.get(file.filename) ?? [];
    const inDegree = referencedBy.length;
    const missingTest = !hasMatchingTestFile(file, testStems, referencedBy);
    const hasDrift = detectSignatureDrift(file.patch);
    const { score, factors } = computeFileScore(
      file,
      inDegree,
      missingTest,
      hasDrift
    );
    return {
      file,
      imports,
      referencedBy,
      missingTest,
      hasDrift,
      score,
      factors,
    };
  });

  scoredEntries.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.file.filename.localeCompare(b.file.filename);
  });

  const truncatedCount = Math.max(0, scoredEntries.length - MAX_ANALYZED_FILES);
  const keptEntries = scoredEntries.slice(0, MAX_ANALYZED_FILES);
  const keptIds = new Set<string>(keptEntries.map((entry) => entry.file.filename));

  const totalScoreSum = keptEntries.reduce((sum, entry) => sum + entry.score, 0);

  const nodes: GraphNode[] = keptEntries.map((entry) => {
    const { directory, name } = splitFilePath(entry.file.filename);
    const isTest = isTestFilePath(entry.file.filename);
    const infra = isInfraPath(entry.file.filename);

    // Filter dependency arrays strictly to kept node IDs so reciprocity holds after truncation
    const scopedImports = entry.imports.filter((id) => keptIds.has(id));
    const scopedRefs = entry.referencedBy.filter((id) => keptIds.has(id));

    let tier: NodeTier = 0;
    let role: NodeRole = "modified";
    if (isTest) {
      tier = 2;
      role = "test-present";
    } else if (entry.file.additions === 0 && entry.file.deletions === 0) {
      tier = 1;
      role = "impacted";
    }

    const blastShare =
      totalScoreSum > 0 ? Math.round((entry.score / totalScoreSum) * 100) : 0;

    return {
      id: entry.file.filename,
      name,
      directory,
      tier,
      role,
      riskLevel: getRiskLevel(entry.score, isTest, infra),
      riskScore: entry.score,
      linesAdded: entry.file.additions,
      linesDeleted: entry.file.deletions,
      totalLines: entry.file.changes,
      inDegree: scopedRefs.length,
      outDegree: scopedImports.length,
      blastShare,
      summary: buildNodeSummary(
        entry.file,
        scopedRefs.length,
        entry.missingTest,
        entry.hasDrift
      ),
      riskFactors: entry.factors,
      diff: parseDiffExcerpt(entry.file.patch, 24),
      imports: scopedImports,
      referencedBy: scopedRefs,
    };
  });

  const nodeById = new Map<string, GraphNode>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const edges: GraphEdge[] = [];
  for (const node of nodes) {
    for (const targetId of node.imports) {
      const targetNode = nodeById.get(targetId);
      if (!targetNode) continue;

      const isTestEdge = node.role === "test-present";
      const isBreaks = !isTestEdge && targetNode.riskScore >= 70;

      edges.push({
        id: `edge-${node.id}->${targetId}`,
        source: node.id,
        target: targetId,
        kind: isTestEdge ? "tests" : isBreaks ? "breaks" : "import",
        riskLevel: isTestEdge
          ? "test"
          : isBreaks
          ? "critical"
          : targetNode.riskLevel,
      });
    }
  }

  const filesModified = nodes.filter((n) => n.role === "modified").length;
  const filesImpacted = nodes.filter((n) => n.role === "impacted").length;

  const peakScore = nodes.reduce((max, n) => Math.max(max, n.riskScore), 0);
  const avgTopScore =
    nodes.length > 0
      ? nodes
          .slice(0, Math.min(3, nodes.length))
          .reduce((sum, n) => sum + n.riskScore, 0) /
        Math.min(3, nodes.length)
      : 0;
  const overallScore = clampScore(peakScore * 0.65 + avgTopScore * 0.35);

  const truncationNote =
    truncatedCount > 0
      ? ` (+${truncatedCount} lower-risk file${truncatedCount === 1 ? "" : "s"} truncated.)`
      : "";

  const totalLines = nodes.reduce((sum, n) => sum + n.linesAdded + n.linesDeleted, 0);
  const estimatedReviewMins = Math.max(3, Math.min(45, Math.ceil(totalLines / 35)));

  return {
    id: `gh-${meta.repoSlug.replace("/", "-")}-${meta.number}`,
    repoSlug: meta.repoSlug,
    prNumber: meta.number,
    title: meta.title,
    author: meta.userLogin,
    branch: meta.headRef,
    source: "github",
    overallScore,
    verdict: getVerdict(overallScore),
    estimatedReviewMins,
    filesModified,
    filesImpacted,
    summary: `Analyzed ${nodes.length} changed file${nodes.length === 1 ? "" : "s"} from GitHub PR #${meta.number} (${filesModified} modified, ${filesImpacted} impacted).${truncationNote}`,
    nodes,
    edges,
    checklist: buildChecklist(nodes),
  };
}
