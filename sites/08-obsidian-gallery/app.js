/* HistRag 08 — Obsidian Gallery (Standalone Client-Side App) */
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
          draft: "**How MFA is enforced for employee access**\n\nMulti-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible [S1]. The Organization implements a managed service provider to deliver MFA [S1].\n\n**Approved MFA methods** [S1]\n- Push notification via the managed service provider mobile app (default and preferred for end-user access) [S1]\n- Hardware MFA token, required for the root user of AWS accounts [S1]\n- Unique cryptographic certificate tied to a device [S1]\n- Time-based One-Time Password (TOTP) delivered via mobile authenticator app [S1]\n- SMS text message passcode, permitted only if it is the sole supported option [S1]\n\n**Enforcement posture and gaps**\n- Policy states MFA should be enabled \"whenever possible\" rather than a universal mandate [S1]. [TBD: clarify mandatory scope across all employee systems]\n- Access provisioning follows job role and onboarding ticket approval [S3]. [TBD: name the owner verifying MFA enrollment before access activation]",
          sources: [
            { citation_id: "S1", section_id: "a1", doc_title: "Access Control Procedures", doc_type: "security_procedure", section_title: "Multi-factor Authentication", score: 0.583, content: "Multi-factor authentication (MFA) is a standard control used by the Organization to provide strong access control to critical systems and applications, and should be enabled whenever possible. Approved methods include push notification (default), hardware MFA token (required for AWS root), device certificate, TOTP app, SMS (only if sole option), or secure physical facility." },
            { citation_id: "S2", section_id: "a2", doc_title: "Physical Security Procedures", doc_type: "security_procedure", section_title: "Physical Security", score: 0.521, content: "Physical access is restricted using badge readers and smart locks. Access and keys are revoked upon termination; records are audited annually and retained for 7 years." },
            { citation_id: "S3", section_id: "a3", doc_title: "Employee Security Lifecycle Procedures", doc_type: "security_procedure", section_title: "Employee Onboarding Procedures", score: 0.507, content: "Standard access is provisioned according to job role and approval recorded in the HR onboarding ticket. Non-standard access requires additional approval." },
          ],
          selected_source_ids: ["a1", "a2", "a3"],
          confidence: {
            overall: 0.7,
            level: "medium",
            retrieval_score: 0.483,
            grounding_score: 0.908,
            verification_score: 0.958,
            applied_caps: ["Contains [TBD] gaps (capped at 70%)"],
            missing_details: ["Universal vs. risk-scoped MFA mandate", "Owner verifying MFA enrollment during onboarding"],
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
            { citation_id: "S1", section_id: "b1", doc_title: "Cryptography & Data Protection Policy", doc_type: "security_policy", section_title: "Data-at-Rest & Transport", score: 0.864, content: "Production databases, object buckets, and backups use AES-256 via cloud KMS with automatic annual rotation. Traffic enforces TLS 1.2+ with HSTS." },
            { citation_id: "S2", section_id: "b2", doc_title: "Access Control Procedures", doc_type: "security_procedure", section_title: "Workstation / Endpoints", score: 0.791, content: "Workstations enforce FileVault (macOS) or BitLocker (Windows) full-disk encryption." },
            { citation_id: "S3", section_id: "b3", doc_title: "SOC 2 Type II Trust Services Narrative", doc_type: "compliance_narrative", section_title: "Key Management & Logging", score: 0.748, content: "Key usage and rotation events stream to immutable 7-year audit logs." },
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
            { citation_id: "S1", section_id: "c1", doc_title: "Incident Response & Breach Notification Playbook", doc_type: "security_procedure", section_title: "External Breach Notification", score: 0.461, content: "Confirmed breaches escalate to Security Officer and Legal Counsel. External notifications issue within 72 hours of confirming a reportable personal data breach." },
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
    shelfOpen: false,
    shelfTab: "sources", // "sources" | "confidence" | "claims"
    highlightedCite: null,
    exportOpen: false,
    pickerOpen: false,
    regenOpen: false,
    addDocOpen: false,
    newTitle: "",
    newMode: "paste",
    newQuestions: "",
    newFile: null,
    newGenNow: true,
    libSearch: "",
    libMode: "file",
    libTitle: "",
    libType: "security_policy",
    libText: "",
    libFile: null,
    confirmDeleteId: null,
    toast: null,
  };

  const navRoot = document.getElementById("nav-root");
  const stageRoot = document.getElementById("stage-root");
  const shelfBackdrop = document.getElementById("shelf-backdrop");
  const shelfRoot = document.getElementById("shelf-root");
  const modalRoot = document.getElementById("modal-root");
  const toastRoot = document.getElementById("toast-root");

  const proj = () => state.projects.find((p) => p.id === state.projectId) || state.projects[0] || null;
  const sec = () => {
    const p = proj();
    if (!p) return null;
    return p.sections.find((s) => s.id === state.sectionId) || p.sections[0] || null;
  };
  const totalSections = () => state.documents.reduce((acc, d) => acc + d.section_count, 0) + 181;
  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const xmlEsc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const band = (v) => (v >= 0.78 ? "high" : v >= 0.52 ? "medium" : "low");

  function syncSec() {
    const s = sec();
    state.draftBuffer = s ? s.draft : "";
    state.guidance = s ? s.guidance || "" : "";
    state.editorMode = s && s.draft.trim() ? "preview" : "edit";
    state.highlightedCite = null;
    state.regenOpen = false;
    state.pickerOpen = false;
  }
  syncSec();

  let toastTimer = null;
  function notify(msg) {
    state.toast = msg;
    if (toastTimer) clearTimeout(toastTimer);
    renderToast();
    toastTimer = setTimeout(() => {
      state.toast = null;
      renderToast();
    }, 3600);
  }

  function renderToast() {
    toastRoot.innerHTML = state.toast ? `<div class="toast" role="status">${esc(state.toast)}</div>` : "";
  }

  function closePopovers() {
    state.exportOpen = false;
    state.pickerOpen = false;
    state.regenOpen = false;
  }

  function renderInline(txt) {
    return txt
      .split(/(\*\*[^*]+\*\*|\[S\d+\]|\[TBD[^\]]*\])/g)
      .map((part) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return `<strong>${renderInline(part.slice(2, -2))}</strong>`;
        }
        const m = part.match(/^\[(S\d+)\]$/);
        if (m) {
          const cid = m[1];
          const active = state.highlightedCite === cid ? " is-active" : "";
          return `<button type="button" class="cite${active}" data-cite="${esc(cid)}">[${esc(cid)}]</button>`;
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
    let inList = false;
    for (const raw of txt.split("\n")) {
      const line = raw.trim();
      if (!line) {
        if (inList) {
          out += "</ul>";
          inList = false;
        }
        continue;
      }
      if (line.startsWith("- ")) {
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
    const selIds = s.selected_source_ids.length ? s.selected_source_ids : sources.map((x) => x.section_id);
    const active = sources.filter((x) => selIds.includes(x.section_id));
    const use = active.length ? active : [sources[0]];
    const c1 = use[0].citation_id;
    const bullets = use.map((u) => `- ${u.section_title} (${u.doc_title}) documents applicable control obligations [${u.citation_id}].`);
    if (guidance) bullets.push(`- Applied guidance: ${guidance}`);
    return Object.assign({}, s, {
      status: "pending",
      guidance: guidance || "",
      sources,
      selected_source_ids: selIds,
      draft: `**${s.title}**\n\nVerified policy records establish formal review and oversight workflows for this control [${c1}].\n\n${bullets.join("\n")}`,
      confidence: {
        overall: 0.87,
        level: "high",
        retrieval_score: 0.79,
        grounding_score: 0.94,
        verification_score: 0.9,
        applied_caps: [],
        missing_details: [],
        unsupported_claims: [],
        unsupported_numbers: [],
        claims: [
          {
            claim: `Formal review confirmed in ${use[0].doc_title}`,
            citation_id: c1,
            verdict: "supported",
            evidence: use[0].content.slice(0, 140),
          },
        ],
      },
    });
  }

  /* Pure-JS uncompressed ZIP builder for genuine .docx downloads */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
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
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const dataBytes = enc.encode(entry.content);
      const crc = crc32(dataBytes);
      const len = dataBytes.length;

      const lh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5521, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, len, true);
      lv.setUint32(22, len, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      new Uint8Array(lh, 30).set(nameBytes);
      localParts.push(new Uint8Array(lh), dataBytes);

      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5521, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, len, true);
      cv.setUint32(24, len, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      centralParts.push(new Uint8Array(ch));

      offset += 30 + nameBytes.length + len;
    }

    const centralSize = centralParts.reduce((a, b) => a + b.byteLength, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  function docxPara(text, opts) {
    const o = opts || {};
    const pPr = o.bold && o.size
      ? `<w:pPr><w:spacing w:before="${o.before || 160}" w:after="80"/></w:pPr>`
      : `<w:pPr><w:spacing w:after="100"/></w:pPr>`;
    const rPr = `<w:rPr>${o.bold ? "<w:b/>" : ""}${o.size ? `<w:sz w:val="${o.size}"/><w:szCs w:val="${o.size}"/>` : ""}</w:rPr>`;
    const clean = text.replace(/\*\*/g, "");
    return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(clean)}</w:t></w:r></w:p>`;
  }

  function buildDocxBlob(p) {
    const paras = [docxPara(p.title, { bold: true, size: 36, before: 0 })];
    p.sections.forEach((s, i) => {
      paras.push(docxPara(`${i + 1}. ${s.title}`, { bold: true, size: 28, before: 240 }));
      const body = (s.draft || "[TBD]").split("\n");
      for (const raw of body) {
        const line = raw.trim();
        if (!line) continue;
        if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(line)) {
          paras.push(docxPara(line, { bold: true, size: 22, before: 140 }));
        } else if (line.startsWith("- ")) {
          paras.push(docxPara(`• ${line.slice(2)}`));
        } else {
          paras.push(docxPara(line));
        }
      }
    });

    const docXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:body>${paras.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>` +
      `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;

    return makeZip([
      {
        name: "[Content_Types].xml",
        content:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
          `</Types>`,
      },
      {
        name: "_rels/.rels",
        content:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
          `</Relationships>`,
      },
      {
        name: "word/_rels/document.xml.rels",
        content:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
      },
      { name: "word/document.xml", content: docXml },
    ]);
  }

  function exportFile(p, fmt) {
    const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "histrag-draft";
    let blob;
    let ext;
    if (fmt === "docx") {
      blob = buildDocxBlob(p);
      ext = "docx";
    } else {
      const md = `# ${p.title}\n\n` + p.sections.map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.draft || "[TBD]"}`).join("\n\n");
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

  /* Renderers */
  function renderNav() {
    const p = proj();
    navRoot.innerHTML = `
      <div class="nav-row">
        <button type="button" class="brand" data-nav="review">HISTRAG</button>
        <nav class="nav-links" aria-label="Primary">
          <button type="button" class="nav-link ${state.view === "review" ? "is-active" : ""}" data-nav="review">Review</button>
          <span class="nav-sep" aria-hidden="true">·</span>
          <button type="button" class="nav-link ${state.view === "new" ? "is-active" : ""}" data-nav="new">New draft</button>
          <span class="nav-sep" aria-hidden="true">·</span>
          <button type="button" class="nav-link ${state.view === "library" ? "is-active" : ""}" data-nav="library">Library (${totalSections()})</button>
        </nav>
        ${
          state.view === "review" && p
            ? `
              <div class="nav-export-wrap popover-wrap">
                <button type="button" class="nav-link" data-action="toggle-export" aria-expanded="${state.exportOpen}">Export ▾</button>
                ${
                  state.exportOpen
                    ? `<div class="popover" role="menu">
                        <button type="button" class="pop-item" role="menuitem" data-export="md"><span>Markdown</span><span class="pop-item-meta">.md</span></button>
                        <button type="button" class="pop-item" role="menuitem" data-export="docx"><span>Word Document</span><span class="pop-item-meta">.docx</span></button>
                      </div>`
                    : ""
                }
              </div>
            `
            : ""
        }
      </div>
    `;
  }

  function renderPickerPopover(p, s) {
    if (!state.pickerOpen) return "";
    const hasEmpty = p.sections.some((x) => !x.draft.trim());
    return `
      <div class="popover popover--picker" role="menu">
        ${state.projects
          .map(
            (pr) => `
              <div class="pop-group-head">
                <span>${esc(pr.title)}</span>
                <span class="pop-item-meta">${pr.sections.filter((x) => x.status === "approved").length}/${pr.sections.length}</span>
              </div>
              ${pr.sections
                .map((item, i) => {
                  const current = pr.id === p.id && item.id === s.id;
                  return `
                    <button type="button" class="pop-item ${current ? "is-current" : ""}" role="menuitem" data-jump="${esc(pr.id)}::${esc(item.id)}">
                      <span>${i + 1}. ${esc(item.title)}</span>
                      <span class="pop-item-meta">${item.confidence ? pct(item.confidence.overall) : "—"}</span>
                    </button>
                  `;
                })
                .join("")}
            `
          )
          .join("")}
        ${
          hasEmpty
            ? `<div class="pop-divider"></div>
               <button type="button" class="pop-item" role="menuitem" data-action="generate-all">
                 <span>Generate ungenerated sections</span>
                 <span class="pop-item-meta">↗</span>
               </button>`
            : ""
        }
      </div>
    `;
  }

  function renderRegenPopover(s) {
    if (!state.regenOpen) return "";
    const sel = new Set(s.selected_source_ids || []);
    return `
      <div class="popover popover--wide popover--up" role="dialog" aria-label="Regenerate options">
        <div class="field">
          <label for="guidance-input">Custom guidance</label>
          <input id="guidance-input" class="input" type="text" placeholder="e.g. Keep to two concise paragraphs" value="${esc(state.guidance)}" />
        </div>
        ${
          s.sources.length
            ? `<div class="regen-src-list">
                ${s.sources
                  .map(
                    (h) => `
                      <label class="regen-src-row">
                        <input type="checkbox" data-toggle-src="${esc(h.section_id)}" ${sel.has(h.section_id) ? "checked" : ""} />
                        <span>
                          <span class="cite">[${esc(h.citation_id)}]</span> ${esc(h.section_title)}
                          <span class="regen-src-meta">${esc(h.doc_title)} · ${pct(h.score)}</span>
                        </span>
                      </label>
                    `
                  )
                  .join("")}
              </div>`
            : `<p class="shelf-empty" style="margin:12px 0;">Sources will be retrieved automatically on generation.</p>`
        }
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <span class="pop-item-meta">${sel.size}/${s.sources.length} sources selected</span>
          <button type="button" class="btn btn-solid btn-sm" data-action="regen-now">Run</button>
        </div>
      </div>
    `;
  }

  function renderReviewStage() {
    const p = proj();
    const s = sec();
    if (!p || !s) {
      stageRoot.innerHTML = `
        <div class="column">
          <h1 class="doc-title">No drafts yet</h1>
          <p class="doc-prompt">Create a draft project to begin reviewing cited answers.</p>
          <div class="action-row"><button type="button" class="btn btn-solid" data-nav="new">New draft</button></div>
        </div>
      `;
      return;
    }

    const idx = p.sections.findIndex((x) => x.id === s.id);
    const dirty = state.draftBuffer !== s.draft;
    const statusText = s.status.charAt(0).toUpperCase() + s.status.slice(1);

    stageRoot.innerHTML = `
      <div class="column">
        <div class="context-row">
          <div class="picker-wrap">
            <button type="button" class="context-picker" data-action="toggle-picker" aria-expanded="${state.pickerOpen}">
              <span>${esc(p.title)}</span>
              <span class="context-picker-meta">· ${idx + 1} / ${p.sections.length}</span>
              <span aria-hidden="true">▾</span>
            </button>
            ${renderPickerPopover(p, s)}
          </div>
          <span class="status-label is-${esc(s.status)}"><span class="status-dot" aria-hidden="true"></span>${esc(statusText)}</span>
        </div>

        <h1 class="doc-title">${esc(s.title)}</h1>
        ${s.prompt && s.prompt !== s.title ? `<p class="doc-prompt">${esc(s.prompt)}</p>` : ""}

        <div class="mode-bar" role="tablist" aria-label="View mode">
          <button type="button" role="tab" aria-selected="${state.editorMode === "preview"}" class="mode-btn ${state.editorMode === "preview" ? "is-active" : ""}" data-editor="preview">Read</button>
          <button type="button" role="tab" aria-selected="${state.editorMode === "edit"}" class="mode-btn ${state.editorMode === "edit" ? "is-active" : ""}" data-editor="edit">Edit</button>
          ${dirty ? `<span class="dirty-note">Unsaved changes</span>` : ""}
        </div>

        ${
          state.editorMode === "preview"
            ? state.draftBuffer.trim()
              ? `<article class="prose">${renderProse(state.draftBuffer)}</article>`
              : `<div class="empty-draft">
                   <p>No cited draft has been generated for this section yet.</p>
                   <button type="button" class="btn btn-solid" data-action="regen-now">Generate cited draft</button>
                 </div>`
            : `<div class="editor-wrap">
                 <label for="draft-editor" class="sr-only">Edit draft text</label>
                 <textarea id="draft-editor" class="editor" placeholder="Write or revise draft text with [S1] citations...">${esc(state.draftBuffer)}</textarea>
               </div>`
        }

        <div class="action-row">
          <button type="button" class="btn btn-solid" data-action="approve" ${!state.draftBuffer.trim() ? "disabled" : ""}>Approve</button>
          <button type="button" class="btn btn-outline" data-action="save-edit" ${!state.draftBuffer.trim() ? "disabled" : ""}>Save edit</button>
          <div class="popover-wrap">
            <button type="button" class="btn btn-outline" data-action="toggle-regen" aria-expanded="${state.regenOpen}">Regenerate ▾</button>
            ${renderRegenPopover(s)}
          </div>
          <span class="action-spacer"></span>
          <button type="button" class="btn btn-ghost" data-action="save-lib" ${s.status !== "approved" || s.saved_to_library ? "disabled" : ""}>
            ${s.saved_to_library ? "Saved to library" : "Save to library"}
          </button>
        </div>
      </div>
    `;
  }

  function renderNewStage() {
    stageRoot.innerHTML = `
      <div class="column">
        <h1 class="doc-title">New draft</h1>
        <p class="doc-prompt">Paste incoming RFP questions or attach a template to produce cited draft responses.</p>
        <form id="new-form" class="form-stack">
          <div class="field">
            <label for="n-title">Project title</label>
            <input id="n-title" class="input" type="text" placeholder="e.g. Meridian Bank Security Review" value="${esc(state.newTitle)}" required />
          </div>

          <div class="seg-underline" role="tablist" aria-label="Question input method">
            <button type="button" role="tab" aria-selected="${state.newMode === "paste"}" class="${state.newMode === "paste" ? "is-active" : ""}" data-new-mode="paste">Paste questions</button>
            <button type="button" role="tab" aria-selected="${state.newMode === "file"}" class="${state.newMode === "file" ? "is-active" : ""}" data-new-mode="file">Upload file</button>
          </div>

          ${
            state.newMode === "paste"
              ? `<div class="field">
                   <label for="n-qs">Questions (one per line)</label>
                   <textarea id="n-qs" class="textarea" rows="7" placeholder="How is customer data encrypted?\nDescribe MFA enforcement across employee systems.">${esc(state.newQuestions)}</textarea>
                 </div>`
              : `<div class="dropzone" id="n-drop" role="button" tabindex="0">
                   <input type="file" id="n-file" accept=".md,.txt,.pdf,.docx" hidden />
                   <strong class="dropzone-title">${state.newFile ? esc(state.newFile.name) : "Choose a template file"}</strong>
                   <span class="dropzone-sub">Supports .md, .txt, .pdf, or .docx</span>
                 </div>`
          }

          <div class="form-foot">
            <label class="check-row">
              <input type="checkbox" id="n-gen" ${state.newGenNow ? "checked" : ""} />
              <span>Generate drafts immediately</span>
            </label>
            <button type="submit" class="btn btn-solid">Create draft</button>
          </div>
        </form>
      </div>
    `;
  }

  function renderLibRows() {
    const q = state.libSearch.trim().toLowerCase();
    const docs = state.documents.filter(
      (d) =>
        !q ||
        d.title.toLowerCase().includes(q) ||
        (d.filename || "").toLowerCase().includes(q) ||
        (DOC_TYPES[d.doc_type] || d.doc_type).toLowerCase().includes(q)
    );
    if (!docs.length) {
      return `<tr><td colspan="4" class="lib-empty">No documents match “${esc(state.libSearch.trim())}”.</td></tr>`;
    }
    return docs
      .map(
        (d) => `
          <tr>
            <td>
              <span class="lib-doc-title">${esc(d.title)}${d.source === "approved_draft" ? `<span class="lib-doc-tag">Approved draft</span>` : ""}</span>
              <span class="lib-doc-file">${esc(d.filename || "")}</span>
            </td>
            <td>${esc(DOC_TYPES[d.doc_type] || d.doc_type)}</td>
            <td class="num">${d.section_count}</td>
            <td class="act">
              ${
                state.confirmDeleteId === d.id
                  ? `<button type="button" class="btn btn-danger btn-sm" data-del-ok="${esc(d.id)}">Confirm</button> <button type="button" class="btn btn-ghost btn-sm" data-del-no="1">Cancel</button>`
                  : `<button type="button" class="btn btn-ghost btn-sm" data-del-ask="${esc(d.id)}">Delete</button>`
              }
            </td>
          </tr>
        `
      )
      .join("");
  }

  function renderLibraryStage() {
    stageRoot.innerHTML = `
      <div class="column column--wide">
        <div class="lib-header">
          <div>
            <h1 class="doc-title">Historical library</h1>
            <p class="doc-prompt" id="lib-summary">${state.documents.length} documents · ${totalSections()} indexed sections</p>
          </div>
          <button type="button" class="btn btn-solid btn-sm" data-action="open-add-doc">+ Add document</button>
        </div>

        <div class="lib-controls">
          <label for="lib-search" class="sr-only">Search documents</label>
          <input id="lib-search" class="input lib-search" type="search" placeholder="Search title, file, or type…" value="${esc(state.libSearch)}" />
        </div>

        <table class="lib-table">
          <thead>
            <tr>
              <th>Document</th>
              <th>Type</th>
              <th class="num">Sections</th>
              <th class="act"></th>
            </tr>
          </thead>
          <tbody id="lib-tbody">${renderLibRows()}</tbody>
        </table>
      </div>
    `;
  }

  function renderShelf() {
    const s = sec();
    const conf = s ? s.confidence : null;
    const srcCount = s ? s.sources.length : 0;
    const claimCount = conf && conf.claims ? conf.claims.length : 0;
    const selSet = new Set(s ? s.selected_source_ids : []);

    shelfBackdrop.classList.toggle("is-open", state.shelfOpen);
    shelfBackdrop.setAttribute("aria-hidden", String(!state.shelfOpen));
    shelfRoot.classList.toggle("is-open", state.shelfOpen);

    let bodyHtml = "";
    if (!s) {
      bodyHtml = `<p class="shelf-empty">Select a section in Review to inspect sources, confidence, and claim verdicts.</p>`;
    } else if (state.shelfTab === "sources") {
      bodyHtml = srcCount
        ? `<div class="src-list">
            ${s.sources
              .map(
                (h) => `
                  <article class="src-card ${state.highlightedCite === h.citation_id ? "is-hi" : ""} ${selSet.has(h.section_id) ? "" : "is-off"}" id="src-${esc(h.section_id)}">
                    <div class="src-top">
                      <label class="src-check-label">
                        <input type="checkbox" data-toggle-src="${esc(h.section_id)}" ${selSet.has(h.section_id) ? "checked" : ""} />
                        <button type="button" class="cite ${state.highlightedCite === h.citation_id ? "is-active" : ""}" data-cite="${esc(h.citation_id)}">[${esc(h.citation_id)}]</button>
                      </label>
                      <span class="src-score">${pct(h.score)} match</span>
                    </div>
                    <div>
                      <span class="src-heading">${esc(h.section_title)}</span>
                      <span class="src-doc">${esc(h.doc_title)}</span>
                    </div>
                    <p class="src-excerpt">${esc(h.content)}</p>
                  </article>
                `
              )
              .join("")}
          </div>`
        : `<p class="shelf-empty">No sources retrieved for this section yet. Generate a draft to retrieve evidence.</p>`;
    } else if (state.shelfTab === "confidence") {
      if (!conf) {
        bodyHtml = `<p class="shelf-empty">Confidence breakdown appears once a draft has been generated.</p>`;
      } else {
        const bars = [
          { label: "Retrieval (R · 30%)", val: conf.retrieval_score },
          { label: "Grounding (G · 30%)", val: conf.grounding_score },
          { label: "Verification (V · 40%)", val: conf.verification_score },
        ];
        const notes = [
          ...conf.applied_caps.map((c) => `<div class="note-item is-low"><strong>Safety cap:</strong> ${esc(c)}</div>`),
          ...(conf.unsupported_numbers.length
            ? [`<div class="note-item is-low"><strong>Unverified numbers:</strong> ${esc(conf.unsupported_numbers.join(", "))}</div>`]
            : []),
          ...conf.missing_details.map((m) => `<div class="note-item"><strong>[TBD] gap:</strong> ${esc(m)}</div>`),
        ];
        bodyHtml = `
          <div class="conf-grid">
            <div>
              <div class="conf-score-row">
                <span class="conf-level lv-${esc(conf.level)}">${esc(conf.level)} confidence</span>
                <span class="conf-big">${pct(conf.overall)}</span>
              </div>
              ${bars
                .map(
                  (b) => `
                    <div class="bar-row">
                      <div class="bar-head"><span>${esc(b.label)}</span><span class="bar-val">${pct(b.val)}</span></div>
                      <div class="bar-track"><div class="bar-fill fill-${band(b.val)}" style="width:${pct(b.val)}"></div></div>
                    </div>
                  `
                )
                .join("")}
            </div>
            <div class="note-list">
              ${notes.length ? notes.join("") : `<div class="note-item">No safety caps or [TBD] gaps recorded for this section.</div>`}
            </div>
          </div>
        `;
      }
    } else {
      bodyHtml = claimCount
        ? `<div class="claim-list">
            ${conf.claims
              .map(
                (c) => `
                  <div class="claim-card">
                    <div class="claim-top">
                      <span class="verdict v-${esc(c.verdict)}">${esc(c.verdict)}</span>
                      ${c.citation_id ? `<button type="button" class="cite" data-cite="${esc(c.citation_id)}">[${esc(c.citation_id)}]</button>` : `<span class="src-score">No citation</span>`}
                    </div>
                    <div class="claim-text">${esc(c.claim)}</div>
                    ${c.evidence ? `<div class="claim-ev">“${esc(c.evidence)}”</div>` : ""}
                  </div>
                `
              )
              .join("")}
          </div>`
        : `<p class="shelf-empty">No claims audited yet for this section.</p>`;
    }

    shelfRoot.innerHTML = `
      <div class="shelf-bar">
        <div class="shelf-tabs" role="tablist" aria-label="Evidence tabs">
          <button type="button" role="tab" aria-selected="${state.shelfOpen && state.shelfTab === "confidence"}" class="shelf-tab ${state.shelfOpen && state.shelfTab === "confidence" ? "is-active" : ""}" data-shelf-tab="confidence">
            ${conf ? `<span class="shelf-tab-dot dot-${esc(conf.level)}" aria-hidden="true"></span><span>Confidence</span><span class="shelf-tab-num">${pct(conf.overall)}</span>` : `<span>Unscored</span>`}
          </button>
          <span class="shelf-dot-sep" aria-hidden="true">·</span>
          <button type="button" role="tab" aria-selected="${state.shelfOpen && state.shelfTab === "sources"}" class="shelf-tab ${state.shelfOpen && state.shelfTab === "sources" ? "is-active" : ""}" data-shelf-tab="sources">
            <span>Sources</span><span class="shelf-tab-num">(${srcCount})</span>
          </button>
          <span class="shelf-dot-sep" aria-hidden="true">·</span>
          <button type="button" role="tab" aria-selected="${state.shelfOpen && state.shelfTab === "claims"}" class="shelf-tab ${state.shelfOpen && state.shelfTab === "claims" ? "is-active" : ""}" data-shelf-tab="claims">
            <span>Claims</span><span class="shelf-tab-num">(${claimCount})</span>
          </button>
        </div>
        <button type="button" class="shelf-toggle" data-action="toggle-shelf" aria-expanded="${state.shelfOpen}">
          ${state.shelfOpen ? "Close ▾" : "Inspect ▴"}
        </button>
      </div>
      <div class="shelf-body" aria-hidden="${!state.shelfOpen}">
        <div class="shelf-inner">${bodyHtml}</div>
      </div>
    `;
  }

  function renderModal() {
    if (!state.addDocOpen) {
      modalRoot.innerHTML = "";
      return;
    }
    modalRoot.innerHTML = `
      <div class="modal-bg" data-action="close-modal-bg">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="add-doc-title">
          <div class="modal-head">
            <h2 id="add-doc-title">Add document</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal">Close</button>
          </div>
          <form id="lib-form" class="form-stack" style="margin-top:0;">
            <div class="seg-underline" role="tablist" aria-label="Upload mode">
              <button type="button" role="tab" aria-selected="${state.libMode === "file"}" class="${state.libMode === "file" ? "is-active" : ""}" data-lib-mode="file">Upload file</button>
              <button type="button" role="tab" aria-selected="${state.libMode === "paste"}" class="${state.libMode === "paste" ? "is-active" : ""}" data-lib-mode="paste">Paste text</button>
            </div>
            <div class="field">
              <label for="lib-title">Title</label>
              <input id="lib-title" class="input" type="text" placeholder="e.g. Data Retention Standard" value="${esc(state.libTitle)}" />
            </div>
            <div class="field">
              <label for="lib-type">Document type</label>
              <select id="lib-type" class="select">
                ${Object.entries(DOC_TYPES)
                  .map(([k, v]) => `<option value="${esc(k)}" ${state.libType === k ? "selected" : ""}>${esc(v)}</option>`)
                  .join("")}
              </select>
            </div>
            ${
              state.libMode === "file"
                ? `<div class="dropzone" id="lib-drop" role="button" tabindex="0">
                     <input type="file" id="lib-file" accept=".md,.txt,.pdf,.docx" hidden />
                     <strong class="dropzone-title">${state.libFile ? esc(state.libFile.name) : "Click to select a file"}</strong>
                     <span class="dropzone-sub">Supports .md, .txt, .pdf, or .docx</span>
                   </div>`
                : `<div class="field">
                     <label for="lib-text">Document text</label>
                     <textarea id="lib-text" class="textarea" rows="6" placeholder="Paste policy or procedure text...">${esc(state.libText)}</textarea>
                   </div>`
            }
            <div style="display:flex;justify-content:flex-end;gap:10px;padding-top:4px;">
              <button type="button" class="btn btn-outline btn-sm" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-solid btn-sm">Index document</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function render() {
    renderNav();
    if (state.view === "review") renderReviewStage();
    else if (state.view === "new") renderNewStage();
    else renderLibraryStage();
    renderShelf();
    renderModal();
    renderToast();
    bindInputs();
  }

  function bindInputs() {
    const ed = document.getElementById("draft-editor");
    if (ed) {
      ed.oninput = (e) => {
        state.draftBuffer = e.target.value;
        const s = sec();
        const bar = stageRoot.querySelector(".mode-bar");
        if (bar && s) {
          const existing = bar.querySelector(".dirty-note");
          const isDirty = state.draftBuffer !== s.draft;
          if (isDirty && !existing) {
            const span = document.createElement("span");
            span.className = "dirty-note";
            span.textContent = "Unsaved changes";
            bar.appendChild(span);
          } else if (!isDirty && existing) {
            existing.remove();
          }
          const approveBtn = stageRoot.querySelector('[data-action="approve"]');
          const saveBtn = stageRoot.querySelector('[data-action="save-edit"]');
          const empty = !state.draftBuffer.trim();
          if (approveBtn) approveBtn.disabled = empty;
          if (saveBtn) saveBtn.disabled = empty;
        }
      };
    }

    const gInput = document.getElementById("guidance-input");
    if (gInput) gInput.oninput = (e) => { state.guidance = e.target.value; };

    const nt = document.getElementById("n-title");
    if (nt) nt.oninput = (e) => { state.newTitle = e.target.value; };
    const nq = document.getElementById("n-qs");
    if (nq) nq.oninput = (e) => { state.newQuestions = e.target.value; };
    const ng = document.getElementById("n-gen");
    if (ng) ng.onchange = (e) => { state.newGenNow = e.target.checked; };

    const nd = document.getElementById("n-drop");
    const nf = document.getElementById("n-file");
    if (nd && nf) {
      nd.onclick = () => nf.click();
      nd.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          nf.click();
        }
      };
      nf.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        state.newFile = f;
        if (!state.newTitle.trim()) state.newTitle = f.name.replace(/\.[^.]+$/, "");
        render();
      };
    }

    const nform = document.getElementById("new-form");
    if (nform) {
      nform.onsubmit = (e) => {
        e.preventDefault();
        const title = state.newTitle.trim();
        const finishCreate = (qs) => {
          if (!title || !qs.length) {
            notify("Enter a project title and at least one question.");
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
          state.view = "review";
          syncSec();
          render();
          notify(`Created “${title}”.`);
        };

        if (state.newMode === "paste") {
          const qs = state.newQuestions
            .split("\n")
            .map((line) => line.replace(/^#+\s*/, "").replace(/^[-*\d.]+\s*/, "").trim())
            .filter(Boolean);
          finishCreate(qs);
        } else if (state.newFile) {
          const isText = /\.(md|txt)$/i.test(state.newFile.name);
          if (isText) {
            const reader = new FileReader();
            reader.onload = () => {
              const parsed = String(reader.result || "")
                .split("\n")
                .map((line) => line.replace(/^#+\s*/, "").replace(/^[-*\d.]+\s*/, "").trim())
                .filter(Boolean)
                .slice(0, 12);
              finishCreate(parsed.length ? parsed : ["How is customer data encrypted?", "How is MFA enforced?"]);
            };
            reader.onerror = () => finishCreate(["How is customer data encrypted?", "How is MFA enforced?"]);
            reader.readAsText(state.newFile);
          } else {
            finishCreate(["How is customer data encrypted?", "How is MFA enforced for employee access?"]);
          }
        } else {
          notify("Choose a file or switch to Paste questions.");
        }
      };
    }

    const ls = document.getElementById("lib-search");
    if (ls) {
      ls.oninput = (e) => {
        state.libSearch = e.target.value;
        const tbody = document.getElementById("lib-tbody");
        if (tbody) tbody.innerHTML = renderLibRows();
      };
    }

    const lt = document.getElementById("lib-title");
    if (lt) lt.oninput = (e) => { state.libTitle = e.target.value; };
    const lty = document.getElementById("lib-type");
    if (lty) lty.onchange = (e) => { state.libType = e.target.value; };
    const ltx = document.getElementById("lib-text");
    if (ltx) ltx.oninput = (e) => { state.libText = e.target.value; };

    const ld = document.getElementById("lib-drop");
    const lf = document.getElementById("lib-file");
    if (ld && lf) {
      ld.onclick = () => lf.click();
      ld.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          lf.click();
        }
      };
      lf.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        state.libFile = f;
        if (!state.libTitle.trim()) state.libTitle = f.name.replace(/\.[^.]+$/, "");
        renderModal();
        bindInputs();
      };
    }

    const lform = document.getElementById("lib-form");
    if (lform) {
      lform.onsubmit = (e) => {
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
        const secCount =
          state.libMode === "paste"
            ? Math.max(1, state.libText.split(/\n\s*\n/).filter((x) => x.trim()).length)
            : 4;
        state.documents.unshift({
          id: `d-${Date.now()}`,
          title,
          doc_type: state.libType,
          source: "imported",
          filename: state.libFile ? state.libFile.name : "pasted-document.md",
          section_count: secCount,
        });
        state.libTitle = "";
        state.libText = "";
        state.libFile = null;
        state.addDocOpen = false;
        render();
        notify(`Indexed “${title}”.`);
      };
    }
  }

  /* Global event delegation */
  document.addEventListener("click", (e) => {
    if (e.target === shelfBackdrop) {
      state.shelfOpen = false;
      renderShelf();
      return;
    }

    const insidePopover = e.target.closest(".popover-wrap, .picker-wrap");
    if (!insidePopover && (state.exportOpen || state.pickerOpen || state.regenOpen)) {
      closePopovers();
      renderNav();
      if (state.view === "review") {
        renderReviewStage();
        bindInputs();
      }
    }

    const t = e.target.closest(
      "[data-nav],[data-editor],[data-jump],[data-cite],[data-export],[data-action],[data-shelf-tab],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-ok],[data-del-no]"
    );
    if (!t) return;

    const p = proj();
    const s = sec();

    if (t.dataset.nav) {
      state.view = t.dataset.nav;
      closePopovers();
      state.shelfOpen = false;
      state.addDocOpen = false;
      render();
      return;
    }
    if (t.dataset.editor) {
      state.editorMode = t.dataset.editor;
      renderReviewStage();
      bindInputs();
      if (state.editorMode === "edit") {
        const ed = document.getElementById("draft-editor");
        if (ed) ed.focus();
      }
      return;
    }
    if (t.dataset.jump) {
      const [pid, sid] = t.dataset.jump.split("::");
      state.projectId = pid;
      state.sectionId = sid;
      syncSec();
      render();
      return;
    }
    if (t.dataset.cite) {
      const cid = t.dataset.cite;
      state.highlightedCite = cid;
      state.shelfTab = "sources";
      state.shelfOpen = true;
      if (state.view === "review") renderReviewStage();
      renderShelf();
      bindInputs();
      if (s) {
        const target = s.sources.find((x) => x.citation_id === cid);
        if (target) {
          const el = document.getElementById(`src-${target.section_id}`);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
      return;
    }
    if (t.dataset.export && p) {
      state.exportOpen = false;
      renderNav();
      exportFile(p, t.dataset.export);
      return;
    }
    if (t.dataset.shelfTab) {
      const tab = t.dataset.shelfTab;
      if (state.shelfOpen && state.shelfTab === tab) {
        state.shelfOpen = false;
      } else {
        state.shelfTab = tab;
        state.shelfOpen = true;
      }
      renderShelf();
      return;
    }
    if (t.dataset.newMode) {
      state.newMode = t.dataset.newMode;
      renderNewStage();
      bindInputs();
      return;
    }
    if (t.dataset.libMode) {
      state.libMode = t.dataset.libMode;
      renderModal();
      bindInputs();
      return;
    }
    if (t.dataset.delAsk) {
      state.confirmDeleteId = t.dataset.delAsk;
      const tbody = document.getElementById("lib-tbody");
      if (tbody) tbody.innerHTML = renderLibRows();
      return;
    }
    if (t.dataset.delNo) {
      state.confirmDeleteId = null;
      const tbody = document.getElementById("lib-tbody");
      if (tbody) tbody.innerHTML = renderLibRows();
      return;
    }
    if (t.dataset.delOk) {
      const id = t.dataset.delOk;
      state.documents = state.documents.filter((d) => d.id !== id);
      state.confirmDeleteId = null;
      renderNav();
      renderLibraryStage();
      bindInputs();
      notify("Document deleted.");
      return;
    }

    const action = t.dataset.action;
    if (action === "toggle-export") {
      state.exportOpen = !state.exportOpen;
      state.pickerOpen = false;
      state.regenOpen = false;
      renderNav();
      if (state.view === "review") {
        renderReviewStage();
        bindInputs();
      }
    } else if (action === "toggle-picker") {
      state.pickerOpen = !state.pickerOpen;
      state.exportOpen = false;
      state.regenOpen = false;
      renderNav();
      renderReviewStage();
      bindInputs();
    } else if (action === "toggle-regen") {
      state.regenOpen = !state.regenOpen;
      state.exportOpen = false;
      state.pickerOpen = false;
      renderNav();
      renderReviewStage();
      bindInputs();
    } else if (action === "toggle-shelf") {
      state.shelfOpen = !state.shelfOpen;
      renderShelf();
    } else if (action === "open-add-doc") {
      state.addDocOpen = true;
      renderModal();
      bindInputs();
    } else if (action === "close-modal" || (action === "close-modal-bg" && e.target === t)) {
      state.addDocOpen = false;
      renderModal();
    } else if (action === "approve" && s) {
      s.draft = state.draftBuffer;
      s.status = "approved";
      state.editorMode = "preview";
      render();
      notify(`Approved “${s.title}”.`);
    } else if (action === "save-edit" && s) {
      s.draft = state.draftBuffer;
      s.status = "edited";
      state.editorMode = "preview";
      render();
      notify("Saved edit.");
    } else if (action === "regen-now" && s && p) {
      const i = p.sections.findIndex((x) => x.id === s.id);
      if (i !== -1) p.sections[i] = synth(s, state.guidance.trim());
      syncSec();
      render();
      notify("Regenerated section.");
    } else if (action === "generate-all" && p) {
      p.sections = p.sections.map((x) => (x.draft.trim() ? x : synth(x, "")));
      closePopovers();
      syncSec();
      render();
      notify("Generated ungenerated sections.");
    } else if (action === "save-lib" && s && p) {
      s.saved_to_library = true;
      state.documents.unshift({
        id: `app-${s.id}-${Date.now()}`,
        title: `${p.title} — ${s.title}`,
        doc_type: "other",
        source: "approved_draft",
        filename: `approved-${s.id}.md`,
        section_count: 1,
      });
      render();
      notify("Saved approved section to library.");
    }
  });

  document.addEventListener("change", (e) => {
    const srcId = e.target.dataset && e.target.dataset.toggleSrc;
    if (!srcId) return;
    const s = sec();
    if (!s) return;
    s.selected_source_ids = s.selected_source_ids.includes(srcId)
      ? s.selected_source_ids.filter((x) => x !== srcId)
      : [...s.selected_source_ids, srcId];
    renderShelf();
    if (state.regenOpen) {
      renderReviewStage();
      bindInputs();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      let changed = false;
      if (state.addDocOpen) {
        state.addDocOpen = false;
        changed = true;
      }
      if (state.shelfOpen) {
        state.shelfOpen = false;
        changed = true;
      }
      if (state.exportOpen || state.pickerOpen || state.regenOpen) {
        closePopovers();
        changed = true;
      }
      if (changed) render();
    }
  });

  render();
})();
