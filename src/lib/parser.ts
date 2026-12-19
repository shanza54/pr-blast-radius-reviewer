import type { DiffLine } from "@/types/blast-radius";

export interface ParsedPrRef {
  owner: string;
  repo: string;
  prNumber: number;
}

export interface RawGithubFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

const VALID_SEGMENT = /^[A-Za-z0-9._-]+$/;
const RESOLVE_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  "/index.ts",
  "/index.tsx",
  "/index.js",
  "/index.jsx",
] as const;

export function parsePrInput(rawInput: string): ParsedPrRef | null {
  const cleaned = rawInput.trim();
  if (cleaned.length === 0) return null;

  // Pattern 1: owner/repo#123 (must run BEFORE stripping '#' URL fragments)
  const hashMatch = cleaned.match(
    /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)#(\d+)\/?$/
  );
  if (hashMatch) {
    const owner = hashMatch[1];
    const repo = hashMatch[2];
    const numStr = hashMatch[3];
    if (!owner || !repo || !numStr) return null;
    const prNumber = Number.parseInt(numStr, 10);
    if (!Number.isFinite(prNumber) || prNumber <= 0) return null;
    return { owner, repo, prNumber };
  }

  // Strip query strings, hash fragments, and trailing slashes for URL / path forms
  const withoutQuery = cleaned.split("?")[0]?.split("#")[0] ?? cleaned;
  const normalized = withoutQuery.replace(/\/+$/, "");

  // Pattern 2: full GitHub URL or owner/repo/pull/123
  let pathPart = normalized;
  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsedUrl = new URL(normalized);
      if (parsedUrl.hostname.toLowerCase() !== "github.com") {
        return null;
      }
      pathPart = parsedUrl.pathname.replace(/^\/+/, "").replace(/\/+$/, "");
    } catch {
      return null;
    }
  }

  const segments = pathPart.split("/");
  if (segments.length < 4) return null;

  const owner = segments[0];
  const repo = segments[1];
  const pullWord = segments[2];
  const numStr = segments[3];

  if (
    !owner ||
    !repo ||
    !pullWord ||
    !numStr ||
    !VALID_SEGMENT.test(owner) ||
    !VALID_SEGMENT.test(repo) ||
    pullWord.toLowerCase() !== "pull" ||
    !/^\d+$/.test(numStr)
  ) {
    return null;
  }

  const prNumber = Number.parseInt(numStr, 10);
  if (!Number.isFinite(prNumber) || prNumber <= 0) return null;

  return { owner, repo, prNumber };
}

export function splitFilePath(filePath: string): {
  directory: string;
  name: string;
} {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash === -1) {
    return { directory: ".", name: normalized };
  }
  return {
    directory: normalized.slice(0, lastSlash) || ".",
    name: normalized.slice(lastSlash + 1),
  };
}

export function isTestFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    /(?:^|\/)(?:__tests__|tests|spec)\//.test(lower) ||
    /\.(?:test|spec)\.[a-z0-9]+$/.test(lower)
  );
}

export function normalizePosixPath(pathValue: string): string {
  const parts = pathValue.replace(/\\/g, "/").split("/");
  const stack: string[] = [];

  for (const part of parts) {
    if (part.length === 0 || part === ".") continue;
    if (part === "..") {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(part);
  }

  return stack.join("/");
}

export function extractImportsFromPatch(patch?: string): string[] {
  if (!patch || patch.trim().length === 0) return [];

  const found = new Set<string>();
  const lines = patch.split(/\r?\n/);

  const patterns: readonly RegExp[] = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /^\s*import\s+["']([^"']+)["']/g,
  ];

  for (const rawLine of lines) {
    if (rawLine.startsWith("@@") || rawLine.startsWith("+++") || rawLine.startsWith("---")) {
      continue;
    }
    // Strip leading diff prefix (+, -, or space) before scanning imports
    const content =
      rawLine.startsWith("+") || rawLine.startsWith("-") || rawLine.startsWith(" ")
        ? rawLine.slice(1)
        : rawLine;

    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match = pattern.exec(content);
      while (match !== null) {
        const spec = match[1]?.trim();
        if (spec && spec.length > 0) {
          found.add(spec);
        }
        match = pattern.exec(content);
      }
    }
  }

  return Array.from(found);
}

