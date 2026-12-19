import { type FormEvent, useRef, useState } from "react";
import { createProject, generateProject } from "../api";
import type { ProjectDetail, ProjectSummary } from "../types";

interface NewDraftViewProps {
  projects: ProjectSummary[];
  onProjectCreated: (project: ProjectDetail) => void;
  onOpenProject: (projectId: string) => Promise<void>;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function NewDraftView({
  projects,
  onProjectCreated,
  onOpenProject,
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
          `Created "${project.title}" (${project.sections.length} sections). Generating drafts...`,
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
    <div className="page-container new-draft-layout">
      <section className="panel" aria-labelledby="new-draft-heading">
        <div className="panel-header">
          <h1 id="new-draft-heading">Start a new draft</h1>
          <p className="muted">
            Paste incoming RFP questions, security questionnaire prompts, or
            upload a target template. Each line or heading becomes a section to
            draft and review.
          </p>
        </div>

        <form className="stack-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Project title</span>
            <input
              type="text"
              placeholder="e.g. Acme Corp Security Questionnaire Q4"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="segmented" role="tablist" aria-label="Target input">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "paste"}
              className={mode === "paste" ? "active" : ""}
              onClick={() => setMode("paste")}
            >
              Paste questions or headings
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "file"}
              className={mode === "file" ? "active" : ""}
              onClick={() => setMode("file")}
            >
              Upload target document
            </button>
          </div>

          {mode === "paste" ? (
            <label className="field">
              <span>Questions or markdown headings (one per line)</span>
              <textarea
                rows={9}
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
                  <span className="muted">
                    {(file.size / 1024).toFixed(1)} KB — click to replace
                  </span>
                </>
              ) : (
                <>
                  <strong>Choose a target document</strong>
                  <span className="muted">
                    Accepts .md, .txt, .pdf, or .docx templates
                  </span>
                </>
              )}
            </div>
          )}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={generateNow}
              onChange={(e) => setGenerateNow(e.target.checked)}
            />
            <span>Generate all sections immediately after creating</span>
          </label>

          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting
                ? generateNow
                  ? "Creating and generating..."
                  : "Creating project..."
                : generateNow
                  ? "Create and generate all sections"
                  : "Create project"}
            </button>
          </div>
        </form>
      </section>

      <aside className="panel" aria-labelledby="recent-projects-heading">
        <div className="panel-header">
          <h2 id="recent-projects-heading">Recent drafts</h2>
          <p className="muted">Reopen a project to continue reviewing.</p>
        </div>

        {projects.length === 0 ? (
          <div className="empty-state">
            <strong>No draft projects yet.</strong>
            <p>Create your first project to open the review workspace.</p>
          </div>
        ) : (
          <ul className="project-list">
            {projects.map((project) => (
              <li key={project.id}>
                <button
                  type="button"
                  className="project-list-item"
                  onClick={() => void onOpenProject(project.id)}
                >
                  <span className="project-list-title">{project.title}</span>
                  <span className="muted small">
                    {project.approved_count} of {project.section_count} approved
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
