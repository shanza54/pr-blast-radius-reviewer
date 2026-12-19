export type RiskLevel = "safe" | "caution" | "critical" | "test" | "infra";

export type NodeTier = 0 | 1 | 2;

export type NodeRole =
  | "modified"
  | "impacted"
  | "test-present"
  | "test-missing";

export type EdgeKind = "import" | "breaks" | "tests" | "missing-test";

export type Verdict = "SAFE TO MERGE" | "REVIEW REQUIRED" | "HIGH RISK";

export type AnalysisSource = "fixture" | "github";

export type ChecklistSeverity = "critical" | "caution" | "safe";

export type MapFilter = "all" | "modified" | "high-risk" | "missing-tests";

export interface DiffLine {
  type: "context" | "add" | "del";
  content: string;
  lineNo?: number;
}

export interface RiskFactor {
  label: string;
  points: number;
  reason: string;
}

export interface GraphNode {
  id: string;
  name: string;
  directory: string;
  tier: NodeTier;
  role: NodeRole;
  riskLevel: RiskLevel;
  riskScore: number;
  linesAdded: number;
  linesDeleted: number;
  totalLines: number;
  inDegree: number;
  outDegree: number;
  blastShare: number;
  summary: string;
  riskFactors: RiskFactor[];
  diff: DiffLine[];
  imports: string[];
  referencedBy: string[];
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  riskLevel: RiskLevel;
  label?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  fileId: string;
  severity: ChecklistSeverity;
  checked: boolean;
}

export interface PRAnalysis {
  id: string;
  repoSlug: string;
  prNumber: number;
  title: string;
  author: string;
  branch: string;
  source: AnalysisSource;
  overallScore: number;
  verdict: Verdict;
  estimatedReviewMins: number;
  filesModified: number;
  filesImpacted: number;
  summary: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  checklist: ChecklistItem[];
}

export type ApiAnalyzeErrorCode =
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "UPSTREAM_ERROR";

export interface ApiAnalyzeSuccessResponse {
  ok: true;
  data: PRAnalysis;
}

export interface ApiAnalyzeErrorResponse {
  ok: false;
  code: ApiAnalyzeErrorCode;
  message: string;
}

export type ApiAnalyzeResponse =
  | ApiAnalyzeSuccessResponse
  | ApiAnalyzeErrorResponse;
