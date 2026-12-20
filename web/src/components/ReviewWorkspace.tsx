import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  generateProject,
  getExportUrl,
  patchSection,
  regenerateSection,
  saveSectionToLibrary,
} from "../api";
import {
  DOC_TYPE_LABELS,
  type ConfidenceBreakdown,
  type ConfidenceLevel,
  type DraftSection,
  type ProjectDetail,
  type RetrievalHit,
  type SectionStatus,
} from "../types";

interface ReviewWorkspaceProps {
  railOpen: boolean;
  onOpenRail: () => void;
  project: ProjectDetail | null;
  selectedSectionId: string | null;
  onSelectSection: (sectionId: string) => void;
  onProjectUpdated: (project: ProjectDetail) => void;
  onSectionUpdated: (section: DraftSection) => void;
  onNewDraftClick: () => void;
  onLibraryChanged: () => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function ReviewWorkspace({
  railOpen,
  onOpenRail,
  project,
  selectedSectionId,
  onProjectUpdated,
  onSectionUpdated,
  onNewDraftClick,
  onLibraryChanged,
  onNotify,
}: ReviewWorkspaceProps) {
  const [editorMode, setEditorMode] = useState<"preview" | "edit">("preview");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);

  const [draftText, setDraftText] = useState("");
  const [guidance, setGuidance] = useState("");
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [highlightedCitationId, setHighlightedCitationId] = useState<string | null>(
    null
  );
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const sourceRefs = useRef<Record<string, HTMLElement | null>>({});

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
      return;
    }
    setDraftText(activeSection.draft);
    setGuidance(activeSection.guidance ?? "");
    const initialIds =
      activeSection.selected_source_ids.length > 0
        ? activeSection.selected_source_ids
        : activeSection.sources.map((s) => s.section_id);
    setSelectedSourceIds(initialIds);
    setHighlightedCitationId(null);
    setEditorMode(activeSection.draft.trim() ? "preview" : "edit");
    setRegenOpen(false);
  }, [activeSection?.id, activeSection?.updated_at]);

  // Close popovers on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setExportOpen(false);
        setRegenOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function handleCitationClick(citationId: string) {
    setInspectorOpen(true);
    setHighlightedCitationId(citationId);
    const hit = activeSection?.sources.find((s) => s.citation_id === citationId);
    if (hit) {
      setExpandedSourceId(hit.section_id);
      window.setTimeout(() => {
        sourceRefs.current[hit.section_id]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 40);
    }
  }

  async function handleGenerateAll() {
    if (!project) return;
    setBusyAction("generate-all");
    try {
      const updated = await generateProject(project.id);
      onProjectUpdated(updated);
      onNotify(
        `Generated drafts for ${updated.sections.length} sections.`,
        "success"
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Generation failed.";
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
      setEditorMode("preview");
      onNotify(
        status === "approved"
          ? `Approved "${updated.title}".`
          : `Saved edits to "${updated.title}".`,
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
      setEditorMode("preview");
      onNotify(`Regenerated "${updated.title}".`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Regeneration failed.";
      onNotify(message, "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveToLibrary() {
    if (!activeSection) return;
    setBusyAction("save-library");
    try {
      const result = await saveSectionToLibrary(activeSection.id);
      onSectionUpdated({ ...activeSection, saved_to_library: true });
      await onLibraryChanged();
      onNotify(
        `Saved to library (${result.filename}). Library now has ${result.total_sections} sections.`,
        "success"
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not save section to library.";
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

  if (!project) {
    return (
      <>
        <header className="view-header">
          <div className="view-header-left">
            {!railOpen && (
              <button
                type="button"
                className="icon-btn"
                onClick={onOpenRail}
                title="Open sidebar"
                aria-label="Open sidebar"
              >
                ☰
              </button>
            )}
            <div className="breadcrumb">
              <span className="breadcrumb-current">Drafts</span>
            </div>
          </div>
        </header>
        <main className="main-scroll">
          <div className="empty-center">
            <h1>No draft open</h1>
            <p>
              Select a draft from the sidebar or paste incoming RFP questions to
              generate cited sections.
            </p>
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={onNewDraftClick}
              >
                + New draft
              </button>
            </div>
          </div>
        </main>
      </>
    );
  }

  const isDirty = activeSection ? draftText !== activeSection.draft : false;

  return (
    <>
      <header className="view-header">
        <div className="view-header-left">
          {!railOpen && (
            <button
              type="button"
              className="icon-btn"
              onClick={onOpenRail}
              title="Open sidebar"
              aria-label="Open sidebar"
            >
              ☰
            </button>
          )}
          <div className="breadcrumb">
            <span className="breadcrumb-root">{project.title}</span>
            {activeSection && (
              <>
                <span className="breadcrumb-sep">/</span>
                <span className="breadcrumb-current">
                  Section {activeIndex + 1} of {project.sections.length}
                </span>
              </>
            )}
          </div>
          {activeSection && <StatusPill status={activeSection.status} />}
        </div>

        <div className="view-header-right">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busyAction !== null}
            onClick={() => void handleGenerateAll()}
          >
            {busyAction === "generate-all" ? "Generating…" : "Generate all"}
          </button>

          {activeSection && (
            <button
              type="button"
              className={`pill pill-btn ${
                activeSection.confidence
                  ? `conf-${activeSection.confidence.level}`
                  : "pill-muted"
              }`}
              onClick={() => setInspectorOpen((v) => !v)}
              title={
                inspectorOpen
                  ? "Hide confidence & sources inspector"
                  : "Show confidence & sources inspector"
              }
            >
              {activeSection.confidence
                ? `${capitalize(activeSection.confidence.level)} ${formatPercent(activeSection.confidence.overall)}`
                : "Sources"}
              <span aria-hidden="true">{inspectorOpen ? " ▸" : " ◂"}</span>
            </button>
          )}

          <div className="popover-anchor">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
            >
              Export ▾
            </button>
            {exportOpen && (
              <div className="popover-menu" role="menu">
                <a
                  className="popover-item"
                  href={getExportUrl(project.id, "md")}
                  download
                  role="menuitem"
                  onClick={() => setExportOpen(false)}
                >
                  <span>Markdown (.md)</span>
                  <span className="dim small">.md</span>
                </a>
                <a
                  className="popover-item"
                  href={getExportUrl(project.id, "docx")}
                  download
                  role="menuitem"
                  onClick={() => setExportOpen(false)}
                >
                  <span>Word document (.docx)</span>
                  <span className="dim small">.docx</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="review-body">
        <main className="main-scroll">
          {!activeSection ? (
            <div className="empty-center">
              <h1>No sections in this draft</h1>
            </div>
          ) : (
            <article className="doc-canvas">
              <div className="doc-heading-block">
                <h1>{activeSection.title}</h1>
                {activeSection.prompt.trim() !== activeSection.title.trim() && (
                  <p className="prompt-text">{activeSection.prompt}</p>
                )}
              </div>

              <div className="draft-toolbar">
                <div className="segmented" role="tablist" aria-label="Draft view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorMode === "preview"}
                    className={editorMode === "preview" ? "active" : ""}
                    onClick={() => setEditorMode("preview")}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorMode === "edit"}
                    className={editorMode === "edit" ? "active" : ""}
                    onClick={() => setEditorMode("edit")}
                  >
                    Edit
                  </button>
                </div>

                {isDirty ? (
                  <span className="unsaved-note">Unsaved changes</span>
                ) : (
                  <span className="dim small">
                    {editorMode === "preview"
                      ? "Click any [S#] citation to inspect its source"
                      : "Editing draft text"}
                  </span>
                )}
              </div>

              {editorMode === "preview" ? (
                draftText.trim() ? (
                  <div className="draft-preview">
                    {renderDraftWithCitations(
                      draftText,
                      activeSection.sources,
                      highlightedCitationId,
                      handleCitationClick
                    )}
                  </div>
                ) : (
                  <div className="empty-inline">
                    No draft generated yet. Use <strong>Generate all</strong> or{" "}
                    <strong>Regenerate</strong> to create a cited draft.
                  </div>
                )
              ) : (
                <textarea
                  className="draft-editor-textarea"
                  rows={12}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Write or refine the draft here…"
                  aria-label="Edit draft text"
                />
              )}

              <div className="action-strip">
                <div className="action-strip-group">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyAction !== null || !draftText.trim()}
                    onClick={() => void handlePatch("approved")}
                  >
                    {busyAction === "approve" ? "Approving…" : "Approve"}
                  </button>

                  {(isDirty || editorMode === "edit") && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busyAction !== null || !draftText.trim()}
                      onClick={() => void handlePatch("edited")}
                    >
                      {busyAction === "save-edit" ? "Saving…" : "Save edit"}
                    </button>
                  )}

                  <div className="popover-anchor">
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busyAction !== null}
                      onClick={() => setRegenOpen((v) => !v)}
                      aria-expanded={regenOpen}
                    >
                      {busyAction === "regenerate"
                        ? "Regenerating…"
                        : "Regenerate ▾"}
                    </button>

                    {regenOpen && (
                      <div className="popover-menu popover-left popover-panel">
                        <label className="field">
                          <span>Optional guidance</span>
                          <input
                            type="text"
                            value={guidance}
                            onChange={(e) => setGuidance(e.target.value)}
                            placeholder="e.g. Keep concise in 2–3 sentences"
                          />
                        </label>
                        <div className="row-between">
                          <span className="dim small">
                            Using {selectedSourceIds.length} of{" "}
                            {activeSection.sources.length} sources
                          </span>
                          <button
                            type="button"
                            className="btn btn-primary btn-xs"
                            disabled={busyAction !== null}
                            onClick={() => void handleRegenerate()}
                          >
                            Run regenerate
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="action-strip-group">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={
                      busyAction !== null ||
                      activeSection.status !== "approved" ||
                      activeSection.saved_to_library
                    }
                    title={
                      activeSection.status !== "approved"
                        ? "Approve this section before saving it to the historical library"
                        : activeSection.saved_to_library
                          ? "Already saved in the historical library"
                          : "Index approved text for future reuse"
                    }
                    onClick={() => void handleSaveToLibrary()}
                  >
                    {busyAction === "save-library"
                      ? "Saving…"
                      : activeSection.saved_to_library
                        ? "In library"
                        : "Save to library"}
                  </button>
                </div>
              </div>
            </article>
          )}
        </main>

        {inspectorOpen && activeSection && (
          <aside className="inspector" aria-label="Confidence and sources">
            <ConfidenceSection confidence={activeSection.confidence} />

            <section className="inspector-block">
              <div className="row-between">
                <h2 className="inspector-heading">
                  Matched sources ({selectedSourceIds.length}/
                  {activeSection.sources.length})
                </h2>
              </div>

              {activeSection.sources.length === 0 ? (
                <div className="small muted">No sources matched yet.</div>
              ) : (
                <ul className="source-list">
                  {activeSection.sources.map((hit) => {
                    const checked = selectedSourceIds.includes(hit.section_id);
                    const isHighlighted =
                      highlightedCitationId === hit.citation_id;
                    const expanded =
                      expandedSourceId === hit.section_id || isHighlighted;
                    return (
                      <li
                        key={hit.section_id}
                        ref={(el) => {
                          sourceRefs.current[hit.section_id] = el;
                        }}
                        className={`source-row ${isHighlighted ? "highlighted" : ""} ${checked ? "" : "excluded"}`}
                      >
                        <div className="row-between">
                          <label className="source-check">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSource(hit.section_id)}
                            />
                            <span className="cite-tag">[{hit.citation_id}]</span>
                          </label>
                          <span className="small muted tabular">
                            {formatPercent(hit.score)} match
                          </span>
                        </div>

                        <div className="source-title">{hit.section_title}</div>
                        <div className="small dim">
                          {hit.doc_title} ·{" "}
                          {DOC_TYPE_LABELS[hit.doc_type] ?? hit.doc_type}
                        </div>

                        <p
                          className={`source-snippet ${expanded ? "expanded" : ""}`}
                        >
                          {hit.content}
                        </p>
                        <button
                          type="button"
                          className="link-btn"
                          style={{ alignSelf: "flex-start" }}
                          onClick={() =>
                            setExpandedSourceId(expanded ? null : hit.section_id)
                          }
                        >
                          {expanded ? "Show less" : "Read excerpt"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>
        )}
      </div>
    </>
  );
}

function StatusPill({ status }: { status: SectionStatus }) {
  const label =
    status === "approved"
      ? "Approved"
      : status === "edited"
        ? "Edited"
        : "Pending";
  return <span className={`pill status-${status}`}>{label}</span>;
}

function ConfidenceSection({
  confidence,
}: {
  confidence: ConfidenceBreakdown | null;
}) {
  if (!confidence) {
    return (
      <section className="inspector-block">
        <div className="row-between">
          <h2 className="inspector-heading">Confidence</h2>
          <span className="small dim">Not scored</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Calculated from retrieval strength (R), citation grounding (G), and
          claim verification (V) once generated.
        </p>
      </section>
    );
  }

  const hasWarnings =
    confidence.applied_caps.length > 0 ||
    confidence.missing_details.length > 0 ||
    confidence.unsupported_numbers.length > 0 ||
    confidence.unsupported_claims.length > 0;

  return (
    <section className="inspector-block">
      <div className="row-between">
        <div>
          <h2 className="inspector-heading">Confidence</h2>
          <div className={`small conf-text-${confidence.level}`}>
            {confidence.level === "high"
              ? "High confidence"
              : confidence.level === "medium"
                ? "Medium — inspect gaps"
                : "Low — needs review"}
          </div>
        </div>
        <div className={`overall-score conf-text-${confidence.level}`}>
          {formatPercent(confidence.overall)}
        </div>
      </div>

      <div className="score-bars">
        <ScoreBar
          label="Retrieval (R)"
          value={confidence.retrieval_score}
          weight={confidence.weights.retrieval}
          level={scoreLevel(confidence.retrieval_score)}
        />
        <ScoreBar
          label="Grounding (G)"
          value={confidence.grounding_score}
          weight={confidence.weights.grounding}
          level={scoreLevel(confidence.grounding_score)}
        />
        <ScoreBar
          label="Verification (V)"
          value={confidence.verification_score}
          weight={confidence.weights.verification}
          level={scoreLevel(confidence.verification_score)}
        />
      </div>

      {hasWarnings && (
        <div className="warnings-list">
          {confidence.applied_caps.map((cap, i) => (
            <div key={`cap-${i}`} className="warning-item">
              {cap}
            </div>
          ))}
          {confidence.unsupported_numbers.length > 0 && (
            <div className="warning-item">
              <strong>Unverified numbers:</strong>{" "}
              {confidence.unsupported_numbers.join(", ")}
            </div>
          )}
          {confidence.unsupported_claims.map((claim, i) => (
            <div key={`claim-${i}`} className="warning-item">
              <strong>Unsupported:</strong> {claim}
            </div>
          ))}
          {confidence.missing_details.length > 0 && (
            <div className="warning-item warning-tbd">
              <strong>Missing [TBD]:</strong>{" "}
              {confidence.missing_details.join("; ")}
            </div>
          )}
        </div>
      )}

      {confidence.claims.length > 0 && (
        <details className="claims-details">
          <summary>Claim check ({confidence.claims.length})</summary>
          <ul className="claims-list">
            {confidence.claims.map((item, i) => (
              <li key={i} className={`claim-row verdict-${item.verdict}`}>
                <div className="claim-top">
                  <span className="claim-verdict">{item.verdict}</span>
                  {item.citation_id && (
                    <span className="cite-tag">[{item.citation_id}]</span>
                  )}
                </div>
                <div>{item.claim}</div>
                {item.evidence && (
                  <div className="claim-evidence">“{item.evidence}”</div>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function ScoreBar({
  label,
  value,
  weight,
  level,
}: {
  label: string;
  value: number;
  weight: number;
  level: ConfidenceLevel;
}) {
  const pct = Math.round(clamp(value) * 100);
  return (
    <div className="score-bar-item">
      <div className="score-bar-label">
        <span>
          {label} <span className="dim small">({Math.round(weight * 100)}%)</span>
        </span>
        <span className="tabular">{pct}%</span>
      </div>
      <div
        className="bar-track"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`bar-fill bar-${level}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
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
              : `Citation ${id} not found in retrieved sources`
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
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const bulletLines = lines.filter((l) => /^[-*•]\s+/.test(l));

    if (bulletLines.length > 0 && bulletLines.length === lines.length) {
      return (
        <ul key={bIdx} className="draft-list">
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
        <div key={bIdx} className="draft-mixed-block">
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
          <ul className="draft-list">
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
        <h3 key={bIdx} className="draft-subheading">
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

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatPercent(value: number): string {
  return `${Math.round(clamp(value) * 100)}%`;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function scoreLevel(value: number): ConfidenceLevel {
  if (value >= 0.8) return "high";
  if (value >= 0.55) return "medium";
  return "low";
}
