// Type definitions matching backend/server.py and docs/ARCHITECTURE.md Section 7.
// The browser does zero RAG work; it displays and edits data returned by /api/*.

export type DocType =
  | "security_policy"
  | "security_procedure"
  | "compliance_narrative"
  | "rfp"
  | "proposal"
  | "manual"
  | "other";

export type DocSource = "imported" | "approved_draft";

export type SectionStatus = "pending" | "approved" | "edited";

export type ConfidenceLevel = "high" | "medium" | "low";

export interface HealthResponse {
  status: "ok" | "degraded";
  embedding_model: string;
  device: string; // e.g. "cuda" or "cpu"
  fusion: string; // e.g. "dense"
  llm_model: string; // e.g. "deepseek-flash"
  document_count: number;
  section_count: number;
}

export interface HistoricalDocSummary {
  id: string;
  title: string;
  doc_type: DocType;
  source: DocSource;
  filename?: string | null;
  section_count: number;
  created_at: string;
}

export interface LibraryResponse {
  documents: HistoricalDocSummary[];
  total_sections: number;
}

export interface IngestResponse {
  document: HistoricalDocSummary;
  sections_indexed: number;
}

export interface RetrievalHit {
  citation_id: string; // e.g. "S1", "S2"
  section_id: string;
  doc_id: string;
  doc_title: string;
  doc_type: DocType;
  section_title: string;
  content: string;
  score: number; // Raw cosine similarity from 0 to 1
  rank: number;
}

export interface ClaimVerification {
  claim: string;
  citation_id?: string | null;
  verdict: "supported" | "partial" | "unsupported";
  evidence?: string | null;
}

export interface ConfidenceBreakdown {
  overall: number; // 0 to 1
  level: ConfidenceLevel;
  retrieval_score: number; // R: raw similarity score (0 to 1)
  grounding_score: number; // G: citation + number coverage (0 to 1)
  verification_score: number; // V: independent claim check (0 to 1)
  weights: {
    retrieval: number;
    grounding: number;
    verification: number;
  };
  applied_caps: string[];
  missing_details: string[];
  unsupported_claims: string[];
  unsupported_numbers: string[];
  claims: ClaimVerification[];
}

export interface DraftSection {
  id: string;
  project_id: string;
  title: string;
  prompt: string;
  position: number;
  status: SectionStatus;
  draft: string;
  used_section_ids: string[];
  sources: RetrievalHit[];
  selected_source_ids: string[]; // Sources toggled ON for next regenerate
  confidence: ConfidenceBreakdown | null;
  saved_to_library: boolean;
  guidance?: string | null;
  updated_at: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  section_count: number;
  approved_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetail {
  id: string;
  title: string;
  sections: DraftSection[];
  created_at: string;
  updated_at: string;
}

export interface RegenerateRequest {
  guidance?: string;
  selected_source_ids?: string[];
}

export interface PatchSectionRequest {
  draft?: string;
  status?: SectionStatus;
  selected_source_ids?: string[];
}

export interface SaveToLibraryResponse {
  section_id: string;
  doc_id: string;
  filename: string;
  total_sections: number;
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  security_policy: "Security policy",
  security_procedure: "Security procedure",
  compliance_narrative: "Compliance narrative",
  rfp: "RFP",
  proposal: "Proposal",
  manual: "Manual",
  other: "Other",
};
