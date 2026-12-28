import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  generateProject,
  patchSection,
  regenerateSection,
  saveSectionToLibrary,
} from "../api";
import {
  DOC_TYPE_LABELS,
  type ConfidenceBreakdown,
  type DraftSection,
  type ProjectDetail,
  type ProjectSummary,
  type RetrievalHit,
  type SectionStatus,
} from "../types";
import type { EditorTab } from "../urlState";
import {
  ChevronIcon,
  CloseIcon,
  SegmentedControl,
} from "./SharedControls";

const EDITOR_OPTIONS = [
  { value: "preview", label: "Read" },
  { value: "edit", label: "Edit" },
] as const;

type DrawerTab = "sources" | "confidence" | "claims";

const SOURCES_STEP = 6;
const CLAIMS_STEP = 8;

interface ReviewWorkspaceProps {
  projects: ProjectSummary[];
  project: ProjectDetail | null;
  loading: boolean;
  selectedSectionId: string | null;
  editorMode: EditorTab;
  onEditorModeChange: (tab: EditorTab) => void;
  onSelectProject: (projectId: string) => void;
  onSelectSection: (sectionId: string) => void;
  onProjectUpdated: (project: ProjectDetail) => void;
  onSectionUpdated: (section: DraftSection) => void;
  onNewDraftClick: () => void;
  onLibraryChanged: () => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function ReviewWorkspace({
  projects,
  project,
  loading,
  selectedSectionId,
  editorMode,
  onEditorModeChange,
  onSelectProject,
  onSelectSection,
  onProjectUpdated,
  onSectionUpdated,
  onNewDraftClick,
  onLibraryChanged,
  onNotify,
}: ReviewWorkspaceProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("sources");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);

