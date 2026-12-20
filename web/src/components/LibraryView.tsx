import { type DragEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { deleteLibraryDocument, ingestDocument } from "../api";
import {
  DOC_TYPE_LABELS,
  type DocType,
  type HistoricalDocSummary,
} from "../types";

const DOC_TYPES = Object.keys(DOC_TYPE_LABELS) as DocType[];

interface LibraryViewProps {
  railOpen: boolean;
  onOpenRail: () => void;
  documents: HistoricalDocSummary[];
  totalSections: number;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function LibraryView({
  railOpen,
  onOpenRail,
  documents,
  totalSections,
  loading,
  onRefresh,
  onNotify,
}: LibraryViewProps) {
  const [filterText, setFilterText] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [mode, setMode] = useState<"file" | "paste">("file");
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<DocType>("security_policy");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawerOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      setMode("file");
      if (!title.trim()) {
        setTitle(dropped.name.replace(/\.[^.]+$/, ""));
      }
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (mode === "file" && !file) {
      onNotify("Choose a .md, .txt, .pdf, or .docx file to upload.", "error");
      return;
    }
    if (mode === "paste" && !text.trim()) {
      onNotify("Paste some document text before indexing.", "error");
      return;
    }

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
      if (fileInputRef.current) fileInputRef.current.value = "";
      setDrawerOpen(false);
      await onRefresh();
      onNotify(
        `Indexed "${result.document.title}" (${result.sections_indexed} sections).`,
        "success"
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not index document.";
      onNotify(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(doc: HistoricalDocSummary) {
    setDeletingId(doc.id);
    try {
      await deleteLibraryDocument(doc.id);
      setConfirmDeleteId(null);
      await onRefresh();
      onNotify(`Removed "${doc.title}" from the library.`, "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not remove document.";
      onNotify(message, "error");
    } finally {
      setDeletingId(null);
    }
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
            <span className="breadcrumb-current">Historical library</span>
            <span className="dim small tabular" style={{ marginLeft: 4 }}>
              {documents.length} docs · {totalSections} sections
            </span>
          </div>
        </div>

        <div className="view-header-right">
          <input
            type="search"
            className="search-input"
            placeholder="Filter documents…"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            aria-label="Filter historical documents"
          />
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void onRefresh()}
            disabled={loading}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setDrawerOpen(true)}
          >
            + Add document
          </button>
        </div>
      </header>

      <main className="main-scroll">
        {documents.length === 0 ? (
          <div className="empty-center">
            <h1>No historical documents indexed</h1>
            <p>
              Add past policies, RFPs, or manuals to build your searchable
              citation library.
            </p>
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setDrawerOpen(true)}
              >
                + Add document
              </button>
            </div>
          </div>
        ) : visibleDocs.length === 0 ? (
          <div className="empty-center">
            <h1>No matching documents</h1>
            <p>No documents matched “{filterText}”.</p>
          </div>
        ) : (
          <div className="library-table-container">
            <table className="doc-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Type</th>
                  <th>Source</th>
                  <th className="num">Sections</th>
                  <th>Added</th>
                  <th className="actions-col" />
                </tr>
              </thead>
              <tbody>
                {visibleDocs.map((doc) => {
                  const confirming = confirmDeleteId === doc.id;
                  const deleting = deletingId === doc.id;
                  return (
                    <tr key={doc.id}>
                      <td>
                        <div className="doc-title-cell">{doc.title}</div>
                        {doc.filename && (
                          <div className="doc-filename">{doc.filename}</div>
                        )}
                      </td>
                      <td>
                        <span className="tag">
                          {DOC_TYPE_LABELS[doc.doc_type] ?? doc.doc_type}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`tag ${doc.source === "approved_draft" ? "tag-approved" : ""}`}
                        >
                          {doc.source === "approved_draft"
                            ? "Approved draft"
                            : "Imported"}
                        </span>
                      </td>
                      <td className="num">{doc.section_count}</td>
                      <td className="muted nowrap">
                        {formatShortDate(doc.created_at)}
                      </td>
                      <td className="actions-col">
                        {confirming ? (
                          <div className="inline-confirm">
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              disabled={deleting}
                              onClick={() => void handleDelete(doc)}
                            >
                              {deleting ? "Removing…" : "Confirm"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              disabled={deleting}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs row-action-reveal"
                            onClick={() => setConfirmDeleteId(doc.id)}
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {drawerOpen && (
        <div
          className="drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-doc-drawer-title"
        >
          <div className="drawer-panel">
            <div className="drawer-head">
              <h2 id="add-doc-drawer-title">Add historical document</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close drawer"
              >
                ×
              </button>
            </div>

            <form className="drawer-body" onSubmit={handleSubmit}>
              <div className="segmented" role="tablist" aria-label="Input method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "file"}
                  className={mode === "file" ? "active" : ""}
                  onClick={() => setMode("file")}
                >
                  Upload file
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "paste"}
                  className={mode === "paste" ? "active" : ""}
                  onClick={() => setMode("paste")}
                >
                  Paste text
                </button>
              </div>

              <label className="field">
                <span>Document title</span>
                <input
                  type="text"
                  placeholder="e.g. Incident Response Policy 2025"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <label className="field">
                <span>Document type</span>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as DocType)}
                >
                  {DOC_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {DOC_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </label>

              {mode === "file" ? (
                <div
                  className={`dropzone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".md,.txt,.pdf,.docx"
                    hidden
                    onChange={(e) => {
                      const chosen = e.target.files?.[0] ?? null;
                      setFile(chosen);
                      if (chosen && !title.trim()) {
                        setTitle(chosen.name.replace(/\.[^.]+$/, ""));
                      }
                    }}
                  />
                  {file ? (
                    <>
                      <strong>{file.name}</strong>
                      <span className="muted small">
                        {(file.size / 1024).toFixed(1)} KB — click to replace
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>Drop a file or click to browse</strong>
                      <span className="muted small">
                        Markdown (.md), text (.txt), PDF (.pdf), Word (.docx)
                      </span>
                    </>
                  )}
                </div>
              ) : (
                <label className="field">
                  <span>Document text</span>
                  <textarea
                    rows={10}
                    placeholder={
                      "## Data encryption\nAll customer data is encrypted at rest using AES-256…"
                    }
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
              )}

              <div className="row-between" style={{ marginTop: "auto", paddingTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                >
                  {submitting ? "Indexing…" : "Index document"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
