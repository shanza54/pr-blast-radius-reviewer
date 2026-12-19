import type { GraphEdge, GraphNode } from "@/types/blast-radius";

export interface NodePosition {
  x: number;
  y: number;
}

export interface LayoutResult {
  positions: Record<string, NodePosition>;
  bounds: {
    width: number;
    height: number;
  };
}

export const NODE_WIDTH = 196;
export const NODE_HEIGHT = 64;

const HORIZONTAL_GAP = 56;
const VERTICAL_BAND_GAP = 104;
const PADDING_X = 64;
const PADDING_Y = 56;

function buildEdgeDegreeMap(edges: readonly GraphEdge[]): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const edge of edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }
  return degrees;
}

function sortNodesDeterministically(
  nodes: readonly GraphNode[],
  edgeDegrees: ReadonlyMap<string, number>
): GraphNode[] {
  return [...nodes].sort((a, b) => {
    if (b.riskScore !== a.riskScore) {
      return b.riskScore - a.riskScore;
    }
    const degDiff = (edgeDegrees.get(b.id) ?? 0) - (edgeDegrees.get(a.id) ?? 0);
    if (degDiff !== 0) {
      return degDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

function layoutCenteredRow(
  nodes: readonly GraphNode[],
  rowY: number,
  canvasWidth: number,
  positions: Record<string, NodePosition>
): void {
  const count = nodes.length;
  if (count === 0) return;

  const totalRowWidth = count * NODE_WIDTH + (count - 1) * HORIZONTAL_GAP;
  const startX = (canvasWidth - totalRowWidth) / 2;

  for (let i = 0; i < count; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    positions[node.id] = {
      x: Math.round(startX + i * (NODE_WIDTH + HORIZONTAL_GAP)),
      y: Math.round(rowY),
    };
  }
}

/**
 * Deterministic, non-overlapping tiered layout for the archival BlastMap.
 * - Band 1 (Top):    Tier 1 impacted callers / downstream dependencies
 * - Band 2 (Center): Tier 0 modified PR epicenter files
 * - Band 3 (Bottom): Tier 2 test / spec verification nodes
 *
 * Zero randomness, zero force physics, safe under `noUncheckedIndexedAccess: true`.
 */
export function computeLayout(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[]
): LayoutResult {
  const positions: Record<string, NodePosition> = {};

  if (nodes.length === 0) {
    return {
      positions,
      bounds: { width: 640, height: 420 },
    };
  }

  const edgeDegrees = buildEdgeDegreeMap(edges);
  const tier1 = sortNodesDeterministically(
    nodes.filter((n) => n.tier === 1),
    edgeDegrees
  );
  const tier0 = sortNodesDeterministically(
    nodes.filter((n) => n.tier === 0),
    edgeDegrees
  );
  const tier2 = sortNodesDeterministically(
    nodes.filter((n) => n.tier === 2),
    edgeDegrees
  );

  // Build ordered non-empty bands: Impacted callers (top) -> Epicenter (middle) -> Tests (bottom)
  const bands: GraphNode[][] = [];
  if (tier1.length > 0) bands.push(tier1);
  if (tier0.length > 0) bands.push(tier0);
  if (tier2.length > 0) bands.push(tier2);

  // Split wide Tier 1 bands cleanly into balanced rows of at most 4 nodes so maps stay readable
  const MAX_PER_ROW = 4;
  const expandedRows: GraphNode[][] = [];
  for (const band of bands) {
    if (band.length <= MAX_PER_ROW) {
      expandedRows.push(band);
      continue;
    }
    for (let start = 0; start < band.length; start += MAX_PER_ROW) {
      expandedRows.push(band.slice(start, start + MAX_PER_ROW));
    }
  }

  const maxRowLength = expandedRows.reduce(
    (max, row) => Math.max(max, row.length),
    1
  );

  const minCanvasWidth = 760;
  const contentWidth =
    maxRowLength * NODE_WIDTH + Math.max(0, maxRowLength - 1) * HORIZONTAL_GAP;
  const canvasWidth = Math.max(minCanvasWidth, contentWidth + PADDING_X * 2);

  const rowCount = expandedRows.length;
  const contentHeight =
    rowCount * NODE_HEIGHT + Math.max(0, rowCount - 1) * VERTICAL_BAND_GAP;
  const minCanvasHeight = 460;
  const canvasHeight = Math.max(minCanvasHeight, contentHeight + PADDING_Y * 2);

  const startY = (canvasHeight - contentHeight) / 2;

  for (let r = 0; r < rowCount; r += 1) {
    const row = expandedRows[r];
    if (!row) continue;
    const rowY = startY + r * (NODE_HEIGHT + VERTICAL_BAND_GAP);
    layoutCenteredRow(row, rowY, canvasWidth, positions);
  }

  return {
    positions,
    bounds: {
      width: Math.round(canvasWidth),
      height: Math.round(canvasHeight),
    },
  };
}