  const [draftText, setDraftText] = useState("");
  const [guidance, setGuidance] = useState("");
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [highlightedCitationId, setHighlightedCitationId] = useState<
    string | null
  >(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [sourceLimit, setSourceLimit] = useState(SOURCES_STEP);
  const [claimsLimit, setClaimsLimit] = useState(CLAIMS_STEP);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const sourceRefs = useRef<Record<string, HTMLElement | null>>({});
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const regenRef = useRef<HTMLDivElement | null>(null);

  const activeIndex = project
    ? project.sections.findIndex((s) => s.id === selectedSectionId)
    : -1;
  const activeSection: DraftSection | null =
    project && activeIndex >= 0 ? project.sections[activeIndex] : null;

  useEffect(() => {
    if (!activeSection) {
      setDraftText("");
      setGuidance("");
      setSelectedSourceIds([]);
      setHighlightedCitationId(null);
      setExpandedSourceId(null);
      return;
    }
    setDraftText(activeSection.draft);
    setGuidance(activeSection.guidance ?? "");
    const initialIds = Array.isArray(activeSection.selected_source_ids)
      ? activeSection.selected_source_ids
      : activeSection.sources.map((s) => s.section_id);
    setSelectedSourceIds(initialIds);
    setHighlightedCitationId(null);
    setExpandedSourceId(null);
    setSourceLimit(SOURCES_STEP);
    setClaimsLimit(CLAIMS_STEP);
    setRegenOpen(false);
  }, [activeSection?.id, activeSection?.updated_at]);

  // Close popovers and drawer on Escape or outside click
  useEffect(() => {
    if (!switcherOpen && !regenOpen && !drawerOpen) return;

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSwitcherOpen(false);
        setRegenOpen(false);
        setDrawerOpen(false);
      }
    }

    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        switcherOpen &&
        switcherRef.current &&
        !switcherRef.current.contains(target)
      ) {
        setSwitcherOpen(false);
      }
      if (regenOpen && regenRef.current && !regenRef.current.contains(target)) {
        setRegenOpen(false);
      }
    }

    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [switcherOpen, regenOpen, drawerOpen]);

  function openDrawer(tab: DrawerTab) {
    setDrawerTab(tab);
    setDrawerOpen(true);
  }

  function handleCitationClick(citationId: string) {
    setDrawerTab("sources");
    setDrawerOpen(true);
    setHighlightedCitationId(citationId);
    const hitIndex =
      activeSection?.sources.findIndex((s) => s.citation_id === citationId) ??
      -1;
    if (hitIndex >= 0 && activeSection) {
      if (hitIndex >= sourceLimit) {
        setSourceLimit(hitIndex + 1);
      }
      const hit = activeSection.sources[hitIndex];
      setExpandedSourceId(hit.section_id);
      window.setTimeout(() => {
        sourceRefs.current[hit.section_id]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 90);
    }
  }

  async function handleGenerateAll() {
    if (!project) return;
    setSwitcherOpen(false);
    setBusyAction("generate-all");
    try {
      const updated = await generateProject(project.id);
      onProjectUpdated(updated);
      onNotify(`Generated drafts for "${updated.title}".`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not generate drafts.";
      onNotify(message, "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePatch(status?: SectionStatus) {
    if (!activeSection) return;
    const actionKey = status === "approved" ? "approve" : "save-edit";
    setBusyAction(actionKey);
    try {
      const updated = await patchSection(activeSection.id, {
        draft: draftText,
        status: status ?? "edited",
        selected_source_ids: selectedSourceIds,
      });
      onSectionUpdated(updated);
      onEditorModeChange("preview");
      onNotify(
        status === "approved"
          ? `Approved "${updated.title}".`
          : `Saved changes to "${updated.title}".`,
        "success"
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save section.";
      onNotify(message, "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegenerate() {
    if (!activeSection) return;
    setBusyAction("regenerate");
    setRegenOpen(false);
    try {
      const updated = await regenerateSection(activeSection.id, {
        guidance: guidance.trim() || undefined,
        selected_source_ids: selectedSourceIds,
      });
      onSectionUpdated(updated);
      onEditorModeChange("preview");
      onNotify(`Regenerated "${updated.title}".`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not regenerate section.";
      onNotify(message, "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveToLibrary() {
    if (!activeSection) return;
    setBusyAction("save-library");
    try {
      await saveSectionToLibrary(activeSection.id);
      onSectionUpdated({ ...activeSection, saved_to_library: true });
      await onLibraryChanged();
      onNotify(`Saved "${activeSection.title}" to library.`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save to library.";
      onNotify(message, "error");
    } finally {
      setBusyAction(null);
    }
  }

  function toggleSource(sectionId: string) {
    setSelectedSourceIds((prev) =>
      prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId]
    );
  }

  if (loading && !project) {
    return (
      <main className="plinth" aria-busy="true" aria-label="Loading draft">
        <div className="skeleton-stack">
          <div className="skeleton-line" style={{ width: "36%" }} />
          <div className="skeleton-line tall" style={{ width: "74%" }} />
          <div className="skeleton-line" style={{ width: "58%" }} />
          <div className="skeleton-line" style={{ width: "96%", marginTop: 18 }} />
          <div className="skeleton-line" style={{ width: "90%" }} />
          <div className="skeleton-line" style={{ width: "84%" }} />
          <div className="skeleton-line" style={{ width: "72%" }} />
        </div>
      </main>
    );
  }

  if (!project) {
    return (
      <main className="plinth">
        <div className="empty-state">
          <h1>No drafts yet</h1>
          <p>Create a draft from pasted questions or an uploaded template.</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onNewDraftClick}
          >
            Create draft
          </button>
        </div>
      </main>
    );
  }

  const isDirty = activeSection ? draftText !== activeSection.draft : false;
  const hasDraftText = Boolean(draftText.trim());
  const hasUndraftedSections = project.sections.some((s) => !s.draft.trim());
  const confidence = activeSection?.confidence ?? null;

  const savedSourceIds = activeSection
    ? Array.isArray(activeSection.selected_source_ids)
      ? activeSection.selected_source_ids
      : activeSection.sources.map((s) => s.section_id)
    : [];
  const sourceSelectionChanged =
    savedSourceIds.length !== selectedSourceIds.length ||
    savedSourceIds.some((id) => !selectedSourceIds.includes(id));

  const displayedSources = activeSection
    ? activeSection.sources.slice(0, sourceLimit)
    : [];
  const remainingSources = activeSection
    ? activeSection.sources.length - displayedSources.length
    : 0;

  return (
    <>
      <main className="plinth">
        <div className="plinth-top">
          <div className="switcher-wrap" ref={switcherRef}>
            <button
              type="button"
              className="section-switcher"
              onClick={() => setSwitcherOpen((v) => !v)}
              aria-expanded={switcherOpen}
              aria-haspopup="menu"
            >
              <span className="switcher-text">
                <span className="switcher-proj">{project.title}</span>
                {activeSection && (
                  <>
                    <span className="switcher-sep" aria-hidden="true">
                      <ChevronIcon direction="right" />
                    </span>
                    <span className="switcher-sec">
                      Section {activeIndex + 1} of {project.sections.length}
                    </span>
                  </>
                )}
              </span>
              <span className="switcher-caret" aria-hidden="true">
                <ChevronIcon direction="down" />
              </span>
            </button>

            {switcherOpen && (
              <div className="popover popover-left popover-switcher" role="menu">
                {projects.map((p) => {
                  const isCurrent = p.id === project.id;
                  return (
                    <div key={p.id} className="switcher-group">
                      <button
                        type="button"
                        className="switcher-proj-btn"
                        onClick={() => {
                          if (!isCurrent) {
                            onSelectProject(p.id);
                          }
                          setSwitcherOpen(false);
                        }}
                      >
                        <span>{p.title}</span>
                        <span className="pop-item-meta">
                          {p.approved_count}/{p.section_count}
                        </span>
                      </button>

                      {isCurrent &&
                        project.sections.map((sec, idx) => {
                          const isSelected = sec.id === activeSection?.id;
                          return (
                            <button
                              key={sec.id}
                              type="button"
                              role="menuitem"
                              className={`pop-item ${isSelected ? "active" : ""}`}
                              onClick={() => {
                                onSelectSection(sec.id);
                                setSwitcherOpen(false);
                              }}
                            >
                              <span className="pop-item-left">
                                <span>
                                  {idx + 1}. {sec.title}
                                </span>
                              </span>
                              <span className="pop-item-meta">
                                {sec.confidence
                                  ? formatPercent(sec.confidence.overall)
                                  : "Draft"}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  );
                })}

                <div className="switcher-foot">
                  {hasUndraftedSections ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busyAction !== null}
                      onClick={() => void handleGenerateAll()}
                    >
                      {busyAction === "generate-all"
                        ? "Generating…"
                        : "Generate empty sections"}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onNewDraftClick();
                    }}
                  >
                    New draft
                  </button>
                </div>
              </div>
            )}
          </div>

          {isDirty ? (
            <span className="status-badge warn">Unsaved changes</span>
          ) : activeSection?.status === "approved" ? (
            <span className="status-badge approved">Approved</span>
          ) : confidence?.level === "low" ? (
            <span className="status-badge danger">Needs review</span>
          ) : null}
        </div>

        {!activeSection ? (
          <div className="empty-state">
            <h1>No sections in this draft</h1>
          </div>
        ) : (
          <>
            <h1 className="plinth-title">{activeSection.title}</h1>
            {activeSection.prompt.trim() !== activeSection.title.trim() && (
              <p className="plinth-prompt">{activeSection.prompt}</p>
            )}

            <div className="control-strip">
              <SegmentedControl
                ariaLabel="Draft view"
                options={EDITOR_OPTIONS}
                value={editorMode}
                onChange={onEditorModeChange}
              />

              {confidence ? (
                <button
                  type="button"
                  className="confidence-link"
                  onClick={() => openDrawer("confidence")}
                  title="Inspect retrieval, grounding, and claim verification"
                >
                  <span
                    className={`score-dot dot-${confidence.level}`}
                    aria-hidden="true"
                  />
                  <span>Confidence</span>
                  <span className="mono-text">
                    {formatPercent(confidence.overall)}
                  </span>
                </button>
              ) : activeSection.sources.length > 0 ? (
                <button
                  type="button"
                  className="confidence-link"
                  onClick={() => openDrawer("sources")}
                >
                  <span>Sources</span>
                  <span className="mono-text">
                    {activeSection.sources.length}
                  </span>
                </button>
              ) : null}
            </div>

            {editorMode === "preview" ? (
              hasDraftText ? (
                <article className="prose">
                  {renderDraftWithCitations(
                    draftText,
                    activeSection.sources,
                    highlightedCitationId,
                    handleCitationClick
                  )}
                </article>
              ) : (
                <div className="empty-state">
                  <p>This section has no draft yet.</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyAction !== null}
                    onClick={() => void handleRegenerate()}
                  >
                    {busyAction === "regenerate"
                      ? "Generating…"
                      : "Generate draft"}
                  </button>
                </div>
              )
            ) : (
              <div>
                <label htmlFor="draft-editor" className="sr-only">
                  Draft text
                </label>
                <textarea
                  id="draft-editor"
                  className="editor-area"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Write or refine the draft"
                />
              </div>
            )}

            {hasDraftText && (
              <div className="action-row">
                <div className="action-group">
                  {activeSection.status !== "approved" || isDirty ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyAction !== null}
                      onClick={() => void handlePatch("approved")}
                    >
                      {busyAction === "approve"
                        ? "Approving…"
                        : "Approve section"}
                    </button>
                  ) : !activeSection.saved_to_library ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyAction !== null}
                      title="Add this approved answer to your library for future drafts"
                      onClick={() => void handleSaveToLibrary()}
                    >
                      {busyAction === "save-library"
                        ? "Saving…"
                        : "Save to library"}
                    </button>
                  ) : (
                    <span className="status-badge approved">In library</span>
                  )}

                  {isDirty && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busyAction !== null}
                      onClick={() => void handlePatch("edited")}
                    >
                      {busyAction === "save-edit"
                        ? "Saving…"
                        : "Save changes"}
                    </button>
                  )}

                  <div className="pop-anchor" ref={regenRef}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busyAction !== null}
                      onClick={() => setRegenOpen((v) => !v)}
                      aria-expanded={regenOpen}
                    >
                      <span>
                        {busyAction === "regenerate"
                          ? "Regenerating…"
                          : "Regenerate"}
                      </span>
                      <ChevronIcon direction="down" />
                    </button>

                    {regenOpen && (
                      <div className="popover popover-left popover-up popover-regen">
                        <div className="field" style={{ marginBottom: 12 }}>
                          <label htmlFor="regen-guidance" className="field-label">
                            Guidance
                          </label>
                          <input
                            id="regen-guidance"
                            type="text"
                            className="input"
                            value={guidance}
                            onChange={(e) => setGuidance(e.target.value)}
                            placeholder="Keep concise in 2 to 3 sentences"
                          />
                        </div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                          }}
                        >
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setRegenOpen(false);
                              openDrawer("sources");
                            }}
                          >
                            Sources ({selectedSourceIds.length}/
                            {activeSection.sources.length})
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busyAction !== null}
                            onClick={() => void handleRegenerate()}
                          >
                            Regenerate section
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {activeSection.status === "approved" &&
                  !isDirty &&
                  !activeSection.saved_to_library && (
                    <span className="mono-text" style={{ fontSize: 12, color: "var(--muted)" }}>
                      Ready to archive
                    </span>
                  )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Signature Right-Edge Vertical Inspection Tab */}
      {activeSection && (
        <button
          type="button"
          className={`edge-tab ${drawerOpen ? "is-hidden" : ""}`}
          onClick={() =>
            openDrawer(activeSection.sources.length > 0 ? "sources" : "confidence")
          }
          aria-expanded={drawerOpen}
          aria-controls="gallery-evidence-drawer"
        >
          {confidence && (
            <span
              className={`score-dot dot-${confidence.level}`}
              aria-hidden="true"
            />
          )}
          <span>Evidence</span>
          {confidence && (
            <span className="mono-text">
              {formatPercent(confidence.overall)}
            </span>
          )}
        </button>
      )}

      {/* Right-Side Gallery Evidence Drawer */}
      <div
        className={`drawer-backdrop ${drawerOpen ? "is-open" : ""}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden={!drawerOpen}
      />

      <aside
        id="gallery-evidence-drawer"
        className={`evidence-drawer ${drawerOpen ? "is-open" : ""}`}
        aria-label="Evidence and confidence"
        aria-hidden={!drawerOpen}
      >
        <div className="drawer-head">
          <h2 className="drawer-title">Evidence</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close evidence drawer"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="drawer-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === "sources"}
            className={`drawer-tab ${drawerTab === "sources" ? "active" : ""}`}
            onClick={() => setDrawerTab("sources")}
          >
            Sources ({activeSection?.sources.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === "confidence"}
            className={`drawer-tab ${drawerTab === "confidence" ? "active" : ""}`}
            onClick={() => setDrawerTab("confidence")}
          >
            Confidence
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === "claims"}
            className={`drawer-tab ${drawerTab === "claims" ? "active" : ""}`}
            onClick={() => setDrawerTab("claims")}
          >
            Claims ({confidence?.claims.length ?? 0})
          </button>
        </div>

        <div className="drawer-body">
          {drawerTab === "sources" && activeSection && (
            <>
              {sourceSelectionChanged && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: 13, color: "var(--muted)" }}>
                    {selectedSourceIds.length} of {activeSection.sources.length}{" "}
                    selected
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyAction !== null}
                    onClick={() => void handleRegenerate()}
                  >
                    Apply selection
                  </button>
                </div>
              )}

              {activeSection.sources.length === 0 ? (
                <div className="drawer-empty">
                  Generate this section to inspect retrieved historical sources.
                </div>
              ) : (
                <>
                  {displayedSources.map((hit) => {
                    const checked = selectedSourceIds.includes(hit.section_id);
                    const isHighlighted =
                      highlightedCitationId === hit.citation_id;
                    const expanded =
                      expandedSourceId === hit.section_id || isHighlighted;

                    return (
                      <article
                        key={hit.section_id}
                        ref={(el) => {
                          sourceRefs.current[hit.section_id] = el;
                        }}
                        className={`src-card ${isHighlighted ? "highlighted" : ""} ${checked ? "" : "unchecked"}`}
                      >
                        <div className="src-card-top">
                          <label className="src-check-label">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSource(hit.section_id)}
                            />
                            <span className="cite-chip">[{hit.citation_id}]</span>
                          </label>
                          <span className="mono-text" style={{ fontSize: 12, color: "var(--muted)" }}>
                            {formatPercent(hit.score)}
                          </span>
                        </div>

                        <div className="src-heading">{hit.section_title}</div>
                        <div className="src-doc">
                          {hit.doc_title} (
                          {DOC_TYPE_LABELS[hit.doc_type] ?? hit.doc_type})
                        </div>
                        <p className={`src-excerpt ${expanded ? "expanded" : ""}`}>
                          {hit.content}
                        </p>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ alignSelf: "flex-start", paddingLeft: 0 }}
                          onClick={() =>
                            setExpandedSourceId(
                              expanded ? null : hit.section_id
                            )
                          }
                        >
                          {expanded ? "Show less" : "Read excerpt"}
                        </button>
                      </article>
                    );
                  })}

                  {remainingSources > 0 && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setSourceLimit((n) => n + SOURCES_STEP)}
                    >
                      Show more
                    </button>
                  )}
                </>
              )}
            </>
          )}

          {drawerTab === "confidence" && (
            <ConfidencePanel confidence={confidence} />
          )}

          {drawerTab === "claims" && (
            <ClaimsPanel
              confidence={confidence}
              limit={claimsLimit}
              onShowMore={() => setClaimsLimit((n) => n + CLAIMS_STEP)}
              onCitationClick={handleCitationClick}
            />
          )}
        </div>
      </aside>
    </>
  );
}

function ConfidencePanel({
  confidence,
}: {
  confidence: ConfidenceBreakdown | null;
}) {
  if (!confidence) {
    return (
      <div className="drawer-empty">
        Confidence scores appear after this section is drafted.
      </div>
    );
  }

  const levelLabel =
    confidence.level === "high"
      ? "High confidence"
      : confidence.level === "medium"
        ? "Medium confidence"
        : "Low confidence";

  const meters = [
    {
      label: "Source match",
      weight: Math.round(confidence.weights.retrieval * 100),
      value: confidence.retrieval_score,
    },
    {
      label: "Citation grounding",
      weight: Math.round(confidence.weights.grounding * 100),
      value: confidence.grounding_score,
    },
    {
      label: "Claim verification",
      weight: Math.round(confidence.weights.verification * 100),
      value: confidence.verification_score,
    },
  ];

  return (
    <>
      <div className="conf-hero">
        <div>
          <div className={`conf-level ${confidence.level}`}>{levelLabel}</div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
            Weighted source match, citations, and claim check
          </div>
        </div>
        <div className="conf-big">{formatPercent(confidence.overall)}</div>
      </div>

      {meters.map((m) => (
        <div key={m.label} className="meter-row">
          <div className="meter-top">
            <span>
              {m.label}{" "}
              <span style={{ color: "var(--muted)" }}>({m.weight}%)</span>
            </span>
            <span className="mono-text">{formatPercent(m.value)}</span>
          </div>
          <div className="meter-track">
            <div
              className={`meter-fill ${scoreLevel(m.value)}`}
              style={{ width: formatPercent(m.value) }}
            />
          </div>
        </div>
      ))}

      {confidence.applied_caps.map((cap, i) => (
        <div key={`cap-${i}`} className="callout rose">
          <strong>Safety cap:</strong> {cap}
        </div>
      ))}

      {confidence.unsupported_numbers.length > 0 && (
        <div className="callout rose">
          <strong>Unverified numbers:</strong>{" "}
          {confidence.unsupported_numbers.join(", ")}
        </div>
      )}

      {confidence.unsupported_claims.map((claim, i) => (
        <div key={`unsup-${i}`} className="callout rose">
          <strong>Unsupported:</strong> {claim}
        </div>
      ))}

      {confidence.missing_details.map((detail, i) => (
        <div key={`tbd-${i}`} className="callout">
          <strong>Missing detail:</strong> {detail}
        </div>
      ))}
    </>
  );
}

function ClaimsPanel({
  confidence,
  limit,
  onShowMore,
  onCitationClick,
}: {
  confidence: ConfidenceBreakdown | null;
  limit: number;
  onShowMore: () => void;
  onCitationClick: (citationId: string) => void;
}) {
  if (!confidence || confidence.claims.length === 0) {
    return (
      <div className="drawer-empty">No claims verified for this section yet.</div>
    );
  }

  const displayed = confidence.claims.slice(0, limit);
  const remaining = confidence.claims.length - displayed.length;

  return (
    <>
      {displayed.map((item, idx) => (
        <article key={idx} className="claim-card">
          <div className="claim-top">
            <span className={`verdict-tag verdict-${item.verdict}`}>
              {item.verdict}
            </span>
            {item.citation_id && (
              <button
                type="button"
                className="cite-chip"
                onClick={() => onCitationClick(item.citation_id!)}
              >
                [{item.citation_id}]
              </button>
            )}
          </div>
          <div className="claim-text">{item.claim}</div>
          {item.evidence && (
            <div className="claim-quote">“{item.evidence}”</div>
          )}
        </article>
      ))}
      {remaining > 0 && (
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={onShowMore}
        >
          Show more
        </button>
      )}
    </>
  );
}

function renderInlineTokens(
  text: string,
  knownIds: Set<string>,
  highlightedCitationId: string | null,
  onCitationClick: (citationId: string) => void,
  keyPrefix: string
): ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|\[S\d+\]|\[TBD[^\]]*\])/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-${i}`}>
          {renderInlineTokens(
            part.slice(2, -2),
            knownIds,
            highlightedCitationId,
            onCitationClick,
            `${keyPrefix}-b${i}`
          )}
        </strong>
      );
    }
    const citeMatch = part.match(/^\[(S\d+)\]$/);
    if (citeMatch) {
      const id = citeMatch[1];
      const isValid = knownIds.has(id);
      const isActive = highlightedCitationId === id;
      return (
        <button
          key={`${keyPrefix}-${i}`}
          type="button"
          className={`cite-chip ${isValid ? "" : "cite-invalid"} ${isActive ? "cite-active" : ""}`}
          onClick={() => onCitationClick(id)}
          title={
            isValid
              ? `Inspect source ${id}`
              : `Citation ${id} not found in sources`
          }
        >
          {part}
        </button>
      );
    }
    if (part.startsWith("[TBD")) {
      return (
        <span key={`${keyPrefix}-${i}`} className="tbd-chip">
          {part}
        </span>
      );
    }
    return <span key={`${keyPrefix}-${i}`}>{part}</span>;
  });
}

