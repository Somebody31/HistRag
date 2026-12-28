import { Fragment, type FormEvent, useEffect, useState } from "react";
import { deleteLibraryDocument, ingestDocument } from "../api";
import {
  DOC_TYPE_LABELS,
  type DocType,
  type HistoricalDocSummary,
} from "../types";
import {
  ChevronIcon,
  CloseIcon,
  FileDropzone,
  SegmentedControl,
} from "./SharedControls";

const DOC_TYPES = Object.keys(DOC_TYPE_LABELS) as DocType[];
const DOC_LIST_STEP = 15;

const INPUT_OPTIONS = [
  { value: "file", label: "Upload file" },
  { value: "paste", label: "Paste text" },
] as const;

interface LibraryViewProps {
  documents: HistoricalDocSummary[];
  loading: boolean;
  filterText: string;
  onFilterChange: (value: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function LibraryView({
  documents,
  loading,
  filterText,
  onFilterChange,
  onRefresh,
  onNotify,
}: LibraryViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(DOC_LIST_STEP);

  const [mode, setMode] = useState<"file" | "paste">("file");
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<DocType>("security_policy");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!modalOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setModalOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  useEffect(() => {
    setVisibleLimit(DOC_LIST_STEP);
  }, [filterText]);

  function openModal() {
    setFormError(null);
    setModalOpen(true);
  }

  function handleFileSelected(chosen: File | null) {
    setFile(chosen);
    setFormError(null);
    if (chosen && !title.trim()) {
      setTitle(chosen.name.replace(/\.[^.]+$/, ""));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (mode === "file" && !file) {
      setFormError("Choose a file to upload.");
      return;
    }
    if (mode === "paste" && !text.trim()) {
      setFormError("Enter document text.");
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const result = await ingestDocument({
        file: mode === "file" ? file : null,
        text: mode === "paste" ? text : undefined,
        title: title.trim() || undefined,
        docType,
      });
      setTitle("");
      setText("");
      setFile(null);
      setModalOpen(false);
      await onRefresh();
      onNotify(`Added "${result.document.title}" to library.`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not add document.";
      setFormError(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(doc: HistoricalDocSummary) {
    setDeletingId(doc.id);
    try {
      await deleteLibraryDocument(doc.id);
      setConfirmDeleteId(null);
      setExpandedId(null);
      await onRefresh();
      onNotify(`Deleted "${doc.title}".`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not delete document.";
      onNotify(message, "error");
    } finally {
      setDeletingId(null);
    }
  }

  function toggleRow(docId: string) {
    setExpandedId((prev) => {
      const next = prev === docId ? null : docId;
      if (next !== confirmDeleteId) setConfirmDeleteId(null);
      return next;
    });
  }

  const query = filterText.trim().toLowerCase();
  const visibleDocs = query
    ? documents.filter(
        (d) =>
          d.title.toLowerCase().includes(query) ||
          (d.filename ?? "").toLowerCase().includes(query) ||
          (DOC_TYPE_LABELS[d.doc_type] ?? d.doc_type)
            .toLowerCase()
            .includes(query)
      )
    : documents;

  const displayedDocs = visibleDocs.slice(0, visibleLimit);
  const remainingCount = visibleDocs.length - displayedDocs.length;
  const showSkeleton = loading && documents.length === 0;
  const hasDocuments = documents.length > 0;

  return (
    <>
      <main className="plinth plinth-wide">
        <div className="lib-head">
          <h1 className="plinth-title" style={{ marginBottom: 0 }}>
            Library
          </h1>
          {hasDocuments && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={openModal}
            >
              Add document
            </button>
          )}
        </div>

        {(hasDocuments || filterText) && (
          <div className="lib-toolbar">
            <input
              type="search"
              className="input lib-search"
              placeholder="Filter documents"
              value={filterText}
              onChange={(e) => onFilterChange(e.target.value)}
              aria-label="Filter documents"
            />
          </div>
        )}

        {showSkeleton ? (
          <div
            className="skeleton-stack"
            aria-busy="true"
            aria-label="Loading library"
          >
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="skeleton-line"
                style={{ width: `${55 + (i % 3) * 14}%`, height: 18 }}
              />
            ))}
          </div>
        ) : !hasDocuments ? (
          <div className="empty-state">
            <h1>No documents in library</h1>
            <p>
              Add past policies, proposals, or manuals to cite them when
              drafting answers.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={openModal}
            >
              Add document
            </button>
          </div>
        ) : visibleDocs.length === 0 ? (
          <div className="empty-state">
            <h1>No matching documents</h1>
            <p>No documents match “{filterText}”.</p>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onFilterChange("")}
            >
              Clear filter
            </button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="lib-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Type</th>
                  <th>Origin</th>
                  <th style={{ width: 32 }} aria-label="Expand row" />
                </tr>
              </thead>
              <tbody>
                {displayedDocs.map((doc) => {
                  const expanded = expandedId === doc.id;
                  const confirming = confirmDeleteId === doc.id;
                  const deleting = deletingId === doc.id;
                  return (
                    <Fragment key={doc.id}>
                      <tr
                        className="lib-row"
                        tabIndex={0}
                        aria-expanded={expanded}
                        onClick={() => toggleRow(doc.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleRow(doc.id);
                          }
                        }}
                      >
                        <td className="doc-name">{doc.title}</td>
                        <td style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                          {DOC_TYPE_LABELS[doc.doc_type] ?? doc.doc_type}
                        </td>
                        <td style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                          {doc.source === "approved_draft"
                            ? "Approved draft"
                            : "Imported"}
                        </td>
                        <td style={{ textAlign: "right", color: "var(--muted)" }}>
                          <ChevronIcon direction={expanded ? "down" : "right"} />
                        </td>
                      </tr>

                      {expanded && (
                        <tr>
                          <td colSpan={4} className="doc-detail-cell">
                            <div className="doc-detail-inner">
                              <div className="doc-detail-meta">
                                {doc.filename && (
                                  <span className="mono-text">{doc.filename}</span>
                                )}
                                <span className="mono-text">
                                  {doc.section_count}{" "}
                                  {doc.section_count === 1
                                    ? "section"
                                    : "sections"}
                                </span>
                              </div>

                              <div className="doc-detail-actions">
                                {confirming ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      disabled={deleting}
                                      onClick={() => void handleDelete(doc)}
                                    >
                                      {deleting
                                        ? "Deleting…"
                                        : "Delete document"}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      disabled={deleting}
                                      onClick={() => setConfirmDeleteId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setConfirmDeleteId(doc.id)}
                                  >
                                    Delete document
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>

            {remainingCount > 0 && (
              <div style={{ marginTop: 20, textAlign: "center" }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setVisibleLimit((n) => n + DOC_LIST_STEP)}
                >
                  Show more
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {modalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-doc-modal-title"
        >
          <div className="modal">
            <div className="modal-head">
              <h2 id="add-doc-modal-title" className="drawer-title">
                Add document
              </h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
              >
                <CloseIcon />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="field">
                <SegmentedControl
                  ariaLabel="Input method"
                  options={INPUT_OPTIONS}
                  value={mode}
                  onChange={(next) => {
                    setMode(next);
                    setFormError(null);
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="lib-doc-title" className="field-label">
                  Title
                </label>
                <input
                  id="lib-doc-title"
                  type="text"
                  className="input"
                  placeholder="Incident Response Policy 2025"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="lib-doc-type" className="field-label">
                  Type
                </label>
                <select
                  id="lib-doc-type"
                  className="select"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as DocType)}
                >
                  {DOC_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {DOC_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>

              {mode === "file" ? (
                <FileDropzone
                  id="lib-doc-file"
                  label="File"
                  file={file}
                  error={formError}
                  onFileChange={handleFileSelected}
                />
              ) : (
                <div className="field">
                  <label htmlFor="lib-doc-text" className="field-label">
                    Document text
                  </label>
                  <textarea
                    id="lib-doc-text"
                    className="textarea"
                    rows={8}
                    placeholder="Paste document text"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      if (formError) setFormError(null);
                    }}
                  />
                  {formError && (
                    <div className="field-error" role="alert">
                      {formError}
                    </div>
                  )}
                </div>
              )}

              <div className="form-foot">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                >
                  {submitting ? "Adding…" : "Add document"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
