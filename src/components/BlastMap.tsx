"use client";

import { Minus, Plus, RotateCcw, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent } from "react";
import { computeLayout, NODE_HEIGHT, NODE_WIDTH } from "@/lib/layout-engine";
import type {
  GraphEdge,
  GraphNode,
  MapFilter,
  PRAnalysis,
  RateLimitMeta,
  RiskLevel,
} from "@/types/blast-radius";
import { RiskSwatch } from "@/components/RiskSwatch";

interface BlastMapProps {
  pr: PRAnalysis;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  activeFilter: MapFilter;
  noticeBanner: string | null;
  partialWarning: string | null;
  rateLimitInfo: RateLimitMeta | null;
  isAnalyzing: boolean;
  onDismissNotice: () => void;
  onShowAllFiles: () => void;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onFilterChange: (filter: MapFilter) => void;
}

const FILTER_OPTIONS: readonly { id: MapFilter; label: string }[] = [
  { id: "all", label: "ALL" },
  { id: "modified", label: "MODIFIED" },
  { id: "high-risk", label: "HIGH RISK" },
  { id: "missing-tests", label: "MISSING TESTS" },
];

const EDGE_COLOR_BY_RISK: Record<RiskLevel, string> = {
  critical: "#8a4b2a",
  caution: "#8a7a2a",
  safe: "#3f6b52",
  infra: "#4a5f88",
  test: "#7a5580",
};

function matchesFilter(node: GraphNode, filter: MapFilter): boolean {
  if (filter === "all") return true;
  if (filter === "modified") return node.role === "modified";
  if (filter === "high-risk") return node.riskScore >= 60;
  return node.role === "test-missing";
}

function getRoleLabel(node: GraphNode): string {
  if (node.role === "modified") return "MOD";
  if (node.role === "test-missing") return "MISS";
  if (node.role === "test-present") return "TEST";
  return "DEP";
}

function buildEdgePath(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number
): string {
  const midY = (sourceY + targetY) / 2;
  return `M ${sourceX} ${sourceY} C ${sourceX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`;
}

function formatResetTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function BlastMap({
  pr,
  selectedNodeId,
  selectedEdgeId,
  activeFilter,
  noticeBanner,
  partialWarning,
  rateLimitInfo,
  isAnalyzing,
  onDismissNotice,
  onShowAllFiles,
  onSelectNode,
  onSelectEdge,
  onFilterChange,
}: BlastMapProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const dragOriginRef = useRef<{
    pointerX: number;
    pointerY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const layout = useMemo(
    () => computeLayout(pr.nodes, pr.edges),
    [pr.nodes, pr.edges]
  );

  const nodeById = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const node of pr.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [pr.nodes]);

  const connectedToSelected = useMemo<ReadonlySet<string>>(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    for (const edge of pr.edges) {
      if (edge.source === selectedNodeId) set.add(edge.target);
      if (edge.target === selectedNodeId) set.add(edge.source);
    }
    return set;
  }, [pr.edges, selectedNodeId]);

  const hoveredNode = hoveredNodeId
    ? nodeById.get(hoveredNodeId) ?? null
    : null;

  const selectedNode = selectedNodeId
    ? nodeById.get(selectedNodeId) ?? null
    : null;

  const selectedEdge = selectedEdgeId
    ? pr.edges.find((edge) => edge.id === selectedEdgeId) ?? null
    : null;

  const rateLimitResetLabel = formatResetTime(rateLimitInfo?.resetAt ?? null);
  const showRateLimitBanner =
    rateLimitInfo !== null &&
    rateLimitInfo.remaining === 0 &&
    rateLimitResetLabel !== null;
  const showWarningBanner = partialWarning !== null || showRateLimitBanner;

  function clampZoom(next: number): number {
    return Math.min(1.85, Math.max(0.55, Number(next.toFixed(2))));
  }

  function handleResetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.1 : -0.1;
    setZoom((current) => clampZoom(current + delta));
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest("[data-node-card='true']") ||
      target?.closest("[data-edge-hit='true']") ||
      target?.closest("button")
    ) {
      return;
    }
    dragOriginRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = dragOriginRef.current;
    if (!origin) return;
    setPan({
      x: Math.round(origin.panX + (event.clientX - origin.pointerX)),
      y: Math.round(origin.panY + (event.clientY - origin.pointerY)),
    });
  }

  function handlePointerUp() {
    dragOriginRef.current = null;
  }

  function isEdgeHighlighted(edge: GraphEdge): boolean {
    if (edge.id === selectedEdgeId) return true;
    if (!selectedNodeId) return false;
    return edge.source === selectedNodeId || edge.target === selectedNodeId;
  }

  function getEdgeOpacity(edge: GraphEdge): number {
    if (edge.id === selectedEdgeId) return 1;
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (
      activeFilter !== "all" &&
      sourceNode &&
      targetNode &&
      !matchesFilter(sourceNode, activeFilter) &&
      !matchesFilter(targetNode, activeFilter)
    ) {
      return 0.18;
    }
    if (selectedEdgeId && edge.id !== selectedEdgeId) return 0.25;
    if (!selectedNodeId) return 0.78;
    return isEdgeHighlighted(edge) ? 1 : 0.18;
  }

  function getNodeOpacity(node: GraphNode): number {
    if (activeFilter !== "all" && !matchesFilter(node, activeFilter)) {
      return 0.52;
    }
    if (selectedNodeId && !connectedToSelected.has(node.id)) {
      return 0.52;
    }
    return 1;
  }

  return (
    <section
      className="drafting-canvas relative flex-1 min-w-0 h-full overflow-hidden flex flex-col select-none"
      aria-label="Blast-Radius dependency map"
    >
      {/* Top Toolbar: Filter Chips + Optional Banners */}
      <div className="relative z-10 px-3.5 pt-3 flex flex-col gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-1 pointer-events-auto"
            role="group"
            aria-label="Filter dependency map"
          >
            {FILTER_OPTIONS.map((option) => {
              const active = activeFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onFilterChange(option.id)}
                  className={`h-[24px] px-2.5 text-[9.5px] font-semibold tracking-[0.07em] border rounded-[2px] cursor-pointer ${
                    active
                      ? "bg-[var(--ink-primary)] text-[var(--bg-highlight)] border-[var(--ink-primary)]"
                      : "bg-[var(--bg-panel)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="text-[10px] text-[var(--ink-secondary)] bg-[var(--bg-panel)] border border-[var(--border-hairline)] px-2 py-0.5 tabular-nums pointer-events-auto">
            {pr.source === "fixture" ? "FIXTURE" : "GITHUB LIVE"} · {pr.nodes.length} nodes · {pr.edges.length} edges
          </div>
        </div>

        {noticeBanner && (
          <div
            role="status"
            className="pointer-events-auto bg-[var(--bg-highlight)] border border-[var(--swatch-caution)] px-3 py-1.5 flex items-center justify-between gap-3 text-[11px] text-[var(--ink-primary)]"
          >
            <span className="truncate">{noticeBanner}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Dismiss notice"
              className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.25} />
            </button>
          </div>
        )}

        {pr.truncation?.truncated && (
          <div
            role="status"
            className="pointer-events-auto bg-[var(--bg-highlight)] border border-[var(--border-strong)] px-3 py-1.5 flex items-center justify-between gap-3 text-[10.5px] text-[var(--ink-primary)]"
          >
            <span className="tabular-nums truncate">
              Showing {pr.truncation.shownNodes} of {pr.truncation.totalFiles} files
              {pr.truncation.collapsedGenerated > 0
                ? ` (${pr.truncation.collapsedGenerated} generated collapsed)`
                : ""}
            </span>
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onShowAllFiles}
              className="shrink-0 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] bg-[var(--bg-panel)] text-[var(--ink-primary)] border border-[var(--border-strong)] rounded-[2px] hover:bg-[var(--bg-selected-row)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {isAnalyzing ? "Loading..." : "Show all"}
            </button>
          </div>
        )}

        {showWarningBanner && (
          <div
            role="status"
            className="pointer-events-auto bg-[var(--bg-highlight)] border border-[var(--swatch-caution)] px-3 py-1.5 flex items-center justify-between gap-3 text-[10.5px] text-[var(--ink-primary)]"
          >
            <span className="truncate">
              {partialWarning ?? "GitHub API rate limit reached."}
              {showRateLimitBanner
                ? ` Resets at ${rateLimitResetLabel}.`
                : ""}
            </span>
          </div>
        )}
      </div>

      {/* Interactive Pan/Zoom Drafting Stage */}
      <div
        className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing flex items-center justify-center"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="relative shrink-0"
          style={{
            width: `${layout.bounds.width}px`,
            height: `${layout.bounds.height}px`,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "center center",
          }}
        >
          {/* SVG Hairline Edge Layer */}
          <svg
            width={layout.bounds.width}
            height={layout.bounds.height}
            className="absolute inset-0 pointer-events-none"
            aria-label="Dependency edges"
          >
            <defs>
              {(["critical", "caution", "safe", "infra", "test"] as const).map(
                (risk) => (
                  <marker
                    key={risk}
                    id={`arrow-${risk}`}
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path
                      d="M 1 1 L 7 4 L 1 7 z"
                      fill={EDGE_COLOR_BY_RISK[risk]}
                    />
                  </marker>
                )
              )}
            </defs>

            {pr.edges.map((edge) => {
              const sourcePos = layout.positions[edge.source];
              const targetPos = layout.positions[edge.target];
              if (!sourcePos || !targetPos) return null;

              const sameRow = Math.abs(sourcePos.y - targetPos.y) < 1;
              let sx: number;
              let sy: number;
              let tx: number;
              let ty: number;
              let pathD: string;

              if (sameRow) {
                const sourceLeftOfTarget = sourcePos.x < targetPos.x;
                sx = sourceLeftOfTarget
                  ? sourcePos.x + NODE_WIDTH
                  : sourcePos.x;
                sy = sourcePos.y + NODE_HEIGHT / 2;
                tx = sourceLeftOfTarget
                  ? targetPos.x
                  : targetPos.x + NODE_WIDTH;
                ty = targetPos.y + NODE_HEIGHT / 2;
                pathD = `M ${sx} ${sy} L ${tx} ${ty}`;
              } else {
                sx = sourcePos.x + NODE_WIDTH / 2;
                sy =
                  sourcePos.y < targetPos.y
                    ? sourcePos.y + NODE_HEIGHT
                    : sourcePos.y;
                tx = targetPos.x + NODE_WIDTH / 2;
                ty =
                  sourcePos.y < targetPos.y
                    ? targetPos.y
                    : targetPos.y + NODE_HEIGHT;
                pathD = buildEdgePath(sx, sy, tx, ty);
              }

              const isSelectedEdge = edge.id === selectedEdgeId;
              const highlighted = isEdgeHighlighted(edge);
              const isDashed =
                edge.kind === "missing-test" || edge.kind === "breaks";
              const color = EDGE_COLOR_BY_RISK[edge.riskLevel];
              const midX = (sx + tx) / 2;
              const midY = (sy + ty) / 2;

              return (
                <g key={edge.id} opacity={getEdgeOpacity(edge)}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={color}
                    strokeWidth={isSelectedEdge ? 2.2 : highlighted ? 1.8 : 1.15}
                    strokeDasharray={isDashed ? "4 3" : undefined}
                    markerEnd={`url(#arrow-${edge.riskLevel})`}
                  />
                  {/* Invisible hit target for easy edge clicking */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={12}
                    data-edge-hit="true"
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectEdge(isSelectedEdge ? null : edge.id);
                    }}
                  />
                  {edge.label && (
                    <g
                      data-edge-hit="true"
                      style={{ pointerEvents: "all", cursor: "pointer" }}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectEdge(isSelectedEdge ? null : edge.id);
                      }}
                    >
                      <rect
                        x={midX - 24}
                        y={midY - 8}
                        width="48"
                        height="15"
                        fill="#e9e1c8"
                        stroke={isSelectedEdge ? "#33301f" : "#bfb493"}
                        strokeWidth={isSelectedEdge ? "1.5" : "1"}
                      />
                      <text
                        x={midX}
                        y={midY + 3}
                        textAnchor="middle"
                        fontSize="8.5"
                        fill="#33301f"
                        fontWeight="600"
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Deterministic HTML Node Cards */}
          {pr.nodes.map((node) => {
            const pos = layout.positions[node.id];
            if (!pos) return null;

            const isSelected = node.id === selectedNodeId;
            const isEpicenter = node.role === "modified";
            const isMissingTest = node.role === "test-missing";
            const opacity = getNodeOpacity(node);

            return (
              <button
                key={node.id}
                type="button"
                data-node-card="true"
                onClick={() => onSelectNode(node.id)}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                style={{
                  left: `${pos.x}px`,
                  top: `${pos.y}px`,
                  width: `${NODE_WIDTH}px`,
                  height: `${NODE_HEIGHT}px`,
                  opacity,
                }}
                className={`absolute text-left px-2.5 py-2 flex flex-col justify-between cursor-pointer transition-opacity ${
                  isSelected
                    ? "bg-[var(--bg-highlight)] border-[1.5px] border-[var(--border-strong)]"
                    : isEpicenter
                    ? "bg-[var(--bg-highlight)] border-[1.5px] border-[var(--ink-primary)] hover:bg-[var(--bg-panel)]"
                    : isMissingTest
                    ? "bg-[var(--bg-panel)] border border-dashed border-[var(--swatch-test)] hover:bg-[var(--bg-highlight)]"
                    : "bg-[var(--bg-panel)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-highlight)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <RiskSwatch level={node.riskLevel} />
                    <span className="text-[11px] font-semibold text-[var(--ink-primary)] truncate">
                      {node.name}
                    </span>
                  </span>
                  <span className="text-[9px] font-semibold tracking-[0.06em] text-[var(--ink-tertiary)] shrink-0">
                    {getRoleLabel(node)}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[9.5px] text-[var(--ink-secondary)]">
                  <span className="truncate max-w-[122px]">
                    {node.directory}/
                  </span>
                  <span className="tabular-nums font-medium text-[var(--ink-primary)]">
                    {node.riskScore}/100
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Bar: Minimal Hover Status Cue + Pan/Zoom Controls */}
      <div className="relative z-10 px-3.5 pb-3 flex items-end justify-between gap-3 pointer-events-none">
        <div className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] px-2.5 py-1 text-[10px] text-[var(--ink-secondary)] pointer-events-auto truncate max-w-[75%]">
          {hoveredNode ? (
            <span>
              <span className="font-semibold tracking-[0.06em] text-[var(--ink-tertiary)] mr-1.5">
                HOVER:
              </span>
              <strong className="text-[var(--ink-primary)] font-semibold">
                {hoveredNode.id}
              </strong>{" "}
              · in:{hoveredNode.inDegree} out:{hoveredNode.outDegree} · risk{" "}
              {hoveredNode.riskScore}/100
            </span>
          ) : selectedEdge ? (
            <span>
              <span className="font-semibold tracking-[0.06em] text-[var(--ink-tertiary)] mr-1.5">
                EDGE:
              </span>
              <strong className="text-[var(--ink-primary)] font-semibold">
                {selectedEdge.source} -&gt; {selectedEdge.target}
              </strong>{" "}
              · {selectedEdge.evidence ?? selectedEdge.label ?? "dependency"}
            </span>
          ) : selectedNode ? (
            <span>
              <span className="font-semibold tracking-[0.06em] text-[var(--ink-tertiary)] mr-1.5">
                SELECTED:
              </span>
              <strong className="text-[var(--ink-primary)] font-semibold">
                {selectedNode.id}
              </strong>{" "}
              · in:{selectedNode.inDegree} out:{selectedNode.outDegree} · risk{" "}
              {selectedNode.riskScore}/100
            </span>
          ) : (
            <span>Click any node to trace dependencies</span>
          )}
        </div>

        <div className="flex items-center gap-1 pointer-events-auto shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z + 0.15))}
            aria-label="Zoom in"
            className="w-[26px] h-[26px] flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--border-hairline)] rounded-[2px] text-[var(--ink-primary)] hover:bg-[var(--bg-highlight)] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.25} />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z - 0.15))}
            aria-label="Zoom out"
            className="w-[26px] h-[26px] flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--border-hairline)] rounded-[2px] text-[var(--ink-primary)] hover:bg-[var(--bg-highlight)] cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.25} />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset zoom and pan"
            className="h-[26px] px-2 flex items-center gap-1 bg-[var(--bg-panel)] border border-[var(--border-hairline)] rounded-[2px] text-[9.5px] font-semibold tracking-[0.05em] text-[var(--ink-primary)] hover:bg-[var(--bg-highlight)] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" strokeWidth={1.25} />
            RST
          </button>
        </div>
      </div>
    </section>
  );
}
