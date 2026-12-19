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
  type ProjectSummary,
  type RetrievalHit,
  type SectionStatus,
} from "../types";

interface ReviewWorkspaceProps {
  projects: ProjectSummary[];
  project: ProjectDetail | null;
  onSelectProject: (projectId: string) => Promise<void>;
  onProjectUpdated: (project: ProjectDetail) => void;
  onSectionUpdated: (section: DraftSection) => void;
  onNewDraftClick: () => void;
  onLibraryChanged: () => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function ReviewWorkspace({
  projects,
  project,
  onSelectProject,
  onProjectUpdated,
  onSectionUpdated,
  onNewDraftClick,
  onLibraryChanged,
  onNotify,
}: ReviewWorkspaceProps) {
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    null
  );
  const [draftText, setDraftText] = useState("");
  const [guidance, setGuidance] = useState("");
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [highlightedCitationId, setHighlightedCitationId] = useState<
    string | null
  >(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const sourceRefs = useRef<Record<string, HTMLElement | null>>({});

  // Keep active section valid whenever project changes.
  useEffect(() => {
    if (!project || project.sections.length === 0) {
      setSelectedSectionId(null);
      return;
    }
    const exists = project.sections.some((s) => s.id === selectedSectionId);
    if (!exists) {
      setSelectedSectionId(project.sections[0].id);
    }
  }, [project, selectedSectionId]);

  const activeSection: DraftSection | null =
    project?.sections.find((s) => s.id === selectedSectionId) ?? null;

  // Sync local editor state when switching sections or receiving fresh server data.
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
  }, [activeSection?.id, activeSection?.updated_at]);

  function handleCitationClick(citationId: string) {
    setHighlightedCitationId(citationId);
    const hit = activeSection?.sources.find(
      (s) => s.citation_id === citationId
    );
    if (hit) {
      setExpandedSourceId(hit.section_id);
      const el = sourceRefs.current[hit.section_id];
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
    try {
      const updated = await regenerateSection(activeSection.id, {
        guidance: guidance.trim() || undefined,
        selected_source_ids: selectedSourceIds,
      });
      onSectionUpdated(updated);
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
      <div className="page-container">
        <div className="panel empty-workspace">
          <h1>Review workspace</h1>
          <p className="muted">
            Select an existing draft project or paste a new set of RFP questions
            to generate cited sections for review.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={onNewDraftClick}
            >
              Start a new draft
            </button>
          </div>
          {projects.length > 0 && (
            <div className="recent-links">
              <p className="muted small">Existing projects</p>
              <ul className="project-list">
                {projects.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="project-list-item"
                      onClick={() => void onSelectProject(p.id)}
                    >
                      <span className="project-list-title">{p.title}</span>
                      <span className="muted small">
                        {p.approved_count} of {p.section_count} approved
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    );
  }

  const isDirty = activeSection ? draftText !== activeSection.draft : false;
  const approvedCount = project.sections.filter(
    (s) => s.status === "approved"
  ).length;

  return (
    <div className="workspace-grid">
      {/* Left rail: project selector, sections, export */}
      <aside className="rail-left" aria-label="Sections">
        <div className="rail-top">
          <label className="field">
            <span className="small muted">Active project</span>
            <select
              value={project.id}
              onChange={(e) => void onSelectProject(e.target.value)}
            >
              {projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>

          <div className="progress-line">
            <span className="small muted">
              {approvedCount} of {project.sections.length} approved
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={busyAction !== null}
              onClick={() => void handleGenerateAll()}
            >
              {busyAction === "generate-all"
                ? "Generating..."
                : "Generate all"}
            </button>
          </div>
        </div>

        <ul className="section-nav">
          {project.sections.map((section, idx) => {
            const active = section.id === selectedSectionId;
            return (
              <li key={section.id}>
                <button
                  type="button"
                  className={`section-nav-item ${active ? "active" : ""}`}
                  onClick={() => setSelectedSectionId(section.id)}
                >
                  <div className="section-nav-title">
                    <span className="section-index">{idx + 1}.</span>
                    <span>{section.title}</span>
                  </div>
                  <div className="section-nav-pills">
                    <StatusPill status={section.status} />
                    {section.confidence ? (
                      <ConfidencePill confidence={section.confidence} />
                    ) : (
                      <span className="pill pill-muted">No draft</span>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="rail-export">
          <a
            className="btn btn-secondary btn-sm"
            href={getExportUrl(project.id, "md")}
            download
          >
            Export .md
          </a>
          <a
            className="btn btn-secondary btn-sm"
            href={getExportUrl(project.id, "docx")}
            download
          >
            Export .docx
          </a>
        </div>
      </aside>

      {/* Center editor */}
      <main className="editor-pane">
        {!activeSection ? (
          <div className="empty-state">
            <strong>This project has no sections yet.</strong>
          </div>
        ) : (
          <>
            <header className="editor-header">
              <div className="row-between">
                <div>
                  <h1>{activeSection.title}</h1>
                  <p className="prompt-text">{activeSection.prompt}</p>
                </div>
                <div className="header-pills">
                  <StatusPill status={activeSection.status} />
                  {activeSection.saved_to_library && (
                    <span className="pill pill-high">Saved to library</span>
                  )}
                </div>
              </div>
            </header>

            <section className="draft-sheet" aria-label="Generated draft">
              <div className="sheet-label row-between">
                <span>Draft preview (click any [S#] citation to inspect)</span>
                {isDirty && (
                  <span className="unsaved-note">Unsaved edits</span>
                )}
              </div>
              {draftText.trim() ? (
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
                  No draft generated yet. Click{" "}
                  <strong>Generate all</strong> or{" "}
                  <strong>Regenerate</strong> to create a cited draft.
                </div>
              )}
            </section>

            <section className="editor-box">
              <label className="field">
                <span>Edit draft text</span>
                <textarea
                  rows={9}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Generated draft appears here. Edit directly before approving."
                />
              </label>

              <label className="field">
                <span>Optional guidance for regeneration</span>
                <input
                  type="text"
                  value={guidance}
                  onChange={(e) => setGuidance(e.target.value)}
                  placeholder="e.g. Keep under 120 words, emphasize SOC 2 controls"
                />
              </label>

              <div className="action-bar">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyAction !== null || !draftText.trim()}
                  onClick={() => void handlePatch("approved")}
                >
                  {busyAction === "approve" ? "Approving..." : "Approve"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyAction !== null || !draftText.trim()}
                  onClick={() => void handlePatch("edited")}
                >
                  {busyAction === "save-edit" ? "Saving..." : "Save edit"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyAction !== null}
                  onClick={() => void handleRegenerate()}
                >
                  {busyAction === "regenerate"
                    ? "Regenerating..."
                    : "Regenerate"}
                </button>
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
                      ? "Approve this section before saving it back to the library"
                      : activeSection.saved_to_library
                        ? "Already indexed in the historical library"
                        : "Save approved text as reusable history"
                  }
                  onClick={() => void handleSaveToLibrary()}
                >
                  {busyAction === "save-library"
                    ? "Saving..."
                    : activeSection.saved_to_library
                      ? "In library"
                      : "Save to library"}
                </button>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Right panel: Confidence Breakdown + Historical Sources */}
      <aside className="rail-right" aria-label="Verification and sources">
        {activeSection && (
          <>
            <ConfidenceCard confidence={activeSection.confidence} />

            <section className="sources-section">
              <div className="row-between sources-header">
                <h2>Matched historical sources</h2>
                <span className="small muted">
                  {selectedSourceIds.length} of {activeSection.sources.length}{" "}
                  selected
                </span>
              </div>
              <p className="muted small">
                Uncheck a source to exclude it the next time you click
                Regenerate.
              </p>

              {activeSection.sources.length === 0 ? (
                <div className="empty-inline">
                  No historical sources matched yet.
                </div>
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
                        className={`source-card ${isHighlighted ? "highlighted" : ""} ${checked ? "" : "excluded"}`}
                      >
                        <div className="source-card-top">
                          <label className="source-check">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSource(hit.section_id)}
                            />
                            <span className="cite-tag">
                              [{hit.citation_id}]
                            </span>
                          </label>
                          <span className="similarity-score">
                            {formatPercent(hit.score)} match
                          </span>
                        </div>

                        <div className="source-meta">
                          <strong>{hit.section_title}</strong>
                          <span className="muted small">
                            {hit.doc_title} (
                            {DOC_TYPE_LABELS[hit.doc_type] ?? hit.doc_type})
                          </span>
                        </div>

                        <p
                          className={`source-snippet ${expanded ? "expanded" : ""}`}
                        >
                          {hit.content}
                        </p>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() =>
                            setExpandedSourceId(
                              expanded ? null : hit.section_id
                            )
                          }
                        >
                          {expanded ? "Show less" : "Read full excerpt"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </aside>
    </div>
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

function ConfidencePill({ confidence }: { confidence: ConfidenceBreakdown }) {
  const label =
    confidence.level === "high"
      ? "High"
      : confidence.level === "medium"
        ? "Medium"
        : "Low";
  return (
    <span className={`pill conf-${confidence.level}`}>
      {label} {formatPercent(confidence.overall)}
    </span>
  );
}

function ConfidenceCard({
  confidence,
}: {
  confidence: ConfidenceBreakdown | null;
}) {
  if (!confidence) {
    return (
      <section className="confidence-card">
        <div className="row-between">
          <h2>Confidence breakdown</h2>
          <span className="pill pill-muted">Not scored</span>
        </div>
        <p className="muted small">
          Scores are calculated from retrieval strength (R), citation grounding
          (G), and claim verification (V) after a draft is generated.
        </p>
      </section>
    );
  }

  const levelLabel =
    confidence.level === "high"
      ? "High confidence"
      : confidence.level === "medium"
        ? "Medium — inspect gaps"
        : "Low — needs review";

  const hasWarnings =
    confidence.applied_caps.length > 0 ||
    confidence.missing_details.length > 0 ||
    confidence.unsupported_numbers.length > 0 ||
    confidence.unsupported_claims.length > 0;

  return (
    <section className={`confidence-card level-${confidence.level}`}>
      <div className="confidence-head">
        <div>
          <h2>Confidence breakdown</h2>
          <span className={`level-text conf-text-${confidence.level}`}>
            {levelLabel}
          </span>
        </div>
        <div className={`overall-score conf-text-${confidence.level}`}>
          {formatPercent(confidence.overall)}
        </div>
      </div>

      <div className="score-bars">
        <ScoreBar
          label="Retrieval (R)"
          hint="Similarity of matched historical sections"
          value={confidence.retrieval_score}
          weight={confidence.weights.retrieval}
          level={scoreLevel(confidence.retrieval_score)}
        />
        <ScoreBar
          label="Grounding (G)"
          hint="Cited sentences and exact numbers found in sources"
          value={confidence.grounding_score}
          weight={confidence.weights.grounding}
          level={scoreLevel(confidence.grounding_score)}
        />
        <ScoreBar
          label="Claim verification (V)"
          hint="Independent check of each claim against cited text"
          value={confidence.verification_score}
          weight={confidence.weights.verification}
          level={scoreLevel(confidence.verification_score)}
        />
      </div>

      {hasWarnings && (
        <div className="warnings-box">
          {confidence.applied_caps.map((cap, i) => (
            <div key={`cap-${i}`} className="warning-item warning-cap">
              {cap}
            </div>
          ))}
          {confidence.unsupported_numbers.length > 0 && (
            <div className="warning-item">
              <strong>Unverified numbers/dates:</strong>{" "}
              {confidence.unsupported_numbers.join(", ")}
            </div>
          )}
          {confidence.unsupported_claims.map((claim, i) => (
            <div key={`claim-${i}`} className="warning-item">
              <strong>Unsupported claim:</strong> {claim}
            </div>
          ))}
          {confidence.missing_details.length > 0 && (
            <div className="warning-item warning-tbd">
              <strong>Missing details [TBD]:</strong>{" "}
              {confidence.missing_details.join("; ")}
            </div>
          )}
        </div>
      )}

      {confidence.claims.length > 0 && (
        <details className="claims-details">
          <summary>
            Claim-by-claim check ({confidence.claims.length})
          </summary>
          <ul className="claims-list">
            {confidence.claims.map((item, i) => (
              <li key={i} className={`claim-row verdict-${item.verdict}`}>
                <div className="claim-top">
                  <span className="claim-verdict">{item.verdict}</span>
                  {item.citation_id && (
                    <span className="cite-tag">[{item.citation_id}]</span>
                  )}
                </div>
                <div className="claim-text">{item.claim}</div>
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
  hint,
  value,
  weight,
  level,
}: {
  label: string;
  hint: string;
  value: number;
  weight: number;
  level: ConfidenceLevel;
}) {
  const pct = Math.round(clamp(value) * 100);
  return (
    <div className="score-bar-item" title={hint}>
      <div className="score-bar-label">
        <span>
          <strong>{label}</strong>{" "}
          <span className="muted small">({Math.round(weight * 100)}%)</span>
        </span>
        <span className="tabular">{pct}%</span>
      </div>
      <div className="bar-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={`bar-fill bar-${level}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="score-bar-hint">{hint}</span>
    </div>
  );
}

function renderDraftWithCitations(
  text: string,
  sources: RetrievalHit[],
  highlightedCitationId: string | null,
  onCitationClick: (citationId: string) => void
): ReactNode[] {
  const knownIds = new Set(sources.map((s) => s.citation_id));
  const paragraphs = text.split(/\n{2,}/);
  const tokenRegex = /(\[S\d+\]|\[TBD[^\]]*\])/g;

  return paragraphs.map((paragraph, pIdx) => {
    const parts = paragraph.split(tokenRegex);
    return (
      <p key={pIdx}>
        {parts.map((part, i) => {
          const citeMatch = part.match(/^\[(S\d+)\]$/);
          if (citeMatch) {
            const id = citeMatch[1];
            const isValid = knownIds.has(id);
            const isActive = highlightedCitationId === id;
            return (
              <button
                key={i}
                type="button"
                className={`cite-chip ${isValid ? "" : "cite-invalid"} ${isActive ? "cite-active" : ""}`}
                onClick={() => onCitationClick(id)}
                title={
                  isValid
                    ? `Jump to source ${id}`
                    : `Citation ${id} not found in retrieved sources`
                }
              >
                {part}
              </button>
            );
          }
          if (part.startsWith("[TBD")) {
            return (
              <span key={i} className="tbd-chip">
                {part}
              </span>
            );
          }
          return <span key={i}>{part}</span>;
        })}
      </p>
    );
  });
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
