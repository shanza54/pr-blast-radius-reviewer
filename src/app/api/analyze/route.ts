import { NextResponse } from "next/server";
import { parsePrInput } from "@/lib/parser";
import type { RawGithubFile } from "@/lib/parser";
import { analyzeGithubPr } from "@/lib/risk-engine";
import type { ApiAnalyzeResponse } from "@/types/blast-radius";

interface GithubPullPayload {
  number?: unknown;
  title?: unknown;
  body?: unknown;
  user?: { login?: unknown } | null;
  head?: { ref?: unknown } | null;
}

interface GithubFilePayload {
  filename?: unknown;
  status?: unknown;
  additions?: unknown;
  deletions?: unknown;
  changes?: unknown;
  patch?: unknown;
}

const GITHUB_TIMEOUT_MS = 8000;

function jsonError(
  status: number,
  code: Extract<ApiAnalyzeResponse, { ok: false }>["code"],
  message: string
): NextResponse<ApiAnalyzeResponse> {
  return NextResponse.json({ ok: false, code, message }, { status });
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

export async function POST(
  request: Request
): Promise<NextResponse<ApiAnalyzeResponse>> {
  let prInput = "";
  try {
    const body = (await request.json()) as { prInput?: unknown };
    if (typeof body.prInput !== "string") {
      return jsonError(
        400,
        "INVALID_INPUT",
        "Provide a PR string such as owner/repo#123 or a public GitHub pull request URL."
      );
    }
    prInput = body.prInput;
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

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GITHUB_TIMEOUT_MS);

  try {
    const headers = buildGithubHeaders();
    const baseUrl = `https://api.github.com/repos/${encodeURIComponent(
      parsed.owner
    )}/${encodeURIComponent(parsed.repo)}/pulls/${parsed.prNumber}`;

    const [prResponse, filesResponse] = await Promise.all([
      fetch(baseUrl, {
        headers,
        signal: controller.signal,
        cache: "no-store",
      }),
      fetch(`${baseUrl}/files?per_page=100`, {
        headers,
        signal: controller.signal,
        cache: "no-store",
      }),
    ]);

    const rateLimitHit =
      prResponse.status === 429 ||
      filesResponse.status === 429 ||
      (prResponse.status === 403 &&
        prResponse.headers.get("x-ratelimit-remaining") === "0") ||
      (filesResponse.status === 403 &&
        filesResponse.headers.get("x-ratelimit-remaining") === "0");

    if (rateLimitHit) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "GitHub API rate limit reached. Add GITHUB_TOKEN in .env.local or use the built-in Demo fixtures."
      );
    }

    if (prResponse.status === 404 || filesResponse.status === 404) {
      return jsonError(
        404,
        "NOT_FOUND",
        `Pull Request ${parsed.owner}/${parsed.repo}#${parsed.prNumber} was not found or is private.`
      );
    }

    if (!prResponse.ok || !filesResponse.ok) {
      return jsonError(
        502,
        "UPSTREAM_ERROR",
        `GitHub API returned status ${prResponse.status}/${filesResponse.status}. Showing active fixture.`
      );
    }

    const prPayload = (await prResponse.json()) as GithubPullPayload;
    const filesPayload = (await filesResponse.json()) as unknown;

    if (!Array.isArray(filesPayload)) {
      return jsonError(
        502,
        "UPSTREAM_ERROR",
        "GitHub API returned an unexpected files payload."
      );
    }

    const rawFiles: RawGithubFile[] = [];
    for (const entry of filesPayload) {
      if (typeof entry === "object" && entry !== null) {
        const mapped = mapRawFile(entry as GithubFilePayload);
        if (mapped) rawFiles.push(mapped);
      }
    }

    // GEMINI_API_KEY is strictly optional and never blocks deterministic analysis
    const analysis = analyzeGithubPr(
      {
        number:
          typeof prPayload.number === "number"
            ? prPayload.number
            : parsed.prNumber,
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
        repoSlug: `${parsed.owner}/${parsed.repo}`,
      },
      rawFiles
    );

    return NextResponse.json({ ok: true, data: analysis }, { status: 200 });
  } catch (error) {
    const isTimeout =
      error instanceof Error && error.name === "AbortError";
    return jsonError(
      502,
      "UPSTREAM_ERROR",
      isTimeout
        ? "GitHub API request timed out after 8s. Showing active fixture."
        : "Unable to reach GitHub API right now. Showing active fixture."
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
