import { NextResponse } from "next/server";
import { buildBlastGraph } from "@/lib/blastRadius";
import { parsePrInput } from "@/lib/parser";
import type { RawGithubFile } from "@/lib/parser";
import type {
  ApiAnalyzeResponse,
  PRAnalysis,
  RateLimitMeta,
} from "@/types/blast-radius";

interface GithubPullPayload {
  number?: unknown;
  title?: unknown;
  body?: unknown;
  user?: { login?: unknown } | null;
  head?: { ref?: unknown; sha?: unknown } | null;
}

interface GithubFilePayload {
  filename?: unknown;
  status?: unknown;
  additions?: unknown;
  deletions?: unknown;
  changes?: unknown;
  patch?: unknown;
}

interface CacheEntry {
  data: PRAnalysis;
  expiresAt: number;
}

const GITHUB_TIMEOUT_MS = 8000;
const PER_PAGE = 100;
const MAX_PAGES = 4;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

const analysisCache = new Map<string, CacheEntry>();

function parseRateLimit(headers: Headers): RateLimitMeta | undefined {
  const remainingRaw = headers.get("x-ratelimit-remaining");
  const resetRaw = headers.get("x-ratelimit-reset");

  const remaining =
    remainingRaw !== null && /^\d+$/.test(remainingRaw.trim())
      ? Number(remainingRaw.trim())
      : null;

  let resetAt: string | null = null;
  if (resetRaw !== null && /^\d+$/.test(resetRaw.trim())) {
    const epochSeconds = Number(resetRaw.trim());
    if (Number.isFinite(epochSeconds) && epochSeconds > 0) {
      resetAt = new Date(epochSeconds * 1000).toISOString();
    }
  }

  if (remaining === null && resetAt === null) {
    return undefined;
  }

  return { remaining, resetAt };
}

function isRateLimitedResponse(response: Response): boolean {
  return (
    response.status === 429 ||
    (response.status === 403 &&
      response.headers.get("x-ratelimit-remaining") === "0")
  );
}

function jsonError(
  status: number,
  code: Extract<ApiAnalyzeResponse, { ok: false }>["code"],
  message: string,
  rateLimit?: RateLimitMeta
): NextResponse<ApiAnalyzeResponse> {
  return NextResponse.json(
    rateLimit ? { ok: false, code, message, rateLimit } : { ok: false, code, message },
    { status }
  );
}

function buildGithubHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "BlastRadius-Hackathon-MVP",
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token && token.length > 0) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function mapRawFile(item: GithubFilePayload): RawGithubFile | null {
  if (typeof item.filename !== "string" || item.filename.length === 0) {
    return null;
  }
  return {
    filename: item.filename,
    status: typeof item.status === "string" ? item.status : "modified",
    additions: typeof item.additions === "number" ? item.additions : 0,
    deletions: typeof item.deletions === "number" ? item.deletions : 0,
    changes: typeof item.changes === "number" ? item.changes : 0,
    patch: typeof item.patch === "string" ? item.patch : undefined,
  };
}

async function fetchWithTimeout(
  url: string,
  headers: HeadersInit
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GITHUB_TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function readCache(key: string): PRAnalysis | null {
  const entry = analysisCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    analysisCache.delete(key);
    return null;
  }
  return entry.data;
}

function writeCache(key: string, data: PRAnalysis): void {
  const now = Date.now();
  if (analysisCache.size >= MAX_CACHE_ENTRIES) {
    for (const [entryKey, entry] of analysisCache) {
      if (now >= entry.expiresAt) {
        analysisCache.delete(entryKey);
      }
    }
    if (analysisCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = analysisCache.keys().next().value;
      if (typeof oldestKey === "string") {
        analysisCache.delete(oldestKey);
      }
    }
  }
  analysisCache.set(key, { data, expiresAt: now + CACHE_TTL_MS });
}

