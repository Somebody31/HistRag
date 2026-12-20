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

type ViewKey = "review" | "new" | "library";

interface Toast {
  message: string;
  tone: "info" | "success" | "error";
}

export default function App() {
  const [view, setView] = useState<ViewKey>("review");
  const [railOpen, setRailOpen] = useState(true);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<HistoricalDocSummary[]>([]);
  const [totalSections, setTotalSections] = useState(0);
  const [libraryLoading, setLibraryLoading] = useState(false);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);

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
      setHealthError(error instanceof Error ? error.message : "Backend offline");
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
        setSelectedSectionId(detail.sections[0]?.id ?? null);
        setView("review");
      } catch (error) {
        notify(
          error instanceof Error ? error.message : "Could not load project.",
          "error"
        );
      }
    },
    [notify]
  );

  useEffect(() => {
    void refreshHealth();
    void refreshLibrary();
    void (async () => {
      const list = await refreshProjects();
      if (list.length > 0) {
        try {
          const latest = await getProject(list[0].id);
          setActiveProject(latest);
          setSelectedSectionId(latest.sections[0]?.id ?? null);
        } catch {
          // Leave workspace empty if project cannot be loaded.
        }
      }
    })();
  }, [refreshHealth, refreshLibrary, refreshProjects]);

  // Keep selectedSectionId valid when activeProject changes.
  useEffect(() => {
    if (!activeProject || activeProject.sections.length === 0) {
      setSelectedSectionId(null);
      return;
    }
    const exists = activeProject.sections.some((s) => s.id === selectedSectionId);
    if (!exists) {
      setSelectedSectionId(activeProject.sections[0].id);
    }
  }, [activeProject, selectedSectionId]);

  function handleProjectCreated(project: ProjectDetail) {
    setActiveProject(project);
    setSelectedSectionId(project.sections[0]?.id ?? null);
    void refreshProjects();
    setView("review");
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
    <div className="app-frame">
      {/* Collapsible Left Navigation Rail */}
      <aside
        className={`sidebar ${railOpen ? "" : "collapsed"}`}
        aria-label="Workspace navigation"
      >
        <div className="sidebar-head">
          <button
            type="button"
            className="brand-btn"
            onClick={() => setView(activeProject ? "review" : "library")}
          >
            <span className="brand-mark" aria-hidden="true">
              H
            </span>
            <span className="brand-name">HistRag</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setRailOpen(false)}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            ‹
          </button>
        </div>

        <nav className="sidebar-scroll">
          <div className="rail-group">
            <button
              type="button"
              className={`rail-item ${view === "new" ? "active" : ""}`}
              onClick={() => setView("new")}
            >
              <span className="rail-item-main">
                <span aria-hidden="true">+</span>
                <span className="rail-item-label">New draft</span>
              </span>
            </button>

            <button
              type="button"
              className={`rail-item ${view === "library" ? "active" : ""}`}
              onClick={() => setView("library")}
            >
              <span className="rail-item-main">
                <span className="rail-item-label">Historical library</span>
              </span>
              <span className="rail-count">{totalSections}</span>
            </button>
          </div>

          <div className="rail-group">
            <div className="rail-group-label">Drafts</div>
            {projects.length === 0 ? (
              <div className="small dim" style={{ padding: "4px 8px" }}>
                No drafts yet
              </div>
            ) : (
              projects.map((p) => {
                const isCurrentProject =
                  view === "review" && activeProject?.id === p.id;
                return (
                  <div key={p.id}>
                    <button
                      type="button"
                      className={`rail-item ${isCurrentProject ? "active" : ""}`}
                      onClick={() => void openProject(p.id)}
                    >
                      <span className="rail-item-main">
                        <span className="rail-item-label">{p.title}</span>
                      </span>
                      <span className="rail-count">
                        {p.approved_count}/{p.section_count}
                      </span>
                    </button>

                    {isCurrentProject && activeProject && (
                      <ul className="rail-sections">
                        {activeProject.sections.map((sec, idx) => {
                          const isSelected = sec.id === selectedSectionId;
                          return (
                            <li key={sec.id}>
                              <button
                                type="button"
                                className={`rail-section-btn ${isSelected ? "active" : ""}`}
                                onClick={() => setSelectedSectionId(sec.id)}
                                title={sec.title}
                              >
                                <span
                                  className={`status-dot-sm dot-${sec.status}`}
                                />
                                <span className="rail-section-title">
                                  {idx + 1}. {sec.title}
                                </span>
                                {sec.confidence && (
                                  <span className="rail-count">
                                    {Math.round(sec.confidence.overall * 100)}%
                                  </span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </nav>

        <div
          className="sidebar-foot"
          title={
            health
              ? `Model: ${health.embedding_model} | LLM: ${health.llm_model} | Fusion: ${health.fusion}`
              : healthError ?? "Waiting for backend on :8000"
          }
        >
          <span className={`status-dot ${health ? "online" : "offline"}`} />
          <span className="sidebar-foot-text">
            {health
              ? `${shortModelName(health.embedding_model)} · ${health.device.toUpperCase()}`
              : "Backend offline"}
          </span>
        </div>
      </aside>

      {/* Main Canvas Stage */}
      <div className="main-stage">
        {view === "review" && (
          <ReviewWorkspace
            railOpen={railOpen}
            onOpenRail={() => setRailOpen(true)}
            project={activeProject}
            selectedSectionId={selectedSectionId}
            onSelectSection={setSelectedSectionId}
            onProjectUpdated={handleProjectUpdated}
            onSectionUpdated={handleSectionUpdated}
            onNewDraftClick={() => setView("new")}
            onLibraryChanged={handleLibraryChanged}
            onNotify={notify}
          />
        )}
        {view === "new" && (
          <NewDraftView
            railOpen={railOpen}
            onOpenRail={() => setRailOpen(true)}
            onProjectCreated={handleProjectCreated}
            onNotify={notify}
          />
        )}
        {view === "library" && (
          <LibraryView
            railOpen={railOpen}
            onOpenRail={() => setRailOpen(true)}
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
