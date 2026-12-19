import type { PRAnalysis } from "@/types/blast-radius";

function isChecklistChecked(
  itemId: string,
  defaultChecked: boolean,
  checkedIds?: ReadonlySet<string>
): boolean {
  if (checkedIds !== undefined) {
    return checkedIds.has(itemId);
  }
  return defaultChecked;
}

export function formatChecklistMarkdown(
  pr: PRAnalysis,
  checkedIds?: ReadonlySet<string>
): string {
  const lines = pr.checklist.map((item) => {
    const done = isChecklistChecked(item.id, item.checked, checkedIds);
    const mark = done ? "x" : " ";
    const tag = item.severity.toUpperCase();
    return `- [${mark}] **[${tag}]** ${item.text} (\`${item.fileId}\`)`;
  });

  return ["### Human Review Checklist", ...lines].join("\n");
}

export function formatPRMarkdown(
  pr: PRAnalysis,
  checkedIds?: ReadonlySet<string>
): string {
  const highRiskNodes = [...pr.nodes]
    .filter((node) => node.riskScore >= 60 || node.role === "test-missing")
    .sort((a, b) => b.riskScore - a.riskScore);

  const riskLines =
    highRiskNodes.length > 0
      ? highRiskNodes.map((node) => {
          const roleLabel =
            node.role === "test-missing" ? "missing test" : node.role;
          return `- \`${node.id}\` (${roleLabel}) — **${node.riskScore}/100**: ${node.summary}`;
        })
      : ["- No high-risk or missing-test nodes flagged."];

  return [
    `## BlastRadius Report · PR #${pr.prNumber} (\`${pr.repoSlug}\`)`,
    "",
    `**Verdict:** ${pr.verdict} · **Risk Score:** ${pr.overallScore}/100 · **Est. Review:** ~${pr.estimatedReviewMins}m`,
    `**Files Modified:** ${pr.filesModified} · **Files Impacted:** ${pr.filesImpacted} · **Branch:** \`${pr.branch}\``,
    "",
    pr.summary,
    "",
    "### Flagged Nodes",
    ...riskLines,
    "",
    formatChecklistMarkdown(pr, checkedIds),
  ].join("\n");
}