export function resolveRelativeImport(
  fromFile: string,
  specifier: string,
  candidateIds: ReadonlySet<string>
): string | null {
  if (candidateIds.has(specifier) && specifier !== fromFile) {
    return specifier;
  }

  // Handle tsconfig-style "@/" alias pointing to "src/"
  let baseCandidate: string | null = null;
  if (specifier.startsWith("@/")) {
    baseCandidate = normalizePosixPath(`src/${specifier.slice(2)}`);
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const { directory } = splitFilePath(fromFile);
    const joined = directory === "." ? specifier : `${directory}/${specifier}`;
    baseCandidate = normalizePosixPath(joined);
  }

  if (!baseCandidate) return null;

  for (const ext of RESOLVE_EXTENSIONS) {
    const withExt = `${baseCandidate}${ext}`;
    if (withExt !== fromFile && candidateIds.has(withExt)) {
      return withExt;
    }
  }

  // Try matching by stem if imported with .js extension referencing a .ts file
  const stripped = baseCandidate.replace(/\.(?:js|jsx|mjs|cjs)$/, "");
  if (stripped !== baseCandidate) {
    for (const ext of RESOLVE_EXTENSIONS) {
      const withExt = `${stripped}${ext}`;
      if (withExt !== fromFile && candidateIds.has(withExt)) {
        return withExt;
      }
    }
  }

  return null;
}

export function detectSignatureDrift(patch?: string): boolean {
  if (!patch || patch.trim().length === 0) return false;

  const changedLines = patch
    .split(/\r?\n/)
    .filter(
      (line) =>
        (line.startsWith("+") || line.startsWith("-")) &&
        !line.startsWith("+++") &&
        !line.startsWith("---")
    )
    .map((line) => line.slice(1));

  const driftPattern =
    /\bexport\s+(?:async\s+)?(?:function|class|interface|type|const|enum)\b|\bthrow\s+new\b|\bmodule\.exports\b|\bdef\s+\w+\s*\(/;

  return changedLines.some((line) => driftPattern.test(line));
}

export function parseDiffExcerpt(
  patch?: string,
  maxLines = 24
): DiffLine[] {
  if (!patch || patch.trim().length === 0) {
    return [
      {
        type: "context",
        content: "(Binary file or patch diff omitted by GitHub API)",
      },
    ];
  }

  const lines = patch.split(/\r?\n/);
  const result: DiffLine[] = [];
  let newLineNo = 0;

  for (const rawLine of lines) {
    if (result.length >= maxLines) break;

    if (rawLine.startsWith("@@")) {
      const hunkMatch = rawLine.match(/\+(\d+)/);
      const startNum = hunkMatch?.[1];
      if (startNum) {
        newLineNo = Number.parseInt(startNum, 10);
      }
      result.push({ type: "context", content: rawLine });
      continue;
    }

    if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      result.push({
        type: "add",
        lineNo: newLineNo > 0 ? newLineNo : undefined,
        content: rawLine.slice(1),
      });
      newLineNo += 1;
      continue;
    }

    if (rawLine.startsWith("-") && !rawLine.startsWith("---")) {
      result.push({
        type: "del",
        content: rawLine.slice(1),
      });
      continue;
    }

    if (rawLine.startsWith(" ")) {
      result.push({
        type: "context",
        lineNo: newLineNo > 0 ? newLineNo : undefined,
        content: rawLine.slice(1),
      });
      newLineNo += 1;
    }
  }

  return result;
}

export interface DependencyMaps {
  importsById: Map<string, string[]>;
  referencedById: Map<string, string[]>;
}

export function buildDependencyMaps(files: readonly RawGithubFile[]): DependencyMaps {
  const candidateIds = new Set<string>(files.map((f) => f.filename));
  const importsSets = new Map<string, Set<string>>();
  const referencedSets = new Map<string, Set<string>>();

  for (const file of files) {
    importsSets.set(file.filename, new Set<string>());
    referencedSets.set(file.filename, new Set<string>());
  }

  for (const file of files) {
    const rawSpecs = extractImportsFromPatch(file.patch);
    const outgoing = importsSets.get(file.filename);
    if (!outgoing) continue;

    for (const spec of rawSpecs) {
      const resolved = resolveRelativeImport(file.filename, spec, candidateIds);
      if (!resolved) continue;
      outgoing.add(resolved);
      const targetRefs = referencedSets.get(resolved);
      if (targetRefs) {
        targetRefs.add(file.filename);
      }
    }
  }

  const importsById = new Map<string, string[]>();
  const referencedById = new Map<string, string[]>();

  for (const file of files) {
    const out = importsSets.get(file.filename);
    const inc = referencedSets.get(file.filename);
    importsById.set(file.filename, out ? Array.from(out).sort() : []);
    referencedById.set(file.filename, inc ? Array.from(inc).sort() : []);
  }

  return { importsById, referencedById };
}
