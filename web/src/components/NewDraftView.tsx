import { type FormEvent, useRef, useState } from "react";
import { createProject, generateProject } from "../api";
import type { ProjectDetail } from "../types";

interface NewDraftViewProps {
  railOpen: boolean;
  onOpenRail: () => void;
  onProjectCreated: (project: ProjectDetail) => void;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function NewDraftView({
  railOpen,
  onOpenRail,
  onProjectCreated,
  onNotify,
}: NewDraftViewProps) {
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"paste" | "file">("paste");
  const [questionsText, setQuestionsText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [generateNow, setGenerateNow] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      onNotify("Give this draft project a title.", "error");
      return;
    }
    if (mode === "paste" && !questionsText.trim()) {
      onNotify("Paste at least one question or section heading.", "error");
      return;
    }
    if (mode === "file" && !file) {
      onNotify("Choose a target document file to split into sections.", "error");
      return;
    }

    setSubmitting(true);
    try {
      let project = await createProject({
        title: title.trim(),
        questionsText: mode === "paste" ? questionsText : undefined,
        file: mode === "file" ? file : null,
      });

      if (generateNow && project.sections.length > 0) {
        onNotify(
          `Created "${project.title}" (${project.sections.length} sections). Generating drafts…`,
          "info"
        );
        project = await generateProject(project.id);
        onNotify(
          `Generated ${project.sections.length} draft sections with citations.`,
          "success"
        );
      } else {
        onNotify(
          `Created "${project.title}" with ${project.sections.length} sections.`,
          "success"
        );
      }

      setTitle("");
      setQuestionsText("");
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onProjectCreated(project);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not create project.";
      onNotify(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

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
            <span className="breadcrumb-current">New draft</span>
          </div>
        </div>
      </header>

      <main className="main-scroll">
        <form className="composer-wrap" onSubmit={handleSubmit}>
          <input
            type="text"
            className="composer-title-input"
            placeholder="Draft title (e.g. Acme Security Questionnaire Q4)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Draft title"
            autoFocus
          />

          <div className="segmented" role="tablist" aria-label="Target input">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "paste"}
              className={mode === "paste" ? "active" : ""}
              onClick={() => setMode("paste")}
            >
              Paste questions
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "file"}
              className={mode === "file" ? "active" : ""}
              onClick={() => setMode("file")}
            >
              Upload template
            </button>
          </div>

          {mode === "paste" ? (
            <label className="field">
              <span>Questions or markdown headings (one per line)</span>
              <textarea
                rows={11}
                placeholder={
                  "How is customer data encrypted at rest and in transit?\nDescribe your incident response process and notification timeline.\n## Access control and MFA\nHow do you manage employee access reviews?"
                }
                value={questionsText}
                onChange={(e) => setQuestionsText(e.target.value)}
              />
            </label>
          ) : (
            <div
              className={`dropzone ${file ? "has-file" : ""}`}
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
                  <strong>Choose a target document</strong>
                  <span className="muted small">
                    Accepts .md, .txt, .pdf, or .docx templates
                  </span>
                </>
              )}
            </div>
          )}

          <div className="composer-footer">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={generateNow}
                onChange={(e) => setGenerateNow(e.target.checked)}
              />
              <span>Generate drafts immediately</span>
            </label>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting
                ? generateNow
                  ? "Creating and generating…"
                  : "Creating…"
                : generateNow
                  ? "Create and generate"
                  : "Create draft"}
            </button>
          </div>
        </form>
      </main>
    </>
  );
}
