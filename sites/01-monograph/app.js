/* HistRag 01 — Calm Archival Monograph (Single-Focus Progressive Disclosure) */
(function () {
  "use strict";
  const DOC_TYPES = { security_policy: "Security policy", security_procedure: "Security procedure", compliance_narrative: "Compliance narrative", rfp: "RFP", proposal: "Proposal", manual: "Manual", other: "Other" };
  const SEED_DOCS = [
    { id: "j1-proc-access", title: "Access Control Procedures", doc_type: "security_procedure", source: "imported", filename: "access-control-procedures.md", section_count: 14 },
    { id: "j1-proc-physical", title: "Physical Security Procedures", doc_type: "security_procedure", source: "imported", filename: "physical-security.md", section_count: 9 },
    { id: "j1-proc-employee", title: "Employee Security Lifecycle Procedures", doc_type: "security_procedure", source: "imported", filename: "employee-lifecycle.md", section_count: 11 },
    { id: "j1-policy-crypto", title: "Cryptography & Data Protection Policy", doc_type: "security_policy", source: "imported", filename: "cryptography-policy.md", section_count: 18 },
    { id: "j1-proc-ir", title: "Incident Response & Breach Notification Playbook", doc_type: "security_procedure", source: "imported", filename: "incident-response-playbook.pdf", section_count: 22 },
    { id: "j1-comp-soc2", title: "SOC 2 Type II Trust Services Narrative", doc_type: "compliance_narrative", source: "imported", filename: "soc2-narrative-2026.docx", section_count: 33 },
    { id: "j1-policy-vendor", title: "Third-Party & Vendor Risk Management Policy", doc_type: "security_policy", source: "imported", filename: "vendor-risk-policy.md", section_count: 12 },
    { id: "approved-enc-q4", title: "Enterprise Security RFP — Data Encryption Controls", doc_type: "other", source: "approved_draft", filename: "approved-enc-q4.md", section_count: 1 },
  ];
  const SEED_PROJECTS = [
    {
      id: "proj-rfp", title: "Enterprise Security RFP — Q4",
      sections: [
        {
          id: "s1", title: "How is MFA enforced for employee access?", prompt: "Describe multi-factor authentication enforcement, approved authenticators, and exception handling.",
          status: "pending", saved_to_library: false, guidance: "",
          draft: "**How MFA is enforced for employee access**\n\nMulti-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible [S1]. The Organization implements a managed service provider to deliver MFA [S1].\n\n**Approved MFA methods** [S1]\n- Push notification via the managed service provider mobile app (default and preferred for end-user access) [S1]\n- Hardware MFA token, required for the root user of AWS accounts [S1]\n- Unique cryptographic certificate tied to a device [S1]\n- Time-based One-Time Password (TOTP) delivered via mobile authenticator app [S1]\n- SMS text message passcode, permitted only if it is the sole supported option [S1]\n\n**Enforcement posture and gaps**\n- Policy states MFA should be enabled \"whenever possible\" rather than a universal mandate [S1]. [TBD: clarify mandatory scope across all employee systems]\n- Access provisioning follows job role and onboarding ticket approval [S3]. [TBD: name the owner verifying MFA enrollment before access activation]",
          sources: [
            { citation_id: "S1", section_id: "a1", doc_title: "Access Control Procedures", doc_type: "security_procedure", section_title: "Multi-factor Authentication", score: 0.583, content: "Multi-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible. Approved methods include push notification (default), hardware MFA token (required for AWS root), device certificate, TOTP app, SMS (only if sole option), or secure physical facility." },
            { citation_id: "S2", section_id: "a2", doc_title: "Physical Security Procedures", doc_type: "security_procedure", section_title: "Physical Security", score: 0.521, content: "Physical access is restricted using badge readers and smart locks. Access and keys are revoked upon termination; records are audited annually and retained for 7 years." },
            { citation_id: "S3", section_id: "a3", doc_title: "Employee Security Lifecycle Procedures", doc_type: "security_procedure", section_title: "Employee Onboarding Procedures", score: 0.507, content: "Standard access is provisioned according to job role and approval recorded in the HR onboarding ticket. Non-standard access requires additional approval." },
          ],
          selected_source_ids: ["a1", "a2", "a3"],
          confidence: {
            overall: 0.7, level: "medium", retrieval_score: 0.483, grounding_score: 0.908, verification_score: 0.958,
            applied_caps: ["Contains [TBD] gaps (capped at 70%)"],
            missing_details: ["Universal vs. risk-scoped MFA mandate", "Owner verifying MFA enrollment during onboarding"],
            unsupported_claims: [], unsupported_numbers: [],
            claims: [
              { claim: "MFA is a standard control for critical systems and applications", citation_id: "S1", verdict: "supported", evidence: "standard control used by the Organization to provide strong access control" },
              { claim: "Hardware MFA token is required for AWS root accounts", citation_id: "S1", verdict: "supported", evidence: "hardware MFA token (required for AWS root)" },
              { claim: "Control is phrased as 'whenever possible' rather than universal mandate", citation_id: "S1", verdict: "partial", evidence: "should be enabled whenever possible." },
              { claim: "Access provisioning follows job role and onboarding ticket approval", citation_id: "S3", verdict: "supported", evidence: "provisioned according to job role and approval recorded in the HR onboarding ticket." },
            ],
          },
        },
        {
          id: "s2", title: "How is customer data encrypted at rest and in transit?", prompt: "Detail encryption algorithms, KMS rotation cadence, and endpoint disk encryption.",
          status: "approved", saved_to_library: true, guidance: "",
          draft: "**Encryption at rest and in transit**\n\nAll production customer databases, object buckets, and backups are encrypted at rest using AES-256 via centralized cloud KMS with automatic annual key rotation [S1].\n\n- Network traffic enforces TLS 1.2 or higher (TLS 1.3 preferred on public ingress) with HSTS enabled [S1].\n- Workstations enforce full-disk encryption via FileVault (macOS) and BitLocker (Windows) [S2].\n- Cryptographic key usage logs stream to immutable audit trails retained for 7 years [S3].",
          sources: [
            { citation_id: "S1", section_id: "b1", doc_title: "Cryptography & Data Protection Policy", doc_type: "security_policy", section_title: "Data-at-Rest & Transport", score: 0.864, content: "Production databases, object buckets, and backups use AES-256 via cloud KMS with automatic annual rotation. Traffic enforces TLS 1.2+ with HSTS." },
            { citation_id: "S2", section_id: "b2", doc_title: "Access Control Procedures", doc_type: "security_procedure", section_title: "Workstation / Endpoints", score: 0.791, content: "Workstations enforce FileVault (macOS) or BitLocker (Windows) full-disk encryption." },
            { citation_id: "S3", section_id: "b3", doc_title: "SOC 2 Type II Trust Services Narrative", doc_type: "compliance_narrative", section_title: "Key Management & Logging", score: 0.748, content: "Key usage and rotation events stream to immutable 7-year audit logs." },
          ],
          selected_source_ids: ["b1", "b2", "b3"],
          confidence: {
            overall: 0.91, level: "high", retrieval_score: 0.801, grounding_score: 0.96, verification_score: 0.96,
            applied_caps: [], missing_details: [], unsupported_claims: [], unsupported_numbers: [],
            claims: [
              { claim: "Production databases and backups use AES-256 with annual KMS rotation", citation_id: "S1", verdict: "supported", evidence: "AES-256 via cloud KMS with automatic annual rotation." },
              { claim: "Traffic enforces TLS 1.2+ with HSTS", citation_id: "S1", verdict: "supported", evidence: "Traffic enforces TLS 1.2+ with HSTS." },
              { claim: "Key usage logs are retained immutably for 7 years", citation_id: "S3", verdict: "supported", evidence: "immutable 7-year audit logs." },
            ],
          },
        },
        {
          id: "s3", title: "Breach notification SLA and EU sovereign residency", prompt: "Confirm contractual notification SLA and EU Frankfurt hosting availability.",
          status: "edited", saved_to_library: false, guidance: "",
          draft: "**Incident escalation and notification**\n\nConfirmed security incidents impacting customer data escalate to the Security Officer and Legal Counsel [S1]. External notifications are issued within 72 hours of confirming a reportable personal data breach [S1].\n\n**Flagged policy gaps**\n- A draft reference to a 4-hour executive notice SLA lacks documentary support.\n- [TBD: confirm contractual availability of EU Frankfurt sovereign cloud hosting]",
          sources: [
            { citation_id: "S1", section_id: "c1", doc_title: "Incident Response & Breach Notification Playbook", doc_type: "security_procedure", section_title: "External Breach Notification", score: 0.461, content: "Confirmed breaches escalate to Security Officer and Legal Counsel. External notifications issue within 72 hours of confirming a reportable personal data breach." },
          ],
          selected_source_ids: ["c1"],
          confidence: {
            overall: 0.44, level: "low", retrieval_score: 0.402, grounding_score: 0.62, verification_score: 0.5,
            applied_caps: ["Unverified claim or number detected (capped at 45%)"],
            missing_details: ["Dedicated EU Frankfurt sovereign hosting commitment"],
            unsupported_claims: ["4-hour executive notice SLA"], unsupported_numbers: ["4-hour"],
            claims: [
              { claim: "Notifications issued within 72 hours of confirming reportable breach", citation_id: "S1", verdict: "supported", evidence: "within 72 hours of confirming a reportable personal data breach." },
              { claim: "4-hour executive notice SLA guaranteed by policy", citation_id: null, verdict: "unsupported", evidence: "No 4-hour SLA present in retrieved documents." },
            ],
          },
        },
      ],
    },
    {
      id: "proj-soc2", title: "SOC 2 Type II Readiness",
      sections: [
        { id: "n1", title: "Vendor Risk Assessment & Annual Reviews", prompt: "Outline third-party sub-processor evaluation prior to onboarding and annual review cadence.", status: "pending", saved_to_library: false, guidance: "", draft: "", sources: [], selected_source_ids: [], confidence: null },
      ],
    },
  ];

  const state = {
    view: "review",
    documents: JSON.parse(JSON.stringify(SEED_DOCS)),
    projects: JSON.parse(JSON.stringify(SEED_PROJECTS)),
    projectId: "proj-rfp",
    sectionId: "s1",
    editorMode: "preview",
    draftBuffer: "",
    guidance: "",
    drawer: null, // null | "index" | "inspect" | "add-doc"
    inspectTab: "sources", // "sources" | "confidence" | "claims"
    highlightedCite: null,
    exportOpen: false,
    regenOpen: false,
    newTitle: "", newMode: "paste", newQuestions: "", newFile: null, newGenNow: true,
    libSearch: "", libMode: "file", libTitle: "", libType: "security_policy", libText: "", libFile: null, confirmDeleteId: null,
    toast: null,
  };

  const proj = () => state.projects.find((p) => p.id === state.projectId) || state.projects[0];
  const sec = () => { const p = proj(); return p ? (p.sections.find((s) => s.id === state.sectionId) || p.sections[0]) : null; };
  const totalSections = () => state.documents.reduce((a, d) => a + d.section_count, 0) + 181;
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const band = (v) => (v >= 0.78 ? "high" : v >= 0.52 ? "medium" : "low");

  function syncSec() {
    const s = sec();
    state.draftBuffer = s ? s.draft : "";
    state.guidance = s ? s.guidance || "" : "";
    state.editorMode = s && s.draft.trim() ? "preview" : "edit";
    state.highlightedCite = null;
    state.regenOpen = false;
  }
  syncSec();

  let toastTimer = null;
  function notify(msg) {
    state.toast = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { state.toast = null; render(); }, 4000);
    render();
  }

  function renderInline(txt) {
    return txt.split(/(\*\*[^*]+\*\*|\[S\d+\]|\[TBD[^\]]*\])/g).map((part) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return `<strong>${renderInline(part.slice(2, -2))}</strong>`;
      const m = part.match(/^\[(S\d+)\]$/);
      if (m) return `<button type="button" class="cite ${state.highlightedCite === m[1] ? "active" : ""}" data-cite="${m[1]}">[${m[1]}]</button>`;
      if (part.startsWith("[TBD") && part.endsWith("]")) return `<span class="tbd">${esc(part)}</span>`;
      return esc(part);
    }).join("");
  }

  function renderProse(txt) {
    let out = "", ul = false;
    for (const raw of txt.split("\n")) {
      const l = raw.trim();
      if (!l) { if (ul) { out += "</ul>"; ul = false; } continue; }
      if (l.startsWith("- ")) { if (!ul) { out += "<ul>"; ul = true; } out += `<li>${renderInline(l.slice(2))}</li>`; }
      else if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(l)) { if (ul) { out += "</ul>"; ul = false; } out += `<h3>${renderInline(l)}</h3>`; }
      else { if (ul) { out += "</ul>"; ul = false; } out += `<p>${renderInline(l)}</p>`; }
    }
    if (ul) out += "</ul>";
    return out;
  }

  function synth(s, guidance) {
    const sources = s.sources.length ? s.sources : [
      { citation_id: "S1", section_id: `g-${s.id}-1`, doc_title: "Third-Party & Vendor Risk Management Policy", doc_type: "security_policy", section_title: "Vendor Onboarding & Annual Review", score: 0.79, content: "All sub-processors complete security questionnaires, SOC 2 review, and DPA sign-off before production access, with annual re-assessment by Security and Legal." },
    ];
    const sel = s.selected_source_ids.length ? s.selected_source_ids : sources.map((x) => x.section_id);
    const active = sources.filter((x) => sel.includes(x.section_id));
    const use = active.length ? active : [sources[0]];
    const c1 = use[0].citation_id;
    return Object.assign({}, s, {
      status: "pending", guidance: guidance || "", sources, selected_source_ids: sel,
      draft: `**${s.title}**\n\nVerified policy records establish formal review and oversight workflows for this control [${c1}].\n\n- Primary source (${use[0].doc_title}) mandates documented evaluation prior to access and recurring annual review [${c1}].${guidance ? `\n- Applied guidance: ${guidance}.` : ""}`,
      confidence: {
        overall: 0.87, level: "high", retrieval_score: 0.79, grounding_score: 0.94, verification_score: 0.9,
        applied_caps: [], missing_details: [], unsupported_claims: [], unsupported_numbers: [],
        claims: [{ claim: `Formal review confirmed in ${use[0].doc_title}`, citation_id: c1, verdict: "supported", evidence: use[0].content.slice(0, 140) }],
      },
    });
  }

  function exportFile(p, fmt) {
    const txt = p.sections.map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.draft || "[TBD]"}`).join("\n\n");
    const blob = new Blob([`# ${p.title}\n\n${txt}`], { type: fmt === "docx" ? "application/msword" : "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `${p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${fmt === "docx" ? "doc" : "md"}`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    notify(`Exported ${p.title} (.${fmt}).`);
  }

  function renderNav() {
    const p = proj();
    return `
      <header class="top-nav">
        <div class="top-nav-inner">
          <button type="button" class="brand" data-nav="review">
            <span class="brand-g">H</span><span class="brand-name">HistRag</span>
          </button>
          <nav class="nav-links">
            <button type="button" class="nav-btn ${state.view === "review" ? "active" : ""}" data-nav="review">Review</button>
            <button type="button" class="nav-btn ${state.view === "new" ? "active" : ""}" data-nav="new">New draft</button>
            <button type="button" class="nav-btn ${state.view === "library" ? "active" : ""}" data-nav="library">Library (${totalSections()})</button>
          </nav>
          <div class="top-right">
            ${state.view === "review" && p ? `
              <button type="button" class="btn btn-outline btn-sm" data-action="toggle-export">Export ▾</button>
              ${state.exportOpen ? `<div class="pop"><button type="button" class="pop-item" data-export="md"><span>Markdown</span><span>.md</span></button><button type="button" class="pop-item" data-export="docx"><span>Word</span><span>.docx</span></button></div>` : ""}
            ` : ""}
          </div>
        </div>
      </header>
    `;
  }

  function renderReview() {
    const p = proj(), s = sec();
    if (!p || !s) return `<main class="stage"><p>No drafts yet.</p><button type="button" class="btn btn-primary" data-nav="new">New draft</button></main>`;
    const idx = p.sections.findIndex((x) => x.id === s.id);
    const conf = s.confidence;
    const dirty = state.draftBuffer !== s.draft;

    return `
      <main class="stage">
        <div class="context-bar">
          <button type="button" class="context-picker" data-open-drawer="index">
            <span>${esc(p.title)} · Section ${idx + 1} of ${p.sections.length}</span>
            <span>▾</span>
          </button>
          <span class="status-word ${esc(s.status)}">${esc(s.status.charAt(0).toUpperCase() + s.status.slice(1))}</span>
        </div>

        <h1 class="doc-title">${esc(s.title)}</h1>
        ${s.prompt && s.prompt !== s.title ? `<p class="doc-prompt">${esc(s.prompt)}</p>` : ""}

        <div class="quiet-bar">
          <div class="seg">
            <button type="button" class="${state.editorMode === "preview" ? "active" : ""}" data-editor="preview">Read</button>
            <button type="button" class="${state.editorMode === "edit" ? "active" : ""}" data-editor="edit">Edit</button>
          </div>
          <div class="inspect-triggers">
            <button type="button" class="trigger-link" data-open-inspect="confidence">
              ${conf ? `<span class="score-dot dot-${conf.level}"></span><span>Confidence ${pct(conf.overall)}</span>` : `<span>Unscored</span>`}
            </button>
            <button type="button" class="trigger-link" data-open-inspect="sources">Sources (${s.sources.length})</button>
            ${conf ? `<button type="button" class="trigger-link" data-open-inspect="claims">Claims (${conf.claims.length})</button>` : ""}
          </div>
        </div>

        ${state.editorMode === "preview" ? (
          state.draftBuffer.trim()
            ? `<article class="prose">${renderProse(state.draftBuffer)}</article>`
            : `<div style="padding:40px 20px;text-align:center;border:1px dashed var(--rule-strong);"><p style="margin:0 0 14px;color:var(--ink-2);">No draft generated for this section yet.</p><button type="button" class="btn btn-primary" data-action="regen-now">Generate cited draft</button></div>`
        ) : `<textarea id="draft-editor" class="editor">${esc(state.draftBuffer)}</textarea>`}

        <div class="footer-actions">
          <div class="btn-group">
            <button type="button" class="btn btn-primary" data-action="approve" ${!state.draftBuffer.trim() ? "disabled" : ""}>Approve</button>
            ${(dirty || state.editorMode === "edit") ? `<button type="button" class="btn btn-outline" data-action="save-edit" ${!state.draftBuffer.trim() ? "disabled" : ""}>Save edit</button>` : ""}
            <div style="position:relative;">
              <button type="button" class="btn btn-outline" data-action="toggle-regen">Regenerate ▾</button>
              ${state.regenOpen ? `
                <div class="pop left">
                  <div class="field"><label for="guidance-input">Optional guidance</label><input id="guidance-input" class="input" placeholder="e.g. Keep to 2 concise paragraphs" value="${esc(state.guidance)}" /></div>
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:12.5px;color:var(--ink-3);">${s.selected_source_ids.length}/${s.sources.length} sources</span>
                    <button type="button" class="btn btn-primary btn-sm" data-action="regen-now">Run</button>
                  </div>
                </div>
              ` : ""}
            </div>
          </div>
          <div class="btn-group">
            <button type="button" class="btn btn-ghost" data-action="save-lib" ${s.status !== "approved" || s.saved_to_library ? "disabled" : ""}>
              ${s.saved_to_library ? "Saved in library" : "Save to library"}
            </button>
          </div>
        </div>
      </main>
    `;
  }

  function renderDrawer() {
    if (!state.drawer) return "";
    const p = proj(), s = sec();
    if (state.drawer === "index") {
      return `
        <div class="drawer-bg left" data-action="close-bg">
          <aside class="drawer">
            <div class="drawer-head"><h2>Dossiers</h2><button type="button" class="btn btn-ghost btn-sm" data-action="close-drawer">Close</button></div>
            ${state.projects.map((pr) => `
              <div>
                <div style="font-family:var(--font-serif);font-weight:600;margin-bottom:6px;display:flex;justify-content:space-between;">
                  <span>${esc(pr.title)}</span>
                  <span style="font-size:12px;color:var(--ink-3);">${pr.sections.filter((x) => x.status === "approved").length}/${pr.sections.length}</span>
                </div>
                ${pr.sections.map((item, i) => `
                  <button type="button" style="width:100%;text-align:left;padding:8px 10px;border:none;border-left:2px solid ${item.id === s.id && pr.id === p.id ? "var(--accent)" : "transparent"};background:${item.id === s.id && pr.id === p.id ? "var(--accent-soft)" : "transparent"};cursor:pointer;display:flex;justify-content:space-between;gap:8px;font-size:13.5px;" data-jump="${esc(pr.id)}::${esc(item.id)}">
                    <span>${i + 1}. ${esc(item.title)}</span>
                    <span style="font-family:var(--font-mono);font-size:11.5px;color:var(--ink-3);">${item.confidence ? pct(item.confidence.overall) : "—"}</span>
                  </button>
                `).join("")}
              </div>
            `).join("")}
            <div style="margin-top:auto;display:flex;gap:8px;padding-top:12px;border-top:1px solid var(--rule);">
              <button type="button" class="btn btn-outline btn-sm" style="flex:1;" data-action="generate-all">Generate all</button>
              <button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-nav="new">+ New</button>
            </div>
          </aside>
        </div>
      `;
    }
    if (state.drawer === "inspect" && s) {
      const conf = s.confidence;
      const selSet = new Set(s.selected_source_ids || []);
      return `
        <div class="drawer-bg" data-action="close-bg">
          <aside class="drawer">
            <div class="drawer-head"><h2>Evidence &amp; Verification</h2><button type="button" class="btn btn-ghost btn-sm" data-action="close-drawer">Close</button></div>
            <div class="drawer-tabs">
              <button type="button" class="drawer-tab ${state.inspectTab === "sources" ? "active" : ""}" data-tab="sources">Sources (${selSet.size}/${s.sources.length})</button>
              <button type="button" class="drawer-tab ${state.inspectTab === "confidence" ? "active" : ""}" data-tab="confidence">Confidence ${conf ? pct(conf.overall) : ""}</button>
              <button type="button" class="drawer-tab ${state.inspectTab === "claims" ? "active" : ""}" data-tab="claims">Claims (${conf ? conf.claims.length : 0})</button>
            </div>
            ${state.inspectTab === "sources" ? (
              s.sources.length ? s.sources.map((h) => `
                <article class="src-item ${state.highlightedCite === h.citation_id ? "hi" : ""} ${selSet.has(h.section_id) ? "" : "off"}" id="src-${esc(h.section_id)}">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
                      <input type="checkbox" data-toggle-src="${esc(h.section_id)}" ${selSet.has(h.section_id) ? "checked" : ""} />
                      <span class="cite">[${esc(h.citation_id)}]</span>
                    </label>
                    <span style="font-family:var(--font-mono);font-size:12px;color:var(--ink-3);">${pct(h.score)} match</span>
                  </div>
                  <strong style="font-family:var(--font-serif);">${esc(h.section_title)}</strong>
                  <span style="font-size:12px;color:var(--ink-3);">${esc(h.doc_title)}</span>
                  <p class="src-body">${esc(h.content)}</p>
                </article>
              `).join("") : `<p style="color:var(--ink-3);">No matched sources yet.</p>`
            ) : state.inspectTab === "confidence" ? (
              !conf ? `<p style="color:var(--ink-3);">Generate this section to compute R/G/V confidence.</p>` : `
                <div style="display:flex;justify-content:space-between;align-items:baseline;">
                  <strong style="font-size:16px;text-transform:capitalize;">${conf.level} confidence</strong>
                  <span style="font-family:var(--font-serif);font-size:32px;font-weight:700;">${pct(conf.overall)}</span>
                </div>
                ${[
                  { l: "Retrieval (R · 30%)", v: conf.retrieval_score },
                  { l: "Grounding (G · 30%)", v: conf.grounding_score },
                  { l: "Verification (V · 40%)", v: conf.verification_score },
                ].map((b) => `<div class="bar-row"><div class="bar-top"><span>${b.l}</span><span style="font-family:var(--font-mono);">${pct(b.v)}</span></div><div class="bar-track"><div class="bar-fill f-${band(b.v)}" style="width:${pct(b.v)}"></div></div></div>`).join("")}
                ${conf.applied_caps.map((c) => `<div class="note-box low"><strong>Safety cap:</strong> ${esc(c)}</div>`).join("")}
                ${conf.unsupported_numbers.length ? `<div class="note-box low"><strong>Unverified numbers:</strong> ${esc(conf.unsupported_numbers.join(", "))}</div>` : ""}
                ${conf.missing_details.map((m) => `<div class="note-box"><strong>Missing [TBD]:</strong> ${esc(m)}</div>`).join("")}
              `
            ) : (
              !conf || !conf.claims.length ? `<p style="color:var(--ink-3);">No claims verified yet.</p>` : conf.claims.map((c) => `
                <div class="claim-card">
                  <div style="display:flex;justify-content:space-between;margin-bottom:5px;">
                    <span class="v-tag v-${esc(c.verdict)}">${esc(c.verdict)}</span>
                    ${c.citation_id ? `<button type="button" class="cite" data-cite="${esc(c.citation_id)}">[${esc(c.citation_id)}]</button>` : ""}
                  </div>
                  <div>${esc(c.claim)}</div>
                  ${c.evidence ? `<div style="font-family:var(--font-serif);font-style:italic;font-size:13px;color:var(--ink-2);margin-top:4px;">“${esc(c.evidence)}”</div>` : ""}
                </div>
              `).join("")
            )}
          </aside>
        </div>
      `;
    }
    if (state.drawer === "add-doc") {
      return `
        <div class="drawer-bg" data-action="close-bg">
          <aside class="drawer">
            <div class="drawer-head"><h2>Add Document</h2><button type="button" class="btn btn-ghost btn-sm" data-action="close-drawer">Close</button></div>
            <form id="lib-form">
              <div class="seg" style="margin-bottom:16px;">
                <button type="button" class="${state.libMode === "file" ? "active" : ""}" data-lib-mode="file">Upload file</button>
                <button type="button" class="${state.libMode === "paste" ? "active" : ""}" data-lib-mode="paste">Paste text</button>
              </div>
              <div class="field"><label for="lib-title">Title</label><input id="lib-title" class="input" value="${esc(state.libTitle)}" placeholder="e.g. Data Retention Standard" /></div>
              <div class="field"><label for="lib-type">Type</label><select id="lib-type" class="select">${Object.entries(DOC_TYPES).map(([k, v]) => `<option value="${k}" ${state.libType === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>
              ${state.libMode === "file" ? `<div class="dropzone" id="lib-drop"><input type="file" id="lib-file" accept=".md,.txt,.pdf,.docx" hidden /><strong>${state.libFile ? esc(state.libFile.name) : "Click to choose .md, .txt, .pdf, or .docx"}</strong></div>` : `<div class="field"><label for="lib-text">Content</label><textarea id="lib-text" class="textarea" rows="7">${esc(state.libText)}</textarea></div>`}
              <button type="submit" class="btn btn-primary" style="width:100%;">Index document</button>
            </form>
          </aside>
        </div>
      `;
    }
    return "";
  }

  function renderNewDraft() {
    return `
      <main class="stage">
        <h1 class="doc-title">New Draft</h1>
        <p class="doc-prompt">Paste incoming RFP questions or upload a template to draft with citations.</p>
        <form id="new-form">
          <div class="field"><label for="n-title">Draft title</label><input id="n-title" class="input" placeholder="e.g. Meridian Bank Security Review" value="${esc(state.newTitle)}" required /></div>
          <div class="seg" style="margin-bottom:16px;">
            <button type="button" class="${state.newMode === "paste" ? "active" : ""}" data-new-mode="paste">Paste questions</button>
            <button type="button" class="${state.newMode === "file" ? "active" : ""}" data-new-mode="file">Upload template</button>
          </div>
          ${state.newMode === "paste" ? `<div class="field"><label for="n-qs">Questions (one per line)</label><textarea id="n-qs" class="textarea" rows="7" placeholder="How is customer data encrypted?\nDescribe MFA enforcement.">${esc(state.newQuestions)}</textarea></div>` : `<div class="dropzone" id="n-drop"><input type="file" id="n-file" accept=".md,.txt,.pdf,.docx" hidden /><strong>${state.newFile ? esc(state.newFile.name) : "Choose .md, .txt, .pdf, or .docx template"}</strong></div>`}
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="n-gen" ${state.newGenNow ? "checked" : ""} /> Generate drafts immediately</label>
            <button type="submit" class="btn btn-primary">Create draft</button>
          </div>
        </form>
      </main>
    `;
  }

  function renderLibrary() {
    const q = state.libSearch.trim().toLowerCase();
    const docs = state.documents.filter((d) => !q || d.title.toLowerCase().includes(q) || (d.filename || "").toLowerCase().includes(q));
    return `
      <main class="stage" style="max-width:860px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:24px;flex-wrap:wrap;">
          <div>
            <h1 class="doc-title" style="margin-bottom:4px;">Historical Library</h1>
            <p style="margin:0;color:var(--ink-2);">${state.documents.length} documents · ${totalSections()} indexed sections</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-open-drawer="add-doc">+ Add document</button>
        </div>
        <input id="lib-search" class="input" style="max-width:300px;" type="search" placeholder="Filter documents…" value="${esc(state.libSearch)}" />
        <table class="table">
          <thead><tr><th>Document</th><th>Type</th><th style="text-align:right;">Sections</th><th style="width:130px;"></th></tr></thead>
          <tbody>
            ${docs.map((d) => `
              <tr>
                <td><strong style="font-family:var(--font-serif);">${esc(d.title)}</strong><div style="font-family:var(--font-mono);font-size:11.5px;color:var(--ink-3);">${esc(d.filename || "")}</div></td>
                <td>${esc(DOC_TYPES[d.doc_type] || d.doc_type)}</td>
                <td style="text-align:right;font-family:var(--font-mono);">${d.section_count}</td>
                <td style="text-align:right;">
                  ${state.confirmDeleteId === d.id ? `<button type="button" class="btn btn-primary btn-sm" data-del-ok="${esc(d.id)}">Confirm</button> <button type="button" class="btn btn-ghost btn-sm" data-del-no="1">No</button>` : `<button type="button" class="btn btn-ghost btn-sm" data-del-ask="${esc(d.id)}">Remove</button>`}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </main>
    `;
  }

  function render() {
    document.getElementById("app").innerHTML = `${renderNav()}${state.view === "review" ? renderReview() : state.view === "new" ? renderNewDraft() : renderLibrary()}${renderDrawer()}${state.toast ? `<div class="toast"><span>${esc(state.toast)}</span></div>` : ""}`;
    bindInputs();
  }

  function bindInputs() {
    const ed = document.getElementById("draft-editor"); if (ed) ed.addEventListener("input", (e) => { state.draftBuffer = e.target.value; });
    const g = document.getElementById("guidance-input"); if (g) g.addEventListener("input", (e) => { state.guidance = e.target.value; });
    const nt = document.getElementById("n-title"); if (nt) nt.addEventListener("input", (e) => { state.newTitle = e.target.value; });
    const nq = document.getElementById("n-qs"); if (nq) nq.addEventListener("input", (e) => { state.newQuestions = e.target.value; });
    const ng = document.getElementById("n-gen"); if (ng) ng.addEventListener("change", (e) => { state.newGenNow = e.target.checked; });
    const nd = document.getElementById("n-drop"), nf = document.getElementById("n-file");
    if (nd && nf) { nd.onclick = () => nf.click(); nf.onchange = (e) => { const f = e.target.files[0]; if (f) { state.newFile = f; if (!state.newTitle) state.newTitle = f.name.replace(/\.[^.]+$/, ""); render(); } }; }
    const nform = document.getElementById("new-form");
    if (nform) nform.onsubmit = (e) => {
      e.preventDefault();
      const qs = state.newMode === "paste" ? state.newQuestions.split("\n").map((x) => x.replace(/^#+\s*/, "").trim()).filter(Boolean) : (state.newFile ? ["Data encryption", "MFA enforcement"] : []);
      if (!state.newTitle.trim() || !qs.length) return notify("Enter a title and at least one question.");
      const pid = `p-${Date.now()}`;
      const sections = qs.map((q, i) => {
        const b = { id: `${pid}-s${i + 1}`, title: q, prompt: q, status: "pending", draft: "", sources: [], selected_source_ids: [], confidence: null, saved_to_library: false, guidance: "" };
        return state.newGenNow ? synth(b, "") : b;
      });
      state.projects.unshift({ id: pid, title: state.newTitle.trim(), sections });
      state.projectId = pid; state.sectionId = sections[0].id; state.newTitle = ""; state.newQuestions = ""; state.newFile = null; state.view = "review";
      syncSec(); notify(`Created "${state.projects[0].title}".`);
    };
    const ls = document.getElementById("lib-search");
    if (ls) ls.oninput = (e) => { const p = e.target.selectionStart; state.libSearch = e.target.value; render(); const n = document.getElementById("lib-search"); if (n) { n.focus(); n.setSelectionRange(p, p); } };
    const lt = document.getElementById("lib-title"); if (lt) lt.oninput = (e) => { state.libTitle = e.target.value; };
    const lty = document.getElementById("lib-type"); if (lty) lty.onchange = (e) => { state.libType = e.target.value; };
    const ltx = document.getElementById("lib-text"); if (ltx) ltx.oninput = (e) => { state.libText = e.target.value; };
    const ld = document.getElementById("lib-drop"), lf = document.getElementById("lib-file");
    if (ld && lf) { ld.onclick = () => lf.click(); lf.onchange = (e) => { const f = e.target.files[0]; if (f) { state.libFile = f; if (!state.libTitle) state.libTitle = f.name.replace(/\.[^.]+$/, ""); render(); } }; }
    const lform = document.getElementById("lib-form");
    if (lform) lform.onsubmit = (e) => {
      e.preventDefault();
      if (state.libMode === "file" && !state.libFile) return notify("Select a file first.");
      if (state.libMode === "paste" && !state.libText.trim()) return notify("Paste text first.");
      const title = state.libTitle.trim() || (state.libFile ? state.libFile.name.replace(/\.[^.]+$/, "") : "Untitled Policy");
      state.documents.unshift({ id: `d-${Date.now()}`, title, doc_type: state.libType, source: "imported", filename: state.libFile ? state.libFile.name : "pasted.md", section_count: 4 });
      state.libTitle = ""; state.libText = ""; state.libFile = null; state.drawer = null;
      notify(`Indexed "${title}".`);
    };
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-nav],[data-editor],[data-open-drawer],[data-open-inspect],[data-tab],[data-jump],[data-cite],[data-export],[data-action],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-ok],[data-del-no]");
    if (!t) return;
    const p = proj(), s = sec();
    if (t.dataset.nav) { state.view = t.dataset.nav; state.drawer = null; state.exportOpen = false; render(); return; }
    if (t.dataset.editor) { state.editorMode = t.dataset.editor; render(); return; }
    if (t.dataset.openDrawer) { state.drawer = t.dataset.openDrawer; render(); return; }
    if (t.dataset.openInspect) { state.drawer = "inspect"; state.inspectTab = t.dataset.openInspect; render(); return; }
    if (t.dataset.tab) { state.inspectTab = t.dataset.tab; render(); return; }
    if (t.dataset.jump) { const [pid, sid] = t.dataset.jump.split("::"); state.projectId = pid; state.sectionId = sid; state.drawer = null; syncSec(); render(); return; }
    if (t.dataset.cite) { state.highlightedCite = t.dataset.cite; state.drawer = "inspect"; state.inspectTab = "sources"; render(); return; }
    if (t.dataset.export && p) { state.exportOpen = false; exportFile(p, t.dataset.export); render(); return; }
    if (t.dataset.newMode) { state.newMode = t.dataset.newMode; render(); return; }
    if (t.dataset.libMode) { state.libMode = t.dataset.libMode; render(); return; }
    if (t.dataset.delAsk) { state.confirmDeleteId = t.dataset.delAsk; render(); return; }
    if (t.dataset.delNo) { state.confirmDeleteId = null; render(); return; }
    if (t.dataset.delOk) { state.documents = state.documents.filter((d) => d.id !== t.dataset.delOk); state.confirmDeleteId = null; notify("Document removed."); return; }

    const a = t.dataset.action;
    if (a === "toggle-export") { state.exportOpen = !state.exportOpen; render(); }
    else if (a === "toggle-regen") { state.regenOpen = !state.regenOpen; render(); }
    else if (a === "close-drawer") { state.drawer = null; render(); }
    else if (a === "close-bg" && e.target === t) { state.drawer = null; render(); }
    else if (a === "approve" && s) { s.draft = state.draftBuffer; s.status = "approved"; state.editorMode = "preview"; notify(`Approved "${s.title}".`); }
    else if (a === "save-edit" && s) { s.draft = state.draftBuffer; s.status = "edited"; state.editorMode = "preview"; notify("Saved edits."); }
    else if (a === "regen-now" && s && p) { const i = p.sections.findIndex((x) => x.id === s.id); p.sections[i] = synth(s, state.guidance.trim()); syncSec(); notify("Regenerated section."); }
    else if (a === "generate-all" && p) { p.sections = p.sections.map((x) => x.draft.trim() ? x : synth(x, "")); state.drawer = null; syncSec(); notify("Generated all sections."); }
    else if (a === "save-lib" && s && p) { s.saved_to_library = true; state.documents.unshift({ id: `app-${s.id}`, title: `${p.title} — ${s.title}`, doc_type: "other", source: "approved_draft", filename: `approved-${s.id}.md`, section_count: 1 }); notify("Saved to library."); }
  });

  document.addEventListener("change", (e) => {
    const id = e.target.dataset && e.target.dataset.toggleSrc;
    if (id && sec()) {
      const s = sec();
      s.selected_source_ids = s.selected_source_ids.includes(id) ? s.selected_source_ids.filter((x) => x !== id) : [...s.selected_source_ids, id];
      render();
    }
  });

  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { state.drawer = null; state.exportOpen = false; state.regenOpen = false; render(); } });
  render();
})();