export async function POST(
  request: Request
): Promise<NextResponse<ApiAnalyzeResponse>> {
  let prInput = "";
  let includeAll = false;

  try {
    const body = (await request.json()) as {
      prInput?: unknown;
      includeAll?: unknown;
    };
    if (typeof body.prInput !== "string") {
      return jsonError(
        400,
        "INVALID_INPUT",
        "Provide a PR string such as owner/repo#123 or a public GitHub pull request URL."
      );
    }
    prInput = body.prInput;
    includeAll = body.includeAll === true;
  } catch {
    return jsonError(
      400,
      "INVALID_INPUT",
      "Request body must be valid JSON containing a prInput string."
    );
  }

  const parsed = parsePrInput(prInput);
  if (!parsed) {
    return jsonError(
      400,
      "INVALID_INPUT",
      "Unrecognized PR reference. Use owner/repo#123, owner/repo/pull/123, or a public GitHub PR URL."
    );
  }

  const headers = buildGithubHeaders();
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(
    parsed.owner
  )}/${encodeURIComponent(parsed.repo)}/pulls/${encodeURIComponent(
    String(parsed.prNumber)
  )}`;

  let prPayload: GithubPullPayload;
  let lastRateLimit: RateLimitMeta | undefined;

  try {
    const prResponse = await fetchWithTimeout(baseUrl, headers);
    lastRateLimit = parseRateLimit(prResponse.headers);

    if (isRateLimitedResponse(prResponse)) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "GitHub API rate limit reached. Add GITHUB_TOKEN in .env.local or use the built-in Demo fixtures.",
        lastRateLimit
      );
    }

    if (prResponse.status === 404) {
      return jsonError(
        404,
        "NOT_FOUND",
        `Pull Request ${parsed.owner}/${parsed.repo}#${parsed.prNumber} was not found or is private.`,
        lastRateLimit
      );
    }

    if (!prResponse.ok) {
      return jsonError(
        502,
        "UPSTREAM_ERROR",
        `GitHub API returned status ${prResponse.status}. Showing active fixture.`,
        lastRateLimit
      );
    }

    prPayload = (await prResponse.json()) as GithubPullPayload;
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "AbortError";
    return jsonError(
      502,
      "UPSTREAM_ERROR",
      isTimeout
        ? "GitHub API request timed out after 8s. Showing active fixture."
        : "Unable to reach GitHub API right now. Showing active fixture.",
      lastRateLimit
    );
  }

  const prNumber =
    typeof prPayload.number === "number" ? prPayload.number : parsed.prNumber;
  const headSha =
    typeof prPayload.head?.sha === "string" && prPayload.head.sha.length > 0
      ? prPayload.head.sha
      : "unknown";
  const cacheKey = `${parsed.owner}/${parsed.repo}#${prNumber}@${headSha}:${
    includeAll ? "all" : "top"
  }`;

  if (headSha !== "unknown") {
    const cached = readCache(cacheKey);
    if (cached) {
      return NextResponse.json(
        lastRateLimit
          ? { ok: true, data: cached, rateLimit: lastRateLimit }
          : { ok: true, data: cached },
        { status: 200 }
      );
    }
  }

  const rawFiles: RawGithubFile[] = [];
  let partial = false;
  let warning: string | undefined;

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const filesUrl = `${baseUrl}/files?per_page=${PER_PAGE}&page=${page}`;
    try {
      const filesResponse = await fetchWithTimeout(filesUrl, headers);
      const pageRateLimit = parseRateLimit(filesResponse.headers);
      if (pageRateLimit) {
        lastRateLimit = pageRateLimit;
      }

      if (isRateLimitedResponse(filesResponse)) {
        if (page === 1) {
          return jsonError(
            429,
            "RATE_LIMITED",
            "GitHub API rate limit reached. Add GITHUB_TOKEN in .env.local or use the built-in Demo fixtures.",
            lastRateLimit
          );
        }
        partial = true;
        warning = `Partial graph: fetched ${rawFiles.length} files before hitting the GitHub API rate limit on page ${page}.`;
        break;
      }

      if (filesResponse.status === 404) {
        if (page === 1) {
          return jsonError(
            404,
            "NOT_FOUND",
            `Pull Request ${parsed.owner}/${parsed.repo}#${parsed.prNumber} was not found or is private.`,
            lastRateLimit
          );
        }
        partial = true;
        warning = `Partial graph: fetched ${rawFiles.length} files before page ${page} returned 404.`;
        break;
      }

      if (!filesResponse.ok) {
        if (page === 1) {
          return jsonError(
            502,
            "UPSTREAM_ERROR",
            `GitHub API returned status ${filesResponse.status}. Showing active fixture.`,
            lastRateLimit
          );
        }
        partial = true;
        warning = `Partial graph: fetched ${rawFiles.length} files before page ${page} returned status ${filesResponse.status}.`;
        break;
      }

      const filesPayload = (await filesResponse.json()) as unknown;
      if (!Array.isArray(filesPayload)) {
        if (page === 1) {
          return jsonError(
            502,
            "UPSTREAM_ERROR",
            "GitHub API returned an unexpected files payload.",
            lastRateLimit
          );
        }
        partial = true;
        warning = `Partial graph: fetched ${rawFiles.length} files before page ${page} returned an unexpected payload.`;
        break;
      }

      for (const entry of filesPayload) {
        if (typeof entry === "object" && entry !== null) {
          const mapped = mapRawFile(entry as GithubFilePayload);
          if (mapped) rawFiles.push(mapped);
        }
      }

      if (filesPayload.length < PER_PAGE) {
        break;
      }
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "AbortError";
      if (page === 1) {
        return jsonError(
          502,
          "UPSTREAM_ERROR",
          isTimeout
            ? "GitHub API request timed out after 8s. Showing active fixture."
            : "Unable to reach GitHub API right now. Showing active fixture.",
          lastRateLimit
        );
      }
      partial = true;
      warning = isTimeout
        ? `Partial graph: fetched ${rawFiles.length} files before page ${page} timed out after 8s.`
        : `Partial graph: fetched ${rawFiles.length} files before page ${page} failed due to a network error.`;
      break;
    }
  }

  // GEMINI_API_KEY is strictly optional and never blocks deterministic analysis
  const analysis = buildBlastGraph(
    {
      number: prNumber,
      title:
        typeof prPayload.title === "string"
          ? prPayload.title
          : `Pull Request #${parsed.prNumber}`,
      body: typeof prPayload.body === "string" ? prPayload.body : null,
      userLogin:
        typeof prPayload.user?.login === "string"
          ? prPayload.user.login
          : "unknown",
      headRef:
        typeof prPayload.head?.ref === "string" ? prPayload.head.ref : "HEAD",
      headSha,
      repoSlug: `${parsed.owner}/${parsed.repo}`,
    },
    rawFiles,
    { includeAll }
  );

  if (!partial && headSha !== "unknown") {
    writeCache(cacheKey, analysis);
  }

  return NextResponse.json(
    {
      ok: true,
      data: analysis,
      ...(partial ? { partial: true, warning } : {}),
      ...(lastRateLimit ? { rateLimit: lastRateLimit } : {}),
    },
    { status: 200 }
  );
}
