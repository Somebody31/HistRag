import { useCallback, useEffect, useRef, useState } from "react";
import {
  getExportUrl,
  getHealth,
  getLibrary,
  getProject,
  listProjects,
} from "./api";
import { LibraryView } from "./components/LibraryView";
import { NewDraftView } from "./components/NewDraftView";
import { ReviewWorkspace } from "./components/ReviewWorkspace";
import {
  ChevronIcon,
  MarkdownIcon,
  WordDocIcon,
} from "./components/SharedControls";
import type {
  DraftSection,
  HistoricalDocSummary,
  ProjectDetail,
  ProjectSummary,
} from "./types";
import {
  readUrlState,
  writeUrlState,
  type EditorTab,
  type InputTab,
  type ViewKey,
} from "./urlState";

interface Toast {
  message: string;
  tone: "info" | "success" | "error";
}

export default function App() {
  const initialUrl = readUrlState();

  const [view, setView] = useState<ViewKey>(initialUrl.view);
  const [serverOffline, setServerOffline] = useState(false);

  const [documents, setDocuments] = useState<HistoricalDocSummary[]>([]);
  const [totalSections, setTotalSections] = useState(0);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryFilter, setLibraryFilter] = useState(initialUrl.q);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [projectLoading, setProjectLoading] = useState(true);

  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    initialUrl.section
  );
  const [editorTab, setEditorTab] = useState<EditorTab>(initialUrl.tab);
  const [newInputTab, setNewInputTab] = useState<InputTab>(initialUrl.input);

  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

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

  // Close export menu on Escape or outside click
  useEffect(() => {
    if (!exportOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setExportOpen(false);
    }
    function onDown(e: MouseEvent) {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [exportOpen]);

  const refreshHealth = useCallback(async () => {
    try {
      await getHealth();
      setServerOffline(false);
    } catch {
      setServerOffline(true);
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
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  const loadProject = useCallback(
    async (
      projectId: string,
      options?: {
        preferredSectionId?: string | null;
        switchView?: boolean;
        pushHistory?: boolean;
      }
    ) => {
      setProjectLoading(true);
      try {
        const detail = await getProject(projectId);
        const preferred = options?.preferredSectionId;
        const resolvedSection =
          preferred && detail.sections.some((s) => s.id === preferred)
            ? preferred
            : (detail.sections[0]?.id ?? null);

        setActiveProject(detail);
        setSelectedSectionId(resolvedSection);

        if (options?.switchView !== false) {
          setView("review");
          writeUrlState(
            {
              view: "review",
              draft: detail.id,
              section: resolvedSection,
              tab: "preview",
            },
            { push: options?.pushHistory }
          );
          setEditorTab("preview");
        }
      } catch (error) {
        notify(
          error instanceof Error ? error.message : "Could not load draft.",
          "error"
        );
      } finally {
        setProjectLoading(false);
      }
    },
    [notify]
  );

  // Initial load respecting URL parameters
  useEffect(() => {
    void refreshHealth();
    void refreshLibrary();

    void (async () => {
      const list = await refreshProjects();
      const targetId =
        initialUrl.draft && list.some((p) => p.id === initialUrl.draft)
          ? initialUrl.draft
          : list[0]?.id;

      if (targetId) {
        await loadProject(targetId, {
          preferredSectionId: initialUrl.section,
          switchView: false,
        });
      } else {
        setProjectLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep selectedSectionId valid when activeProject changes
  useEffect(() => {
    if (!activeProject || activeProject.sections.length === 0) {
      setSelectedSectionId(null);
      return;
    }
    const exists = activeProject.sections.some(
      (s) => s.id === selectedSectionId
    );
    if (!exists) {
      setSelectedSectionId(activeProject.sections[0].id);
    }
  }, [activeProject, selectedSectionId]);

  // Sync browser back/forward navigation with URL state
  useEffect(() => {
    function handlePopState() {
      const next = readUrlState();
      setView(next.view);
      setLibraryFilter(next.q);
      setEditorTab(next.tab);
      setNewInputTab(next.input);
      if (next.draft && next.draft !== activeProject?.id) {
        void loadProject(next.draft, {
          preferredSectionId: next.section,
          switchView: false,
        });
      } else if (next.section) {
        setSelectedSectionId(next.section);
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeProject?.id, loadProject]);

  function navigateToView(nextView: ViewKey) {
    setView(nextView);
    setExportOpen(false);
    writeUrlState(
      {
        view: nextView,
        draft: activeProject?.id ?? null,
        section: selectedSectionId,
        tab: editorTab,
        q: libraryFilter,
        input: newInputTab,
      },
      { push: true }
    );
  }

  function handleSelectSection(sectionId: string) {
    setSelectedSectionId(sectionId);
    writeUrlState(
      {
        view: "review",
        draft: activeProject?.id ?? null,
        section: sectionId,
        tab: editorTab,
      },
      { push: false }
    );
  }

  function handleSelectProject(projectId: string) {
    void loadProject(projectId, { switchView: true, pushHistory: true });
  }

  function handleEditorTabChange(tab: EditorTab) {
    setEditorTab(tab);
    writeUrlState({ view: "review", tab }, { push: false });
  }

  function handleLibraryFilterChange(value: string) {
    setLibraryFilter(value);
    writeUrlState({ view: "library", q: value }, { push: false });
  }

  function handleNewInputTabChange(tab: InputTab) {
    setNewInputTab(tab);
    writeUrlState({ view: "new", input: tab }, { push: false });
  }

  function handleProjectCreated(project: ProjectDetail) {
    const firstSection = project.sections[0]?.id ?? null;
    setActiveProject(project);
    setSelectedSectionId(firstSection);
    setProjectLoading(false);
    setView("review");
    setEditorTab("preview");
    writeUrlState(
      {
        view: "review",
        draft: project.id,
        section: firstSection,
        tab: "preview",
      },
      { push: true }
    );
    void refreshProjects();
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
    <div className="museum-app">
      <header className="top-nav">
        <div className="top-nav-inner">
          <button
            type="button"
            className="brand"
            onClick={() => navigateToView("review")}
          >
            <span className="brand-mark" aria-hidden="true">
              H
            </span>
            <span className="brand-name">HistRag</span>
          </button>

          <nav className="nav-links" aria-label="Workspace navigation">
            <button
              type="button"
              className={`nav-btn ${view === "review" ? "active" : ""}`}
              onClick={() => navigateToView("review")}
            >
              Review
            </button>
            <button
              type="button"
              className={`nav-btn ${view === "new" ? "active" : ""}`}
              onClick={() => navigateToView("new")}
            >
              New draft
            </button>
            <button
              type="button"
              className={`nav-btn ${view === "library" ? "active" : ""}`}
              onClick={() => navigateToView("library")}
            >
              <span>Library</span>
              {totalSections > 0 && (
                <span className="nav-count">{totalSections}</span>
              )}
            </button>
          </nav>

          <div className="top-right" ref={exportRef}>
            {serverOffline && (
              <span className="offline-pill" role="status">
                Server offline
              </span>
            )}

            {view === "review" && activeProject && (
              <div className="pop-anchor">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setExportOpen((v) => !v)}
                  aria-expanded={exportOpen}
                  aria-haspopup="menu"
                >
                  <span>Export</span>
                  <ChevronIcon direction="down" />
                </button>
                {exportOpen && (
                  <div className="popover" role="menu">
                    <a
                      className="pop-item"
                      href={getExportUrl(activeProject.id, "md")}
                      download
                      role="menuitem"
                      onClick={() => setExportOpen(false)}
                    >
                      <span className="pop-item-left">
                        <MarkdownIcon />
                        <span>Export Markdown</span>
                      </span>
                      <span className="pop-item-meta">.md</span>
                    </a>
                    <a
                      className="pop-item"
                      href={getExportUrl(activeProject.id, "docx")}
                      download
                      role="menuitem"
                      onClick={() => setExportOpen(false)}
                    >
                      <span className="pop-item-left">
                        <WordDocIcon />
                        <span>Export Word</span>
                      </span>
                      <span className="pop-item-meta">.docx</span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="gallery-stage">
        {view === "review" && (
          <ReviewWorkspace
            projects={projects}
            project={activeProject}
            loading={projectsLoading || projectLoading}
            selectedSectionId={selectedSectionId}
            editorMode={editorTab}
            onEditorModeChange={handleEditorTabChange}
            onSelectProject={handleSelectProject}
            onSelectSection={handleSelectSection}
            onProjectUpdated={handleProjectUpdated}
            onSectionUpdated={handleSectionUpdated}
            onNewDraftClick={() => navigateToView("new")}
            onLibraryChanged={handleLibraryChanged}
            onNotify={notify}
          />
        )}

        {view === "new" && (
          <NewDraftView
            mode={newInputTab}
            onModeChange={handleNewInputTabChange}
            onProjectCreated={handleProjectCreated}
            onNotify={notify}
          />
        )}

        {view === "library" && (
          <LibraryView
            documents={documents}
            loading={libraryLoading}
            filterText={libraryFilter}
            onFilterChange={handleLibraryFilterChange}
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
            className="btn btn-ghost btn-sm"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
