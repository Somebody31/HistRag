// Keeps active view, selected draft/section, tabs, and filters in URL query
// parameters so every view is shareable and survives a page refresh.

export type ViewKey = "review" | "new" | "library";
export type EditorTab = "preview" | "edit";
export type InputTab = "paste" | "file";

export interface UrlState {
  view: ViewKey;
  draft: string | null;
  section: string | null;
  tab: EditorTab;
  q: string;
  input: InputTab;
}

export function readUrlState(): UrlState {
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get("view");
  const view: ViewKey =
    rawView === "new" || rawView === "library" || rawView === "review"
      ? rawView
      : "review";

  const rawTab = params.get("tab");
  const tab: EditorTab = rawTab === "edit" ? "edit" : "preview";

  const rawInput = params.get("input");
  const input: InputTab = rawInput === "file" ? "file" : "paste";

  return {
    view,
    draft: params.get("draft") || null,
    section: params.get("section") || null,
    tab,
    q: params.get("q") || "",
    input,
  };
}

export function writeUrlState(
  next: Partial<UrlState>,
  options: { push?: boolean } = {}
): void {
  const current = readUrlState();
  const merged: UrlState = { ...current, ...next };
  const params = new URLSearchParams();

  params.set("view", merged.view);

  if (merged.view === "review") {
    if (merged.draft) params.set("draft", merged.draft);
    if (merged.section) params.set("section", merged.section);
    if (merged.tab === "edit") params.set("tab", "edit");
  } else if (merged.view === "library") {
    if (merged.q.trim()) params.set("q", merged.q.trim());
  } else if (merged.view === "new") {
    if (merged.input === "file") params.set("input", "file");
  }

  const search = params.toString();
  const nextUrl = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  if (nextUrl === currentUrl) return;

  if (options.push) {
    window.history.pushState(null, "", nextUrl);
  } else {
    window.history.replaceState(null, "", nextUrl);
  }
}
