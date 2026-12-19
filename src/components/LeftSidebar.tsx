"use client";

import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { FormEvent, RefObject } from "react";
import type { GraphNode, PRAnalysis } from "@/types/blast-radius";
import { RiskSwatch } from "@/components/RiskSwatch";

interface LeftSidebarProps {
  pr: PRAnalysis;
  fixtures: readonly PRAnalysis[];
  selectedNodeId: string | null;
  searchQuery: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  isAnalyzing: boolean;
  onSelectFixture: (fixtureId: string) => void;
  onSelectNode: (nodeId: string | null) => void;
  onSearchChange: (value: string) => void;
  onAnalyzePr: (prInput: string) => void;
}

interface DirectoryGroup {
  directory: string;
  nodes: GraphNode[];
}

function getVerdictToneClass(verdict: PRAnalysis["verdict"]): string {
  if (verdict === "HIGH RISK") return "text-[var(--swatch-critical)]";
  if (verdict === "REVIEW REQUIRED") return "text-[var(--swatch-caution)]";
  return "text-[var(--swatch-safe)]";
}

function getVerdictShort(verdict: PRAnalysis["verdict"]): string {
  if (verdict === "HIGH RISK") return "HIGH";
  if (verdict === "REVIEW REQUIRED") return "CAUTION";
  return "SAFE";
}

