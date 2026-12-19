import { useCallback, useEffect, useState } from "react";
import { getHealth, getLibrary, getProject, listProjects } from "./api";
import { LibraryView } from "./components/LibraryView";
import { NewDraftView } from "./components/NewDraftView";
import { ReviewWorkspace } from "./components/ReviewWorkspace";
import type {
  DraftSection,
  HealthResponse,
  HistoricalDocSummary,
  ProjectDetail,
  ProjectSummary,
} from "./types";

type TabKey = "review" | "new" | "library";

interface Toast {
  message: string;
  tone: "info" | "success" | "error";
}

export default function App() {
  const [tab, setTab] = useState<TabKey>("review");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<HistoricalDocSummary[]>([]);
  const [totalSections, setTotalSections] = useState(0);
  const [libraryLoading, setLibraryLoading] = useState(false);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(
    null
  );

  const [toast, setToast] = useState<Toast | null>(null);

  const notify = useCallback(
    (message: string, tone: "info" | "success" | "error" = "info") => {
      setToast({ message, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshHealth = useCallback(async () => {
    try {
      const data = await getHealth();
      setHealth(data);
      setHealthError(null);
    } catch (error) {
      setHealth(null);
      setHealthError(
        error instanceof Error ? error.message : "Backend offline"
      );
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    setLibraryLoading(true);
    try {
      const data = await getLibrary();
      setDocuments(data.documents);
      setTotalSections(data.total_sections);
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not load library.",
        "error"
      );
    } finally {
      setLibraryLoading(false);
    }
  }, [notify]);

  const refreshProjects = useCallback(async () => {
    try {
      const list = await listProjects();
      setProjects(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const openProject = useCallback(
    async (projectId: string) => {
      try {
        const detail = await getProject(projectId);
        setActiveProject(detail);
        setTab("review");
      } catch (error) {
        notify(
          error instanceof Error ? error.message : "Could not load project.",
          "error"
        );
      }
    },
    [notify]
  );

  // Initial load of status, library, and latest project.
  useEffect(() => {
    void refreshHealth();
    void refreshLibrary();
    void (async () => {
      const list = await refreshProjects();
      if (list.length > 0) {
        try {
          const latest = await getProject(list[0].id);
          setActiveProject(latest);
        } catch {
          // Leave workspace empty if project cannot be loaded.
        }
      }
    })();
  }, [refreshHealth, refreshLibrary, refreshProjects]);

  function handleProjectCreated(project: ProjectDetail) {
    setActiveProject(project);
    void refreshProjects();
    setTab("review");
  }

  function handleProjectUpdated(project: ProjectDetail) {
    setActiveProject(project);
    void refreshProjects();
  }

  function handleSectionUpdated(section: DraftSection) {
    setActiveProject((prev) => {
      if (!prev || prev.id !== section.project_id) return prev;
      return {
        ...prev,
        sections: prev.sections.map((s) => (s.id === section.id ? section : s)),
      };
    });
    void refreshProjects();
  }

  const handleLibraryChanged = useCallback(async () => {
    await Promise.all([refreshLibrary(), refreshHealth()]);
  }, [refreshLibrary, refreshHealth]);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            H
          </span>
          <div>
            <div className="brand-title">HistRag</div>
            <div className="brand-subtitle">Cited historical drafting</div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Primary">
          <button
            type="button"
            className={`nav-tab ${tab === "review" ? "active" : ""}`}
            onClick={() => setTab("review")}
          >
            Review workspace
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "new" ? "active" : ""}`}
            onClick={() => setTab("new")}
          >
            New draft
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "library" ? "active" : ""}`}
            onClick={() => setTab("library")}
          >
            Historical library
          </button>
        </nav>

        <div className="status-area">
          {health ? (
            <div
              className="status-badge status-online"
              title={`LLM: ${health.llm_model} | Fusion: ${health.fusion}`}
            >
              <span className="status-dot" />
              <span>{shortModelName(health.embedding_model)}</span>
              <span className="status-sep" />
              <span>{health.device.toUpperCase()}</span>
              <span className="status-sep" />
              <span className="tabular">{health.section_count} sections</span>
            </div>
          ) : (
            <div
              className="status-badge status-offline"
              title={healthError ?? "Waiting for FastAPI backend on :8000"}
            >
              <span className="status-dot" />
              <span>Backend offline</span>
            </div>
          )}
        </div>
      </header>

      <div className="app-body">
        {tab === "review" && (
          <ReviewWorkspace
            projects={projects}
            project={activeProject}
            onSelectProject={openProject}
            onProjectUpdated={handleProjectUpdated}
            onSectionUpdated={handleSectionUpdated}
            onNewDraftClick={() => setTab("new")}
            onLibraryChanged={handleLibraryChanged}
            onNotify={notify}
          />
        )}
        {tab === "new" && (
          <NewDraftView
            projects={projects}
            onProjectCreated={handleProjectCreated}
            onOpenProject={openProject}
            onNotify={notify}
          />
        )}
        {tab === "library" && (
          <LibraryView
            documents={documents}
            totalSections={totalSections}
            loading={libraryLoading}
            onRefresh={handleLibraryChanged}
            onNotify={notify}
          />
        )}
      </div>

      {toast && (
        <div
          className={`toast toast-${toast.tone}`}
          role="status"
          aria-live="polite"
        >
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}

function shortModelName(model: string): string {
  const parts = model.split("/");
  return parts[parts.length - 1] || model;
}
