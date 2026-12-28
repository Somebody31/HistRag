/* HistRag 07 — Sage Memo (Calm Flomo-Inspired Single-Focus Frontend) */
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
          draft:
            "**How MFA is enforced for employee access**\n\nMulti-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible [S1]. The Organization implements a managed service provider to deliver MFA [S1].\n\n**Approved MFA methods** [S1]\n- Push notification via the managed service provider mobile app (default and preferred for end-user access) [S1]\n- Hardware MFA token, required for the root user of AWS accounts [S1]\n- Unique cryptographic certificate tied to a device [S1]\n- Time-based One-Time Password (TOTP) delivered via mobile authenticator app [S1]\n- SMS text message passcode, permitted only if it is the sole supported option [S1]\n\n**Enforcement posture and gaps**\n- Policy states MFA should be enabled \"whenever possible\" rather than a universal mandate [S1]. [TBD: clarify mandatory scope across all employee systems]\n- Access provisioning follows job role and onboarding ticket approval [S3]. [TBD: name the owner verifying MFA enrollment before access activation]",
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
            "**Encryption at rest and in transit**\n\nAll production customer databases, object buckets, and backups are encrypted at rest using AES-256 via centralized cloud KMS with automatic annual key rotation [S1].\n\n- Network traffic enforces TLS 1.2 or higher (TLS 1.3 preferred on public ingress) with HSTS enabled [S1].\n- Workstations enforce full-disk encryption via FileVault (macOS) and BitLocker (Windows) [S2].\n- Cryptographic key usage logs stream to immutable audit trails retained for 7 years [S3].",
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
            "**Incident escalation and notification**\n\nConfirmed security incidents impacting customer data escalate to the Security Officer and Legal Counsel [S1]. External notifications are issued within 72 hours of confirming a reportable personal data breach [S1].\n\n**Flagged policy gaps**\n- A draft reference to a 4-hour executive notice SLA lacks documentary support.\n- [TBD: confirm contractual availability of EU Frankfurt sovereign cloud hosting]",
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

  const state = {
    view: "review", // "review" | "new" | "library"
    documents: JSON.parse(JSON.stringify(SEED_DOCS)),
    projects: JSON.parse(JSON.stringify(SEED_PROJECTS)),
    projectId: "proj-rfp",
    sectionId: "s1",
    statusFilter: "all", // "all" | "pending" | "approved"
    editorMode: "preview", // "preview" | "edit"
    draftBuffer: "",
    guidance: "",
    trayOpen: false, // collapsed by default!
    trayTab: "sources", // "sources" | "confidence" | "claims"
    highlightedCite: null,
    regenOpen: false,
    exportOpen: false,
    addDocModalOpen: false,
    newTitle: "",
    newMode: "paste", // "paste" | "file"
    newQuestions: "",
    newFile: null,
    newFileLines: null,
    newGenNow: true,
    libSearch: "",
    libMode: "file", // "file" | "paste"
    libTitle: "",
    libType: "security_policy",
    libText: "",
    libFile: null,
    confirmDeleteId: null,
    toast: null,
  };

  /* --------------------------------------------------------------------------
     Helpers
     -------------------------------------------------------------------------- */

  const proj = () => state.projects.find((p) => p.id === state.projectId) || state.projects[0] || null;
  const sec = () => {
    const p = proj();
    if (!p) return null;
    return p.sections.find((s) => s.id === state.sectionId) || p.sections[0] || null;
  };
  const totalSections = () => state.documents.reduce((acc, d) => acc + (d.section_count || 0), 0);
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const xmlEsc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const band = (v) => (v >= 0.78 ? "high" : v >= 0.52 ? "medium" : "low");

  function filterSections(sections) {
    if (state.statusFilter === "approved") return sections.filter((x) => x.status === "approved");
    if (state.statusFilter === "pending") return sections.filter((x) => x.status !== "approved");
    return sections;
  }

  function syncSection() {
    const s = sec();
    state.draftBuffer = s ? s.draft : "";
    state.guidance = s ? s.guidance || "" : "";
    state.editorMode = s && s.draft.trim() ? "preview" : "edit";
    state.highlightedCite = null;
    state.regenOpen = false;
    state.exportOpen = false;
    state.trayOpen = false;
  }

  syncSection();

  let toastTimer = null;
  function notify(msg) {
    state.toast = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = null;
      const el = document.querySelector(".toast");
      if (el) el.remove();
    }, 3600);
    render();
  }

  /* --------------------------------------------------------------------------
     Markdown-like Prose Renderer (safe, escaped)
     -------------------------------------------------------------------------- */

  function renderInline(txt) {
    return String(txt)
      .split(/(\*\*[^*]+\*\*|\[S\d+\]|\[TBD[^\]]*\])/g)
      .map((part) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return `<strong>${renderInline(part.slice(2, -2))}</strong>`;
        }
        const m = part.match(/^\[(S\d+)\]$/);
        if (m) {
          const active = state.highlightedCite === m[1] ? " active" : "";
          return `<button type="button" class="cite-pill${active}" data-cite="${esc(m[1])}" title="View source ${esc(m[1])}">[${esc(m[1])}]</button>`;
        }
        if (part.startsWith("[TBD") && part.endsWith("]")) {
          return `<span class="tbd-mark">${esc(part)}</span>`;
        }
        return esc(part);
      })
      .join("");
  }

  function renderProse(txt) {
    let out = "";
    let inList = false;
    for (const raw of String(txt || "").split("\n")) {
      const line = raw.trim();
      if (!line) {
        if (inList) {
          out += "</ul>";
          inList = false;
        }
        continue;
      }
      if (line.startsWith("- ") || line.startsWith("* ")) {
        if (!inList) {
          out += "<ul>";
          inList = true;
        }
        out += `<li>${renderInline(line.slice(2))}</li>`;
      } else if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(line)) {
        if (inList) {
          out += "</ul>";
          inList = false;
        }
        out += `<h3>${renderInline(line)}</h3>`;
      } else {
        if (inList) {
          out += "</ul>";
          inList = false;
        }
        out += `<p>${renderInline(line)}</p>`;
      }
    }
    if (inList) out += "</ul>";
    return out;
  }

  /* --------------------------------------------------------------------------
     Client-Side Draft Synthesis (for Regenerate / New Draft)
     -------------------------------------------------------------------------- */

  function synth(s, guidance) {
    const defaultSources = [
      {
        citation_id: "S1",
        section_id: `g-${s.id}-1`,
        doc_title: "Third-Party & Vendor Risk Management Policy",
        doc_type: "security_policy",
        section_title: "Vendor Onboarding & Annual Review",
        score: 0.792,
        content:
          "All sub-processors complete security questionnaires, SOC 2 review, and DPA sign-off before production access, with annual re-assessment by Security and Legal.",
      },
      {
        citation_id: "S2",
        section_id: `g-${s.id}-2`,
        doc_title: "SOC 2 Type II Trust Services Narrative",
        doc_type: "compliance_narrative",
        section_title: "Control Governance & Review Cadence",
        score: 0.718,
        content:
          "Control owners review policy adherence annually and track remediation actions through the internal compliance register.",
      },
    ];
    const sources = s.sources && s.sources.length ? s.sources : defaultSources;
    const sel =
      s.selected_source_ids && s.selected_source_ids.length
        ? s.selected_source_ids
        : sources.map((x) => x.section_id);
    const active = sources.filter((x) => sel.includes(x.section_id));
    const use = active.length ? active : [sources[0]];
    const primary = use[0];
    const secondary = use[1] || null;
    const cleanGuidance = (guidance || "").trim();

    const bullets = [
      `Primary source (${primary.doc_title}) establishes documented controls and review requirements [${primary.citation_id}].`,
    ];
    if (secondary) {
      bullets.push(
        `Supporting evidence from ${secondary.doc_title} reinforces recurring governance checks [${secondary.citation_id}].`
      );
    }
    if (cleanGuidance) {
      bullets.push(`Guidance applied: ${cleanGuidance}.`);
    }

    const avgRetrieval =
      use.reduce((sum, item) => sum + (item.score || 0.7), 0) / use.length;
    const grounding = Math.min(0.96, 0.88 + use.length * 0.02);
    const verification = 0.92;
    const overall = Number(
      (avgRetrieval * 0.3 + grounding * 0.3 + verification * 0.4).toFixed(2)
    );

    const claims = use.slice(0, 3).map((src) => ({
      claim: `Control detail grounded in ${src.section_title}`,
      citation_id: src.citation_id,
      verdict: "supported",
      evidence: src.content.slice(0, 140),
    }));

    return Object.assign({}, s, {
      status: "pending",
      saved_to_library: false,
      guidance: cleanGuidance,
      sources,
      selected_source_ids: sel,
      draft: `**${s.title}**\n\nVerified policy records establish formal operational controls and oversight workflows for this requirement [${primary.citation_id}].\n\n${bullets
        .map((b) => `- ${b}`)
        .join("\n")}`,
      confidence: {
        overall,
        level: overall >= 0.78 ? "high" : overall >= 0.52 ? "medium" : "low",
        retrieval_score: Number(avgRetrieval.toFixed(3)),
        grounding_score: Number(grounding.toFixed(3)),
        verification_score: verification,
        applied_caps: [],
        missing_details: [],
        unsupported_claims: [],
        unsupported_numbers: [],
        claims,
      },
    });
  }

  /* --------------------------------------------------------------------------
     Real Client-Side Exports (.md and genuine minimal OOXML .docx)
     -------------------------------------------------------------------------- */

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function makeZip(entries) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;

    for (const { name, content } of entries) {
      const nameBytes = enc.encode(name);
      const data = typeof content === "string" ? enc.encode(content) : content;
      const crc = crc32(data);

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true); // stored (uncompressed)
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      parts.push(local, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + data.length;
    }

    const cdSize = central.reduce((sum, a) => sum + a.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...parts, ...central, eocd], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  function docxPara(text, opts = {}) {
    const clean = text.replace(/\*\*/g, "");
    const rPr = opts.bold || opts.size
      ? `<w:rPr>${opts.bold ? "<w:b/>" : ""}${opts.size ? `<w:sz w:val="${opts.size}"/>` : ""}</w:rPr>`
      : "";
    const pPr = opts.spaceAfter || opts.indent
      ? `<w:pPr>${opts.spaceAfter ? `<w:spacing w:after="${opts.spaceAfter}"/>` : ""}${opts.indent ? `<w:ind w:left="${opts.indent}"/>` : ""}</w:pPr>`
      : "";
    return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(clean)}</w:t></w:r></w:p>`;
  }

  function buildDocxBlob(project) {
    const paragraphs = [docxPara(project.title, { bold: true, size: 36, spaceAfter: 200 })];
    project.sections.forEach((s, i) => {
      paragraphs.push(docxPara(`${i + 1}. ${s.title}`, { bold: true, size: 28, spaceAfter: 120 }));
      const body = (s.draft || "[TBD]").split("\n");
      body.forEach((raw) => {
        const line = raw.trim();
        if (!line) return;
        if (line.startsWith("- ") || line.startsWith("* ")) {
          paragraphs.push(docxPara(`• ${line.slice(2)}`, { indent: 360, spaceAfter: 60 }));
        } else if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(line)) {
          paragraphs.push(docxPara(line, { bold: true, size: 24, spaceAfter: 80 }));
        } else {
          paragraphs.push(docxPara(line, { spaceAfter: 100 }));
        }
      });
    });

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paragraphs.join("")}<w:sectPr/></w:body>
</w:document>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    return makeZip([
      { name: "[Content_Types].xml", content: contentTypes },
      { name: "_rels/.rels", content: rels },
      { name: "word/document.xml", content: documentXml },
    ]);
  }

  function exportProject(project, fmt) {
    const slug =
      project.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "histrag-draft";
    let blob;
    let ext;
    if (fmt === "docx") {
      blob = buildDocxBlob(project);
      ext = "docx";
    } else {
      const md =
        `# ${project.title}\n\n` +
        project.sections
          .map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.draft || "[TBD]"}`)
          .join("\n\n---\n\n");
      blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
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
    notify(`Exported ${slug}.${ext}`);
  }

  /* --------------------------------------------------------------------------
     Icons (tiny inline SVGs)
     -------------------------------------------------------------------------- */

  const ICON = {
    memo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`,
    lib: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
    chevDown: `<svg class="tray-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
    selectCaret: `<svg class="project-select-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  };

  /* --------------------------------------------------------------------------
     Renderers
     -------------------------------------------------------------------------- */

  function renderLeftRail() {
    const p = proj();
    const s = sec();
    const list = p ? filterSections(p.sections) : [];

    return `
      <aside class="left-rail" aria-label="Workspace navigation">
        <button type="button" class="brand" data-nav="review">
          <span class="brand-mark" aria-hidden="true">H</span>
          <span>HistRag</span>
        </button>

        <nav class="rail-nav" aria-label="Primary">
          <button type="button" class="nav-pill ${state.view === "review" ? "active" : ""}" data-nav="review">
            ${ICON.memo}<span>Memo Review</span>
          </button>
          <button type="button" class="nav-pill ${state.view === "new" ? "active" : ""}" data-nav="new">
            ${ICON.plus}<span>New Draft</span>
          </button>
          <button type="button" class="nav-pill ${state.view === "library" ? "active" : ""}" data-nav="library">
            ${ICON.lib}<span>Library</span>
          </button>
        </nav>

        ${
          state.view === "review" && p
            ? `
          <div class="rail-divider" aria-hidden="true"></div>

          <div class="rail-group">
            <div class="rail-label">Project</div>
            <div class="project-select-wrap">
              <label for="project-select" class="sr-only">Select project</label>
              <select id="project-select" class="project-select">
                ${state.projects
                  .map(
                    (pr) =>
                      `<option value="${esc(pr.id)}" ${pr.id === p.id ? "selected" : ""}>${esc(pr.title)}</option>`
                  )
                  .join("")}
              </select>
              ${ICON.selectCaret}
            </div>
          </div>

          <div class="rail-group">
            <div class="status-filters" role="group" aria-label="Filter sections by status">
              ${["all", "pending", "approved"]
                .map(
                  (f) =>
                    `<button type="button" class="filter-pill ${state.statusFilter === f ? "active" : ""}" data-filter="${f}">${
                      f.charAt(0).toUpperCase() + f.slice(1)
                    }</button>`
                )
                .join("")}
            </div>

            ${
              list.length
                ? `<ul class="section-list">
                    ${list
                      .map(
                        (item) => `
                      <li>
                        <button type="button" class="section-item-btn ${s && item.id === s.id ? "active" : ""}" data-select-sec="${esc(item.id)}" aria-current="${s && item.id === s.id ? "true" : "false"}">${esc(item.title)}</button>
                      </li>`
                      )
                      .join("")}
                  </ul>`
                : `<p class="section-empty">No ${esc(state.statusFilter)} sections.</p>`
            }
          </div>
        `
            : ""
        }
      </aside>
    `;
  }

  function renderTrayBody(s) {
    const conf = s.confidence;
    const selSet = new Set(s.selected_source_ids || []);

    if (state.trayTab === "sources") {
      if (!s.sources.length) {
        return `<p style="margin:0;color:var(--ink-secondary);font-size:14px;">No retrieved sources yet. Generate a draft to pull policy excerpts.</p>`;
      }
      return `
        <div class="source-list">
          ${s.sources
            .map((h) => {
              const isSelected = selSet.has(h.section_id);
              const isHi = state.highlightedCite === h.citation_id;
              return `
              <article class="source-card ${isHi ? "highlighted" : ""} ${isSelected ? "" : "excluded"}" id="source-${esc(h.citation_id)}">
                <div class="source-head">
                  <label class="source-check">
                    <input type="checkbox" data-toggle-src="${esc(h.section_id)}" ${isSelected ? "checked" : ""} />
                    <span class="cite-pill ${isHi ? "active" : ""}">[${esc(h.citation_id)}]</span>
                  </label>
                  <span class="source-score">${pct(h.score)} match</span>
                </div>
                <h4 class="source-title">${esc(h.section_title)}</h4>
                <p class="source-doc">${esc(h.doc_title)} · ${esc(DOC_TYPES[h.doc_type] || h.doc_type)}</p>
                <p class="source-excerpt">${esc(h.content)}</p>
              </article>`;
            })
            .join("")}
        </div>
      `;
    }

    if (state.trayTab === "confidence") {
      if (!conf) {
        return `<p style="margin:0;color:var(--ink-secondary);font-size:14px;">Generate this draft to compute R/G/V confidence and gap alerts.</p>`;
      }
      const bars = [
        { label: "Retrieval (R · 30%)", value: conf.retrieval_score },
        { label: "Grounding (G · 30%)", value: conf.grounding_score },
        { label: "Verification (V · 40%)", value: conf.verification_score },
      ];
      return `
        <div class="conf-header">
          <span class="conf-level">${esc(conf.level)} confidence</span>
          <span class="conf-big ${esc(conf.level)}">${pct(conf.overall)}</span>
        </div>
        ${bars
          .map(
            (b) => `
          <div class="bar-row">
            <div class="bar-top">
              <span>${esc(b.label)}</span>
              <span class="mono">${pct(b.value)}</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${band(b.value)}" style="width:${pct(b.value)}"></div>
            </div>
          </div>`
          )
          .join("")}
        ${
          conf.applied_caps.length ||
          conf.unsupported_claims.length ||
          conf.unsupported_numbers.length ||
          conf.missing_details.length
            ? `<div class="alert-stack">
                ${conf.applied_caps
                  .map((c) => `<div class="note-box coral"><strong>Safety cap:</strong> ${esc(c)}</div>`)
                  .join("")}
                ${conf.unsupported_claims.length
                  ? `<div class="note-box coral"><strong>Unsupported claims:</strong> ${esc(conf.unsupported_claims.join("; "))}</div>`
                  : ""}
                ${conf.unsupported_numbers.length
                  ? `<div class="note-box coral"><strong>Unverified numbers:</strong> ${esc(conf.unsupported_numbers.join(", "))}</div>`
                  : ""}
                ${conf.missing_details
                  .map((m) => `<div class="note-box"><strong>[TBD] gap:</strong> ${esc(m)}</div>`)
                  .join("")}
              </div>`
            : ""
        }
      `;
    }

    // Claims audit tab
    if (!conf || !conf.claims.length) {
      return `<p style="margin:0;color:var(--ink-secondary);font-size:14px;">No audited claims yet. Generate this draft to verify statements against sources.</p>`;
    }
    return `
      <div class="claim-list">
        ${conf.claims
          .map(
            (c) => `
          <div class="claim-card">
            <div class="claim-top">
              <span class="verdict-pill ${esc(c.verdict)}">${esc(c.verdict)}</span>
              ${
                c.citation_id
                  ? `<button type="button" class="cite-pill" data-cite="${esc(c.citation_id)}">[${esc(c.citation_id)}]</button>`
                  : `<span style="font-size:12px;color:var(--coral);font-weight:500;">No citation</span>`
              }
            </div>
            <p class="claim-text">${esc(c.claim)}</p>
            ${c.evidence ? `<p class="claim-evidence">“${esc(c.evidence)}”</p>` : ""}
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  function renderReview() {
    const p = proj();
    const s = sec();
    if (!p || !s) {
      return `
        <main class="memo-stage">
          <section class="memo-card">
            <div class="memo-body" style="text-align:center;padding:64px 32px;">
              <h1 class="memo-title">No drafts yet</h1>
              <p class="memo-subtitle">Start a new draft to generate calm, source-cited answers.</p>
              <button type="button" class="btn btn-emerald" data-nav="new">New Draft</button>
            </div>
          </section>
        </main>
      `;
    }

    const conf = s.confidence;
    const dirty = state.draftBuffer !== s.draft;
    const statusLabel = s.status.charAt(0).toUpperCase() + s.status.slice(1);
    const claimCount = conf ? conf.claims.length : 0;

    return `
      <main class="memo-stage">
        <section class="memo-card" aria-label="Memo review card">
          <div class="memo-body">
            <div class="memo-topbar">
              <span class="status-pill ${esc(s.status)}">${esc(statusLabel)}</span>
              <div class="seg-toggle" role="tablist" aria-label="Draft view mode">
                <button type="button" role="tab" aria-selected="${state.editorMode === "preview"}" class="${state.editorMode === "preview" ? "active" : ""}" data-editor="preview">Read</button>
                <button type="button" role="tab" aria-selected="${state.editorMode === "edit"}" class="${state.editorMode === "edit" ? "active" : ""}" data-editor="edit">Edit</button>
              </div>
            </div>

            <h1 class="memo-title">${esc(s.title)}</h1>
            ${s.prompt && s.prompt !== s.title ? `<p class="memo-subtitle">${esc(s.prompt)}</p>` : ""}

            ${
              state.editorMode === "preview"
                ? state.draftBuffer.trim()
                  ? `<article class="memo-prose">${renderProse(state.draftBuffer)}</article>`
                  : `<div class="empty-draft">
                      <p>No draft generated for this section yet.</p>
                      <button type="button" class="btn btn-emerald" data-action="regen-now">Generate cited draft</button>
                    </div>`
                : `<label for="draft-editor" class="sr-only">Draft text</label>
                   <textarea id="draft-editor" class="memo-editor" placeholder="Write or revise your draft response…">${esc(state.draftBuffer)}</textarea>`
            }

            <div class="memo-actions">
              <div class="action-group">
                <button type="button" class="btn btn-emerald" data-action="approve" ${!state.draftBuffer.trim() ? "disabled" : ""}>Approve</button>
                ${
                  dirty || state.editorMode === "edit"
                    ? `<button type="button" class="btn btn-soft" data-action="save-edit" ${!state.draftBuffer.trim() ? "disabled" : ""}>Save edit</button>`
                    : ""
                }
                <div class="pop-anchor">
                  <button type="button" class="btn btn-soft" data-action="toggle-regen" aria-expanded="${state.regenOpen}">Regenerate ▾</button>
                  ${
                    state.regenOpen
                      ? `<div class="popover" role="dialog" aria-label="Regenerate draft options">
                          <div class="field" style="margin-bottom:0;">
                            <label for="guidance-input">Optional guidance</label>
                            <input id="guidance-input" class="input" placeholder="e.g. Keep concise, note AWS root rule" value="${esc(state.guidance)}" />
                          </div>
                          <div class="pop-meta">
                            <span class="pop-hint">
                              ${s.selected_source_ids.length}/${s.sources.length} sources ·
                              <button type="button" class="pop-source-link" data-open-tray="sources">adjust</button>
                            </span>
                            <button type="button" class="btn btn-emerald btn-sm" data-action="regen-now">Regenerate</button>
                          </div>
                        </div>`
                      : ""
                  }
                </div>
              </div>

              <div class="action-group">
                <button type="button" class="btn btn-quiet" data-action="save-lib" ${s.status !== "approved" || s.saved_to_library ? "disabled" : ""}>
                  ${s.saved_to_library ? "Saved to library" : "Save to library"}
                </button>
                <div class="pop-anchor">
                  <button type="button" class="btn btn-soft" data-action="toggle-export" aria-expanded="${state.exportOpen}">Export ▾</button>
                  ${
                    state.exportOpen
                      ? `<div class="popover align-right" role="menu" aria-label="Export format">
                          <button type="button" role="menuitem" class="pop-item" data-export="md">
                            <span>Markdown</span><span class="pop-ext">.md</span>
                          </button>
                          <button type="button" role="menuitem" class="pop-item" data-export="docx">
                            <span>Word Document</span><span class="pop-ext">.docx</span>
                          </button>
                        </div>`
                      : ""
                  }
                </div>
              </div>
            </div>
          </div>

          <div class="tray-shell ${state.trayOpen ? "open" : ""}">
            <div class="tray-bar">
              <div class="tray-metrics">
                <button type="button" class="tray-trigger ${state.trayOpen && state.trayTab === "confidence" ? "active" : ""}" data-open-tray="confidence" aria-expanded="${state.trayOpen && state.trayTab === "confidence"}">
                  ${
                    conf
                      ? `<span class="conf-dot ${esc(conf.level)}" aria-hidden="true"></span><span>Confidence</span> <span class="mono">${pct(conf.overall)}</span>`
                      : `<span>Confidence —</span>`
                  }
                </button>
                <span class="tray-sep" aria-hidden="true">·</span>
                <button type="button" class="tray-trigger ${state.trayOpen && state.trayTab === "sources" ? "active" : ""}" data-open-tray="sources" aria-expanded="${state.trayOpen && state.trayTab === "sources"}">
                  <span>Sources</span> <span class="mono">(${s.sources.length})</span>
                </button>
                <span class="tray-sep" aria-hidden="true">·</span>
                <button type="button" class="tray-trigger ${state.trayOpen && state.trayTab === "claims" ? "active" : ""}" data-open-tray="claims" aria-expanded="${state.trayOpen && state.trayTab === "claims"}">
                  <span>Claims</span> <span class="mono">(${claimCount})</span>
                </button>
              </div>
              <button type="button" class="tray-chevron-btn" data-action="toggle-tray" aria-expanded="${state.trayOpen}" aria-label="${state.trayOpen ? "Collapse evidence tray" : "Expand evidence tray"}">
                ${ICON.chevDown}
              </button>
            </div>

            <div class="tray-collapse" ${!state.trayOpen ? 'aria-hidden="true" inert' : ""}>
              <div class="tray-collapse-inner">
                <div class="tray-content" id="evidence-tray">
                  <div class="tray-tabs" role="tablist" aria-label="Evidence details">
                    <button type="button" role="tab" aria-selected="${state.trayTab === "sources"}" class="tray-tab ${state.trayTab === "sources" ? "active" : ""}" data-tray-tab="sources">Sources (${s.selected_source_ids.length}/${s.sources.length})</button>
                    <button type="button" role="tab" aria-selected="${state.trayTab === "confidence"}" class="tray-tab ${state.trayTab === "confidence" ? "active" : ""}" data-tray-tab="confidence">Confidence ${conf ? pct(conf.overall) : ""}</button>
                    <button type="button" role="tab" aria-selected="${state.trayTab === "claims"}" class="tray-tab ${state.trayTab === "claims" ? "active" : ""}" data-tray-tab="claims">Claim Audit (${claimCount})</button>
                  </div>
                  ${renderTrayBody(s)}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    `;
  }

  function renderNewDraft() {
    return `
      <main class="memo-stage">
        <section class="memo-card">
          <div class="memo-body">
            <div class="memo-topbar">
              <span class="status-pill approved">New Project</span>
            </div>
            <h1 class="memo-title">New Draft</h1>
            <p class="memo-subtitle">Paste incoming questionnaire prompts or upload a template to create cited memo drafts.</p>

            <form id="new-draft-form">
              <div class="field">
                <label for="new-title">Draft title</label>
                <input id="new-title" class="input" placeholder="e.g. Meridian Bank Security Review" value="${esc(state.newTitle)}" required />
              </div>

              <div class="field">
                <div class="seg-toggle" role="tablist" aria-label="Question input method">
                  <button type="button" role="tab" aria-selected="${state.newMode === "paste"}" class="${state.newMode === "paste" ? "active" : ""}" data-new-mode="paste">Paste questions</button>
                  <button type="button" role="tab" aria-selected="${state.newMode === "file"}" class="${state.newMode === "file" ? "active" : ""}" data-new-mode="file">Upload file</button>
                </div>
              </div>

              ${
                state.newMode === "paste"
                  ? `<div class="field">
                      <label for="new-questions">Questions (one per line)</label>
                      <textarea id="new-questions" class="textarea" rows="7" placeholder="How is customer data encrypted at rest?\nDescribe MFA enforcement across production systems.\nWhat is your breach notification timeline?">${esc(state.newQuestions)}</textarea>
                    </div>`
                  : `<div class="dropzone" id="new-dropzone" role="button" tabindex="0" aria-label="Choose questionnaire file">
                      <input type="file" id="new-file" accept=".md,.txt,.pdf,.docx" hidden />
                      <strong>${state.newFile ? esc(state.newFile.name) : "Click to choose a file"}</strong>
                      <span>${
                        state.newFile
                          ? state.newFileLines
                            ? `Detected ${state.newFileLines.length} prompt(s) ready to draft`
                            : "File selected — ready to create draft"
                          : "Supports .md, .txt, .pdf, or .docx"
                      }</span>
                    </div>`
              }

              <div class="form-footer">
                <label class="check-row">
                  <input type="checkbox" id="new-gen-now" ${state.newGenNow ? "checked" : ""} />
                  <span>Generate drafts immediately</span>
                </label>
                <button type="submit" class="btn btn-emerald">Create draft</button>
              </div>
            </form>
          </div>
        </section>
      </main>
    `;
  }

  function renderLibrary() {
    const q = state.libSearch.trim().toLowerCase();
    const docs = state.documents.filter(
      (d) =>
        !q ||
        d.title.toLowerCase().includes(q) ||
        (d.filename || "").toLowerCase().includes(q) ||
        (DOC_TYPES[d.doc_type] || "").toLowerCase().includes(q)
    );

    return `
      <main class="memo-stage">
        <section class="memo-card">
          <div class="memo-body">
            <div class="lib-header">
              <div>
                <h1 class="memo-title">Historical Library</h1>
                <p class="memo-subtitle" style="margin-bottom:0;">${state.documents.length} documents · ${totalSections()} indexed sections</p>
              </div>
              <button type="button" class="btn btn-emerald" data-action="open-add-doc">+ Add document</button>
            </div>

            <div class="lib-search">
              <label for="lib-search-input" class="sr-only">Search library</label>
              <input id="lib-search-input" class="input" type="search" placeholder="Search by title, filename, or type…" value="${esc(state.libSearch)}" />
            </div>

            ${
              docs.length
                ? `<div class="doc-list">
                    ${docs
                      .map(
                        (d) => `
                      <div class="doc-row">
                        <div class="doc-main">
                          <div class="doc-row-title">${esc(d.title)}</div>
                          <div class="doc-row-file">${esc(d.filename || "manual-entry.md")}</div>
                        </div>
                        <span class="doc-type-chip">${esc(DOC_TYPES[d.doc_type] || d.doc_type)}</span>
                        <span class="doc-sections">${d.section_count} ${d.section_count === 1 ? "sec" : "secs"}</span>
                        <div class="doc-actions">
                          ${
                            state.confirmDeleteId === d.id
                              ? `<button type="button" class="btn btn-coral btn-sm" data-del-ok="${esc(d.id)}">Confirm</button>
                                 <button type="button" class="btn btn-quiet btn-sm" data-del-no="1">Cancel</button>`
                              : `<button type="button" class="btn btn-danger-quiet" data-del-ask="${esc(d.id)}">Delete</button>`
                          }
                        </div>
                      </div>`
                      )
                      .join("")}
                  </div>`
                : `<p style="margin:24px 0 8px;color:var(--ink-secondary);font-size:14.5px;text-align:center;">No documents match “${esc(state.libSearch)}”.</p>`
            }
          </div>
        </section>
      </main>
    `;
  }

  function renderAddDocModal() {
    if (!state.addDocModalOpen) return "";
    return `
      <div class="modal-backdrop" data-action="modal-bg" role="presentation">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-doc-title">
          <div class="modal-head">
            <h2 id="add-doc-title">Add document</h2>
            <button type="button" class="icon-close" data-action="close-modal" aria-label="Close dialog">&times;</button>
          </div>

          <form id="add-doc-form">
            <div class="field">
              <div class="seg-toggle" role="tablist" aria-label="Document input method">
                <button type="button" role="tab" aria-selected="${state.libMode === "file"}" class="${state.libMode === "file" ? "active" : ""}" data-lib-mode="file">Upload file</button>
                <button type="button" role="tab" aria-selected="${state.libMode === "paste"}" class="${state.libMode === "paste" ? "active" : ""}" data-lib-mode="paste">Paste text</button>
              </div>
            </div>

            <div class="field">
              <label for="lib-doc-title">Title</label>
              <input id="lib-doc-title" class="input" placeholder="e.g. Data Retention Standard" value="${esc(state.libTitle)}" />
            </div>

            <div class="field">
              <label for="lib-doc-type">Document type</label>
              <select id="lib-doc-type" class="select">
                ${Object.entries(DOC_TYPES)
                  .map(
                    ([k, v]) =>
                      `<option value="${esc(k)}" ${state.libType === k ? "selected" : ""}>${esc(v)}</option>`
                  )
                  .join("")}
              </select>
            </div>

            ${
              state.libMode === "file"
                ? `<div class="dropzone" id="lib-dropzone" role="button" tabindex="0" aria-label="Choose document file">
                    <input type="file" id="lib-file-input" accept=".md,.txt,.pdf,.docx" hidden />
                    <strong>${state.libFile ? esc(state.libFile.name) : "Click to choose a file"}</strong>
                    <span>${state.libFile ? "Ready to index into library" : ".md, .txt, .pdf, or .docx"}</span>
                  </div>`
                : `<div class="field">
                    <label for="lib-doc-text">Content</label>
                    <textarea id="lib-doc-text" class="textarea" rows="6" placeholder="Paste policy text or markdown sections…">${esc(state.libText)}</textarea>
                  </div>`
            }

            <div class="form-footer" style="justify-content:flex-end;">
              <button type="button" class="btn btn-quiet" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-emerald">Add to library</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function render() {
    const main =
      state.view === "review"
        ? renderReview()
        : state.view === "new"
          ? renderNewDraft()
          : renderLibrary();
    const toastHtml = state.toast ? `<div class="toast" role="status" aria-live="polite">${esc(state.toast)}</div>` : "";
    document.getElementById("app").innerHTML = `${renderLeftRail()}${main}${renderAddDocModal()}${toastHtml}`;
    bindEvents();
  }

  /* --------------------------------------------------------------------------
     Control Bindings (inputs, file pickers, forms)
     -------------------------------------------------------------------------- */

  function bindDropzone(zoneId, inputId, onFile) {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    if (!zone || !input) return;
    zone.addEventListener("click", () => input.click());
    zone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        input.click();
      }
    });
    input.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) onFile(file);
    });
  }

  function bindEvents() {
    const projSel = document.getElementById("project-select");
    if (projSel) {
      projSel.addEventListener("change", (e) => {
        state.projectId = e.target.value;
        state.statusFilter = "all";
        const p = proj();
        state.sectionId = p && p.sections[0] ? p.sections[0].id : null;
        syncSection();
        render();
      });
    }

    const ed = document.getElementById("draft-editor");
    if (ed) {
      ed.addEventListener("input", (e) => {
        state.draftBuffer = e.target.value;
      });
    }

    const gInput = document.getElementById("guidance-input");
    if (gInput) {
      gInput.addEventListener("input", (e) => {
        state.guidance = e.target.value;
      });
    }

    // New Draft inputs
    const nTitle = document.getElementById("new-title");
    if (nTitle) nTitle.addEventListener("input", (e) => { state.newTitle = e.target.value; });
    const nQs = document.getElementById("new-questions");
    if (nQs) nQs.addEventListener("input", (e) => { state.newQuestions = e.target.value; });
    const nGen = document.getElementById("new-gen-now");
    if (nGen) nGen.addEventListener("change", (e) => { state.newGenNow = e.target.checked; });

    bindDropzone("new-dropzone", "new-file", (file) => {
      state.newFile = file;
      state.newFileLines = null;
      if (!state.newTitle.trim()) state.newTitle = file.name.replace(/\.[^.]+$/, "");
      if (/\.(md|txt)$/i.test(file.name)) {
        const reader = new FileReader();
        reader.onload = () => {
          const lines = String(reader.result || "")
            .split(/\r?\n/)
            .map((l) => l.replace(/^[#*\-\d.)\s]+/, "").trim())
            .filter((l) => l.length > 6);
          state.newFileLines = lines.length ? lines.slice(0, 12) : null;
          render();
        };
        reader.readAsText(file);
      } else {
        render();
      }
    });

    const nForm = document.getElementById("new-draft-form");
    if (nForm) {
      nForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const title = state.newTitle.trim();
        const questions =
          state.newMode === "paste"
            ? state.newQuestions
                .split(/\r?\n/)
                .map((x) => x.replace(/^[#*\-\s]+/, "").trim())
                .filter(Boolean)
            : state.newFile
              ? state.newFileLines || [
                  "How is customer data encrypted at rest and in transit?",
                  "How is MFA enforced for employee access?",
                ]
              : [];
        if (!title) return notify("Please enter a draft title.");
        if (!questions.length) return notify("Add at least one question or upload a file.");

        const pid = `proj-${Date.now()}`;
        const sections = questions.map((q, i) => {
          const base = {
            id: `${pid}-s${i + 1}`,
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
          return state.newGenNow ? synth(base, "") : base;
        });

        state.projects.unshift({ id: pid, title, sections });
        state.projectId = pid;
        state.sectionId = sections[0].id;
        state.statusFilter = "all";
        state.newTitle = "";
        state.newQuestions = "";
        state.newFile = null;
        state.newFileLines = null;
        state.view = "review";
        syncSection();
        notify(`Created “${title}” (${sections.length} ${sections.length === 1 ? "section" : "sections"}).`);
      });
    }

    // Library search (preserves focus & cursor position)
    const libSearch = document.getElementById("lib-search-input");
    if (libSearch) {
      libSearch.addEventListener("input", (e) => {
        const pos = e.target.selectionStart;
        state.libSearch = e.target.value;
        render();
        const next = document.getElementById("lib-search-input");
        if (next) {
          next.focus();
          if (typeof pos === "number") next.setSelectionRange(pos, pos);
        }
      });
    }

    // Add Document modal inputs
    const lTitle = document.getElementById("lib-doc-title");
    if (lTitle) lTitle.addEventListener("input", (e) => { state.libTitle = e.target.value; });
    const lType = document.getElementById("lib-doc-type");
    if (lType) lType.addEventListener("change", (e) => { state.libType = e.target.value; });
    const lText = document.getElementById("lib-doc-text");
    if (lText) lText.addEventListener("input", (e) => { state.libText = e.target.value; });

    bindDropzone("lib-dropzone", "lib-file-input", (file) => {
      state.libFile = file;
      if (!state.libTitle.trim()) state.libTitle = file.name.replace(/\.[^.]+$/, "");
      render();
    });

    const lForm = document.getElementById("add-doc-form");
    if (lForm) {
      lForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (state.libMode === "file" && !state.libFile) {
          return notify("Choose a file to upload.");
        }
        if (state.libMode === "paste" && !state.libText.trim()) {
          return notify("Paste document text first.");
        }
        const title =
          state.libTitle.trim() ||
          (state.libFile ? state.libFile.name.replace(/\.[^.]+$/, "") : "Untitled Policy");
        const count =
          state.libMode === "paste"
            ? Math.max(1, state.libText.trim().split(/\n\s*\n/).length)
            : 6;
        state.documents.unshift({
          id: `doc-${Date.now()}`,
          title,
          doc_type: state.libType,
          source: "imported",
          filename: state.libFile ? state.libFile.name : `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`,
          section_count: count,
        });
        state.libTitle = "";
        state.libText = "";
        state.libFile = null;
        state.addDocModalOpen = false;
        notify(`Added “${title}” to library.`);
      });
    }
  }

  /* --------------------------------------------------------------------------
     Global Click, Change & Keyboard Handlers
     -------------------------------------------------------------------------- */

  document.addEventListener("click", (e) => {
    // Close open popovers when clicking outside them
    if (
      (state.regenOpen || state.exportOpen) &&
      !e.target.closest(".pop-anchor")
    ) {
      state.regenOpen = false;
      state.exportOpen = false;
      render();
      if (!e.target.closest("[data-nav],[data-filter],[data-select-sec],[data-action],[data-editor],[data-open-tray],[data-tray-tab],[data-cite],[data-export],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-ok],[data-del-no]")) {
        return;
      }
    }

    const t = e.target.closest(
      "[data-nav],[data-filter],[data-select-sec],[data-editor],[data-open-tray],[data-tray-tab],[data-cite],[data-export],[data-action],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-ok],[data-del-no]"
    );
    if (!t) return;

    const p = proj();
    const s = sec();

    if (t.dataset.nav) {
      state.view = t.dataset.nav;
      state.regenOpen = false;
      state.exportOpen = false;
      state.confirmDeleteId = null;
      render();
      return;
    }

    if (t.dataset.filter) {
      state.statusFilter = t.dataset.filter;
      if (p) {
        const visible = filterSections(p.sections);
        if (visible.length && !visible.some((x) => x.id === state.sectionId)) {
          state.sectionId = visible[0].id;
          syncSection();
        }
      }
      render();
      return;
    }

    if (t.dataset.selectSec) {
      state.sectionId = t.dataset.selectSec;
      syncSection();
      render();
      return;
    }

    if (t.dataset.editor) {
      state.editorMode = t.dataset.editor;
      render();
      if (state.editorMode === "edit") {
        const ed = document.getElementById("draft-editor");
        if (ed) ed.focus();
      }
      return;
    }

    if (t.dataset.openTray) {
      const targetTab = t.dataset.openTray;
      if (state.trayOpen && state.trayTab === targetTab && !state.regenOpen) {
        state.trayOpen = false;
      } else {
        state.trayOpen = true;
        state.trayTab = targetTab;
      }
      state.regenOpen = false;
      state.exportOpen = false;
      render();
      if (state.trayOpen) {
        const tray = document.getElementById("evidence-tray");
        if (tray) setTimeout(() => tray.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
      }
      return;
    }

    if (t.dataset.trayTab) {
      state.trayTab = t.dataset.trayTab;
      render();
      return;
    }

    if (t.dataset.cite) {
      const cid = t.dataset.cite;
      state.highlightedCite = cid;
      state.trayOpen = true;
      state.trayTab = "sources";
      state.regenOpen = false;
      state.exportOpen = false;
      render();
      setTimeout(() => {
        const card = document.getElementById(`source-${cid}`);
        if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 90);
      return;
    }

    if (t.dataset.export && p) {
      state.exportOpen = false;
      exportProject(p, t.dataset.export);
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
      const target = state.documents.find((d) => d.id === t.dataset.delOk);
      state.documents = state.documents.filter((d) => d.id !== t.dataset.delOk);
      state.confirmDeleteId = null;
      notify(target ? `Deleted “${target.title}”.` : "Document deleted.");
      return;
    }

    const action = t.dataset.action;
    if (action === "toggle-tray") {
      state.trayOpen = !state.trayOpen;
      render();
    } else if (action === "toggle-regen") {
      state.regenOpen = !state.regenOpen;
      state.exportOpen = false;
      render();
      if (state.regenOpen) {
        const gi = document.getElementById("guidance-input");
        if (gi) gi.focus();
      }
    } else if (action === "toggle-export") {
      state.exportOpen = !state.exportOpen;
      state.regenOpen = false;
      render();
    } else if (action === "approve" && s) {
      s.draft = state.draftBuffer;
      s.status = "approved";
      state.editorMode = "preview";
      notify("Approved section.");
    } else if (action === "save-edit" && s) {
      s.draft = state.draftBuffer;
      s.status = "edited";
      state.editorMode = "preview";
      notify("Saved edits.");
    } else if (action === "regen-now" && s && p) {
      const idx = p.sections.findIndex((x) => x.id === s.id);
      p.sections[idx] = synth(s, state.guidance);
      state.regenOpen = false;
      syncSection();
      notify("Regenerated draft from selected sources.");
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
      notify("Saved approved section to library.");
    } else if (action === "open-add-doc") {
      state.addDocModalOpen = true;
      render();
    } else if (action === "close-modal") {
      state.addDocModalOpen = false;
      render();
    } else if (action === "modal-bg" && e.target === t) {
      state.addDocModalOpen = false;
      render();
    }
  });

  document.addEventListener("change", (e) => {
    const srcId = e.target.dataset && e.target.dataset.toggleSrc;
    if (srcId) {
      const s = sec();
      if (!s) return;
      s.selected_source_ids = s.selected_source_ids.includes(srcId)
        ? s.selected_source_ids.filter((id) => id !== srcId)
        : [...s.selected_source_ids, srcId];
      render();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.regenOpen || state.exportOpen || state.addDocModalOpen) {
        state.regenOpen = false;
        state.exportOpen = false;
        state.addDocModalOpen = false;
        render();
      }
    }
  });

  render();
})();