export function LeftSidebar({
  pr,
  fixtures,
  selectedNodeId,
  searchQuery,
  searchInputRef,
  isAnalyzing,
  onSelectFixture,
  onSelectNode,
  onSearchChange,
  onAnalyzePr,
}: LeftSidebarProps) {
  const [prInput, setPrInput] = useState("");
  const [collapsedDirs, setCollapsedDirs] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const directoryGroups = useMemo<DirectoryGroup[]>(() => {
    const grouped = new Map<string, GraphNode[]>();

    for (const node of pr.nodes) {
      if (normalizedQuery.length > 0) {
        const matches =
          node.id.toLowerCase().includes(normalizedQuery) ||
          node.name.toLowerCase().includes(normalizedQuery) ||
          node.directory.toLowerCase().includes(normalizedQuery);
        if (!matches) continue;
      }

      const existing = grouped.get(node.directory);
      if (existing) {
        existing.push(node);
      } else {
        grouped.set(node.directory, [node]);
      }
    }

    return Array.from(grouped.entries())
      .sort(([dirA], [dirB]) => dirA.localeCompare(dirB))
      .map(([directory, nodes]) => ({
        directory,
        nodes: [...nodes].sort((a, b) => b.riskScore - a.riskScore),
      }));
  }, [pr.nodes, normalizedQuery]);

  function toggleDirectory(dir: string) {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) {
        next.delete(dir);
      } else {
        next.add(dir);
      }
      return next;
    });
  }

  function handleAnalyzeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = prInput.trim();
    if (trimmed.length === 0 || isAnalyzing) return;
    onAnalyzePr(trimmed);
  }

  const totalMatches = directoryGroups.reduce(
    (sum, group) => sum + group.nodes.length,
    0
  );

  return (
    <aside className="panel-surface h-full min-h-0 w-full lg:w-[260px] shrink-0 border-r border-[var(--border-hairline)] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-3.5 pt-3.5 pb-3 border-b border-[var(--border-hairline)]">
        <div className="flex items-baseline justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectNode(null)}
            className="text-left text-[13.5px] font-semibold tracking-[0.01em] text-[var(--ink-primary)] hover:underline underline-offset-2"
            title="Show PR Overview"
          >
            BlastRadius
          </button>
          <span
            className={`text-[9px] font-semibold tracking-[0.08em] uppercase ${getVerdictToneClass(
              pr.verdict
            )}`}
          >
            {getVerdictShort(pr.verdict)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-1.5 mt-0.5">
          <p className="text-[10.5px] text-[var(--ink-secondary)] truncate min-w-0">
            {pr.repoSlug} · PR #{pr.prNumber}
          </p>
          <span
            className={`shrink-0 px-1.5 py-[1px] text-[8.5px] font-semibold tracking-[0.06em] uppercase border rounded-[2px] leading-tight ${
              pr.source === "github"
                ? "border-[#3F6B52] text-[#3F6B52] bg-[var(--bg-highlight)]"
                : "border-[#BFB493] text-[var(--ink-secondary)] bg-transparent"
            }`}
          >
            {pr.source === "github" ? "LIVE PR" : "FIXTURE"}
          </span>
        </div>

        {/* PR URL / Slug Input */}
        <form onSubmit={handleAnalyzeSubmit} className="mt-2.5 flex gap-1.5">
          <input
            type="text"
            value={prInput}
            onChange={(event) => setPrInput(event.target.value)}
            placeholder="owner/repo#123"
            aria-label="GitHub PR URL or owner/repo#number"
            className="min-w-0 flex-1 h-[28px] px-2 text-[11px] bg-[var(--bg-canvas)] text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] border border-[var(--border-hairline)] rounded-[3px]"
          />
          <button
            type="submit"
            disabled={isAnalyzing || prInput.trim().length === 0}
            className="h-[28px] px-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] bg-[var(--bg-highlight)] text-[var(--ink-primary)] border border-[var(--border-strong)] rounded-[3px] hover:bg-[var(--bg-selected-row)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            {isAnalyzing ? "..." : "Go"}
          </button>
        </form>

        {/* Fixture Quick Switcher */}
        <div className="mt-2 flex items-center gap-1">
          <span className="micro-label mr-1">Demo</span>
          {fixtures.map((fixture) => {
            const active = fixture.id === pr.id;
            return (
              <button
                key={fixture.id}
                type="button"
                onClick={() => {
                  setPrInput("");
                  onSelectFixture(fixture.id);
                }}
                className={`flex-1 h-[22px] text-[10px] tabular-nums border rounded-[2px] cursor-pointer ${
                  active
                    ? "bg-[var(--bg-selected-row)] border-[var(--border-strong)] text-[var(--ink-primary)] font-semibold"
                    : "bg-transparent border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:bg-[var(--bg-canvas)]"
                }`}
                title={fixture.title}
              >
                #{fixture.prNumber}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dynamic KPI Strip */}
      <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] grid grid-cols-3 gap-2">
        <div>
          <div className="text-[15px] font-medium leading-tight tabular-nums text-[var(--ink-primary)]">
            {String(pr.filesModified).padStart(2, "0")}
          </div>
          <div className="micro-label mt-0.5">Modified</div>
        </div>
        <div>
          <div className="text-[15px] font-medium leading-tight tabular-nums text-[var(--ink-primary)]">
            {String(pr.filesImpacted).padStart(2, "0")}
          </div>
          <div className="micro-label mt-0.5">Impacted</div>
        </div>
        <div>
          <div
            className={`text-[15px] font-medium leading-tight tabular-nums ${getVerdictToneClass(
              pr.verdict
            )}`}
          >
            {pr.overallScore}
            <span className="text-[10px] text-[var(--ink-tertiary)]">/100</span>
          </div>
          <div className="micro-label mt-0.5">Risk</div>
        </div>
      </div>

      {/* File Search Input */}
      <div className="px-3.5 py-2 border-b border-[var(--border-hairline)]">
        <div className="relative flex items-center">
          <Search
            className="w-3 h-3 text-[var(--ink-tertiary)] absolute left-2 pointer-events-none"
            strokeWidth={1.25}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search files... (/)"
            aria-label="Filter files in PR tree"
            className="w-full h-[28px] pl-6 pr-2 text-[11.5px] bg-[var(--bg-canvas)] text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] border border-[var(--border-hairline)] rounded-[3px]"
          />
        </div>
      </div>

      {/* Collapsible Directory & File Tree */}
      <div className="flex-1 min-h-0 overflow-y-auto archival-scroll pt-1.5 pb-3">
        <div className="px-3.5 pb-1 flex items-center justify-between">
          <span className="micro-label">Files ({totalMatches})</span>
          {selectedNodeId !== null && (
            <button
              type="button"
              onClick={() => onSelectNode(null)}
              className="text-[9.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-2 cursor-pointer"
            >
              Overview
            </button>
          )}
        </div>

        {directoryGroups.length === 0 ? (
          <p className="px-3.5 py-4 text-[11px] text-[var(--ink-tertiary)]">
            No files match &ldquo;{searchQuery}&rdquo;.
          </p>
        ) : (
          <div className="flex flex-col space-y-1.5">
            {directoryGroups.map((group) => {
              const isCollapsed = collapsedDirs.has(group.directory);
              return (
                <div key={group.directory}>
                  <button
                    type="button"
                    onClick={() => toggleDirectory(group.directory)}
                    className="w-full px-3 py-0.5 flex items-center gap-1.5 text-left text-[11px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)] cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight
                        className="w-3 h-3 text-[var(--ink-tertiary)] shrink-0"
                        strokeWidth={1.25}
                      />
                    ) : (
                      <ChevronDown
                        className="w-3 h-3 text-[var(--ink-tertiary)] shrink-0"
                        strokeWidth={1.25}
                      />
                    )}
                    <span className="truncate">{group.directory}/</span>
                  </button>

                  {!isCollapsed && (
                    <ul className="flex flex-col">
                      {group.nodes.map((node) => {
                        const isSelected = node.id === selectedNodeId;
                        return (
                          <li key={node.id}>
                            <button
                              type="button"
                              onClick={() => onSelectNode(node.id)}
                              className={`w-full pl-6 pr-3.5 py-1 flex items-center justify-between gap-2 text-left text-[11.5px] cursor-pointer ${
                                isSelected
                                  ? "bg-[var(--bg-selected-row)] text-[var(--ink-primary)] font-medium"
                                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--ink-primary)]"
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <RiskSwatch level={node.riskLevel} />
                                <span className="truncate">{node.name}</span>
                                {node.role === "test-missing" && (
                                  <span className="text-[8.5px] uppercase tracking-[0.05em] text-[var(--swatch-test)] shrink-0">
                                    miss
                                  </span>
                                )}
                              </span>
                              <span className="text-[10px] tabular-nums text-[var(--ink-tertiary)] shrink-0">
                                {node.riskScore}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Swatch Legend Footer */}
      <div className="shrink-0 px-3.5 pt-2.5 pb-3 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-x-2 gap-y-1.5 text-[9.5px] leading-tight text-[var(--ink-secondary)]">
        <div className="flex items-center gap-1.5">
          <RiskSwatch level="critical" />
          <span>Critical</span>
        </div>
        <div className="flex items-center gap-1.5">
          <RiskSwatch level="caution" />
          <span>Caution</span>
        </div>
        <div className="flex items-center gap-1.5">
          <RiskSwatch level="safe" />
          <span>Safe</span>
        </div>
        <div className="flex items-center gap-1.5">
          <RiskSwatch level="test" />
          <span>Tests</span>
        </div>
      </div>
    </aside>
  );
}
