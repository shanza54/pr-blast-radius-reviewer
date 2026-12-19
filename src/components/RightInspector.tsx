"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatPRMarkdown } from "@/lib/markdown-export";
import type { DiffLine, GraphNode, PRAnalysis } from "@/types/blast-radius";
import { RiskSwatch } from "@/components/RiskSwatch";

interface RightInspectorProps {
  pr: PRAnalysis;
  selectedNode: GraphNode | null;
  checkedIds: ReadonlySet<string>;
  onToggleChecklist: (itemId: string) => void;
  onSelectNode: (nodeId: string) => void;
}

function getDiffLineClass(type: DiffLine["type"]): string {
  if (type === "add") return "diff-line-add";
  if (type === "del") return "diff-line-del";
  return "diff-line-context";
}

function getDiffPrefix(type: DiffLine["type"]): string {
  if (type === "add") return "+";
  if (type === "del") return "-";
  return " ";
}

function getTestStatusText(node: GraphNode): string {
  if (node.role === "test-missing") return "MISSING UPDATE";
  if (node.role === "test-present") return "UPDATED";
  return "N/A";
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

export function RightInspector({
  pr,
  selectedNode,
  checkedIds,
  onToggleChecklist,
  onSelectNode,
}: RightInspectorProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const nodeById = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const node of pr.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [pr.nodes]);

  const sortedHighRisk = useMemo(
    () => [...pr.nodes].sort((a, b) => b.riskScore - a.riskScore).slice(0, 4),
    [pr.nodes]
  );

  async function handleCopyMarkdown() {
    const markdown = formatPRMarkdown(pr, checkedIds);
    const ok = await copyTextWithFallback(markdown);
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  const completedCount = pr.checklist.filter((item) =>
    checkedIds.has(item.id)
  ).length;

  return (
    <aside className="panel-surface h-full w-full lg:w-[340px] shrink-0 border-l border-[var(--border-hairline)] flex flex-col overflow-hidden">
      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto archival-scroll">
        {selectedNode ? (
          <div className="p-4 flex flex-col gap-4">
            {/* Breadcrumb & Heading */}
            <div>
              <div className="micro-label mb-1">
                {selectedNode.directory.toUpperCase()} /
              </div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--ink-primary)] truncate flex items-center gap-2">
                  <RiskSwatch level={selectedNode.riskLevel} />
                  {selectedNode.name}
                </h2>
                <span className="text-[11px] font-semibold tabular-nums text-[var(--ink-primary)]">
                  {selectedNode.riskScore}/100
                </span>
              </div>
              <p className="text-[11.5px] leading-[1.55] text-[var(--ink-secondary)] mt-2">
                {selectedNode.summary}
              </p>
            </div>

            {/* Hairline Stats Table */}
            <div className="border-t border-[var(--border-hairline)] text-[11px]">
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">Lines changed</span>
                <span className="tabular-nums text-[var(--ink-primary)]">
                  +{selectedNode.linesAdded} / -{selectedNode.linesDeleted}
                </span>
              </div>
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">
                  Out-degree · imports
                </span>
                <span className="tabular-nums text-[var(--ink-primary)]">
                  {selectedNode.outDegree}
                </span>
              </div>
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">
                  In-degree · dependents
                </span>
                <span className="tabular-nums text-[var(--ink-primary)]">
                  {selectedNode.inDegree}
                </span>
              </div>
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">Blast share</span>
                <span className="tabular-nums text-[var(--ink-primary)]">
                  {selectedNode.blastShare}%
                </span>
              </div>
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">Test status</span>
                <span
                  className={
                    selectedNode.role === "test-missing"
                      ? "text-[var(--swatch-test)] font-semibold"
                      : "text-[var(--ink-primary)]"
                  }
                >
                  {getTestStatusText(selectedNode)}
                </span>
              </div>
            </div>

            {/* Auditable Risk Factors */}
            {selectedNode.riskFactors.length > 0 && (
              <div>
                <div className="micro-label mb-1.5">Risk Breakdown</div>
                <ul className="flex flex-col gap-1.5">
                  {selectedNode.riskFactors.map((factor) => (
                    <li
                      key={`${selectedNode.id}-${factor.label}`}
                      className="text-[10.5px] leading-snug border-b border-[var(--border-hairline)] pb-1.5 last:border-b-0 last:pb-0"
                    >
                      <div className="flex justify-between gap-2 text-[var(--ink-primary)] font-medium">
                        <span>{factor.label}</span>
                        <span className="tabular-nums">+{factor.points}</span>
                      </div>
                      <p className="text-[var(--ink-secondary)] mt-0.5">
                        {factor.reason}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Diff Excerpt */}
            <div>
              <div className="micro-label mb-1.5">Diff Excerpt</div>
              {selectedNode.diff.length > 0 ? (
                <div className="bg-[var(--bg-highlight)] border border-[var(--border-hairline)] overflow-x-auto archival-scroll text-[10px] leading-[1.5]">
                  {selectedNode.diff.map((line, index) => (
                    <div
                      key={`${selectedNode.id}-d-${index}`}
                      className={`px-2 py-0.5 whitespace-pre font-mono ${getDiffLineClass(
                        line.type
                      )}`}
                    >
                      <span className="inline-block w-6 text-[var(--ink-tertiary)] select-none tabular-nums">
                        {line.lineNo ?? ""}
                      </span>
                      <span className="inline-block w-3 select-none">
                        {getDiffPrefix(line.type)}
                      </span>
                      <span>{line.content}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="bg-[var(--bg-highlight)] border border-[var(--border-hairline)] px-2.5 py-2 text-[10.5px] text-[var(--ink-tertiary)]">
                  No diff lines (unchanged in this PR).
                </p>
              )}
            </div>

            {/* IMPORTS */}
            <div>
              <div className="micro-label mb-1.5">
                Imports ({selectedNode.imports.length})
              </div>
              {selectedNode.imports.length === 0 ? (
                <p className="text-[10.5px] text-[var(--ink-tertiary)]">
                  No outgoing imports tracked.
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {selectedNode.imports.map((depId) => {
                    const depNode = nodeById.get(depId);
                    return (
                      <li key={depId}>
                        <button
                          type="button"
                          onClick={() => onSelectNode(depId)}
                          className="w-full py-1 px-1.5 flex items-center gap-2 text-left text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)] cursor-pointer"
                        >
                          <RiskSwatch level={depNode?.riskLevel ?? "infra"} />
                          <span className="truncate">{depId}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* REFERENCED BY */}
            <div>
              <div className="micro-label mb-1.5">
                Referenced By ({selectedNode.referencedBy.length})
              </div>
              {selectedNode.referencedBy.length === 0 ? (
                <p className="text-[10.5px] text-[var(--ink-tertiary)]">
                  No downstream dependents tracked.
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {selectedNode.referencedBy.map((refId) => {
                    const refNode = nodeById.get(refId);
                    return (
                      <li key={refId}>
                        <button
                          type="button"
                          onClick={() => onSelectNode(refId)}
                          className="w-full py-1 px-1.5 flex items-center gap-2 text-left text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)] cursor-pointer"
                        >
                          <RiskSwatch level={refNode?.riskLevel ?? "caution"} />
                          <span className="truncate">{refId}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        ) : (
          /* PR Overview Mode */
          <div className="p-4 flex flex-col gap-4">
            <div>
              <div className="micro-label mb-1">
                PR #{pr.prNumber} · {pr.branch}
              </div>
              <h2 className="text-[13.5px] font-semibold leading-snug text-[var(--ink-primary)]">
                {pr.title}
              </h2>
              <p className="text-[11.5px] leading-[1.55] text-[var(--ink-secondary)] mt-2">
                {pr.summary}
              </p>
            </div>

            {/* Overview Stats */}
            <div className="border-t border-[var(--border-hairline)] text-[11px]">
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">Verdict</span>
                <span className="font-semibold text-[var(--ink-primary)]">
                  {pr.verdict}
                </span>
              </div>
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">Author</span>
                <span className="text-[var(--ink-primary)]">{pr.author}</span>
              </div>
              <div className="py-1.5 border-b border-[var(--border-hairline)] flex justify-between">
                <span className="text-[var(--ink-secondary)]">
                  Est. review time
                </span>
                <span className="tabular-nums text-[var(--ink-primary)]">
                  {Math.max(1, Math.round(pr.estimatedReviewMins))} min
                </span>
              </div>
            </div>

            {/* Score Bar */}
            <div>
              <div className="flex justify-between micro-label mb-1.5">
                <span>Blast Radius Score</span>
                <span className="tabular-nums text-[var(--ink-primary)]">
                  {pr.overallScore}/100
                </span>
              </div>
              <div className="w-full h-[6px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
                <div
                  className="h-full"
                  style={{
                    width: `${Math.min(100, Math.max(0, pr.overallScore))}%`,
                    backgroundColor:
                      pr.overallScore >= 70
                        ? "var(--swatch-critical)"
                        : pr.overallScore >= 35
                        ? "var(--swatch-caution)"
                        : "var(--swatch-safe)",
                  }}
                />
              </div>
            </div>

            {/* Highest-Risk Nodes */}
            <div>
              <div className="micro-label mb-1.5">Top Flagged Files</div>
              <ul className="flex flex-col gap-1">
                {sortedHighRisk.map((node) => (
                  <li key={node.id}>
                    <button
                      type="button"
                      onClick={() => onSelectNode(node.id)}
                      className="w-full py-1.5 px-2 bg-[var(--bg-highlight)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-left text-[11px] hover:border-[var(--border-strong)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <RiskSwatch level={node.riskLevel} />
                        <span className="truncate text-[var(--ink-primary)]">
                          {node.id}
                        </span>
                      </span>
                      <span className="tabular-nums text-[10px] text-[var(--ink-secondary)] shrink-0">
                        {node.riskScore}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Pinned 3-Bullet Human Review Checklist + Markdown Export */}
      <div className="border-t border-[var(--border-hairline)] p-3.5 bg-[var(--bg-panel)]">
        <div className="flex items-center justify-between mb-2">
          <span className="micro-label">
            Human Review Checklist ({completedCount}/{pr.checklist.length})
          </span>
        </div>

        <ul className="flex flex-col gap-2 mb-3">
          {pr.checklist.map((item) => {
            const isChecked = checkedIds.has(item.id);
            return (
              <li key={item.id} className="flex items-start gap-2">
                <input
                  id={item.id}
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => onToggleChecklist(item.id)}
                  className="mt-0.5 accent-[#33301f] cursor-pointer shrink-0"
                />
                <label
                  htmlFor={item.id}
                  className={`text-[10.5px] leading-[1.45] cursor-pointer ${
                    isChecked
                      ? "line-through text-[var(--ink-tertiary)]"
                      : "text-[var(--ink-primary)]"
                  }`}
                >
                  {item.text}
                </label>
              </li>
            );
          })}
        </ul>

        <button
          type="button"
          onClick={handleCopyMarkdown}
          className="w-full h-[30px] flex items-center justify-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] bg-[var(--bg-highlight)] text-[var(--ink-primary)] border border-[var(--border-strong)] rounded-[3px] hover:bg-[var(--bg-selected-row)] cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--swatch-safe)]" strokeWidth={1.5} />
              Copied
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" strokeWidth={1.25} />
              Copy as Markdown
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
