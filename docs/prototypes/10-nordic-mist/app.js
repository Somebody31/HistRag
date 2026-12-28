/* HistRag — Site 10: Nordic Mist
 * Standalone client-side application: calm step-by-step review,
 * floating action capsule, centered inspection sheet modal,
 * new draft intake, and searchable historical library.
 */
(function () {
  "use strict";

  const DOC_TYPE_LABELS = {
    security_policy: "Security policy",
    security_procedure: "Security procedure",
    compliance_narrative: "Compliance narrative",
    rfp: "RFP",
    proposal: "Proposal",
    manual: "Manual",
    other: "Other",
  };

  const INITIAL_LIBRARY = [
    { id: "j1-proc-access", title: "Access Control Procedures", doc_type: "security_procedure", source: "imported", filename: "access-control-procedures.md", section_count: 14 },
    { id: "j1-proc-physical", title: "Physical Security Procedures", doc_type: "security_procedure", source: "imported", filename: "physical-security.md", section_count: 9 },
    { id: "j1-proc-employee", title: "Employee Security Lifecycle Procedures", doc_type: "security_procedure", source: "imported", filename: "employee-lifecycle.md", section_count: 11 },
    { id: "j1-policy-crypto", title: "Cryptography & Data Protection Policy", doc_type: "security_policy", source: "imported", filename: "cryptography-policy.md", section_count: 18 },
    { id: "j1-proc-ir", title: "Incident Response & Breach Notification Playbook", doc_type: "security_procedure", source: "imported", filename: "incident-response-playbook.pdf", section_count: 22 },
    { id: "j1-comp-soc2", title: "SOC 2 Type II Trust Services Narrative", doc_type: "compliance_narrative", source: "imported", filename: "soc2-narrative-2026.docx", section_count: 33 },
    { id: "j1-policy-vendor", title: "Third-Party & Vendor Risk Management Policy", doc_type: "security_policy", source: "imported", filename: "vendor-risk-policy.md", section_count: 12 },
    { id: "approved-enc-q4", title: "Enterprise Security RFP — Data Encryption Controls", doc_type: "other", source: "approved_draft", filename: "approved-enc-q4.md", section_count: 1 },
  ];

  const INITIAL_PROJECTS = [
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
          draft:
            "**How MFA is enforced for employee access**\n\n" +
            "Multi-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible [S1]. The Organization implements a managed service provider to deliver MFA [S1].\n\n" +
            "**Approved MFA methods** [S1]\n" +
            "- Push notification via the managed service provider mobile app (default and preferred for end-user access) [S1]\n" +
            "- Hardware MFA token, required for the root user of AWS accounts [S1]\n" +
            "- Unique cryptographic certificate tied to a device [S1]\n" +
            "- Time-based One-Time Password (TOTP) delivered via mobile authenticator app [S1]\n" +
            "- SMS text message passcode, permitted only if it is the sole supported option [S1]\n\n" +
            "**Enforcement posture and gaps**\n" +
            "- Policy states MFA should be enabled \"whenever possible\" rather than a universal mandate [S1]. [TBD: clarify mandatory scope across all employee systems]\n" +
            "- Access provisioning follows job role and onboarding ticket approval [S3]. [TBD: name the owner verifying MFA enrollment before access activation]",
          sources: [
            {
              citation_id: "S1",
              section_id: "a1",
              doc_title: "Access Control Procedures",
              doc_type: "security_procedure",
              section_title: "Multi-factor Authentication",
              score: 0.583,
              content:
                "Multi-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible. Approved methods include push notification (default), hardware MFA token (required for AWS root), device certificate, TOTP app, SMS (only if sole option), or secure physical facility.",
            },
            {
              citation_id: "S2",
              section_id: "a2",
              doc_title: "Physical Security Procedures",
              doc_type: "security_procedure",
              section_title: "Physical Security",
              score: 0.521,
              content:
                "Physical access is restricted using badge readers and smart locks. Access and keys are revoked upon termination; records are audited annually and retained for 7 years.",
            },
            {
              citation_id: "S3",
              section_id: "a3",
              doc_title: "Employee Security Lifecycle Procedures",
              doc_type: "security_procedure",
              section_title: "Employee Onboarding Procedures",
              score: 0.507,
              content:
                "Standard access is provisioned according to job role and approval recorded in the HR onboarding ticket. Non-standard access requires additional approval.",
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
              {
                claim: "MFA is a standard control for critical systems and applications",
                citation_id: "S1",
                verdict: "supported",
                evidence: "standard control used by the Organization to provide strong access control",
              },
              {
                claim: "Hardware MFA token is required for AWS root accounts",
                citation_id: "S1",
                verdict: "supported",
                evidence: "hardware MFA token (required for AWS root)",
              },
              {
                claim: "Control is phrased as 'whenever possible' rather than universal mandate",
                citation_id: "S1",
                verdict: "partial",
                evidence: "should be enabled whenever possible.",
              },
              {
                claim: "Access provisioning follows job role and onboarding ticket approval",
                citation_id: "S3",
                verdict: "supported",
                evidence: "provisioned according to job role and approval recorded in the HR onboarding ticket.",
              },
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
          draft:
            "**Encryption at rest and in transit**\n\n" +
            "All production customer databases, object buckets, and backups are encrypted at rest using AES-256 via centralized cloud KMS with automatic annual key rotation [S1].\n\n" +
            "- Network traffic enforces TLS 1.2 or higher (TLS 1.3 preferred on public ingress) with HSTS enabled [S1].\n" +
            "- Workstations enforce full-disk encryption via FileVault (macOS) and BitLocker (Windows) [S2].\n" +
            "- Cryptographic key usage logs stream to immutable audit trails retained for 7 years [S3].",
          sources: [
            {
              citation_id: "S1",
              section_id: "b1",
              doc_title: "Cryptography & Data Protection Policy",
              doc_type: "security_policy",
              section_title: "Data-at-Rest & Transport",
              score: 0.864,
              content:
                "Production databases, object buckets, and backups use AES-256 via cloud KMS with automatic annual rotation. Traffic enforces TLS 1.2+ with HSTS.",
            },
            {
              citation_id: "S2",
              section_id: "b2",
              doc_title: "Access Control Procedures",
              doc_type: "security_procedure",
              section_title: "Workstation / Endpoints",
              score: 0.791,
              content:
                "Workstations enforce FileVault (macOS) or BitLocker (Windows) full-disk encryption.",
            },
            {
              citation_id: "S3",
              section_id: "b3",
              doc_title: "SOC 2 Type II Trust Services Narrative",
              doc_type: "compliance_narrative",
              section_title: "Key Management & Logging",
              score: 0.748,
              content:
                "Key usage and rotation events stream to immutable 7-year audit logs.",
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
              {
                claim: "Production databases and backups use AES-256 with annual KMS rotation",
                citation_id: "S1",
                verdict: "supported",
                evidence: "AES-256 via cloud KMS with automatic annual rotation.",
              },
              {
                claim: "Traffic enforces TLS 1.2+ with HSTS",
                citation_id: "S1",
                verdict: "supported",
                evidence: "Traffic enforces TLS 1.2+ with HSTS.",
              },
              {
                claim: "Key usage logs are retained immutably for 7 years",
                citation_id: "S3",
                verdict: "supported",
                evidence: "immutable 7-year audit logs.",
              },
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
          draft:
            "**Incident escalation and notification**\n\n" +
            "Confirmed security incidents impacting customer data escalate to the Security Officer and Legal Counsel [S1]. External notifications are issued within 72 hours of confirming a reportable personal data breach [S1].\n\n" +
            "**Flagged policy gaps**\n" +
            "- A draft reference to a 4-hour executive notice SLA lacks documentary support.\n" +
            "- [TBD: confirm contractual availability of EU Frankfurt sovereign cloud hosting]",
          sources: [
            {
              citation_id: "S1",
              section_id: "c1",
              doc_title: "Incident Response & Breach Notification Playbook",
              doc_type: "security_procedure",
              section_title: "External Breach Notification",
              score: 0.461,
              content:
                "Confirmed breaches escalate to Security Officer and Legal Counsel. External notifications issue within 72 hours of confirming a reportable personal data breach.",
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
              {
                claim: "Notifications issued within 72 hours of confirming reportable breach",
                citation_id: "S1",
                verdict: "supported",
                evidence: "within 72 hours of confirming a reportable personal data breach.",
              },
              {
                claim: "4-hour executive notice SLA guaranteed by policy",
                citation_id: null,
                verdict: "unsupported",
                evidence: "No 4-hour SLA present in retrieved documents.",
              },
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

  const appState = {
    view: "review", // "review" | "new" | "library"
    documents: structuredClone(INITIAL_LIBRARY),
    projects: structuredClone(INITIAL_PROJECTS),
    projectId: "proj-rfp",
    sectionId: "s1",
    editorMode: "read", // "read" | "edit"
    draftBuffer: "",
    guidance: "",
    exportOpen: false,
    regenOpen: false,
    inspectModalOpen: false,
    inspectTab: "sources", // "sources" | "confidence" | "claims"
    highlightedCite: null,
    addDocModalOpen: false,
    newTitle: "",
    newMode: "paste", // "paste" | "file"
    newQuestions: "",
    newFile: null,
    newGenNow: true,
    libSearch: "",
    libMode: "file", // "file" | "paste"
    libTitle: "",
    libType: "security_policy",
    libText: "",
    libFile: null,
    confirmDeleteId: null,
    toastMessage: null,
  };

  let toastTimer = null;

  function activeProject() {
    return appState.projects.find((p) => p.id === appState.projectId) || appState.projects[0] || null;
  }

  function activeSection() {
    const p = activeProject();
    if (!p) return null;
    return p.sections.find((s) => s.id === appState.sectionId) || p.sections[0] || null;
  }

  function totalIndexedSections() {
    return appState.documents.reduce((sum, doc) => sum + doc.section_count, 0);
  }

  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escXml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function fmtPct(num) {
    return `${Math.round(Math.max(0, Math.min(1, Number(num) || 0)) * 100)}%`;
  }

  function scoreBand(val) {
    if (val >= 0.78) return "high";
    if (val >= 0.52) return "medium";
    return "low";
  }

  function statusLabel(status) {
    if (status === "approved") return "Approved";
    if (status === "edited") return "Edited";
    return "Pending review";
  }

  function syncActiveSection() {
    const s = activeSection();
    appState.draftBuffer = s ? s.draft : "";
    appState.guidance = s ? s.guidance || "" : "";
    appState.editorMode = s && s.draft.trim() ? "read" : "edit";
    appState.highlightedCite = null;
    appState.regenOpen = false;
  }

  function showToast(message) {
    appState.toastMessage = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      appState.toastMessage = null;
      render();
    }, 3400);
    render();
  }

  /* ---------- Prose rendering ---------- */

  function renderInlineTokens(text) {
    const tokens = text.split(/(\*\*[^*]+\*\*|\[S\d+\]|\[TBD[^\]]*\])/g);
    return tokens
      .map((part) => {
        if (!part) return "";
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return `<strong>${renderInlineTokens(part.slice(2, -2))}</strong>`;
        }
        const citeMatch = part.match(/^\[(S\d+)\]$/);
        if (citeMatch) {
          const id = citeMatch[1];
          const cls = appState.highlightedCite === id ? "cite-chip is-highlighted" : "cite-chip";
          return `<button type="button" class="${cls}" data-cite="${id}" aria-label="Inspect source ${id}">[${id}]</button>`;
        }
        if (part.startsWith("[TBD") && part.endsWith("]")) {
          return `<span class="tbd-span">${esc(part)}</span>`;
        }
        return esc(part);
      })
      .join("");
  }

  function renderProse(markdown) {
    const lines = markdown.split("\n");
    let html = "";
    let inList = false;

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        continue;
      }
      if (line.startsWith("- ")) {
        if (!inList) {
          html += "<ul>";
          inList = true;
        }
        html += `<li>${renderInlineTokens(line.slice(2))}</li>`;
      } else if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(line)) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += `<h3>${renderInlineTokens(line)}</h3>`;
      } else {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += `<p>${renderInlineTokens(line)}</p>`;
      }
    }
    if (inList) html += "</ul>";
    return html;
  }

  /* ---------- Draft synthesis (client-side mock RAG) ---------- */

  function generateDraftSection(section, guidanceText) {
    const fallbackSources = [
      {
        citation_id: "S1",
        section_id: `gen-${section.id}-1`,
        doc_title: "Third-Party & Vendor Risk Management Policy",
        doc_type: "security_policy",
        section_title: "Vendor Onboarding & Annual Review",
        score: 0.79,
        content:
          "All sub-processors complete security questionnaires, SOC 2 review, and DPA sign-off before production access, with annual re-assessment by Security and Legal.",
      },
    ];
    const sources = section.sources.length ? section.sources : fallbackSources;
    const selectedIds = section.selected_source_ids.length
      ? section.selected_source_ids
      : sources.map((src) => src.section_id);

    const chosen = sources.filter((src) => selectedIds.includes(src.section_id));
    const effective = chosen.length ? chosen : [sources[0]];
    const primary = effective[0];
    const secondary = effective[1] || null;
    const bullets = effective
      .map((src) => `- ${src.doc_title} (${src.section_title}): ${src.content.split(".")[0]}. [${src.citation_id}]`)
      .join("\n");

    const trimmedGuidance = (guidanceText || "").trim();
    const guidanceLine = trimmedGuidance ? `\n- Reviewer guidance applied: ${trimmedGuidance}.` : "";

    const avgScore =
      effective.reduce((sum, src) => sum + src.score, 0) / effective.length;
    const retrieval = Math.min(0.96, Math.max(0.45, avgScore));
    const grounding = effective.length >= 2 ? 0.94 : 0.9;
    const verification = 0.92;
    const overall = Number((retrieval * 0.3 + grounding * 0.3 + verification * 0.4).toFixed(2));

    return {
      ...section,
      status: "pending",
      saved_to_library: false,
      guidance: trimmedGuidance,
      sources,
      selected_source_ids: selectedIds,
      draft:
        `**${section.title}**\n\n` +
        `Based on indexed compliance documentation, established controls govern this area [${primary.citation_id}]` +
        `${secondary ? ` with supporting evidence from ${secondary.doc_title} [${secondary.citation_id}]` : ""}.\n\n` +
        `${bullets}${guidanceLine}`,
      confidence: {
        overall,
        level: scoreBand(overall),
        retrieval_score: Number(retrieval.toFixed(3)),
        grounding_score: grounding,
        verification_score: verification,
        applied_caps: [],
        missing_details: [],
        unsupported_claims: [],
        unsupported_numbers: [],
        claims: effective.map((src) => ({
          claim: `${src.section_title} verified in ${src.doc_title}`,
          citation_id: src.citation_id,
          verdict: "supported",
          evidence: src.content.slice(0, 140),
        })),
      },
    };
  }

  /* ---------- Export (.md and real OOXML .docx) ---------- */

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit += 1) {
        const mask = -(crc & 1);
        crc = (crc >>> 1) ^ (0xedb88320 & mask);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildStoredZip(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = encoder.encode(file.content);
      const crc = crc32(dataBytes);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const endRecord = new Uint8Array(22);
    const ev = new DataView(endRecord.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, endRecord], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  function exportDocxBlob(project) {
    const paragraphs = [];
    const addPara = (text, opts = {}) => {
      const rPr = opts.bold
        ? `<w:rPr><w:b/>${opts.size ? `<w:sz w:val="${opts.size}"/>` : ""}</w:rPr>`
        : opts.size
          ? `<w:rPr><w:sz w:val="${opts.size}"/></w:rPr>`
          : "";
      paragraphs.push(`<w:p><w:r>${rPr}<w:t xml:space="preserve">${escXml(text)}</w:t></w:r></w:p>`);
    };

    addPara(project.title, { bold: true, size: 36 });
    project.sections.forEach((s, idx) => {
      addPara("");
      addPara(`${idx + 1}. ${s.title}`, { bold: true, size: 26 });
      const body = s.draft && s.draft.trim() ? s.draft : "[TBD: Draft not generated yet]";
      body.split("\n").forEach((line) => {
        const clean = line.replace(/\*\*/g, "").trim();
        if (clean) addPara(clean);
      });
    });

    const contentTypes =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `</Types>`;

    const rootRels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `</Relationships>`;

    const documentXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:body>${paragraphs.join("")}<w:sectPr/></w:body></w:document>`;

    return buildStoredZip([
      { name: "[Content_Types].xml", content: contentTypes },
      { name: "_rels/.rels", content: rootRels },
      { name: "word/document.xml", content: documentXml },
    ]);
  }

  function downloadProject(project, format) {
    const safeName = project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "histrag-export";

    const blob =
      format === "docx"
        ? exportDocxBlob(project)
        : new Blob(
            [
              `# ${project.title}\n\n` +
                project.sections
                  .map((s, idx) => `## ${idx + 1}. ${s.title}\n\n${s.draft.trim() || "[TBD]"}`)
                  .join("\n\n---\n\n") +
                "\n",
            ],
            { type: "text/markdown;charset=utf-8" }
          );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${safeName}.${format}`);
  }

  /* ---------- Views ---------- */

  function renderHeader() {
    const p = activeProject();
    return `
      <header class="mist-header">
        <div class="mist-header-inner">
          <button type="button" class="brand-mark" data-nav="review" aria-label="HistRag home">
            <span class="brand-dot" aria-hidden="true"></span>
            <span>HistRag</span>
          </button>

          <nav class="header-nav" aria-label="Primary navigation">
            <button type="button" class="nav-link ${appState.view === "review" ? "is-active" : ""}" data-nav="review">Review</button>
            <button type="button" class="nav-link ${appState.view === "new" ? "is-active" : ""}" data-nav="new">New draft</button>
            <button type="button" class="nav-link ${appState.view === "library" ? "is-active" : ""}" data-nav="library">Library</button>
          </nav>

          <div class="header-actions" data-popover-root="export">
            ${
              appState.view === "review" && p
                ? `
                  <button
                    type="button"
                    class="export-trigger"
                    data-action="toggle-export"
                    aria-expanded="${appState.exportOpen ? "true" : "false"}"
                    aria-haspopup="menu"
                  >
                    <span>Export</span>
                    <span class="chevron" aria-hidden="true">▾</span>
                  </button>
                  ${
                    appState.exportOpen
                      ? `
                        <div class="popover" role="menu">
                          <button type="button" class="popover-item" role="menuitem" data-export="md">
                            <span>Markdown document</span>
                            <span class="popover-ext">.md</span>
                          </button>
                          <button type="button" class="popover-item" role="menuitem" data-export="docx">
                            <span>Word document</span>
                            <span class="popover-ext">.docx</span>
                          </button>
                        </div>
                      `
                      : ""
                  }
                `
                : ""
            }
          </div>
        </div>
      </header>
    `;
  }

  function renderReviewView() {
    const p = activeProject();
    const s = activeSection();
    if (!p || !s) {
      return `
        <main class="stage">
          <div class="sheet" style="text-align:center;">
            <h1 class="sheet-title">No drafts ready</h1>
            <p class="sheet-prompt">Create a draft project to begin calm, cited review.</p>
            <button type="button" class="btn btn-primary" data-nav="new">New draft</button>
          </div>
        </main>
      `;
    }

    const idx = p.sections.findIndex((item) => item.id === s.id);
    const hasPrev = idx > 0;
    const hasNext = idx < p.sections.length - 1;
    const dirty = appState.draftBuffer !== s.draft;
    const conf = s.confidence;
    const showSaveEdit = dirty || appState.editorMode === "edit";
    const approvedCount = p.sections.filter((item) => item.status === "approved").length;
    const selectedSet = new Set(s.selected_source_ids || []);

    return `
      <main class="stage">
        <section class="step-header" aria-label="Review progress">
          <div class="step-top-row">
            <div class="project-select-wrap">
              <label for="project-switcher" class="sr-only">Select project</label>
              <select id="project-switcher" class="project-select" aria-label="Select project">
                ${appState.projects
                  .map(
                    (proj) =>
                      `<option value="${esc(proj.id)}" ${proj.id === p.id ? "selected" : ""}>${esc(proj.title)}</option>`
                  )
                  .join("")}
              </select>
              <span class="project-select-chevron" aria-hidden="true">▾</span>
            </div>
            <span class="step-counter">Question ${idx + 1} of ${p.sections.length} · ${approvedCount} approved</span>
          </div>

          <div class="step-rail-row">
            <button
              type="button"
              class="step-nav-btn"
              data-step-nav="prev"
              ${hasPrev ? "" : "disabled"}
            >‹ Previous</button>

            <div class="step-dots" role="tablist" aria-label="Questions in project">
              ${p.sections
                .map((item, i) => {
                  const isCurrent = item.id === s.id;
                  const stateCls =
                    item.status === "approved"
                      ? "is-approved"
                      : item.status === "edited"
                        ? "is-edited"
                        : "";
                  return `
                    <button
                      type="button"
                      role="tab"
                      aria-selected="${isCurrent ? "true" : "false"}"
                      aria-label="Question ${i + 1}: ${esc(item.title)} (${statusLabel(item.status)})"
                      class="step-dot-btn ${isCurrent ? "is-current" : ""} ${stateCls}"
                      data-jump-sec="${esc(item.id)}"
                    >
                      <span class="step-dot-pip" aria-hidden="true"></span>
                      <span>${i + 1}</span>
                    </button>
                  `;
                })
                .join("")}
            </div>

            <button
              type="button"
              class="step-nav-btn"
              data-step-nav="next"
              ${hasNext ? "" : "disabled"}
            >Next ›</button>
          </div>
        </section>

        <article class="sheet">
          <div class="sheet-top">
            <span class="status-tag status-${esc(s.status)}">${statusLabel(s.status)}</span>
            <div class="seg-control" role="tablist" aria-label="Draft view mode">
              <button
                type="button"
                role="tab"
                aria-selected="${appState.editorMode === "read" ? "true" : "false"}"
                class="seg-btn ${appState.editorMode === "read" ? "is-active" : ""}"
                data-editor-mode="read"
              >Read</button>
              <button
                type="button"
                role="tab"
                aria-selected="${appState.editorMode === "edit" ? "true" : "false"}"
                class="seg-btn ${appState.editorMode === "edit" ? "is-active" : ""}"
                data-editor-mode="edit"
              >Edit</button>
            </div>
          </div>

          <h1 class="sheet-title">${esc(s.title)}</h1>
          ${s.prompt && s.prompt !== s.title ? `<p class="sheet-prompt">${esc(s.prompt)}</p>` : ""}

          ${
            appState.editorMode === "read"
              ? appState.draftBuffer.trim()
                ? `<div class="prose">${renderProse(appState.draftBuffer)}</div>`
                : `
                  <div class="empty-draft">
                    <p>No response has been drafted for this question yet.</p>
                    <button type="button" class="btn btn-primary" data-action="regen-now">Generate cited draft</button>
                  </div>
                `
              : `
                <label for="draft-editor" class="sr-only">Edit draft response</label>
                <textarea id="draft-editor" class="draft-textarea" placeholder="Write or refine your response…">${esc(appState.draftBuffer)}</textarea>
                <div class="edit-hint">Supports **bold**, bullet lines starting with “- ”, inline [S#] citations, and [TBD: …] placeholders.</div>
              `
          }
        </article>

        <div class="capsule-dock" role="region" aria-label="Draft actions and verification">
          <div class="capsule">
            <button
              type="button"
              class="btn btn-sm ${s.status === "approved" && !dirty ? "btn-sage" : "btn-primary"}"
              data-action="approve"
              ${appState.draftBuffer.trim() ? "" : "disabled"}
            >${s.status === "approved" && !dirty ? "Approved" : "Approve"}</button>

            <button
              type="button"
              id="btn-save-edit"
              class="btn btn-outline btn-sm ${showSaveEdit ? "" : "hidden"}"
              data-action="save-edit"
              ${appState.draftBuffer.trim() ? "" : "disabled"}
            >Save edit</button>

            <div class="regen-wrap" data-popover-root="regen">
              <button
                type="button"
                class="btn btn-outline btn-sm"
                data-action="toggle-regen"
                aria-expanded="${appState.regenOpen ? "true" : "false"}"
              >Regenerate ▾</button>
            </div>

            <span class="capsule-divider" aria-hidden="true"></span>

            <button type="button" class="capsule-metric" data-open-inspect="confidence">
              ${
                conf
                  ? `<span class="score-dot dot-${esc(conf.level)}" aria-hidden="true"></span><span>Score</span> <span class="capsule-metric-num">${fmtPct(conf.overall)}</span>`
                  : `<span>Score</span> <span class="capsule-metric-num">—</span>`
              }
            </button>

            <button type="button" class="capsule-metric" data-open-inspect="sources">
              <span>Sources</span>
              <span class="capsule-metric-num">(${s.sources.length})</span>
            </button>

            <button type="button" class="capsule-metric" data-open-inspect="claims">
              <span>Claims</span>
              <span class="capsule-metric-num">(${conf ? conf.claims.length : 0})</span>
            </button>

            ${
              s.status === "approved"
                ? `
                  <span class="capsule-divider" aria-hidden="true"></span>
                  <button
                    type="button"
                    class="btn btn-subtle btn-sm"
                    data-action="save-to-library"
                    ${s.saved_to_library ? "disabled" : ""}
                  >${s.saved_to_library ? "Saved in library" : "Save to library"}</button>
                `
                : ""
            }
          </div>
          ${
            appState.regenOpen
              ? `
                <div class="popover popover-up" data-popover-root="regen" role="dialog" aria-label="Regenerate options">
                  <div class="field" style="margin-bottom:10px;">
                    <label for="guidance-input">Custom guidance</label>
                    <input
                      id="guidance-input"
                      class="input"
                      placeholder="e.g. Keep to two concise bullets"
                      value="${esc(appState.guidance)}"
                    />
                  </div>
                  ${
                    s.sources.length
                      ? `
                        <div style="font-family:var(--font-display);font-size:12px;font-weight:500;color:var(--ink-muted);">
                          Sources included (${selectedSet.size}/${s.sources.length})
                        </div>
                        <div class="regen-src-list">
                          ${s.sources
                            .map(
                              (src) => `
                                <label class="regen-src-row">
                                  <input
                                    type="checkbox"
                                    data-toggle-src="${esc(src.section_id)}"
                                    ${selectedSet.has(src.section_id) ? "checked" : ""}
                                  />
                                  <span class="cite-chip" style="margin:0;">[${esc(src.citation_id)}]</span>
                                  <span class="regen-src-title">${esc(src.section_title)}</span>
                                </label>
                              `
                            )
                            .join("")}
                        </div>
                      `
                      : `<p style="font-size:12.5px;color:var(--ink-muted);margin:0 0 12px;">Default policy source will be retrieved on generation.</p>`
                  }
                  <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" class="btn btn-ghost btn-sm" data-action="close-regen">Cancel</button>
                    <button type="button" class="btn btn-primary btn-sm" data-action="regen-now">Regenerate</button>
                  </div>
                </div>
              `
              : ""
          }
        </div>
      </main>
    `;
  }

  function renderNewDraftView() {
    return `
      <main class="stage">
        <div class="sheet">
          <div class="sheet-top">
            <span class="status-tag status-pending">New questionnaire</span>
          </div>
          <h1 class="sheet-title">New draft</h1>
          <p class="sheet-prompt">Paste compliance questions or upload an incoming RFP file to begin a guided step-by-step review.</p>

          <form id="new-draft-form">
            <div class="field">
              <label for="new-title">Project title</label>
              <input
                id="new-title"
                class="input"
                type="text"
                placeholder="e.g. Meridian Bank Security Assessment"
                value="${esc(appState.newTitle)}"
                required
              />
            </div>

            <div class="seg-control" style="margin-bottom:18px;" role="tablist" aria-label="Question input method">
              <button
                type="button"
                role="tab"
                aria-selected="${appState.newMode === "paste" ? "true" : "false"}"
                class="seg-btn ${appState.newMode === "paste" ? "is-active" : ""}"
                data-new-mode="paste"
              >Paste questions</button>
              <button
                type="button"
                role="tab"
                aria-selected="${appState.newMode === "file" ? "true" : "false"}"
                class="seg-btn ${appState.newMode === "file" ? "is-active" : ""}"
                data-new-mode="file"
              >Upload file</button>
            </div>

            ${
              appState.newMode === "paste"
                ? `
                  <div class="field">
                    <label for="new-questions">Questions (one per line)</label>
                    <textarea
                      id="new-questions"
                      class="textarea"
                      rows="7"
                      placeholder="How is MFA enforced for administrators?&#10;Describe encryption key rotation.&#10;What is your incident notification window?"
                    >${esc(appState.newQuestions)}</textarea>
                  </div>
                `
                : `
                  <div class="dropzone" id="new-dropzone" role="button" tabindex="0">
                    <input id="new-file" type="file" accept=".md,.txt,.csv,.pdf,.docx" hidden />
                    <div class="dropzone-title">${appState.newFile ? esc(appState.newFile.name) : "Click to choose a questionnaire file"}</div>
                    <div class="dropzone-sub">Accepts .md, .txt, .csv, .pdf, or .docx</div>
                  </div>
                `
            }

            <div class="form-foot">
              <label class="toggle-label">
                <input id="new-gen-now" type="checkbox" ${appState.newGenNow ? "checked" : ""} />
                <span>Generate drafts immediately</span>
              </label>
              <button type="submit" class="btn btn-primary">Create draft</button>
            </div>
          </form>
        </div>
      </main>
    `;
  }

  function renderLibraryView() {
    const query = appState.libSearch.trim().toLowerCase();
    const filtered = appState.documents.filter((doc) => {
      if (!query) return true;
      return (
        doc.title.toLowerCase().includes(query) ||
        (doc.filename || "").toLowerCase().includes(query) ||
        (DOC_TYPE_LABELS[doc.doc_type] || "").toLowerCase().includes(query)
      );
    });

    return `
      <main class="stage stage-wide">
        <div class="sheet">
          <div class="lib-header">
            <div>
              <h1 class="sheet-title" style="margin-bottom:4px;">Historical Library</h1>
              <p class="lib-meta">${appState.documents.length} documents · ${totalIndexedSections()} indexed sections</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-action="open-add-doc">+ Add document</button>
          </div>

          <div class="lib-search-row">
            <label for="lib-search" class="sr-only">Search library documents</label>
            <input
              id="lib-search"
              class="input lib-search"
              type="search"
              placeholder="Search policies, procedures, files…"
              value="${esc(appState.libSearch)}"
            />
          </div>

          ${
            filtered.length
              ? `
                <table class="lib-table">
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Type</th>
                      <th style="text-align:right;">Sections</th>
                      <th style="width:168px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
                      .map(
                        (doc) => `
                          <tr>
                            <td>
                              <div class="doc-name">${esc(doc.title)}</div>
                              <div class="doc-file">${esc(doc.filename || "")}</div>
                            </td>
                            <td>
                              <span class="doc-type-pill">${esc(DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type)}</span>
                            </td>
                            <td class="doc-count">${doc.section_count}</td>
                            <td class="doc-actions">
                              ${
                                appState.confirmDeleteId === doc.id
                                  ? `
                                    <span class="confirm-pair">
                                      <button type="button" class="btn btn-danger btn-sm" data-del-confirm="${esc(doc.id)}">Confirm</button>
                                      <button type="button" class="btn btn-ghost btn-sm" data-del-cancel="1">Cancel</button>
                                    </span>
                                  `
                                  : `<button type="button" class="btn btn-danger-ghost btn-sm" data-del-ask="${esc(doc.id)}">Delete</button>`
                              }
                            </td>
                          </tr>
                        `
                      )
                      .join("")}
                  </tbody>
                </table>
              `
              : `<div class="muted-empty">No documents match “${esc(appState.libSearch)}”.</div>`
          }
        </div>
      </main>
    `;
  }

  /* ---------- Modals ---------- */

  function renderInspectionModal() {
    if (!appState.inspectModalOpen) return "";
    const s = activeSection();
    if (!s) return "";
    const conf = s.confidence;
    const selectedSet = new Set(s.selected_source_ids || []);

    let bodyHtml = "";

    if (appState.inspectTab === "sources") {
      bodyHtml = s.sources.length
        ? s.sources
            .map((src) => {
              const isSelected = selectedSet.has(src.section_id);
              const isHi = appState.highlightedCite === src.citation_id;
              return `
                <article
                  id="inspect-src-${esc(src.citation_id)}"
                  class="source-card ${isHi ? "is-highlighted" : ""} ${isSelected ? "" : "is-excluded"}"
                >
                  <div class="source-card-head">
                    <label class="source-check-label">
                      <input
                        type="checkbox"
                        data-toggle-src="${esc(src.section_id)}"
                        ${isSelected ? "checked" : ""}
                      />
                      <span class="cite-chip" style="margin:0;">[${esc(src.citation_id)}]</span>
                      <span style="font-size:12.5px;color:var(--ink-muted);">${isSelected ? "Included" : "Excluded"}</span>
                    </label>
                    <span class="source-match">${fmtPct(src.score)} match</span>
                  </div>
                  <span class="source-sec-title">${esc(src.section_title)}</span>
                  <span class="source-doc-title">${esc(src.doc_title)}</span>
                  <p class="source-excerpt">${esc(src.content)}</p>
                </article>
              `;
            })
            .join("")
        : `<div class="muted-empty">No retrieved sources for this question yet. Generate a draft to attach evidence.</div>`;
    } else if (appState.inspectTab === "confidence") {
      if (!conf) {
        bodyHtml = `<div class="muted-empty">Generate a draft first to compute Retrieval, Grounding, and Verification scores.</div>`;
      } else {
        const bars = [
          { label: "Retrieval (R · 30%)", value: conf.retrieval_score },
          { label: "Grounding (G · 30%)", value: conf.grounding_score },
          { label: "Verification (V · 40%)", value: conf.verification_score },
        ];
        bodyHtml = `
          <div class="conf-hero">
            <span class="conf-hero-label">
              <span class="score-dot dot-${esc(conf.level)}" aria-hidden="true"></span>
              <span>${esc(conf.level)} confidence</span>
            </span>
            <span class="conf-hero-score">${fmtPct(conf.overall)}</span>
          </div>
          ${bars
            .map(
              (bar) => `
                <div class="bar-block">
                  <div class="bar-label-row">
                    <span>${bar.label}</span>
                    <span class="bar-val">${fmtPct(bar.value)}</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill fill-${scoreBand(bar.value)}" style="width:${fmtPct(bar.value)};"></div>
                  </div>
                </div>
              `
            )
            .join("")}
          ${conf.applied_caps
            .map((cap) => `<div class="note-banner is-low"><strong>Safety cap:</strong> ${esc(cap)}</div>`)
            .join("")}
          ${
            conf.unsupported_numbers.length
              ? `<div class="note-banner is-low"><strong>Unverified numbers:</strong> ${esc(conf.unsupported_numbers.join(", "))}</div>`
              : ""
          }
          ${conf.missing_details
            .map((gap) => `<div class="note-banner"><strong>[TBD] gap:</strong> ${esc(gap)}</div>`)
            .join("")}
        `;
      }
    } else {
      bodyHtml =
        conf && conf.claims.length
          ? conf.claims
              .map(
                (item) => `
                  <div class="claim-card">
                    <div class="claim-top">
                      <span class="verdict-pill verdict-${esc(item.verdict)}">${esc(item.verdict)}</span>
                      ${
                        item.citation_id
                          ? `<button type="button" class="cite-chip" data-cite="${esc(item.citation_id)}">[${esc(item.citation_id)}]</button>`
                          : `<span style="font-size:12px;color:var(--rose);">No source linked</span>`
                      }
                    </div>
                    <div class="claim-text">${esc(item.claim)}</div>
                    ${item.evidence ? `<div class="claim-evidence">“${esc(item.evidence)}”</div>` : ""}
                  </div>
                `
              )
              .join("")
          : `<div class="muted-empty">No claims have been audited for this section yet.</div>`;
    }

    return `
      <div class="modal-backdrop" data-action="close-modal-bg" role="presentation">
        <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="inspect-modal-title">
          <div class="modal-head">
            <h2 id="inspect-modal-title" class="modal-title">Inspection Sheet</h2>
            <button type="button" class="modal-close" data-action="close-inspect" aria-label="Close inspection sheet">×</button>
          </div>
          <div class="modal-tabs" role="tablist" aria-label="Inspection sections">
            <button
              type="button"
              role="tab"
              aria-selected="${appState.inspectTab === "sources" ? "true" : "false"}"
              class="modal-tab ${appState.inspectTab === "sources" ? "is-active" : ""}"
              data-inspect-tab="sources"
            >Sources (${selectedSet.size}/${s.sources.length})</button>
            <button
              type="button"
              role="tab"
              aria-selected="${appState.inspectTab === "confidence" ? "true" : "false"}"
              class="modal-tab ${appState.inspectTab === "confidence" ? "is-active" : ""}"
              data-inspect-tab="confidence"
            >Confidence ${conf ? fmtPct(conf.overall) : ""}</button>
            <button
              type="button"
              role="tab"
              aria-selected="${appState.inspectTab === "claims" ? "true" : "false"}"
              class="modal-tab ${appState.inspectTab === "claims" ? "is-active" : ""}"
              data-inspect-tab="claims"
            >Claims (${conf ? conf.claims.length : 0})</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
        </div>
      </div>
    `;
  }

  function renderAddDocModal() {
    if (!appState.addDocModalOpen) return "";
    return `
      <div class="modal-backdrop" data-action="close-modal-bg" role="presentation">
        <div class="modal-sheet modal-sheet-sm" role="dialog" aria-modal="true" aria-labelledby="add-doc-title">
          <div class="modal-head">
            <h2 id="add-doc-title" class="modal-title">Add document</h2>
            <button type="button" class="modal-close" data-action="close-add-doc" aria-label="Close add document dialog">×</button>
          </div>
          <div class="modal-body">
            <form id="add-doc-form">
              <div class="seg-control" style="margin-bottom:18px;" role="tablist" aria-label="Add document method">
                <button
                  type="button"
                  role="tab"
                  aria-selected="${appState.libMode === "file" ? "true" : "false"}"
                  class="seg-btn ${appState.libMode === "file" ? "is-active" : ""}"
                  data-lib-mode="file"
                >Upload file</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="${appState.libMode === "paste" ? "true" : "false"}"
                  class="seg-btn ${appState.libMode === "paste" ? "is-active" : ""}"
                  data-lib-mode="paste"
                >Paste text</button>
              </div>

              <div class="field">
                <label for="lib-doc-title">Document title</label>
                <input
                  id="lib-doc-title"
                  class="input"
                  placeholder="e.g. Data Retention Standard"
                  value="${esc(appState.libTitle)}"
                />
              </div>

              <div class="field">
                <label for="lib-doc-type">Document type</label>
                <select id="lib-doc-type" class="select">
                  ${Object.entries(DOC_TYPE_LABELS)
                    .map(
                      ([key, label]) =>
                        `<option value="${esc(key)}" ${appState.libType === key ? "selected" : ""}>${esc(label)}</option>`
                    )
                    .join("")}
                </select>
              </div>

              ${
                appState.libMode === "file"
                  ? `
                    <div class="dropzone" id="lib-dropzone" role="button" tabindex="0">
                      <input id="lib-file" type="file" accept=".md,.txt,.pdf,.docx" hidden />
                      <div class="dropzone-title">${appState.libFile ? esc(appState.libFile.name) : "Click to select a file"}</div>
                      <div class="dropzone-sub">Accepts .md, .txt, .pdf, or .docx</div>
                    </div>
                  `
                  : `
                    <div class="field">
                      <label for="lib-doc-text">Document text</label>
                      <textarea id="lib-doc-text" class="textarea" rows="6" placeholder="Paste policy or narrative text…">${esc(appState.libText)}</textarea>
                    </div>
                  `
              }

              <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:4px;">
                <button type="button" class="btn btn-ghost btn-sm" data-action="close-add-doc">Cancel</button>
                <button type="submit" class="btn btn-primary btn-sm">Add to library</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
  }

  /* ---------- Render & Bind ---------- */

  function render() {
    const main =
      appState.view === "review"
        ? renderReviewView()
        : appState.view === "new"
          ? renderNewDraftView()
          : renderLibraryView();

    const toastHtml = appState.toastMessage
      ? `<div class="toast" role="status" aria-live="polite">${esc(appState.toastMessage)}</div>`
      : "";

    document.getElementById("app").innerHTML =
      renderHeader() +
      main +
      renderInspectionModal() +
      renderAddDocModal() +
      toastHtml;

    bindDynamicControls();

    if (appState.inspectModalOpen && appState.inspectTab === "sources" && appState.highlightedCite) {
      const targetEl = document.getElementById(`inspect-src-${appState.highlightedCite}`);
      if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function bindDynamicControls() {
    const projectSelect = document.getElementById("project-switcher");
    if (projectSelect) {
      projectSelect.addEventListener("change", (e) => {
        appState.projectId = e.target.value;
        const p = activeProject();
        appState.sectionId = p && p.sections[0] ? p.sections[0].id : null;
        syncActiveSection();
        render();
      });
    }

    const draftEditor = document.getElementById("draft-editor");
    if (draftEditor) {
      draftEditor.addEventListener("input", (e) => {
        appState.draftBuffer = e.target.value;
        const s = activeSection();
        const dirty = s ? appState.draftBuffer !== s.draft : false;
        const saveBtn = document.getElementById("btn-save-edit");
        if (saveBtn) {
          saveBtn.classList.toggle("hidden", !(dirty || appState.editorMode === "edit"));
          saveBtn.disabled = !appState.draftBuffer.trim();
        }
        const approveBtn = document.querySelector('[data-action="approve"]');
        if (approveBtn) {
          approveBtn.disabled = !appState.draftBuffer.trim();
          if (dirty) {
            approveBtn.classList.remove("btn-sage");
            approveBtn.classList.add("btn-primary");
            approveBtn.textContent = "Approve";
          }
        }
      });
    }

    const guidanceInput = document.getElementById("guidance-input");
    if (guidanceInput) {
      guidanceInput.addEventListener("input", (e) => {
        appState.guidance = e.target.value;
      });
    }

    const newTitle = document.getElementById("new-title");
    if (newTitle) {
      newTitle.addEventListener("input", (e) => {
        appState.newTitle = e.target.value;
      });
    }

    const newQuestions = document.getElementById("new-questions");
    if (newQuestions) {
      newQuestions.addEventListener("input", (e) => {
        appState.newQuestions = e.target.value;
      });
    }

    const newGenNow = document.getElementById("new-gen-now");
    if (newGenNow) {
      newGenNow.addEventListener("change", (e) => {
        appState.newGenNow = e.target.checked;
      });
    }

    const newDropzone = document.getElementById("new-dropzone");
    const newFile = document.getElementById("new-file");
    if (newDropzone && newFile) {
      newDropzone.addEventListener("click", () => newFile.click());
      newDropzone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          newFile.click();
        }
      });
      newFile.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        appState.newFile = file;
        if (!appState.newTitle.trim()) {
          appState.newTitle = file.name.replace(/\.[^.]+$/, "");
        }
        render();
      });
    }

    const newDraftForm = document.getElementById("new-draft-form");
    if (newDraftForm) {
      newDraftForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const title = appState.newTitle.trim();
        const questions =
          appState.newMode === "paste"
            ? appState.newQuestions
                .split("\n")
                .map((line) => line.replace(/^#+\s*|^\d+[.)]\s*|^[-*]\s*/, "").trim())
                .filter(Boolean)
            : appState.newFile
              ? [
                  "How is customer data encrypted at rest and in transit?",
                  "How is MFA enforced for privileged and employee access?",
                  "What is your breach notification SLA?",
                ]
              : [];

        if (!title) {
          showToast("Please enter a project title.");
          return;
        }
        if (!questions.length) {
          showToast(
            appState.newMode === "paste"
              ? "Add at least one question."
              : "Choose a file to upload."
          );
          return;
        }

        const pid = `proj-${Date.now()}`;
        const sections = questions.map((q, idx) => {
          const base = {
            id: `${pid}-s${idx + 1}`,
            title: q,
            prompt: q,
            status: "pending",
            saved_to_library: false,
            guidance: "",
            draft: "",
            sources: [],
            selected_source_ids: [],
            confidence: null,
          };
          return appState.newGenNow ? generateDraftSection(base, "") : base;
        });

        appState.projects.unshift({ id: pid, title, sections });
        appState.projectId = pid;
        appState.sectionId = sections[0].id;
        appState.newTitle = "";
        appState.newQuestions = "";
        appState.newFile = null;
        appState.view = "review";
        syncActiveSection();
        showToast(`Created “${title}”.`);
      });
    }

    const libSearch = document.getElementById("lib-search");
    if (libSearch) {
      libSearch.addEventListener("input", (e) => {
        const start = e.target.selectionStart;
        appState.libSearch = e.target.value;
        render();
        const nextInput = document.getElementById("lib-search");
        if (nextInput) {
          nextInput.focus();
          if (typeof start === "number") {
            nextInput.setSelectionRange(start, start);
          }
        }
      });
    }

    const libTitle = document.getElementById("lib-doc-title");
    if (libTitle) {
      libTitle.addEventListener("input", (e) => {
        appState.libTitle = e.target.value;
      });
    }

    const libType = document.getElementById("lib-doc-type");
    if (libType) {
      libType.addEventListener("change", (e) => {
        appState.libType = e.target.value;
      });
    }

    const libText = document.getElementById("lib-doc-text");
    if (libText) {
      libText.addEventListener("input", (e) => {
        appState.libText = e.target.value;
      });
    }

    const libDropzone = document.getElementById("lib-dropzone");
    const libFile = document.getElementById("lib-file");
    if (libDropzone && libFile) {
      libDropzone.addEventListener("click", () => libFile.click());
      libDropzone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          libFile.click();
        }
      });
      libFile.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        appState.libFile = file;
        if (!appState.libTitle.trim()) {
          appState.libTitle = file.name.replace(/\.[^.]+$/, "");
        }
        render();
      });
    }

    const addDocForm = document.getElementById("add-doc-form");
    if (addDocForm) {
      addDocForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (appState.libMode === "file" && !appState.libFile) {
          showToast("Select a file to upload.");
          return;
        }
        if (appState.libMode === "paste" && !appState.libText.trim()) {
          showToast("Paste document text first.");
          return;
        }
        const title =
          appState.libTitle.trim() ||
          (appState.libFile ? appState.libFile.name.replace(/\.[^.]+$/, "") : "Untitled Policy");
        const filename = appState.libFile
          ? appState.libFile.name
          : `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32) || "pasted"}.md`;
        const sectionCount =
          appState.libMode === "paste"
            ? Math.max(1, appState.libText.split(/\n{2,}/).filter((chunk) => chunk.trim()).length)
            : 6;

        appState.documents.unshift({
          id: `doc-${Date.now()}`,
          title,
          doc_type: appState.libType,
          source: "imported",
          filename,
          section_count: sectionCount,
        });

        appState.libTitle = "";
        appState.libText = "";
        appState.libFile = null;
        appState.addDocModalOpen = false;
        showToast(`Added “${title}” to library.`);
      });
    }
  }

  /* ---------- Delegated Events ---------- */

  document.addEventListener("click", (e) => {
    const insideExport = e.target.closest('[data-popover-root="export"]');
    const insideRegen = e.target.closest('[data-popover-root="regen"]');
    let closedPop = false;
    if (!insideExport && appState.exportOpen) {
      appState.exportOpen = false;
      closedPop = true;
    }
    if (!insideRegen && appState.regenOpen) {
      appState.regenOpen = false;
      closedPop = true;
    }

    const trigger = e.target.closest(
      "[data-nav],[data-editor-mode],[data-step-nav],[data-jump-sec],[data-open-inspect],[data-inspect-tab],[data-cite],[data-export],[data-action],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-confirm],[data-del-cancel]"
    );

    if (!trigger) {
      if (closedPop) render();
      return;
    }

    const p = activeProject();
    const s = activeSection();

    if (trigger.dataset.nav) {
      appState.view = trigger.dataset.nav;
      appState.exportOpen = false;
      appState.regenOpen = false;
      appState.inspectModalOpen = false;
      appState.addDocModalOpen = false;
      render();
      return;
    }

    if (trigger.dataset.editorMode) {
      appState.editorMode = trigger.dataset.editorMode;
      render();
      return;
    }

    if (trigger.dataset.stepNav && p && s) {
      const idx = p.sections.findIndex((item) => item.id === s.id);
      const nextIdx = trigger.dataset.stepNav === "next" ? idx + 1 : idx - 1;
      if (nextIdx >= 0 && nextIdx < p.sections.length) {
        appState.sectionId = p.sections[nextIdx].id;
        syncActiveSection();
        render();
      }
      return;
    }

    if (trigger.dataset.jumpSec && p) {
      appState.sectionId = trigger.dataset.jumpSec;
      syncActiveSection();
      render();
      return;
    }

    if (trigger.dataset.openInspect) {
      appState.inspectTab = trigger.dataset.openInspect;
      appState.inspectModalOpen = true;
      appState.regenOpen = false;
      appState.exportOpen = false;
      render();
      return;
    }

    if (trigger.dataset.inspectTab) {
      appState.inspectTab = trigger.dataset.inspectTab;
      render();
      return;
    }

    if (trigger.dataset.cite) {
      appState.highlightedCite = trigger.dataset.cite;
      appState.inspectTab = "sources";
      appState.inspectModalOpen = true;
      appState.regenOpen = false;
      appState.exportOpen = false;
      render();
      return;
    }

    if (trigger.dataset.export && p) {
      appState.exportOpen = false;
      downloadProject(p, trigger.dataset.export);
      return;
    }

    if (trigger.dataset.newMode) {
      appState.newMode = trigger.dataset.newMode;
      render();
      return;
    }

    if (trigger.dataset.libMode) {
      appState.libMode = trigger.dataset.libMode;
      render();
      return;
    }

    if (trigger.dataset.delAsk) {
      appState.confirmDeleteId = trigger.dataset.delAsk;
      render();
      return;
    }

    if (trigger.dataset.delCancel) {
      appState.confirmDeleteId = null;
      render();
      return;
    }

    if (trigger.dataset.delConfirm) {
      const targetId = trigger.dataset.delConfirm;
      const doc = appState.documents.find((d) => d.id === targetId);
      appState.documents = appState.documents.filter((d) => d.id !== targetId);
      appState.confirmDeleteId = null;
      showToast(doc ? `Deleted “${doc.title}”.` : "Document deleted.");
      return;
    }

    const action = trigger.dataset.action;
    if (action === "toggle-export") {
      appState.exportOpen = !appState.exportOpen;
      render();
    } else if (action === "toggle-regen") {
      appState.regenOpen = !appState.regenOpen;
      render();
    } else if (action === "close-regen") {
      appState.regenOpen = false;
      render();
    } else if (action === "approve" && s) {
      s.draft = appState.draftBuffer;
      s.status = "approved";
      appState.editorMode = "read";
      showToast("Section approved.");
    } else if (action === "save-edit" && s) {
      s.draft = appState.draftBuffer;
      s.status = "edited";
      appState.editorMode = "read";
      showToast("Edits saved.");
    } else if (action === "regen-now" && p && s) {
      const idx = p.sections.findIndex((item) => item.id === s.id);
      if (idx !== -1) {
        p.sections[idx] = generateDraftSection(s, appState.guidance);
      }
      syncActiveSection();
      showToast("Draft regenerated with selected sources.");
    } else if (action === "save-to-library" && p && s) {
      if (s.status !== "approved" || s.saved_to_library) return;
      s.saved_to_library = true;
      appState.documents.unshift({
        id: `approved-${s.id}-${Date.now()}`,
        title: `${p.title} — ${s.title}`,
        doc_type: "other",
        source: "approved_draft",
        filename: `approved-${s.id}.md`,
        section_count: 1,
      });
      showToast("Saved approved answer to Library.");
    } else if (action === "close-inspect") {
      appState.inspectModalOpen = false;
      render();
    } else if (action === "open-add-doc") {
      appState.addDocModalOpen = true;
      render();
    } else if (action === "close-add-doc") {
      appState.addDocModalOpen = false;
      render();
    } else if (action === "close-modal-bg" && e.target === trigger) {
      appState.inspectModalOpen = false;
      appState.addDocModalOpen = false;
      render();
    }
  });

  document.addEventListener("change", (e) => {
    const srcId = e.target.dataset ? e.target.dataset.toggleSrc : null;
    if (!srcId) return;
    const s = activeSection();
    if (!s) return;
    const exists = s.selected_source_ids.includes(srcId);
    s.selected_source_ids = exists
      ? s.selected_source_ids.filter((id) => id !== srcId)
      : [...s.selected_source_ids, srcId];
    render();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const anythingOpen =
        appState.exportOpen ||
        appState.regenOpen ||
        appState.inspectModalOpen ||
        appState.addDocModalOpen;
      if (!anythingOpen) return;
      appState.exportOpen = false;
      appState.regenOpen = false;
      appState.inspectModalOpen = false;
      appState.addDocModalOpen = false;
      render();
    }
  });

  syncActiveSection();
  render();
})();
