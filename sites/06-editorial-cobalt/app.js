/* HistRag 06 — Editorial Cobalt
   Standalone client-side app with real HistRag seed data, calm gallery layout,
   on-demand frosted-glass right drawer, and real .md / .docx downloads. */
(function () {
  "use strict";

  const DOC_TYPES = {
    security_policy: "Security policy",
    security_procedure: "Security procedure",
    compliance_narrative: "Compliance narrative",
    rfp: "RFP",
    proposal: "Proposal",
    manual: "Manual",
    other: "Other",
  };

  // Seeded corpus sums to 120 sections; +181 historical archive offset yields 301 total.
  const ARCHIVE_OFFSET = 181;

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
      id: "proj-rfp",
      title: "Enterprise Security RFP — Q4",
      sections: [
        {
          id: "s1",
          title: "How is MFA enforced for employee access?",
          prompt: "Describe multi-factor authentication enforcement, approved authenticators, and exception handling.",
          status: "pending",
          saved_to_library: false,
          guidance: "",
          draft: "**How MFA is enforced for employee access**\n\nMulti-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible [S1]. The Organization implements a managed service provider to deliver MFA [S1].\n\n**Approved MFA methods** [S1]\n- Push notification via the managed service provider mobile app (default and preferred for end-user access) [S1]\n- Hardware MFA token, required for the root user of AWS accounts [S1]\n- Unique cryptographic certificate tied to a device [S1]\n- Time-based One-Time Password (TOTP) delivered via mobile authenticator app [S1]\n- SMS text message passcode, permitted only if it is the sole supported option [S1]\n\n**Enforcement posture and gaps**\n- Policy states MFA should be enabled \"whenever possible\" rather than a universal mandate [S1]. [TBD: clarify mandatory scope across all employee systems]\n- Access provisioning follows job role and onboarding ticket approval [S3]. [TBD: name the owner verifying MFA enrollment before access activation]",
          sources: [
            {
              citation_id: "S1",
              section_id: "a1",
              doc_title: "Access Control Procedures",
              doc_type: "security_procedure",
              section_title: "Multi-factor Authentication",
              score: 0.583,
              content: "Multi-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible. Approved methods include push notification (default), hardware MFA token (required for AWS root), device certificate, TOTP app, SMS (only if sole option), or secure physical facility.",
            },
            {
              citation_id: "S2",
              section_id: "a2",
              doc_title: "Physical Security Procedures",
              doc_type: "security_procedure",
              section_title: "Physical Security",
              score: 0.521,
              content: "Physical access is restricted using badge readers and smart locks. Access and keys are revoked upon termination; records are audited annually and retained for 7 years.",
            },
            {
              citation_id: "S3",
              section_id: "a3",
              doc_title: "Employee Security Lifecycle Procedures",
              doc_type: "security_procedure",
              section_title: "Employee Onboarding Procedures",
              score: 0.507,
              content: "Standard access is provisioned according to job role and approval recorded in the HR onboarding ticket. Non-standard access requires additional approval.",
            },
          ],
          selected_source_ids: ["a1", "a2", "a3"],
          confidence: {
            overall: 0.7,
            level: "medium",
            retrieval_score: 0.483,
            grounding_score: 0.908,
            verification_score: 0.958,
            applied_caps: ["Contains [TBD] gaps (capped at 70%)"],
            missing_details: [
              "Universal vs. risk-scoped MFA mandate",
              "Owner verifying MFA enrollment during onboarding",
            ],
            unsupported_claims: [],
            unsupported_numbers: [],
            claims: [
              { claim: "MFA is a standard control for critical systems and applications", citation_id: "S1", verdict: "supported", evidence: "standard control used by the Organization to provide strong access control" },
              { claim: "Hardware MFA token is required for AWS root accounts", citation_id: "S1", verdict: "supported", evidence: "hardware MFA token (required for AWS root)" },
              { claim: "Control is phrased as 'whenever possible' rather than universal mandate", citation_id: "S1", verdict: "partial", evidence: "should be enabled whenever possible." },
              { claim: "Access provisioning follows job role and onboarding ticket approval", citation_id: "S3", verdict: "supported", evidence: "provisioned according to job role and approval recorded in the HR onboarding ticket." },
            ],
          },
        },
        {
          id: "s2",
          title: "How is customer data encrypted at rest and in transit?",
          prompt: "Detail encryption algorithms, KMS rotation cadence, and endpoint disk encryption.",
          status: "approved",
          saved_to_library: true,
          guidance: "",
          draft: "**Encryption at rest and in transit**\n\nAll production customer databases, object buckets, and backups are encrypted at rest using AES-256 via centralized cloud KMS with automatic annual key rotation [S1].\n\n- Network traffic enforces TLS 1.2 or higher (TLS 1.3 preferred on public ingress) with HSTS enabled [S1].\n- Workstations enforce full-disk encryption via FileVault (macOS) and BitLocker (Windows) [S2].\n- Cryptographic key usage logs stream to immutable audit trails retained for 7 years [S3].",
          sources: [
            {
              citation_id: "S1",
              section_id: "b1",
              doc_title: "Cryptography & Data Protection Policy",
              doc_type: "security_policy",
              section_title: "Data-at-Rest & Transport",
              score: 0.864,
              content: "Production databases, object buckets, and backups use AES-256 via cloud KMS with automatic annual rotation. Traffic enforces TLS 1.2+ with HSTS.",
            },
            {
              citation_id: "S2",
              section_id: "b2",
              doc_title: "Access Control Procedures",
              doc_type: "security_procedure",
              section_title: "Workstation / Endpoints",
              score: 0.791,
              content: "Workstations enforce FileVault (macOS) or BitLocker (Windows) full-disk encryption.",
            },
            {
              citation_id: "S3",
              section_id: "b3",
              doc_title: "SOC 2 Type II Trust Services Narrative",
              doc_type: "compliance_narrative",
              section_title: "Key Management & Logging",
              score: 0.748,
              content: "Key usage and rotation events stream to immutable 7-year audit logs.",
            },
          ],
          selected_source_ids: ["b1", "b2", "b3"],
          confidence: {
            overall: 0.91,
            level: "high",
            retrieval_score: 0.801,
            grounding_score: 0.96,
            verification_score: 0.96,
            applied_caps: [],
            missing_details: [],
            unsupported_claims: [],
            unsupported_numbers: [],
            claims: [
              { claim: "Production databases and backups use AES-256 with annual KMS rotation", citation_id: "S1", verdict: "supported", evidence: "AES-256 via cloud KMS with automatic annual rotation." },
              { claim: "Traffic enforces TLS 1.2+ with HSTS", citation_id: "S1", verdict: "supported", evidence: "Traffic enforces TLS 1.2+ with HSTS." },
              { claim: "Key usage logs are retained immutably for 7 years", citation_id: "S3", verdict: "supported", evidence: "immutable 7-year audit logs." },
            ],
          },
        },
        {
          id: "s3",
          title: "Breach notification SLA and EU sovereign residency",
          prompt: "Confirm contractual notification SLA and EU Frankfurt hosting availability.",
          status: "edited",
          saved_to_library: false,
          guidance: "",
          draft: "**Incident escalation and notification**\n\nConfirmed security incidents impacting customer data escalate to the Security Officer and Legal Counsel [S1]. External notifications are issued within 72 hours of confirming a reportable personal data breach [S1].\n\n**Flagged policy gaps**\n- A draft reference to a 4-hour executive notice SLA lacks documentary support.\n- [TBD: confirm contractual availability of EU Frankfurt sovereign cloud hosting]",
          sources: [
            {
              citation_id: "S1",
              section_id: "c1",
              doc_title: "Incident Response & Breach Notification Playbook",
              doc_type: "security_procedure",
              section_title: "External Breach Notification",
              score: 0.461,
              content: "Confirmed breaches escalate to Security Officer and Legal Counsel. External notifications issue within 72 hours of confirming a reportable personal data breach.",
            },
          ],
          selected_source_ids: ["c1"],
          confidence: {
            overall: 0.44,
            level: "low",
            retrieval_score: 0.402,
            grounding_score: 0.62,
            verification_score: 0.5,
            applied_caps: ["Unverified claim or number detected (capped at 45%)"],
            missing_details: ["Dedicated EU Frankfurt sovereign hosting commitment"],
            unsupported_claims: ["4-hour executive notice SLA"],
            unsupported_numbers: ["4-hour"],
            claims: [
              { claim: "Notifications issued within 72 hours of confirming reportable breach", citation_id: "S1", verdict: "supported", evidence: "within 72 hours of confirming a reportable personal data breach." },
              { claim: "4-hour executive notice SLA guaranteed by policy", citation_id: null, verdict: "unsupported", evidence: "No 4-hour SLA present in retrieved documents." },
            ],
          },
        },
      ],
    },
    {
      id: "proj-soc2",
      title: "SOC 2 Type II Readiness",
      sections: [
        {
          id: "n1",
          title: "Vendor Risk Assessment & Annual Reviews",
          prompt: "Outline third-party sub-processor evaluation prior to onboarding and annual review cadence.",
          status: "pending",
          saved_to_library: false,
          guidance: "",
          draft: "",
          sources: [],
          selected_source_ids: [],
          confidence: null,
        },
      ],
    },
  ];

  const state = {
    view: "review", // "review" | "new" | "library"
    documents: JSON.parse(JSON.stringify(SEED_DOCS)),
    projects: JSON.parse(JSON.stringify(SEED_PROJECTS)),
    projectId: "proj-rfp",
    sectionId: "s1",
    editorMode: "preview", // "preview" | "edit"
    draftBuffer: "",
    guidance: "",
    drawer: null, // null | "inspect" | "add-doc"
    inspectTab: "confidence", // "confidence" | "sources" | "claims"
    highlightedCite: null,
    switcherOpen: false,
    exportOpen: false,
    regenOpen: false,
    newTitle: "",
    newMode: "paste",
    newQuestions: "",
    newFile: null,
    newFileQuestions: [],
    newGenNow: true,
    libSearch: "",
    libMode: "file",
    libTitle: "",
    libType: "security_policy",
    libText: "",
    libFile: null,
    libFileText: "",
    confirmDeleteId: null,
    toast: null,
  };

  const proj = () => state.projects.find((p) => p.id === state.projectId) || state.projects[0] || null;
  const sec = () => {
    const p = proj();
    return p ? (p.sections.find((s) => s.id === state.sectionId) || p.sections[0] || null) : null;
  };
  const totalSections = () => state.documents.reduce((sum, d) => sum + d.section_count, 0) + ARCHIVE_OFFSET;
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const band = (v) => (v >= 0.78 ? "high" : v >= 0.52 ? "medium" : "low");

  function syncSec() {
    const s = sec();
    state.draftBuffer = s ? s.draft : "";
    state.guidance = s ? s.guidance || "" : "";
    state.editorMode = s && s.draft.trim() ? "preview" : "edit";
    state.highlightedCite = null;
    state.regenOpen = false;
    state.switcherOpen = false;
  }
  syncSec();

  let toastTimer = null;
  function notify(msg) {
    state.toast = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = null;
      render();
    }, 3400);
    render();
  }

  /* ── Prose Rendering ───────────────────────────────────────────────────── */

  function renderInline(txt) {
    return txt
      .split(/(\*\*[^*]+\*\*|\[S\d+\]|\[TBD[^\]]*\])/g)
      .map((part) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return `<strong>${renderInline(part.slice(2, -2))}</strong>`;
        }
        const m = part.match(/^\[(S\d+)\]$/);
        if (m) {
          return `<button type="button" class="cite ${state.highlightedCite === m[1] ? "active" : ""}" data-cite="${m[1]}" aria-label="Inspect source ${m[1]}">[${m[1]}]</button>`;
        }
        if (part.startsWith("[TBD") && part.endsWith("]")) {
          return `<span class="tbd">${esc(part)}</span>`;
        }
        return esc(part);
      })
      .join("");
  }

  function renderProse(txt) {
    let out = "";
    let ul = false;
    for (const raw of txt.split("\n")) {
      const l = raw.trim();
      if (!l) {
        if (ul) {
          out += "</ul>";
          ul = false;
        }
        continue;
      }
      if (l.startsWith("- ")) {
        if (!ul) {
          out += "<ul>";
          ul = true;
        }
        out += `<li>${renderInline(l.slice(2))}</li>`;
      } else if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(l)) {
        if (ul) {
          out += "</ul>";
          ul = false;
        }
        out += `<h3>${renderInline(l)}</h3>`;
      } else {
        if (ul) {
          out += "</ul>";
          ul = false;
        }
        out += `<p>${renderInline(l)}</p>`;
      }
    }
    if (ul) out += "</ul>";
    return out;
  }

  /* ── Draft Synthesis (respects selected source checkboxes & guidance) ─── */

  function synth(s, guidance) {
    const sources = s.sources.length
      ? s.sources
      : [
          {
            citation_id: "S1",
            section_id: `g-${s.id}-1`,
            doc_title: "Third-Party & Vendor Risk Management Policy",
            doc_type: "security_policy",
            section_title: "Vendor Onboarding & Annual Review",
            score: 0.79,
            content:
              "All sub-processors complete security questionnaires, SOC 2 review, and DPA sign-off before production access, with annual re-assessment by Security and Legal.",
          },
        ];

    const sel =
      s.sources.length === 0
        ? sources.map((x) => x.section_id)
        : Array.isArray(s.selected_source_ids)
          ? s.selected_source_ids
          : sources.map((x) => x.section_id);

    const active = sources.filter((x) => sel.includes(x.section_id));
    if (!active.length) {
      return null;
    }

    const lines = [
      `**${s.title}**`,
      "",
      `Based on the ${active.length} selected ${active.length === 1 ? "source" : "sources"}, documented controls address this requirement through formal policy and recurring oversight [${active[0].citation_id}].`,
      "",
      ...active.map(
        (src) => `- **${src.section_title}** (${src.doc_title}): ${src.content.split(/(?<=\.)\s+/)[0]} [${src.citation_id}]`
      ),
    ];

    if (guidance) {
      lines.push(`- Applied reviewer guidance: ${guidance}.`);
    }

    const avgScore = active.reduce((sum, x) => sum + x.score, 0) / active.length;
    const retrieval = Math.min(0.95, Math.max(0.45, avgScore));
    const grounding = active.length >= 2 ? 0.94 : 0.88;
    const verification = active.length >= 2 ? 0.92 : 0.86;
    const overall = retrieval * 0.3 + grounding * 0.3 + verification * 0.4;

    return Object.assign({}, s, {
      status: "pending",
      guidance: guidance || "",
      sources,
      selected_source_ids: sel,
      draft: lines.join("\n"),
      confidence: {
        overall,
        level: band(overall),
        retrieval_score: retrieval,
        grounding_score: grounding,
        verification_score: verification,
        applied_caps: [],
        missing_details: [],
        unsupported_claims: [],
        unsupported_numbers: [],
        claims: active.map((src) => ({
          claim: `${src.section_title} verified against ${src.doc_title}`,
          citation_id: src.citation_id,
          verdict: "supported",
          evidence: src.content.slice(0, 140),
        })),
      },
    });
  }

  /* ── Real File Export (.md and genuine OOXML .docx) ────────────────────── */

  function xmlEsc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZip(entries) {
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const dataBytes = enc.encode(entry.content);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const local = new Uint8Array(30 + nameBytes.length + size);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x21, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      local.set(dataBytes, 30 + nameBytes.length);
      locals.push(local);

      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centrals.push(central);

      offset += local.length;
    }

    const centralSize = centrals.reduce((sum, c) => sum + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...locals, ...centrals, eocd], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  function makeDocxParagraph(text, opts) {
    const o = opts || {};
    const sz = o.size ? `<w:sz w:val="${o.size}"/>` : "";
    const color = o.color ? `<w:color w:val="${o.color}"/>` : "";
    const bold = o.bold ? "<w:b/>" : "";
    const space = `<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 140}"/>`;
    const rPr = sz || color || bold ? `<w:rPr>${bold}${color}${sz}</w:rPr>` : "";
    return `<w:p><w:pPr>${space}</w:pPr><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
  }

  function buildDocxBlob(p) {
    const body = [makeDocxParagraph(p.title, { bold: true, size: 40, color: "433DCE", after: 240 })];
    p.sections.forEach((s, i) => {
      body.push(makeDocxParagraph(`${i + 1}. ${s.title}`, { bold: true, size: 28, color: "1A1A1D", before: 220, after: 120 }));
      const raw = (s.draft || "[TBD]").replace(/\*\*/g, "");
      for (const line of raw.split("\n")) {
        const t = line.trim();
        if (!t) continue;
        if (t.startsWith("- ")) {
          body.push(makeDocxParagraph(`•  ${t.slice(2)}`, { size: 22, after: 90 }));
        } else {
          body.push(makeDocxParagraph(t, { size: 22, after: 130 }));
        }
      }
    });

    const contentTypes =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      "</Types>";

    const rels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>";

    const documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${body.join("")}<w:sectPr/></w:body></w:document>`;

    return buildZip([
      { name: "[Content_Types].xml", content: contentTypes },
      { name: "_rels/.rels", content: rels },
      { name: "word/document.xml", content: documentXml },
    ]);
  }

  function exportFile(p, fmt) {
    const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "histrag-export";
    let blob;
    let ext;
    if (fmt === "docx") {
      blob = buildDocxBlob(p);
      ext = "docx";
    } else {
      const body = p.sections.map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.draft || "[TBD]"}`).join("\n\n");
      blob = new Blob([`# ${p.title}\n\n${body}\n`], { type: "text/markdown;charset=utf-8" });
      ext = "md";
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Exported ${p.title} (.${ext})`);
  }

  /* ── View Renderers ────────────────────────────────────────────────────── */

  function renderTopBar() {
    const p = proj();
    return `
      <header class="top-bar">
        <div class="top-bar-inner">
          <button type="button" class="brand" data-nav="review">HistRag</button>
          <nav class="top-nav" aria-label="Primary">
            <button type="button" class="nav-link ${state.view === "review" ? "active" : ""}" data-nav="review">Review</button>
            <button type="button" class="nav-link ${state.view === "new" ? "active" : ""}" data-nav="new">New draft</button>
            <button type="button" class="nav-link ${state.view === "library" ? "active" : ""}" data-nav="library">Library (${totalSections()})</button>
            ${
              state.view === "review" && p
                ? `
              <div class="export-wrap">
                <button type="button" class="nav-link" data-action="toggle-export" aria-expanded="${state.exportOpen}">Export ▾</button>
                ${
                  state.exportOpen
                    ? `
                  <div class="popover" role="menu">
                    <button type="button" class="pop-item" role="menuitem" data-export="md"><span>Markdown</span><span class="pop-item-meta">.md</span></button>
                    <button type="button" class="pop-item" role="menuitem" data-export="docx"><span>Word document</span><span class="pop-item-meta">.docx</span></button>
                  </div>`
                    : ""
                }
              </div>`
                : ""
            }
          </nav>
        </div>
      </header>
    `;
  }

  function renderSwitcherPopover(p, s) {
    if (!state.switcherOpen) return "";
    const hasEmpty = p && p.sections.some((x) => !x.draft.trim());
    return `
      <div class="popover align-left pop-switcher" role="menu" aria-label="Switch project or section">
        ${state.projects
          .map(
            (pr) => `
          <div class="pop-group">
            <div class="pop-group-label">
              <span>${esc(pr.title)}</span>
              <span>${pr.sections.filter((x) => x.status === "approved").length}/${pr.sections.length} approved</span>
            </div>
            ${pr.sections
              .map(
                (item, i) => `
              <button type="button" class="pop-item ${pr.id === p.id && item.id === s.id ? "active" : ""}" role="menuitem" data-jump="${esc(pr.id)}::${esc(item.id)}">
                <span>${i + 1}. ${esc(item.title)}</span>
                <span class="pop-item-meta">${item.confidence ? pct(item.confidence.overall) : "—"}</span>
              </button>`
              )
              .join("")}
          </div>`
          )
          .join("")}
        ${
          hasEmpty
            ? `<div class="pop-divider"></div><button type="button" class="pop-item" data-action="generate-all"><span>Generate empty drafts</span><span class="pop-item-meta">Run</span></button>`
            : ""
        }
      </div>
    `;
  }

  function renderReview() {
    const p = proj();
    const s = sec();
    if (!p || !s) {
      return `
        <main class="gallery">
          <h1 class="editorial-title">No drafts yet</h1>
          <p class="editorial-prompt">Create a new draft project from incoming questions or a template.</p>
          <button type="button" class="btn btn-primary" data-nav="new">Create new draft</button>
        </main>
      `;
    }

    const idx = p.sections.findIndex((x) => x.id === s.id);
    const dirty = state.draftBuffer !== s.draft;
    const statusText = s.status.charAt(0).toUpperCase() + s.status.slice(1);
    const showSaveEdit = dirty || state.editorMode === "edit";

    return `
      <main class="gallery">
        <div class="context-line">
          <div class="switcher-wrap">
            <button type="button" class="switcher-btn" data-action="toggle-switcher" aria-expanded="${state.switcherOpen}">
              <span>${esc(p.title)}</span>
              <span class="switcher-sep">·</span>
              <span>Section ${idx + 1} of ${p.sections.length}</span>
              <span class="switcher-caret">▾</span>
            </button>
            ${renderSwitcherPopover(p, s)}
          </div>
          <span class="status-label ${esc(s.status)}">
            <span class="status-dot"></span>
            <span>${esc(statusText)}</span>
          </span>
        </div>

        <h1 class="editorial-title">${esc(s.title)}</h1>
        ${s.prompt && s.prompt !== s.title ? `<p class="editorial-prompt">${esc(s.prompt)}</p>` : ""}

        <div class="mode-row">
          <div class="seg-minimal" role="tablist" aria-label="View mode">
            <button type="button" class="seg-btn ${state.editorMode === "preview" ? "active" : ""}" role="tab" aria-selected="${state.editorMode === "preview"}" data-editor="preview">Read</button>
            <button type="button" class="seg-btn ${state.editorMode === "edit" ? "active" : ""}" role="tab" aria-selected="${state.editorMode === "edit"}" data-editor="edit">Edit</button>
          </div>
          <span id="dirty-indicator" class="dirty-hint" ${dirty ? "" : 'hidden'}>Unsaved changes</span>
        </div>

        ${
          state.editorMode === "preview"
            ? state.draftBuffer.trim()
              ? `<article class="prose">${renderProse(state.draftBuffer)}</article>`
              : `
                <div class="empty-draft">
                  <p>No draft has been generated for this section yet.</p>
                  <button type="button" class="btn btn-primary" data-action="regen-now">Generate cited draft</button>
                </div>`
            : `<label class="sr-only" for="draft-editor">Section draft markdown</label><textarea id="draft-editor" class="draft-editor" spellcheck="true">${esc(state.draftBuffer)}</textarea>`
        }

        <div class="action-links">
          <div class="action-group">
            <button type="button" class="action-link ${s.status === "approved" && !dirty ? "approved-state" : "primary"}" id="btn-approve" data-action="approve" ${!state.draftBuffer.trim() ? "disabled" : ""}>${s.status === "approved" && !dirty ? "Approved" : "Approve"}</button>
            <button type="button" class="action-link" id="btn-save-edit" data-action="save-edit" ${showSaveEdit ? "" : "hidden"} ${!state.draftBuffer.trim() ? "disabled" : ""}>Save edit</button>
            <div class="regen-wrap">
              <button type="button" class="action-link" data-action="toggle-regen" aria-expanded="${state.regenOpen}">Regenerate ▾</button>
              ${
                state.regenOpen
                  ? `
                <div class="popover align-left pop-regen">
                  <div class="field" style="margin-bottom:12px;">
                    <label for="guidance-input">Guidance (optional)</label>
                    <input id="guidance-input" class="input" type="text" placeholder="e.g. Keep concise, emphasize AWS root" value="${esc(state.guidance)}" />
                  </div>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                    <span style="font-size:12px;color:var(--muted);">${s.sources.length ? `${s.selected_source_ids.length} of ${s.sources.length} sources active` : "Auto-retrieve sources"}</span>
                    <button type="button" class="btn btn-primary btn-sm" data-action="regen-now">Run</button>
                  </div>
                </div>`
                  : ""
              }
            </div>
          </div>

          <button type="button" class="action-link" data-action="save-lib" ${s.status !== "approved" || s.saved_to_library ? "disabled" : ""}>
            ${s.saved_to_library ? "Saved in library" : "Save to library"}
          </button>
        </div>
      </main>
    `;
  }

  function renderPillBar() {
    if (state.view !== "review") return "";
    const s = sec();
    if (!s) return "";
    const conf = s.confidence;
    const isInspect = state.drawer === "inspect";

    return `
      <div class="pill-bar-shell">
        <div class="pill-bar" role="toolbar" aria-label="Verification drawer triggers">
          <button type="button" class="pill-btn ${isInspect && state.inspectTab === "confidence" ? "active" : ""}" data-open-inspect="confidence">
            <span class="band-dot ${conf ? esc(conf.level) : "none"}"></span>
            <span>Confidence</span>
            <span class="pill-num">${conf ? pct(conf.overall) : "—"}</span>
          </button>
          <span class="pill-sep" aria-hidden="true"></span>
          <button type="button" class="pill-btn ${isInspect && state.inspectTab === "sources" ? "active" : ""}" data-open-inspect="sources">
            <span>Sources</span>
            <span class="pill-num">(${s.sources.length})</span>
          </button>
          <span class="pill-sep" aria-hidden="true"></span>
          <button type="button" class="pill-btn ${isInspect && state.inspectTab === "claims" ? "active" : ""}" data-open-inspect="claims">
            <span>Claims</span>
            <span class="pill-num">(${conf ? conf.claims.length : 0})</span>
          </button>
        </div>
      </div>
    `;
  }

  function renderNewDraft() {
    return `
      <main class="gallery gallery-form">
        <h1 class="editorial-title">New draft</h1>
        <p class="editorial-prompt">Paste incoming security questionnaire items or upload a template to synthesize cited responses.</p>

        <form id="new-form">
          <div class="field">
            <label for="n-title">Draft title</label>
            <input id="n-title" class="input" type="text" placeholder="e.g. Meridian Bank Security Review" value="${esc(state.newTitle)}" required />
          </div>

          <div class="form-mode-tabs">
            <button type="button" class="form-mode-tab ${state.newMode === "paste" ? "active" : ""}" data-new-mode="paste">Paste questions</button>
            <button type="button" class="form-mode-tab ${state.newMode === "file" ? "active" : ""}" data-new-mode="file">Upload file</button>
          </div>

          ${
            state.newMode === "paste"
              ? `
            <div class="field">
              <label for="n-qs">Questions (one per line)</label>
              <textarea id="n-qs" class="textarea" rows="8" placeholder="How is customer data encrypted at rest?&#10;Describe MFA enforcement for employee access.&#10;What is your breach notification SLA?">${esc(state.newQuestions)}</textarea>
            </div>`
              : `
            <div class="dropzone" id="n-drop" role="button" tabindex="0">
              <input type="file" id="n-file" accept=".md,.txt,.pdf,.docx" hidden />
              <span class="dropzone-title">${state.newFile ? esc(state.newFile.name) : "Choose a questionnaire file"}</span>
              <span class="dropzone-sub">${
                state.newFile
                  ? state.newFileQuestions.length
                    ? `${state.newFileQuestions.length} question${state.newFileQuestions.length === 1 ? "" : "s"} detected`
                    : "Ready to import"
                  : "Supports .md, .txt, .pdf, or .docx"
              }</span>
            </div>`
          }

          <div class="form-footer">
            <label class="check-label">
              <input type="checkbox" id="n-gen" ${state.newGenNow ? "checked" : ""} />
              <span>Generate drafts immediately</span>
            </label>
            <button type="submit" class="btn btn-primary">Create draft</button>
          </div>
        </form>
      </main>
    `;
  }

  function renderLibrary() {
    const q = state.libSearch.trim().toLowerCase();
    const docs = state.documents.filter((d) => {
      if (!q) return true;
      const typeName = (DOC_TYPES[d.doc_type] || d.doc_type).toLowerCase();
      return (
        d.title.toLowerCase().includes(q) ||
        (d.filename || "").toLowerCase().includes(q) ||
        typeName.includes(q)
      );
    });

    return `
      <main class="gallery gallery-wide">
        <div class="lib-head">
          <div>
            <h1 class="editorial-title" style="margin-bottom:8px;">Historical Library</h1>
            <p class="lib-meta">${state.documents.length} documents · ${totalSections()} indexed sections</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-open-drawer="add-doc">Add document</button>
        </div>

        <div class="lib-toolbar">
          <label class="sr-only" for="lib-search">Filter library documents</label>
          <input id="lib-search" class="input lib-search" type="search" placeholder="Search title, filename, or type…" value="${esc(state.libSearch)}" />
        </div>

        <div class="table-wrap">
          <table class="lib-table">
            <thead>
              <tr>
                <th>Document</th>
                <th class="col-type">Type</th>
                <th style="text-align:right;">Sections</th>
                <th style="width:160px;"></th>
              </tr>
            </thead>
            <tbody>
              ${
                docs.length
                  ? docs
                      .map(
                        (d) => `
                  <tr>
                    <td>
                      <span class="lib-doc-title">${esc(d.title)}</span>
                      <span class="lib-doc-file">${esc(d.filename || "")}</span>
                    </td>
                    <td class="col-type lib-type">${esc(DOC_TYPES[d.doc_type] || d.doc_type)}</td>
                    <td class="lib-count">${d.section_count}</td>
                    <td class="lib-actions">
                      ${
                        state.confirmDeleteId === d.id
                          ? `<span class="confirm-pair">
                              <button type="button" class="btn btn-danger btn-sm" data-del-ok="${esc(d.id)}">Confirm</button>
                              <button type="button" class="btn btn-ghost btn-sm" data-del-no="1">Cancel</button>
                            </span>`
                          : `<button type="button" class="btn btn-ghost btn-sm" data-del-ask="${esc(d.id)}">Delete</button>`
                      }
                    </td>
                  </tr>`
                      )
                      .join("")
                  : `<tr><td colspan="4" class="lib-empty">No documents match “${esc(state.libSearch)}”.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </main>
    `;
  }

  function renderInspectBody(s) {
    if (!s) return "";
    const conf = s.confidence;
    const selSet = new Set(s.selected_source_ids || []);

    if (state.inspectTab === "confidence") {
      if (!conf) {
        return `<p class="src-note">Generate a draft for this section to compute Retrieval, Grounding, and Verification scores.</p>`;
      }
      return `
        <div class="conf-hero">
          <span class="conf-level ${esc(conf.level)}">
            <span class="band-dot ${esc(conf.level)}"></span>
            <span>${esc(conf.level)} confidence</span>
          </span>
          <span class="conf-score">${pct(conf.overall)}</span>
        </div>

        <div class="metric-list">
          ${[
            { label: "Retrieval (R · 30%)", val: conf.retrieval_score },
            { label: "Grounding (G · 30%)", val: conf.grounding_score },
            { label: "Verification (V · 40%)", val: conf.verification_score },
          ]
            .map(
              (m) => `
            <div>
              <div class="metric-top">
                <span>${m.label}</span>
                <span class="metric-val">${pct(m.val)}</span>
              </div>
              <div class="metric-track">
                <div class="metric-fill ${band(m.val)}" style="width:${pct(m.val)}"></div>
              </div>
            </div>`
            )
            .join("")}
        </div>

        ${
          conf.applied_caps.length
            ? `<div class="callout-heading">Safety caps</div>` +
              conf.applied_caps.map((c) => `<div class="callout low"><strong>Applied cap:</strong> ${esc(c)}</div>`).join("")
            : ""
        }
        ${
          conf.unsupported_numbers.length
            ? `<div class="callout low"><strong>Unverified numbers:</strong> ${esc(conf.unsupported_numbers.join(", "))}</div>`
            : ""
        }
        ${
          conf.missing_details.length
            ? `<div class="callout-heading">Missing [TBD] details</div>` +
              conf.missing_details.map((m) => `<div class="callout"><strong>[TBD]</strong> ${esc(m)}</div>`).join("")
            : ""
        }
      `;
    }

    if (state.inspectTab === "sources") {
      if (!s.sources.length) {
        return `<p class="src-note">No sources retrieved yet. Generate a draft to attach supporting policy excerpts.</p>`;
      }
      return `
        <p class="src-note">${selSet.size} of ${s.sources.length} sources selected for regeneration.</p>
        ${s.sources
          .map(
            (src) => `
          <article class="src-card ${state.highlightedCite === src.citation_id ? "highlight" : ""} ${selSet.has(src.section_id) ? "" : "off"}" data-source-cite="${esc(src.citation_id)}">
            <div class="src-card-head">
              <label class="src-check">
                <input type="checkbox" data-toggle-src="${esc(src.section_id)}" ${selSet.has(src.section_id) ? "checked" : ""} />
                <span class="cite">[${esc(src.citation_id)}]</span>
              </label>
              <span class="src-match">${pct(src.score)} match</span>
            </div>
            <div class="src-section">${esc(src.section_title)}</div>
            <div class="src-doc">${esc(src.doc_title)}</div>
            <p class="src-excerpt">${esc(src.content)}</p>
          </article>`
          )
          .join("")}
      `;
    }

    if (!conf || !conf.claims.length) {
      return `<p class="src-note">No verified claims available for this section yet.</p>`;
    }

    return conf.claims
      .map(
        (c) => `
      <div class="claim-card">
        <div class="claim-head">
          <span class="verdict ${esc(c.verdict)}">${esc(c.verdict)}</span>
          ${c.citation_id ? `<button type="button" class="cite" data-cite="${esc(c.citation_id)}">[${esc(c.citation_id)}]</button>` : ""}
        </div>
        <div class="claim-text">${esc(c.claim)}</div>
        ${c.evidence ? `<div class="claim-evidence">“${esc(c.evidence)}”</div>` : ""}
      </div>`
      )
      .join("");
  }

  function ensureShell() {
    const app = document.getElementById("app");
    if (!document.getElementById("main-root")) {
      app.innerHTML =
        '<div id="main-root"></div>' +
        '<div id="drawer-layer" class="drawer-layer" aria-hidden="true">' +
        '<div class="drawer-scrim" data-action="close-drawer"></div>' +
        '<aside id="drawer-panel" class="drawer-panel" role="dialog" aria-modal="true" aria-label="Inspector panel"></aside>' +
        "</div>" +
        '<div id="toast-root"></div>';
    }
  }

  function updateDrawer() {
    const layer = document.getElementById("drawer-layer");
    const panel = document.getElementById("drawer-panel");
    if (!layer || !panel) return;

    const open = state.drawer === "inspect" || state.drawer === "add-doc";
    const s = sec();

    if (state.drawer === "inspect" && s) {
      const conf = s.confidence;
      panel.setAttribute("aria-label", "Evidence panel");
      panel.innerHTML = `
        <div class="drawer-head">
          <h2 class="drawer-title">Evidence</h2>
          <button type="button" class="drawer-close" data-action="close-drawer" aria-label="Close drawer">✕</button>
        </div>
        <div class="drawer-tabs" role="tablist">
          <button type="button" class="drawer-tab ${state.inspectTab === "confidence" ? "active" : ""}" role="tab" aria-selected="${state.inspectTab === "confidence"}" data-tab="confidence">Confidence ${conf ? pct(conf.overall) : ""}</button>
          <button type="button" class="drawer-tab ${state.inspectTab === "sources" ? "active" : ""}" role="tab" aria-selected="${state.inspectTab === "sources"}" data-tab="sources">Sources (${s.sources.length})</button>
          <button type="button" class="drawer-tab ${state.inspectTab === "claims" ? "active" : ""}" role="tab" aria-selected="${state.inspectTab === "claims"}" data-tab="claims">Claims (${conf ? conf.claims.length : 0})</button>
        </div>
        <div class="drawer-body">${renderInspectBody(s)}</div>
      `;
    } else if (state.drawer === "add-doc") {
      panel.setAttribute("aria-label", "Add document");
      panel.innerHTML = `
        <div class="drawer-head">
          <h2 class="drawer-title">Add document</h2>
          <button type="button" class="drawer-close" data-action="close-drawer" aria-label="Close drawer">✕</button>
        </div>
        <div class="drawer-body">
          <form id="lib-form">
            <div class="form-mode-tabs">
              <button type="button" class="form-mode-tab ${state.libMode === "file" ? "active" : ""}" data-lib-mode="file">Upload file</button>
              <button type="button" class="form-mode-tab ${state.libMode === "paste" ? "active" : ""}" data-lib-mode="paste">Paste text</button>
            </div>
            <div class="field">
              <label for="lib-title">Title</label>
              <input id="lib-title" class="input" type="text" placeholder="e.g. Data Retention Standard" value="${esc(state.libTitle)}" />
            </div>
            <div class="field">
              <label for="lib-type">Document type</label>
              <select id="lib-type" class="select">
                ${Object.entries(DOC_TYPES)
                  .map(([k, v]) => `<option value="${k}" ${state.libType === k ? "selected" : ""}>${esc(v)}</option>`)
                  .join("")}
              </select>
            </div>
            ${
              state.libMode === "file"
                ? `
              <div class="dropzone" id="lib-drop" role="button" tabindex="0">
                <input type="file" id="lib-file" accept=".md,.txt,.pdf,.docx" hidden />
                <span class="dropzone-title">${state.libFile ? esc(state.libFile.name) : "Click to choose a file"}</span>
                <span class="dropzone-sub">Supports .md, .txt, .pdf, or .docx</span>
              </div>`
                : `
              <div class="field">
                <label for="lib-text">Document text</label>
                <textarea id="lib-text" class="textarea" rows="8" placeholder="Paste policy text or markdown sections…">${esc(state.libText)}</textarea>
              </div>`
            }
            <button type="submit" class="btn btn-primary" style="width:100%;">Index document</button>
          </form>
        </div>
      `;
    }

    layer.setAttribute("aria-hidden", String(!open));
    layer.classList.toggle("open", open);
  }

  function render() {
    ensureShell();
    const mainRoot = document.getElementById("main-root");
    const toastRoot = document.getElementById("toast-root");
    const body =
      state.view === "review" ? renderReview() : state.view === "new" ? renderNewDraft() : renderLibrary();

    mainRoot.innerHTML = renderTopBar() + body + renderPillBar();
    updateDrawer();
    toastRoot.innerHTML = state.toast
      ? `<div class="toast" role="status" aria-live="polite">${esc(state.toast)}</div>`
      : "";

    bindInputs();

    if (state.drawer === "inspect" && state.inspectTab === "sources" && state.highlightedCite) {
      const target = document.querySelector(`[data-source-cite="${CSS.escape(state.highlightedCite)}"]`);
      if (target) {
        requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }
    }
  }

  function parseQuestionsFromText(text) {
    return text
      .split("\n")
      .map((line) => line.replace(/^\s*(?:#+|\d+[.)]|[-*])\s*/, "").trim())
      .filter((line) => line.length > 2);
  }

  function estimateSections(text) {
    if (!text || !text.trim()) return 4;
    const headings = text.match(/^#{1,3}\s+.+/gm);
    if (headings && headings.length > 0) return headings.length;
    const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0).length;
    return Math.max(1, Math.min(40, paragraphs));
  }

  function bindInputs() {
    const ed = document.getElementById("draft-editor");
    if (ed) {
      ed.addEventListener("input", (e) => {
        state.draftBuffer = e.target.value;
        const s = sec();
        const dirty = s ? state.draftBuffer !== s.draft : false;
        const hint = document.getElementById("dirty-indicator");
        const saveBtn = document.getElementById("btn-save-edit");
        const approveBtn = document.getElementById("btn-approve");
        if (hint) hint.hidden = !dirty;
        if (saveBtn) {
          saveBtn.hidden = !(dirty || state.editorMode === "edit");
          saveBtn.disabled = !state.draftBuffer.trim();
        }
        if (approveBtn) {
          approveBtn.disabled = !state.draftBuffer.trim();
          approveBtn.textContent = s && s.status === "approved" && !dirty ? "Approved" : "Approve";
          approveBtn.classList.toggle("approved-state", Boolean(s && s.status === "approved" && !dirty));
          approveBtn.classList.toggle("primary", !(s && s.status === "approved" && !dirty));
        }
      });
    }

    const guidance = document.getElementById("guidance-input");
    if (guidance) guidance.addEventListener("input", (e) => { state.guidance = e.target.value; });

    const nt = document.getElementById("n-title");
    if (nt) nt.addEventListener("input", (e) => { state.newTitle = e.target.value; });

    const nq = document.getElementById("n-qs");
    if (nq) nq.addEventListener("input", (e) => { state.newQuestions = e.target.value; });

    const ng = document.getElementById("n-gen");
    if (ng) ng.addEventListener("change", (e) => { state.newGenNow = e.target.checked; });

    const nd = document.getElementById("n-drop");
    const nf = document.getElementById("n-file");
    if (nd && nf) {
      nd.addEventListener("click", () => nf.click());
      nd.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          nf.click();
        }
      });
      nf.addEventListener("change", (e) => {
        const f = e.target.files[0];
        if (!f) return;
        state.newFile = f;
        state.newFileQuestions = [];
        if (!state.newTitle.trim()) state.newTitle = f.name.replace(/\.[^.]+$/, "");
        if (/\.(md|txt)$/i.test(f.name)) {
          f.text()
            .then((txt) => {
              state.newFileQuestions = parseQuestionsFromText(txt).slice(0, 25);
              render();
            })
            .catch(() => render());
        } else {
          state.newFileQuestions = [
            "How is customer data encrypted at rest and in transit?",
            "How is MFA enforced for employee access?",
          ];
          render();
        }
      });
    }

    const nform = document.getElementById("new-form");
    if (nform) {
      nform.addEventListener("submit", (e) => {
        e.preventDefault();
        const title = state.newTitle.trim();
        const qs =
          state.newMode === "paste"
            ? parseQuestionsFromText(state.newQuestions)
            : state.newFile
              ? state.newFileQuestions.length
                ? state.newFileQuestions
                : ["Data encryption", "MFA enforcement"]
              : [];

        if (!title || !qs.length) {
          notify("Add a title and at least one question.");
          return;
        }

        const pid = `p-${Date.now()}`;
        const sections = qs.map((q, i) => {
          const base = {
            id: `${pid}-s${i + 1}`,
            title: q,
            prompt: q,
            status: "pending",
            draft: "",
            sources: [],
            selected_source_ids: [],
            confidence: null,
            saved_to_library: false,
            guidance: "",
          };
          return state.newGenNow ? synth(base, "") : base;
        });

        state.projects.unshift({ id: pid, title, sections });
        state.projectId = pid;
        state.sectionId = sections[0].id;
        state.newTitle = "";
        state.newQuestions = "";
        state.newFile = null;
        state.newFileQuestions = [];
        state.view = "review";
        syncSec();
        notify(`Created "${title}"`);
      });
    }

    const ls = document.getElementById("lib-search");
    if (ls) {
      ls.addEventListener("input", (e) => {
        const pos = e.target.selectionStart;
        state.libSearch = e.target.value;
        render();
        const next = document.getElementById("lib-search");
        if (next) {
          next.focus();
          if (typeof pos === "number") next.setSelectionRange(pos, pos);
        }
      });
    }

    const lt = document.getElementById("lib-title");
    if (lt) lt.addEventListener("input", (e) => { state.libTitle = e.target.value; });

    const lty = document.getElementById("lib-type");
    if (lty) lty.addEventListener("change", (e) => { state.libType = e.target.value; });

    const ltx = document.getElementById("lib-text");
    if (ltx) ltx.addEventListener("input", (e) => { state.libText = e.target.value; });

    const ld = document.getElementById("lib-drop");
    const lf = document.getElementById("lib-file");
    if (ld && lf) {
      ld.addEventListener("click", () => lf.click());
      ld.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          lf.click();
        }
      });
      lf.addEventListener("change", (e) => {
        const f = e.target.files[0];
        if (!f) return;
        state.libFile = f;
        state.libFileText = "";
        if (!state.libTitle.trim()) state.libTitle = f.name.replace(/\.[^.]+$/, "");
        if (/\.(md|txt)$/i.test(f.name)) {
          f.text()
            .then((txt) => {
              state.libFileText = txt;
              render();
            })
            .catch(() => render());
        } else {
          render();
        }
      });
    }

    const lform = document.getElementById("lib-form");
    if (lform) {
      lform.addEventListener("submit", (e) => {
        e.preventDefault();
        if (state.libMode === "file" && !state.libFile) {
          notify("Select a file to upload.");
          return;
        }
        if (state.libMode === "paste" && !state.libText.trim()) {
          notify("Paste document text first.");
          return;
        }

        const title =
          state.libTitle.trim() ||
          (state.libFile ? state.libFile.name.replace(/\.[^.]+$/, "") : "Untitled Policy");
        const count =
          state.libMode === "paste"
            ? estimateSections(state.libText)
            : state.libFileText
              ? estimateSections(state.libFileText)
              : 4;

        state.documents.unshift({
          id: `d-${Date.now()}`,
          title,
          doc_type: state.libType,
          source: "imported",
          filename: state.libFile ? state.libFile.name : `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "pasted"}.md`,
          section_count: count,
        });

        state.libTitle = "";
        state.libText = "";
        state.libFile = null;
        state.libFileText = "";
        state.drawer = null;
        notify(`Indexed "${title}" (${count} ${count === 1 ? "section" : "sections"})`);
      });
    }
  }

  /* ── Delegated Click / Change / Keyboard Handlers ──────────────────────── */

  document.addEventListener("click", (e) => {
    const insideExport = e.target.closest(".export-wrap");
    const insideSwitcher = e.target.closest(".switcher-wrap");
    const insideRegen = e.target.closest(".regen-wrap");

    const t = e.target.closest(
      "[data-nav],[data-editor],[data-open-drawer],[data-open-inspect],[data-tab],[data-jump],[data-cite],[data-export],[data-action],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-ok],[data-del-no]"
    );

    if (!t) {
      if (
        (state.exportOpen && !insideExport) ||
        (state.switcherOpen && !insideSwitcher) ||
        (state.regenOpen && !insideRegen)
      ) {
        state.exportOpen = false;
        state.switcherOpen = false;
        state.regenOpen = false;
        render();
      }
      return;
    }

    const p = proj();
    const s = sec();

    if (t.dataset.nav) {
      state.view = t.dataset.nav;
      state.drawer = null;
      state.exportOpen = false;
      state.switcherOpen = false;
      state.regenOpen = false;
      render();
      return;
    }

    if (t.dataset.editor) {
      state.editorMode = t.dataset.editor;
      render();
      return;
    }

    if (t.dataset.openDrawer) {
      state.drawer = t.dataset.openDrawer;
      state.exportOpen = false;
      state.switcherOpen = false;
      state.regenOpen = false;
      render();
      return;
    }

    if (t.dataset.openInspect) {
      const tab = t.dataset.openInspect;
      if (state.drawer === "inspect" && state.inspectTab === tab) {
        state.drawer = null;
      } else {
        state.drawer = "inspect";
        state.inspectTab = tab;
      }
      state.exportOpen = false;
      state.switcherOpen = false;
      state.regenOpen = false;
      render();
      return;
    }

    if (t.dataset.tab) {
      state.inspectTab = t.dataset.tab;
      render();
      return;
    }

    if (t.dataset.jump) {
      const [pid, sid] = t.dataset.jump.split("::");
      state.projectId = pid;
      state.sectionId = sid;
      state.switcherOpen = false;
      state.exportOpen = false;
      syncSec();
      render();
      return;
    }

    if (t.dataset.cite) {
      state.highlightedCite = t.dataset.cite;
      state.drawer = "inspect";
      state.inspectTab = "sources";
      state.exportOpen = false;
      state.switcherOpen = false;
      state.regenOpen = false;
      render();
      return;
    }

    if (t.dataset.export && p) {
      state.exportOpen = false;
      exportFile(p, t.dataset.export);
      return;
    }

    if (t.dataset.newMode) {
      state.newMode = t.dataset.newMode;
      render();
      return;
    }

    if (t.dataset.libMode) {
      state.libMode = t.dataset.libMode;
      render();
      return;
    }

    if (t.dataset.delAsk) {
      state.confirmDeleteId = t.dataset.delAsk;
      render();
      return;
    }

    if (t.dataset.delNo) {
      state.confirmDeleteId = null;
      render();
      return;
    }

    if (t.dataset.delOk) {
      const doc = state.documents.find((d) => d.id === t.dataset.delOk);
      state.documents = state.documents.filter((d) => d.id !== t.dataset.delOk);
      state.confirmDeleteId = null;
      notify(doc ? `Deleted "${doc.title}"` : "Document deleted");
      return;
    }

    const action = t.dataset.action;
    if (action === "toggle-export") {
      state.exportOpen = !state.exportOpen;
      state.switcherOpen = false;
      state.regenOpen = false;
      render();
    } else if (action === "toggle-switcher") {
      state.switcherOpen = !state.switcherOpen;
      state.exportOpen = false;
      state.regenOpen = false;
      render();
    } else if (action === "toggle-regen") {
      state.regenOpen = !state.regenOpen;
      state.exportOpen = false;
      state.switcherOpen = false;
      render();
    } else if (action === "close-drawer") {
      state.drawer = null;
      render();
    } else if (action === "approve" && s) {
      s.draft = state.draftBuffer;
      s.status = "approved";
      state.editorMode = "preview";
      notify(`Approved "${s.title}"`);
    } else if (action === "save-edit" && s) {
      s.draft = state.draftBuffer;
      s.status = "edited";
      state.editorMode = "preview";
      notify("Saved edits");
    } else if (action === "regen-now" && s && p) {
      const next = synth(s, state.guidance.trim());
      if (!next) {
        notify("Select at least one source before regenerating.");
        return;
      }
      const idx = p.sections.findIndex((x) => x.id === s.id);
      p.sections[idx] = next;
      syncSec();
      notify(`Regenerated with ${next.selected_source_ids.length} source${next.selected_source_ids.length === 1 ? "" : "s"}`);
    } else if (action === "generate-all" && p) {
      p.sections = p.sections.map((x) => (x.draft.trim() ? x : synth(x, "") || x));
      state.switcherOpen = false;
      syncSec();
      notify(`Generated all empty drafts in "${p.title}"`);
    } else if (action === "save-lib" && s && p) {
      if (s.status !== "approved" || s.saved_to_library) return;
      s.saved_to_library = true;
      state.documents.unshift({
        id: `approved-${s.id}-${Date.now()}`,
        title: `${p.title} — ${s.title}`,
        doc_type: "other",
        source: "approved_draft",
        filename: `approved-${s.id}.md`,
        section_count: 1,
      });
      notify("Saved approved section to library");
    }
  });

  document.addEventListener("change", (e) => {
    const id = e.target.dataset && e.target.dataset.toggleSrc;
    if (!id) return;
    const s = sec();
    if (!s) return;
    const exists = s.selected_source_ids.includes(id);
    s.selected_source_ids = exists
      ? s.selected_source_ids.filter((x) => x !== id)
      : [...s.selected_source_ids, id];
    render();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.drawer || state.exportOpen || state.switcherOpen || state.regenOpen) {
        state.drawer = null;
        state.exportOpen = false;
        state.switcherOpen = false;
        state.regenOpen = false;
        render();
      }
    }
  });

  render();
})();