function renderDraftWithCitations(
  text: string,
  sources: RetrievalHit[],
  highlightedCitationId: string | null,
  onCitationClick: (citationId: string) => void
): ReactNode[] {
  const knownIds = new Set(sources.map((s) => s.citation_id));
  const blocks = text.split(/\n{2,}/);

  return blocks.map((block, bIdx) => {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const bulletLines = lines.filter((l) => /^[-*•]\s+/.test(l));

    if (bulletLines.length > 0 && bulletLines.length === lines.length) {
      return (
        <ul key={bIdx}>
          {lines.map((line, lIdx) => (
            <li key={lIdx}>
              {renderInlineTokens(
                line.replace(/^[-*•]\s+/, ""),
                knownIds,
                highlightedCitationId,
                onCitationClick,
                `b${bIdx}-l${lIdx}`
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (lines.length > 1 && bulletLines.length > 0) {
      const firstBullet = lines.findIndex((l) => /^[-*•]\s+/.test(l));
      const intro = lines.slice(0, firstBullet).join(" ");
      const items = lines.slice(firstBullet);
      return (
        <div key={bIdx}>
          {intro && (
            <p>
              {renderInlineTokens(
                intro,
                knownIds,
                highlightedCitationId,
                onCitationClick,
                `b${bIdx}-intro`
              )}
            </p>
          )}
          <ul>
            {items.map((line, lIdx) => (
              <li key={lIdx}>
                {renderInlineTokens(
                  line.replace(/^[-*•]\s+/, ""),
                  knownIds,
                  highlightedCitationId,
                  onCitationClick,
                  `b${bIdx}-li${lIdx}`
                )}
              </li>
            ))}
          </ul>
        </div>
      );
    }

    const headingMatch = block.trim().match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      return (
        <h3 key={bIdx}>
          {renderInlineTokens(
            headingMatch[1],
            knownIds,
            highlightedCitationId,
            onCitationClick,
            `b${bIdx}-h`
          )}
        </h3>
      );
    }

    return (
      <p key={bIdx}>
        {renderInlineTokens(
          block.trim(),
          knownIds,
          highlightedCitationId,
          onCitationClick,
          `b${bIdx}`
        )}
      </p>
    );
  });
}

function formatPercent(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

function scoreLevel(value: number): "high" | "medium" | "low" {
  if (value >= 0.78) return "high";
  if (value >= 0.52) return "medium";
  return "low";
}
