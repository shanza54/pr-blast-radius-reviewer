"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FIXTURES, getFixtureById } from "@/data/fixtures";
import type {
  ApiAnalyzeResponse,
  MapFilter,
  PRAnalysis,
  RateLimitMeta,
} from "@/types/blast-radius";
import { BlastMap } from "@/components/BlastMap";
import { LeftSidebar } from "@/components/LeftSidebar";
import { RightInspector } from "@/components/RightInspector";

type MobileTab = "tree" | "map" | "inspector";

function getChecklistStorageKey(prId: string): string {
  return `blastradius:checklist:${prId}`;
}

export function Workbench() {
  const initialFixture = FIXTURES[0];
  if (!initialFixture) {
    throw new Error("BlastRadius requires at least one PR fixture.");
  }

  const [activePr, setActivePr] = useState<PRAnalysis>(initialFixture);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<MapFilter>("all");
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [partialWarning, setPartialWarning] = useState<string | null>(null);
  const [rateLimitInfo, setRateLimitInfo] = useState<RateLimitMeta | null>(null);
  const [includeAll, setIncludeAll] = useState(false);
  const [lastPrInput, setLastPrInput] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("map");
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate persisted checklist state from localStorage per active PR
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(
        getChecklistStorageKey(activePr.id)
      );
      if (!raw) {
        setCheckedIds(new Set());
        return;
      }
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const validIds = parsed.filter(
          (entry): entry is string => typeof entry === "string"
        );
        setCheckedIds(new Set(validIds));
      } else {
        setCheckedIds(new Set());
      }
    } catch {
      setCheckedIds(new Set());
    }
  }, [activePr.id]);

  // Global keyboard shortcuts: '/' focuses search, 'Escape' resets selection/filters
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable === true;

      if (event.key === "/" && !isInputFocused) {
        event.preventDefault();
        setMobileTab("tree");
        searchInputRef.current?.focus();
        return;
      }

      if (event.key === "Escape") {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setActiveFilter("all");
        setSearchQuery("");
        if (isInputFocused && target instanceof HTMLElement) {
          target.blur();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return activePr.nodes.find((node) => node.id === selectedNodeId) ?? null;
  }, [activePr.nodes, selectedNodeId]);

  function handleSelectFixture(fixtureId: string) {
    const next = getFixtureById(fixtureId);
    if (!next) return;
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setIsAnalyzing(false);
    setActivePr(next);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setActiveFilter("all");
    setSearchQuery("");
    setNoticeBanner(null);
    setPartialWarning(null);
    setRateLimitInfo(null);
    setIncludeAll(false);
    setLastPrInput(null);
  }

  function handleSelectNode(nodeId: string | null) {
    setSelectedNodeId(nodeId);
    if (nodeId !== null) {
      setSelectedEdgeId(null);
      setMobileTab("inspector");
    }
  }

  function handleSelectEdge(edgeId: string | null) {
    setSelectedEdgeId(edgeId);
  }

  function handleToggleChecklist(itemId: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      try {
        window.localStorage.setItem(
          getChecklistStorageKey(activePr.id),
          JSON.stringify(Array.from(next))
        );
      } catch {
        // Ignore storage quota/privacy mode failures
      }
      return next;
    });
  }

  const analyzeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      analyzeAbortRef.current?.abort();
    };
  }, []);

  async function handleAnalyzePr(
    prInput: string,
    requestedIncludeAll?: boolean
  ) {
    const trimmed = prInput.trim();
    if (trimmed.length === 0) return;

    const isNewInput = trimmed !== lastPrInput;
    const effectiveIncludeAll =
      requestedIncludeAll !== undefined
        ? requestedIncludeAll
        : isNewInput
        ? false
        : includeAll;

    if (isNewInput && requestedIncludeAll === undefined) {
      setIncludeAll(false);
    }

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);

    setIsAnalyzing(true);
    setNoticeBanner(null);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prInput: trimmed,
          includeAll: effectiveIncludeAll,
        }),
        signal: controller.signal,
      });

      const payload = (await response.json()) as ApiAnalyzeResponse;
      if (!response.ok || !payload.ok) {
        const message = !payload.ok
          ? payload.message
          : "Live PR analysis failed. Keeping active fixture visible.";
        setNoticeBanner(message);
        if (!payload.ok && payload.rateLimit) {
          setRateLimitInfo(payload.rateLimit);
        }
        return;
      }

      setActivePr(payload.data);
      setLastPrInput(trimmed);
      setIncludeAll(effectiveIncludeAll);
      setRateLimitInfo(payload.rateLimit ?? null);
      setPartialWarning(
        payload.partial
          ? payload.warning ??
              "Partial graph loaded; some files could not be fetched."
          : null
      );
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setActiveFilter("all");
      setSearchQuery("");
      setMobileTab("map");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        if (analyzeAbortRef.current !== controller) {
          return;
        }
        setNoticeBanner(
          "PR analysis request timed out. Keeping active fixture visible."
        );
        return;
      }
      setNoticeBanner(
        "Unable to reach /api/analyze. Keeping active fixture visible."
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setIsAnalyzing(false);
    }
  }

  function handleShowAllFiles() {
    if (!lastPrInput || isAnalyzing) return;
    setIncludeAll(true);
    void handleAnalyzePr(lastPrInput, true);
  }

  return (
    <main className="h-screen w-screen flex flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-hidden">
      {/* Mobile / Tablet (<1024px) Tab Switcher */}
      <nav
        className="lg:hidden h-[38px] shrink-0 bg-[var(--bg-panel)] border-b border-[var(--border-hairline)] grid grid-cols-3"
        aria-label="Workbench panels"
      >
        {(
          [
            { id: "tree", label: "TREE" },
            { id: "map", label: "MAP" },
            { id: "inspector", label: "INSPECTOR" },
          ] as const
        ).map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={`text-[10px] font-semibold tracking-[0.08em] cursor-pointer ${
                active
                  ? "bg-[var(--bg-selected-row)] text-[var(--ink-primary)] border-b-[1.5px] border-[var(--border-strong)]"
                  : "text-[var(--ink-secondary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Left Sidebar */}
      <div
        className={`${
          mobileTab === "tree" ? "flex flex-1 min-h-0" : "hidden"
        } lg:flex lg:flex-none lg:h-full`}
      >
        <LeftSidebar
          pr={activePr}
          fixtures={FIXTURES}
          selectedNodeId={selectedNodeId}
          searchQuery={searchQuery}
          searchInputRef={searchInputRef}
          isAnalyzing={isAnalyzing}
          onSelectFixture={handleSelectFixture}
          onSelectNode={handleSelectNode}
          onSearchChange={setSearchQuery}
          onAnalyzePr={handleAnalyzePr}
        />
      </div>

      {/* Center BlastMap */}
      <div
        className={`${
          mobileTab === "map" ? "flex flex-1 min-h-0" : "hidden"
        } lg:flex lg:flex-1 lg:min-w-0 lg:h-full`}
      >
        <BlastMap
          pr={activePr}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          activeFilter={activeFilter}
          noticeBanner={noticeBanner}
          partialWarning={partialWarning}
          rateLimitInfo={rateLimitInfo}
          isAnalyzing={isAnalyzing}
          onDismissNotice={() => setNoticeBanner(null)}
          onShowAllFiles={handleShowAllFiles}
          onSelectNode={handleSelectNode}
          onSelectEdge={handleSelectEdge}
          onFilterChange={setActiveFilter}
        />
      </div>

      {/* Right Inspector */}
      <div
        className={`${
          mobileTab === "inspector" ? "flex flex-1 min-h-0" : "hidden"
        } lg:flex lg:flex-none lg:h-full`}
      >
        <RightInspector
          pr={activePr}
          selectedNode={selectedNode}
          checkedIds={checkedIds}
          onToggleChecklist={handleToggleChecklist}
          onSelectNode={handleSelectNode}
        />
      </div>
    </main>
  );
}
