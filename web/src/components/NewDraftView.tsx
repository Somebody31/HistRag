import { type FormEvent, useState } from "react";
import { createProject, generateProject } from "../api";
import type { ProjectDetail } from "../types";
import type { InputTab } from "../urlState";
import { FileDropzone, SegmentedControl } from "./SharedControls";

const INPUT_OPTIONS = [
  { value: "paste", label: "Paste questions" },
  { value: "file", label: "Upload file" },
] as const;

interface NewDraftViewProps {
  mode: InputTab;
  onModeChange: (mode: InputTab) => void;
  onProjectCreated: (project: ProjectDetail) => void;
  onNotify: (message: string, tone?: "info" | "success" | "error") => void;
}

export function NewDraftView({
  mode,
  onModeChange,
  onProjectCreated,
  onNotify,
}: NewDraftViewProps) {
  const [title, setTitle] = useState("");
  const [questionsText, setQuestionsText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [generateNow, setGenerateNow] = useState(true);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleFileSelected(chosen: File | null) {
    setFile(chosen);
    setInputError(null);
    if (chosen && !title.trim()) {
      setTitle(chosen.name.replace(/\.[^.]+$/, ""));
      setTitleError(null);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    let hasError = false;

    if (!title.trim()) {
      setTitleError("Enter a draft title.");
      hasError = true;
    } else {
      setTitleError(null);
    }

    if (mode === "paste" && !questionsText.trim()) {
      setInputError("Enter at least one question or section heading.");
      hasError = true;
    } else if (mode === "file" && !file) {
      setInputError("Choose a file to split into sections.");
      hasError = true;
    } else {
      setInputError(null);
    }

    if (hasError) return;

    setSubmitting(true);
    try {
      let project = await createProject({
        title: title.trim(),
        questionsText: mode === "paste" ? questionsText : undefined,
        file: mode === "file" ? file : null,
      });

      if (generateNow && project.sections.length > 0) {
        onNotify(`Drafting "${project.title}"…`, "info");
        project = await generateProject(project.id);
        onNotify(`Drafted "${project.title}".`, "success");
      } else {
        onNotify(`Created "${project.title}".`, "success");
      }

      setTitle("");
      setQuestionsText("");
      setFile(null);
      onProjectCreated(project);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not create draft.";
      onNotify(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="plinth">
      <h1 className="plinth-title">New draft</h1>
      <p className="plinth-prompt">
        Split pasted questions or a questionnaire file into sections drafted
        from your library.
      </p>

      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="draft-title" className="field-label">
            Title
          </label>
          <input
            id="draft-title"
            type="text"
            className="input"
            placeholder="Acme Security Questionnaire Q4"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (titleError) setTitleError(null);
            }}
            autoFocus
          />
          {titleError && (
            <div className="field-error" role="alert">
              {titleError}
            </div>
          )}
        </div>

        <div className="field">
          <SegmentedControl
            ariaLabel="Draft input method"
            options={INPUT_OPTIONS}
            value={mode}
            onChange={(next) => {
              onModeChange(next);
              setInputError(null);
            }}
          />
        </div>

        {mode === "paste" ? (
          <div className="field">
            <label
              htmlFor="draft-questions"
              className="field-label"
              title="Enter one question per line or use headings to split into sections"
            >
              Questions or headings
            </label>
            <textarea
              id="draft-questions"
              className="textarea"
              rows={8}
              placeholder={
                "How is customer data encrypted at rest and in transit?\nDescribe your incident response process and notification timeline.\nHow do you manage employee access reviews?"
              }
              value={questionsText}
              onChange={(e) => {
                setQuestionsText(e.target.value);
                if (inputError) setInputError(null);
              }}
            />
            {inputError && (
              <div className="field-error" role="alert">
                {inputError}
              </div>
            )}
          </div>
        ) : (
          <FileDropzone
            id="draft-file"
            label="Template file"
            file={file}
            error={inputError}
            onFileChange={handleFileSelected}
          />
        )}

        <div className="form-foot">
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={generateNow}
              onChange={(e) => setGenerateNow(e.target.checked)}
            />
            <span>Generate answers right away</span>
          </label>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
          >
            {submitting
              ? generateNow
                ? "Drafting…"
                : "Creating…"
              : generateNow
                ? "Create and draft"
                : "Create draft"}
          </button>
        </div>
      </form>
    </main>
  );
}
