// Thin typed fetch helpers for every route in docs/ARCHITECTURE.md Section 7.
// Vite proxies /api/* to http://127.0.0.1:8000 during local development.

import type {
  DocType,
  DraftSection,
  HealthResponse,
  IngestResponse,
  LibraryResponse,
  PatchSectionRequest,
  ProjectDetail,
  ProjectSummary,
  RegenerateRequest,
  SaveToLibraryResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (typeof body?.detail === "string") {
        message = body.detail;
      } else if (typeof body?.error === "string") {
        message = body.error;
      }
    } catch {
      const text = await response.text().catch(() => "");
      if (text) message = text;
    }
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health");
}

export function getLibrary(): Promise<LibraryResponse> {
  return requestJson<LibraryResponse>("/api/library");
}

export function ingestDocument(params: {
  file?: File | null;
  text?: string;
  title?: string;
  docType: DocType;
}): Promise<IngestResponse> {
  const form = new FormData();
  if (params.file) form.append("file", params.file);
  if (params.text?.trim()) form.append("text", params.text.trim());
  if (params.title?.trim()) form.append("title", params.title.trim());
  form.append("doc_type", params.docType);
  return requestJson<IngestResponse>("/api/library/ingest", {
    method: "POST",
    body: form,
  });
}

export function deleteLibraryDocument(docId: string): Promise<void> {
  return requestJson<void>(`/api/library/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
}

export function listProjects(): Promise<ProjectSummary[]> {
  return requestJson<ProjectSummary[]>("/api/projects");
}

export function createProject(params: {
  title: string;
  questionsText?: string;
  file?: File | null;
}): Promise<ProjectDetail> {
  const form = new FormData();
  form.append("title", params.title.trim());
  if (params.questionsText?.trim()) {
    form.append("questions_text", params.questionsText.trim());
  }
  if (params.file) form.append("file", params.file);
  return requestJson<ProjectDetail>("/api/projects", {
    method: "POST",
    body: form,
  });
}

export function getProject(projectId: string): Promise<ProjectDetail> {
  return requestJson<ProjectDetail>(
    `/api/projects/${encodeURIComponent(projectId)}`
  );
}

export function generateProject(
  projectId: string,
  sectionIds?: string[]
): Promise<ProjectDetail> {
  const body =
    sectionIds && sectionIds.length > 0
      ? JSON.stringify({ section_ids: sectionIds })
      : JSON.stringify({});
  return requestJson<ProjectDetail>(
    `/api/projects/${encodeURIComponent(projectId)}/generate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }
  );
}

export function regenerateSection(
  sectionId: string,
  payload: RegenerateRequest
): Promise<DraftSection> {
  return requestJson<DraftSection>(
    `/api/sections/${encodeURIComponent(sectionId)}/regenerate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export function patchSection(
  sectionId: string,
  payload: PatchSectionRequest
): Promise<DraftSection> {
  return requestJson<DraftSection>(
    `/api/sections/${encodeURIComponent(sectionId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export function saveSectionToLibrary(
  sectionId: string
): Promise<SaveToLibraryResponse> {
  return requestJson<SaveToLibraryResponse>(
    `/api/sections/${encodeURIComponent(sectionId)}/save-to-library`,
    {
      method: "POST",
    }
  );
}

export function getExportUrl(
  projectId: string,
  format: "md" | "docx"
): string {
  return `/api/projects/${encodeURIComponent(projectId)}/export?format=${format}`;
}
