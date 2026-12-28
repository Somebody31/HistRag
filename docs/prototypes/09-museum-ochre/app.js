/* HistRag 09 — Museum Ochre (Studio Museum inspired standalone client-side workspace) */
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
    editorMode: "preview", // "preview" | "edit"
    draftBuffer: "",
    guidance: "",
    evidenceOpen: false,
    inspectTab: "sources", // "sources" | "confidence" | "claims"
    highlightedCite: null,
    scrollToCite: null,
    switcherOpen: false,
    exportOpen: false,
    regenOpen: false,
    addDocModalOpen: false,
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
    confirmDeleteId: null,
    toast: null,
  };

  const proj = () => state.projects.find((p) => p.id === state.projectId) || state.projects[0];
  const sec = () => {
    const p = proj();
    return p ? p.sections.find((s) => s.id === state.sectionId) || p.sections[0] : null;
  };
  const totalSections = () => state.documents.reduce((acc, d) => acc + d.section_count, 0) + 181;
  const esc = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  const band = (v) => (v >= 0.78 ? "high" : v >= 0.52 ? "medium" : "low");
  const slugify = (s) =>
    String(s || "histrag-export")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "histrag-export";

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
    }, 3800);
    render();
  }

  function closePopovers() {
    state.exportOpen = false;
    state.regenOpen = false;
    state.switcherOpen = false;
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
          const active = state.highlightedCite === m[1] ? " active" : "";
          return `<button type="button" class="cite${active}" data-cite="${m[1]}">[${m[1]}]</button>`;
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
    const sel = s.selected_source_ids.length ? s.selected_source_ids : sources.map((x) => x.section_id);
    const active = sources.filter((x) => sel.includes(x.section_id));
    const use = active.length ? active : [sources[0]];
    const primary = use[0];
    const secondary = use[1];
    const c1 = primary.citation_id;
    const extraLine = secondary
      ? `\n- Corroborating record (${secondary.doc_title} — ${secondary.section_title}) reinforces documented controls [${secondary.citation_id}].`
      : "";
    const guidanceLine = guidance ? `\n- Applied guidance: ${guidance}.` : "";
    const scoreBase = use.reduce((sum, item) => sum + item.score, 0) / use.length;
    const retrieval = Math.max(0.55, Math.min(0.95, scoreBase));
    const grounding = use.length >= 2 ? 0.94 : 0.9;
    const verification = use.length >= 2 ? 0.92 : 0.87;
    const overall = Math.min(0.94, Math.max(0.62, retrieval * 0.3 + grounding * 0.3 + verification * 0.4));
    const level = overall >= 0.78 ? "high" : overall >= 0.52 ? "medium" : "low";
    const claims = use.map((srcItem) => ({
      claim: `Documented control verified in ${srcItem.doc_title} (${srcItem.section_title})`,
      citation_id: srcItem.citation_id,
      verdict: "supported",
      evidence: srcItem.content.slice(0, 140),
    }));

    return Object.assign({}, s, {
      status: "pending",
      guidance: guidance || "",
      sources,
      selected_source_ids: sel,
      draft: `**${s.title}**\n\nVerified policy records establish formal review and oversight workflows for this control [${c1}].\n\n- Primary source (${primary.doc_title}) mandates documented evaluation prior to access and recurring annual review [${c1}].${extraLine}${guidanceLine}`,
      confidence: {
        overall,
        level,
        retrieval_score: retrieval,
        grounding_score: grounding,
        verification_score: verification,
        applied_caps: [],
        missing_details: [],
        unsupported_claims: [],
        unsupported_numbers: [],
        claims,
      },
    });
  }

  /* ── Minimal Zero-Dependency Stored-ZIP OOXML (.docx) Builder ─── */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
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
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const dataBytes = enc.encode(entry.data);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const local = new Uint8Array(30 + nameBytes.length + size);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      local.set(dataBytes, 30 + nameBytes.length);
      locals.push(local);

      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centrals.push(central);

      offset += local.length;
    }

    const centralSize = centrals.reduce((acc, c) => acc + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...locals, ...centrals, eocd], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  function xmlEsc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function buildDocxParagraph(text, opts) {
    const clean = xmlEsc(text);
    const bold = opts && opts.bold ? "<w:b/>" : "";
    const sz = opts && opts.size ? `<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>` : '<w:sz w:val="22"/><w:szCs w:val="22"/>';
    const spaceAfter = opts && opts.after != null ? opts.after : 120;
    const spaceBefore = opts && opts.before != null ? opts.before : 0;
    const indent = opts && opts.bullet ? '<w:ind w:left="360"/>' : "";
    const prefix = opts && opts.bullet ? "• " : "";
    return `<w:p><w:pPr><w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}"/>${indent}</w:pPr><w:r><w:rPr>${bold}${sz}</w:rPr><w:t xml:space="preserve">${prefix}${clean}</w:t></w:r></w:p>`;
  }

  function buildDocxBlob(p) {
    const paras = [buildDocxParagraph(p.title, { bold: true, size: 36, after: 220 })];
    p.sections.forEach((s, i) => {
      paras.push(buildDocxParagraph(`${i + 1}. ${s.title}`, { bold: true, size: 28, before: 200, after: 120 }));
      const body = s.draft && s.draft.trim() ? s.draft : "[TBD: draft not yet generated]";
      for (const raw of body.split("\n")) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith("- ")) {
          paras.push(buildDocxParagraph(line.slice(2).replace(/\*\*/g, ""), { bullet: true, after: 80 }));
        } else if (/^\*\*[^*]+\*\*(\s*\[S\d+\])?$/.test(line)) {
          paras.push(buildDocxParagraph(line.replace(/\*\*/g, ""), { bold: true, size: 23, before: 120, after: 80 }));
        } else {
          paras.push(buildDocxParagraph(line.replace(/\*\*/g, ""), { after: 120 }));
        }
      }
    });

    const docXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paras.join("") +
      "<w:sectPr/></w:body></w:document>";

    return makeZip([
      {
        name: "[Content_Types].xml",
        data:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          "</Types>",
      },
      {
        name: "_rels/.rels",
        data:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          "</Relationships>",
      },
      { name: "word/document.xml", data: docXml },
    ]);
  }

  function exportFile(p, fmt) {
    let blob;
    let ext;
    if (fmt === "docx") {
      blob = buildDocxBlob(p);
      ext = "docx";
    } else {
      const sectionsMd = p.sections
        .map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.draft && s.draft.trim() ? s.draft : "[TBD]"}`)
        .join("\n\n");
      blob = new Blob([`# ${p.title}\n\n${sectionsMd}\n`], { type: "text/markdown;charset=utf-8" });
      ext = "md";
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugify(p.title)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Exported "${p.title}" (.${ext}).`);
  }

  /* ── Render Shell (Persistent Drawer for Smooth Slide) ─────────── */
  const appEl = document.getElementById("app");
  appEl.innerHTML = `
    <div id="top-slot"></div>
    <div id="main-slot"></div>
    <div id="edge-slot"></div>
    <div id="drawer-backdrop" class="drawer-backdrop" data-action="close-evidence" aria-hidden="true"></div>
    <aside id="evidence-drawer" class="evidence-drawer" role="dialog" aria-modal="true" aria-label="Evidence and Verification" aria-hidden="true"></aside>
    <div id="modal-slot"></div>
    <div id="toast-slot"></div>
  `;

  function renderNav() {
    const p = proj();
    return `
      <header class="top-nav">
        <div class="top-nav-inner">
          <button type="button" class="brand" data-nav="review">
            <span class="brand-mark" aria-hidden="true">H</span>
            <span class="brand-name">HistRag</span>
          </button>
          <nav class="nav-links" aria-label="Primary">
            <button type="button" class="nav-btn ${state.view === "review" ? "active" : ""}" data-nav="review">Review</button>
            <button type="button" class="nav-btn ${state.view === "new" ? "active" : ""}" data-nav="new">New draft</button>
            <button type="button" class="nav-btn ${state.view === "library" ? "active" : ""}" data-nav="library">Library<span class="nav-count">${totalSections()}</span></button>
          </nav>
          <div class="top-right pop-anchor">
            ${
              state.view === "review" && p
                ? `
              <button type="button" class="btn btn-outline btn-sm" data-action="toggle-export" aria-expanded="${state.exportOpen}" aria-haspopup="menu">
                Export <span aria-hidden="true">▾</span>
              </button>
              ${
                state.exportOpen
                  ? `
                <div class="popover" role="menu">
                  <button type="button" class="pop-item" role="menuitem" data-export="md">
                    <span>Markdown</span><span class="pop-item-meta">.md</span>
                  </button>
                  <button type="button" class="pop-item" role="menuitem" data-export="docx">
                    <span>Word document</span><span class="pop-item-meta">.docx</span>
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

  function renderSwitcherMenu(p, s) {
    const pendingCount = p.sections.filter((item) => !item.draft.trim()).length;
    return `
      <div class="popover popover-left popover-switcher" role="menu" aria-label="Switch project or section">
        ${state.projects
          .map((pr) => {
            const approvedCount = pr.sections.filter((x) => x.status === "approved").length;
            return `
              <div class="switcher-group">
                <div class="switcher-group-head">
                  <span>${esc(pr.title)}</span>
                  <span class="pop-item-meta">${approvedCount}/${pr.sections.length} approved</span>
                </div>
                ${pr.sections
                  .map((item, i) => {
                    const isCur = item.id === s.id && pr.id === p.id;
                    return `
                      <button type="button" class="pop-item ${isCur ? "active" : ""}" role="menuitem" data-jump="${esc(pr.id)}::${esc(item.id)}">
                        <span>${i + 1}. ${esc(item.title)}</span>
                        <span class="pop-item-meta">${item.confidence ? pct(item.confidence.overall) : "—"}</span>
                      </button>
                    `;
                  })
                  .join("")}
              </div>
            `;
          })
          .join("")}
        <div class="switcher-foot">
          ${
            pendingCount > 0
              ? `<button type="button" class="btn btn-outline btn-sm" data-action="generate-all">Generate all (${pendingCount})</button>`
              : `<span style="font-size:12px;color:var(--muted);">All sections drafted</span>`
          }
          <button type="button" class="btn btn-ghost btn-sm" data-nav="new">+ New draft</button>
        </div>
      </div>
    `;
  }

  function renderReview() {
    const p = proj();
    const s = sec();
    if (!p || !s) {
      return `
        <main class="gallery-stage">
          <section class="plinth">
            <h1 class="plinth-title">No drafts yet</h1>
            <p class="plinth-prompt">Create a draft project to begin reviewing cited responses.</p>
            <button type="button" class="btn btn-primary" data-nav="new">New draft</button>
          </section>
        </main>
      `;
    }

    const idx = p.sections.findIndex((x) => x.id === s.id);
    const conf = s.confidence;
    const dirty = state.draftBuffer !== s.draft;
    const statusLabel = s.status.charAt(0).toUpperCase() + s.status.slice(1);
    const selSet = new Set(s.selected_source_ids || []);

    return `
      <main class="gallery-stage">
        <article class="plinth">
          <div class="plinth-top">
            <div class="switcher-wrap">
              <button
                type="button"
                class="section-switcher"
                data-action="toggle-switcher"
                aria-expanded="${state.switcherOpen}"
                aria-haspopup="menu"
              >
                <span class="switcher-text">
                  <span class="switcher-proj">${esc(p.title)}</span>
                  <span class="switcher-sep" aria-hidden="true">/</span>
                  <span class="switcher-sec">${idx + 1}. ${esc(s.title)}</span>
                </span>
                <span class="switcher-caret" aria-hidden="true">▾</span>
              </button>
              ${state.switcherOpen ? renderSwitcherMenu(p, s) : ""}
            </div>
            <span class="status-badge ${esc(s.status)}">${esc(statusLabel)}</span>
          </div>

          <h1 class="plinth-title">${esc(s.title)}</h1>
          ${s.prompt && s.prompt !== s.title ? `<p class="plinth-prompt">${esc(s.prompt)}</p>` : `<div style="height:12px;"></div>`}

          <div class="control-strip">
            <div class="seg" role="tablist" aria-label="Editor mode">
              <button type="button" role="tab" aria-selected="${state.editorMode === "preview"}" class="seg-btn ${state.editorMode === "preview" ? "active" : ""}" data-editor="preview">Read</button>
              <button type="button" role="tab" aria-selected="${state.editorMode === "edit"}" class="seg-btn ${state.editorMode === "edit" ? "active" : ""}" data-editor="edit">Edit</button>
            </div>
            <button type="button" class="confidence-link" data-open-evidence="confidence">
              ${
                conf
                  ? `<span class="score-dot dot-${esc(conf.level)}" aria-hidden="true"></span><span>Confidence</span><span class="mono-num">${pct(conf.overall)}</span>`
                  : `<span>Unscored</span>`
              }
            </button>
          </div>

          ${
            state.editorMode === "preview"
              ? state.draftBuffer.trim()
                ? `<div class="prose">${renderProse(state.draftBuffer)}</div>`
                : `
                  <div class="empty-draft">
                    <p>No draft has been generated for this section yet.</p>
                    <button type="button" class="btn btn-primary" data-action="regen-now">Generate cited draft</button>
                  </div>
                `
              : `<textarea id="draft-editor" class="editor-area" aria-label="Draft editor">${esc(state.draftBuffer)}</textarea>`
          }

          <div class="action-row">
            <div class="action-group">
              <button type="button" class="btn btn-primary" data-action="approve" ${!state.draftBuffer.trim() ? "disabled" : ""}>Approve</button>
              <button type="button" class="btn btn-outline" data-action="save-edit" ${!state.draftBuffer.trim() || (!dirty && state.editorMode !== "edit") ? "disabled" : ""}>Save edit</button>
              <div class="pop-anchor">
                <button type="button" class="btn btn-outline" data-action="toggle-regen" aria-expanded="${state.regenOpen}" aria-haspopup="dialog">
                  Regenerate <span aria-hidden="true">▾</span>
                </button>
                ${
                  state.regenOpen
                    ? `
                  <div class="popover popover-left popover-up popover-regen" role="dialog" aria-label="Regenerate draft options">
                    <div class="field" style="margin-bottom:12px;">
                      <label for="guidance-input">Custom guidance</label>
                      <input id="guidance-input" class="input" placeholder="e.g. Keep to 2 concise paragraphs" value="${esc(state.guidance)}" />
                    </div>
                    ${
                      s.sources.length
                        ? `
                      <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">Active sources (${selSet.size}/${s.sources.length})</div>
                      <div class="regen-sources">
                        ${s.sources
                          .map(
                            (src) => `
                          <label class="regen-src-row">
                            <input type="checkbox" data-toggle-src="${esc(src.section_id)}" ${selSet.has(src.section_id) ? "checked" : ""} />
                            <span class="mono-num" style="color:var(--ochre);">[${esc(src.citation_id)}]</span>
                            <span class="regen-src-label">${esc(src.section_title)}</span>
                          </label>
                        `
                          )
                          .join("")}
                      </div>
                    `
                        : ""
                    }
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <button type="button" class="btn btn-ghost btn-sm" data-open-evidence="sources">Full excerpts</button>
                      <button type="button" class="btn btn-primary btn-sm" data-action="regen-now">Regenerate</button>
                    </div>
                  </div>
                `
                    : ""
                }
              </div>
            </div>
            <button
              type="button"
              class="btn btn-ghost"
              data-action="save-lib"
              ${s.status !== "approved" || s.saved_to_library ? "disabled" : ""}
            >
              ${s.saved_to_library ? "Saved to library" : "Save to library"}
            </button>
          </div>
        </article>
      </main>
    `;
  }

  function renderEdgeTab() {
    if (state.view !== "review") return "";
    const s = sec();
    if (!s) return "";
    const conf = s.confidence;
    const label = conf ? `Evidence · ${pct(conf.overall)}` : "Evidence";
    const levelClass = conf ? esc(conf.level) : "medium";
    return `
      <button
        type="button"
        class="edge-tab ${state.evidenceOpen ? "is-hidden" : ""}"
        data-open-evidence="sources"
        aria-label="Open evidence drawer"
        aria-expanded="${state.evidenceOpen}"
      >
        <span class="edge-tab-dot ${levelClass}" aria-hidden="true"></span>
        <span>${label}</span>
      </button>
    `;
  }

  function renderEvidenceDrawerContent() {
    const s = sec();
    if (!s) return "";
    const conf = s.confidence;
    const selSet = new Set(s.selected_source_ids || []);

    let body = "";
    if (state.inspectTab === "sources") {
      body = s.sources.length
        ? s.sources
            .map((h) => {
              const isHi = state.highlightedCite === h.citation_id;
              const checked = selSet.has(h.section_id);
              return `
                <article class="src-card ${isHi ? "highlighted" : ""} ${checked ? "" : "unchecked"}" id="src-cite-${esc(h.citation_id)}">
                  <div class="src-card-top">
                    <label class="src-check-label">
                      <input type="checkbox" data-toggle-src="${esc(h.section_id)}" ${checked ? "checked" : ""} />
                      <span class="cite${isHi ? " active" : ""}">[${esc(h.citation_id)}]</span>
                    </label>
                    <span class="src-score">${pct(h.score)} match</span>
                  </div>
                  <div class="src-heading">${esc(h.section_title)}</div>
                  <div class="src-doc">${esc(h.doc_title)} · ${esc(DOC_TYPES[h.doc_type] || h.doc_type)}</div>
                  <p class="src-excerpt">${esc(h.content)}</p>
                </article>
              `;
            })
            .join("")
        : `<div class="drawer-empty">No matched sources yet. Generate a draft to retrieve policy excerpts.</div>`;
    } else if (state.inspectTab === "confidence") {
      body = !conf
        ? `<div class="drawer-empty">Generate this section to compute Retrieval, Grounding, and Verification scores.</div>`
        : `
          <div class="conf-hero">
            <div>
              <div class="conf-level ${esc(conf.level)}">${esc(conf.level)} confidence</div>
              <div class="conf-sub">Weighted R / G / V score</div>
            </div>
            <div class="conf-big">${pct(conf.overall)}</div>
          </div>
          ${[
            { label: "Retrieval (R · 30%)", value: conf.retrieval_score },
            { label: "Grounding (G · 30%)", value: conf.grounding_score },
            { label: "Verification (V · 40%)", value: conf.verification_score },
          ]
            .map(
              (m) => `
            <div class="meter-row">
              <div class="meter-top">
                <span>${m.label}</span>
                <span class="mono-num">${pct(m.value)}</span>
              </div>
              <div class="meter-track">
                <div class="meter-fill ${band(m.value)}" style="width:${pct(m.value)};"></div>
              </div>
            </div>
          `
            )
            .join("")}
          ${conf.applied_caps.map((cap) => `<div class="callout rose"><strong>Safety cap:</strong> ${esc(cap)}</div>`).join("")}
          ${
            conf.unsupported_numbers.length
              ? `<div class="callout rose"><strong>Unverified numbers:</strong> ${esc(conf.unsupported_numbers.join(", "))}</div>`
              : ""
          }
          ${
            conf.unsupported_claims.length
              ? `<div class="callout rose"><strong>Unsupported claims:</strong> ${esc(conf.unsupported_claims.join("; "))}</div>`
              : ""
          }
          ${conf.missing_details.map((gap) => `<div class="callout"><strong>[TBD] gap:</strong> ${esc(gap)}</div>`).join("")}
          ${
            !conf.applied_caps.length && !conf.missing_details.length && !conf.unsupported_claims.length
              ? `<div class="callout" style="border-left-color:var(--sage);background:var(--sage-soft);"><strong>No safety caps triggered.</strong> All cited statements align with retrieved evidence.</div>`
              : ""
          }
        `;
    } else {
      body =
        !conf || !conf.claims.length
          ? `<div class="drawer-empty">No claims verified yet.</div>`
          : conf.claims
              .map(
                (c) => `
              <div class="claim-card">
                <div class="claim-top">
                  <span class="verdict-tag verdict-${esc(c.verdict)}">${esc(c.verdict)}</span>
                  ${c.citation_id ? `<button type="button" class="cite" data-cite="${esc(c.citation_id)}">[${esc(c.citation_id)}]</button>` : `<span style="font-family:var(--font-mono);font-size:11px;color:var(--muted);">No citation</span>`}
                </div>
                <div class="claim-text">${esc(c.claim)}</div>
                ${c.evidence ? `<div class="claim-quote">“${esc(c.evidence)}”</div>` : ""}
              </div>
            `
              )
              .join("");
    }

    return `
      <div class="drawer-head">
        <div>
          <div class="drawer-kicker">Gallery Evidence</div>
          <h2 class="drawer-title">Evidence &amp; Verification</h2>
        </div>
        <button type="button" class="drawer-close" data-action="close-evidence" aria-label="Close evidence drawer">×</button>
      </div>
      <div class="drawer-tabs" role="tablist">
        <button type="button" role="tab" aria-selected="${state.inspectTab === "sources"}" class="drawer-tab ${state.inspectTab === "sources" ? "active" : ""}" data-tab="sources">
          Sources (${selSet.size}/${s.sources.length})
        </button>
        <button type="button" role="tab" aria-selected="${state.inspectTab === "confidence"}" class="drawer-tab ${state.inspectTab === "confidence" ? "active" : ""}" data-tab="confidence">
          Confidence ${conf ? pct(conf.overall) : ""}
        </button>
        <button type="button" role="tab" aria-selected="${state.inspectTab === "claims"}" class="drawer-tab ${state.inspectTab === "claims" ? "active" : ""}" data-tab="claims">
          Claims (${conf ? conf.claims.length : 0})
        </button>
      </div>
      <div class="drawer-body">${body}</div>
    `;
  }

  function renderNewDraft() {
    return `
      <main class="gallery-stage">
        <section class="plinth">
          <div class="plinth-top">
            <span style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:var(--ochre);">New Project</span>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="review">Back to review</button>
          </div>
          <h1 class="plinth-title">New draft</h1>
          <p class="plinth-prompt">Paste incoming RFP questions or upload a questionnaire template to generate cited drafts from your historical library.</p>
          <form id="new-form" novalidate>
            <div class="field">
              <label for="n-title">Draft title</label>
              <input id="n-title" class="input" placeholder="e.g. Meridian Bank Security Review" value="${esc(state.newTitle)}" required />
            </div>
            <div class="seg" style="margin-bottom:20px;" role="tablist" aria-label="Question input mode">
              <button type="button" role="tab" aria-selected="${state.newMode === "paste"}" class="seg-btn ${state.newMode === "paste" ? "active" : ""}" data-new-mode="paste">Paste questions</button>
              <button type="button" role="tab" aria-selected="${state.newMode === "file"}" class="seg-btn ${state.newMode === "file" ? "active" : ""}" data-new-mode="file">Upload file</button>
            </div>
            ${
              state.newMode === "paste"
                ? `
              <div class="field">
                <label for="n-qs">Questions (one per line)</label>
                <textarea id="n-qs" class="textarea" rows="7" placeholder="How is customer data encrypted at rest?\nDescribe MFA enforcement for employees.\nWhat is your breach notification SLA?">${esc(state.newQuestions)}</textarea>
              </div>
            `
                : `
              <div class="dropzone" id="n-drop" role="button" tabindex="0" aria-label="Choose questionnaire file">
                <input type="file" id="n-file" accept=".md,.txt,.pdf,.docx" hidden />
                <span class="dropzone-title">${state.newFile ? esc(state.newFile.name) : "Click to choose a questionnaire template"}</span>
                <span class="dropzone-hint">${state.newFile && state.newFileQuestions.length ? `${state.newFileQuestions.length} question(s) detected` : ".md, .txt, .pdf, or .docx"}</span>
              </div>
            `
            }
            <div class="form-foot">
              <label class="checkbox-line">
                <input type="checkbox" id="n-gen" ${state.newGenNow ? "checked" : ""} />
                <span>Generate drafts immediately</span>
              </label>
              <button type="submit" class="btn btn-primary">Create draft</button>
            </div>
          </form>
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
        (DOC_TYPES[d.doc_type] || d.doc_type).toLowerCase().includes(q)
    );
    return `
      <main class="gallery-stage">
        <section class="plinth plinth-wide">
          <div class="lib-head">
            <div>
              <h1 class="plinth-title" style="margin-bottom:4px;">Historical Library</h1>
              <p class="lib-meta">${state.documents.length} documents · ${totalSections()} indexed sections</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-action="open-add-doc">+ Add document</button>
          </div>
          <div class="lib-toolbar">
            <input id="lib-search" class="input lib-search" type="search" placeholder="Search titles, files, or types…" value="${esc(state.libSearch)}" aria-label="Search library documents" />
          </div>
          ${
            docs.length
              ? `
            <div class="table-wrap">
              <table class="lib-table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Type</th>
                    <th style="text-align:right;">Sections</th>
                    <th style="width:155px;"></th>
                  </tr>
                </thead>
                <tbody>
                  ${docs
                    .map(
                      (d) => `
                    <tr>
                      <td>
                        <div class="doc-name">
                          ${esc(d.title)}${d.source === "approved_draft" ? `<span class="doc-source-tag">Approved</span>` : ""}
                        </div>
                        <div class="doc-file">${esc(d.filename || "")}</div>
                      </td>
                      <td style="color:var(--ink-2);">${esc(DOC_TYPES[d.doc_type] || d.doc_type)}</td>
                      <td class="num-col">${d.section_count}</td>
                      <td class="act-col">
                        ${
                          state.confirmDeleteId === d.id
                            ? `
                          <button type="button" class="btn btn-danger btn-sm" data-del-ok="${esc(d.id)}">Confirm</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-del-no="1">Cancel</button>
                        `
                            : `<button type="button" class="btn btn-ghost btn-sm" data-del-ask="${esc(d.id)}">Delete</button>`
                        }
                      </td>
                    </tr>
                  `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
              : `<div class="lib-empty">No documents match “${esc(state.libSearch)}”.</div>`
          }
        </section>
      </main>
    `;
  }

  function renderAddDocModal() {
    if (!state.addDocModalOpen) return "";
    return `
      <div class="modal-backdrop" data-action="close-modal-bg">
        <div class="modal" role="dialog" aria-modal="true" aria-label="Add document to library">
          <div class="modal-head">
            <div>
              <div class="drawer-kicker">Library Ingestion</div>
              <h2 class="drawer-title">Add document</h2>
            </div>
            <button type="button" class="drawer-close" data-action="close-modal" aria-label="Close modal">×</button>
          </div>
          <form id="lib-form" novalidate>
            <div class="seg" style="margin-bottom:18px;" role="tablist">
              <button type="button" role="tab" aria-selected="${state.libMode === "file"}" class="seg-btn ${state.libMode === "file" ? "active" : ""}" data-lib-mode="file">Upload file</button>
              <button type="button" role="tab" aria-selected="${state.libMode === "paste"}" class="seg-btn ${state.libMode === "paste" ? "active" : ""}" data-lib-mode="paste">Paste text</button>
            </div>
            <div class="field">
              <label for="lib-title">Document title</label>
              <input id="lib-title" class="input" value="${esc(state.libTitle)}" placeholder="e.g. Data Retention Standard" />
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
              <div class="dropzone" id="lib-drop" role="button" tabindex="0" aria-label="Choose document file">
                <input type="file" id="lib-file" accept=".md,.txt,.pdf,.docx" hidden />
                <span class="dropzone-title">${state.libFile ? esc(state.libFile.name) : "Click to choose a file"}</span>
                <span class="dropzone-hint">.md, .txt, .pdf, or .docx</span>
              </div>
            `
                : `
              <div class="field">
                <label for="lib-text">Policy content</label>
                <textarea id="lib-text" class="textarea" rows="6" placeholder="Paste policy or narrative text to index…">${esc(state.libText)}</textarea>
              </div>
            `
            }
            <div class="form-foot" style="margin-top:20px;padding-top:16px;">
              <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-primary">Index document</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function render() {
    document.getElementById("top-slot").innerHTML = renderNav();
    document.getElementById("main-slot").innerHTML =
      state.view === "review" ? renderReview() : state.view === "new" ? renderNewDraft() : renderLibrary();
    document.getElementById("edge-slot").innerHTML = renderEdgeTab();

    const drawer = document.getElementById("evidence-drawer");
    const backdrop = document.getElementById("drawer-backdrop");
    const showDrawer = state.evidenceOpen && state.view === "review" && Boolean(sec());
    if (showDrawer) {
      drawer.innerHTML = renderEvidenceDrawerContent();
    } else if (!drawer.classList.contains("is-open")) {
      drawer.innerHTML = "";
    }
    drawer.classList.toggle("is-open", showDrawer);
    drawer.setAttribute("aria-hidden", String(!showDrawer));
    backdrop.classList.toggle("is-open", showDrawer);
    backdrop.setAttribute("aria-hidden", String(!showDrawer));

    document.getElementById("modal-slot").innerHTML = renderAddDocModal();
    document.getElementById("toast-slot").innerHTML = state.toast
      ? `<div class="toast" role="status" aria-live="polite">${esc(state.toast)}</div>`
      : "";

    bindInputs();

    if (showDrawer && state.scrollToCite && state.inspectTab === "sources") {
      const target = document.getElementById(`src-cite-${state.scrollToCite}`);
      state.scrollToCite = null;
      if (target) {
        requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }
    }
  }

  function handleDropzoneKey(el, input) {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        input.click();
      }
    });
  }

  function bindInputs() {
    const ed = document.getElementById("draft-editor");
    if (ed) {
      ed.addEventListener("input", (e) => {
        state.draftBuffer = e.target.value;
        const saveBtn = document.querySelector('[data-action="save-edit"]');
        const approveBtn = document.querySelector('[data-action="approve"]');
        const hasText = Boolean(state.draftBuffer.trim());
        if (saveBtn) saveBtn.disabled = !hasText;
        if (approveBtn) approveBtn.disabled = !hasText;
      });
    }

    const g = document.getElementById("guidance-input");
    if (g) g.addEventListener("input", (e) => { state.guidance = e.target.value; });

    const nt = document.getElementById("n-title");
    if (nt) nt.addEventListener("input", (e) => { state.newTitle = e.target.value; });
    const nq = document.getElementById("n-qs");
    if (nq) nq.addEventListener("input", (e) => { state.newQuestions = e.target.value; });
    const ng = document.getElementById("n-gen");
    if (ng) ng.addEventListener("change", (e) => { state.newGenNow = e.target.checked; });

    const nd = document.getElementById("n-drop");
    const nf = document.getElementById("n-file");
    if (nd && nf) {
      nd.onclick = () => nf.click();
      handleDropzoneKey(nd, nf);
      nf.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        state.newFile = f;
        state.newFileQuestions = [];
        if (!state.newTitle.trim()) state.newTitle = f.name.replace(/\.[^.]+$/, "");
        if (/\.(md|txt)$/i.test(f.name) && typeof f.text === "function") {
          f.text()
            .then((txt) => {
              state.newFileQuestions = txt
                .split("\n")
                .map((x) => x.replace(/^#+\s*|^\d+[.)]\s*|^[-*]\s*/, "").trim())
                .filter((x) => x.length > 4);
              render();
            })
            .catch(() => render());
        } else {
          render();
        }
      };
    }

    const nform = document.getElementById("new-form");
    if (nform) {
      nform.onsubmit = (e) => {
        e.preventDefault();
        const qs =
          state.newMode === "paste"
            ? state.newQuestions
                .split("\n")
                .map((x) => x.replace(/^#+\s*|^\d+[.)]\s*|^[-*]\s*/, "").trim())
                .filter(Boolean)
            : state.newFile
              ? state.newFileQuestions.length
                ? state.newFileQuestions
                : ["How is customer data encrypted at rest and in transit?", "How is MFA enforced for employee access?"]
              : [];
        if (!state.newTitle.trim() || !qs.length) {
          notify("Enter a draft title and at least one question.");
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
        state.projects.unshift({ id: pid, title: state.newTitle.trim(), sections });
        state.projectId = pid;
        state.sectionId = sections[0].id;
        state.newTitle = "";
        state.newQuestions = "";
        state.newFile = null;
        state.newFileQuestions = [];
        state.view = "review";
        state.evidenceOpen = false;
        syncSec();
        notify(`Created "${state.projects[0].title}".`);
      };
    }

    const ls = document.getElementById("lib-search");
    if (ls) {
      ls.oninput = (e) => {
        const pos = e.target.selectionStart;
        state.libSearch = e.target.value;
        render();
        const next = document.getElementById("lib-search");
        if (next) {
          next.focus();
          if (typeof pos === "number") next.setSelectionRange(pos, pos);
        }
      };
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
      ld.onclick = () => lf.click();
      handleDropzoneKey(ld, lf);
      lf.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        state.libFile = f;
        if (!state.libTitle.trim()) state.libTitle = f.name.replace(/\.[^.]+$/, "");
        render();
      };
    }

    const lform = document.getElementById("lib-form");
    if (lform) {
      lform.onsubmit = (e) => {
        e.preventDefault();
        if (state.libMode === "file" && !state.libFile) {
          notify("Select a file to index.");
          return;
        }
        if (state.libMode === "paste" && !state.libText.trim()) {
          notify("Paste document text to index.");
          return;
        }
        const title = state.libTitle.trim() || (state.libFile ? state.libFile.name.replace(/\.[^.]+$/, "") : "Untitled Document");
        const count =
          state.libMode === "paste"
            ? Math.max(1, state.libText.split(/\n\s*\n/).filter((x) => x.trim()).length)
            : 6;
        state.documents.unshift({
          id: `d-${Date.now()}`,
          title,
          doc_type: state.libType,
          source: "imported",
          filename: state.libFile ? state.libFile.name : `${slugify(title)}.md`,
          section_count: count,
        });
        state.libTitle = "";
        state.libText = "";
        state.libFile = null;
        state.addDocModalOpen = false;
        notify(`Indexed "${title}".`);
      };
    }
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest(
      "[data-nav],[data-editor],[data-open-evidence],[data-tab],[data-jump],[data-cite],[data-export],[data-action],[data-new-mode],[data-lib-mode],[data-del-ask],[data-del-ok],[data-del-no]"
    );

    if (!t) {
      if ((state.exportOpen || state.regenOpen || state.switcherOpen) && !e.target.closest(".popover")) {
        closePopovers();
        render();
      }
      return;
    }

    const p = proj();
    const s = sec();

    if (t.dataset.nav) {
      state.view = t.dataset.nav;
      state.evidenceOpen = false;
      state.addDocModalOpen = false;
      state.confirmDeleteId = null;
      closePopovers();
      render();
      return;
    }

    if (t.dataset.editor) {
      state.editorMode = t.dataset.editor;
      closePopovers();
      render();
      return;
    }

    if (t.dataset.openEvidence) {
      state.inspectTab = t.dataset.openEvidence;
      state.evidenceOpen = true;
      closePopovers();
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
      syncSec();
      render();
      return;
    }

    if (t.dataset.cite) {
      state.highlightedCite = t.dataset.cite;
      state.scrollToCite = t.dataset.cite;
      state.inspectTab = "sources";
      state.evidenceOpen = true;
      closePopovers();
      render();
      return;
    }

    if (t.dataset.export && p) {
      closePopovers();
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
      const victim = state.documents.find((d) => d.id === t.dataset.delOk);
      state.documents = state.documents.filter((d) => d.id !== t.dataset.delOk);
      state.confirmDeleteId = null;
      notify(victim ? `Deleted "${victim.title}".` : "Document deleted.");
      return;
    }

    const action = t.dataset.action;
    if (action === "toggle-export") {
      const next = !state.exportOpen;
      closePopovers();
      state.exportOpen = next;
      render();
    } else if (action === "toggle-switcher") {
      const next = !state.switcherOpen;
      closePopovers();
      state.switcherOpen = next;
      render();
    } else if (action === "toggle-regen") {
      const next = !state.regenOpen;
      closePopovers();
      state.regenOpen = next;
      render();
    } else if (action === "close-evidence") {
      state.evidenceOpen = false;
      render();
    } else if (action === "open-add-doc") {
      state.addDocModalOpen = true;
      render();
    } else if (action === "close-modal") {
      state.addDocModalOpen = false;
      render();
    } else if (action === "close-modal-bg" && e.target === t) {
      state.addDocModalOpen = false;
      render();
    } else if (action === "approve" && s) {
      s.draft = state.draftBuffer;
      s.status = "approved";
      state.editorMode = "preview";
      closePopovers();
      notify(`Approved "${s.title}".`);
    } else if (action === "save-edit" && s) {
      s.draft = state.draftBuffer;
      s.status = "edited";
      state.editorMode = "preview";
      closePopovers();
      notify("Saved edit.");
    } else if (action === "regen-now" && s && p) {
      const i = p.sections.findIndex((x) => x.id === s.id);
      p.sections[i] = synth(s, state.guidance.trim());
      syncSec();
      notify("Regenerated cited draft.");
    } else if (action === "generate-all" && p) {
      p.sections = p.sections.map((x) => (x.draft.trim() ? x : synth(x, "")));
      syncSec();
      notify("Generated all pending sections.");
    } else if (action === "save-lib" && s && p) {
      s.saved_to_library = true;
      state.documents.unshift({
        id: `app-${s.id}-${Date.now()}`,
        title: `${p.title} — ${s.title}`,
        doc_type: "other",
        source: "approved_draft",
        filename: `approved-${slugify(s.id)}.md`,
        section_count: 1,
      });
      notify("Saved approved section to library.");
    }
  });

  document.addEventListener("change", (e) => {
    const srcId = e.target.dataset && e.target.dataset.toggleSrc;
    const s = sec();
    if (!srcId || !s) return;
    s.selected_source_ids = s.selected_source_ids.includes(srcId)
      ? s.selected_source_ids.filter((x) => x !== srcId)
      : [...s.selected_source_ids, srcId];
    render();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const changed =
        state.evidenceOpen ||
        state.addDocModalOpen ||
        state.exportOpen ||
        state.regenOpen ||
        state.switcherOpen ||
        state.confirmDeleteId !== null;
      if (!changed) return;
      state.evidenceOpen = false;
      state.addDocModalOpen = false;
      state.confirmDeleteId = null;
      closePopovers();
      render();
    }
  });

  render();
})();
