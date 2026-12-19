import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { deleteLibraryDocument, ingestDocument } from "../api";
import {
  DOC_TYPE_LABELS,
  type DocType,
  type HistoricalDocSummary,
} from "../types";

interface LibraryViewProps {
  documents: HistoricalDocSummary[];
  totalSections: number;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

const DOC_TYPES: DocType[] = [
  "security_policy",
  "security_procedure",
  "compliance_narrative",
  "rfp",
  "proposal",
  "manual",
  "other",
];

export function LibraryView({
  documents,
  totalSections,
  loading,
  onRefresh,
  onNotify,
}: LibraryViewProps) {
  const [mode, setMode] = useState<"file" | "paste">("file");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [docType, setDocType] = useState<DocType>("security_policy");
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      if (!title.trim()) {
        setTitle(dropped.name.replace(/\.[^.]+$/, ""));
      }
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (mode === "file" && !file) {
      onNotify("Choose a .md, .txt, .pdf, or .docx file to index.", "error");
      return;
    }
    if (mode === "paste" && !text.trim()) {
      onNotify("Paste document text before indexing.", "error");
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
      onNotify(
        `Indexed "${result.document.title}" (${result.sections_indexed} sections).`,
        "success"
      );
      setFile(null);
      setTitle("");
      setText("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      await onRefresh();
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
      onNotify(`Removed "${doc.title}" from the library.`, "success");
      await onRefresh();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not remove document.";
      onNotify(message, "error");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="page-container library-layout">
      <section className="panel ingest-panel" aria-labelledby="ingest-heading">
        <div className="panel-header">
          <h1 id="ingest-heading">Add historical document</h1>
          <p className="muted">
            Past policies, RFPs, and manuals are split into sections and indexed
            for citation search.
          </p>
        </div>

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

        <form className="stack-form" onSubmit={handleSubmit}>
          <div className="field-row">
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
          </div>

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
                  <span className="muted">
                    {(file.size / 1024).toFixed(1)} KB — click to choose a
                    different file
                  </span>
                </>
              ) : (
                <>
                  <strong>Drop a file here or click to browse</strong>
                  <span className="muted">
                    Supports Markdown (.md), text (.txt), PDF (.pdf), and Word
                    (.docx)
                  </span>
                </>
              )}
            </div>
          ) : (
            <label className="field">
              <span>Document text (Markdown headings split sections cleanly)</span>
              <textarea
                rows={8}
                placeholder={"## Data encryption\nAll customer data is encrypted at rest using AES-256..."}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
          )}

          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? "Indexing document..." : "Index document"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-labelledby="library-heading">
        <div className="panel-header row-between">
          <div>
            <h2 id="library-heading">Indexed library</h2>
            <p className="muted">
              {documents.length} documents across {totalSections} searchable
              sections.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void onRefresh()}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {documents.length === 0 ? (
          <div className="empty-state">
            <strong>No documents indexed yet.</strong>
            <p>
              Upload a past policy, RFP, or manual on the left to start building
              your citation library.
            </p>
          </div>
        ) : (
          <div className="table-wrap">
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
                {documents.map((doc) => {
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
                              {deleting ? "Removing..." : "Confirm"}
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
                            className="btn btn-ghost btn-xs"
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
      </section>
    </div>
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
