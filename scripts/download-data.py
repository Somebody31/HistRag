#!/usr/bin/env python3
"""
Download and normalize REAL public security/compliance document datasets
for HistRag ("Generate Documents from Historical Similar Contents").

Sources (pinned to exact commit SHAs for reproducibility):
1. JupiterOne/security-policy-templates (CC-BY-SA-4.0)
   - Policies -> corpus.json (historical library)
   - Customer Security Questionnaire -> held-out source for eval_pairs.json
2. strongdm/comply (Apache-2.0)
   - Policies, Narratives, Procedures -> corpus.json (historical library)
3. HailBytes/security-policy-templates (MPL-2.0)
   - NIST CSF Policies -> held-out source for eval_pairs.json (ZERO leakage)

Pure Python stdlib — runnable with `python3 scripts/download-data.py`
or `uv run scripts/download-data.py`.
"""

from __future__ import annotations

import json
import re
import tarfile
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"

SOURCES = {
    "jupiterone": {
        "repo": "JupiterOne/security-policy-templates",
        "sha": "3b433626dbe1c355777ac9b7ff83805cdfa43dc9",
        "license": "CC-BY-SA-4.0",
    },
    "strongdm": {
        "repo": "strongdm/comply",
        "sha": "aab484948d71417e35a079c0395bcf42e16a8dd9",
        "license": "Apache-2.0",
    },
    "hailbytes": {
        "repo": "HailBytes/security-policy-templates",
        "sha": "c16a680f5cbf0301323532f1c97d2d5662921f2e",
        "license": "MPL-2.0",
    },
}

# Clean, neutral placeholder substitutions for JupiterOne Mustache template tags
# (no fabricated prose — strictly replaces variable tokens with generic terms).
TEMPLATE_REPLACEMENTS = {
    "companyFullName": "the Organization",
    "companyShortName": "the Organization",
    "companyEmailDomain": "organization.example",
    "companyWebsiteURL": "https://organization.example",
    "companyMailingAddress": "[Organization Address]",
    "companyOverview": "[Organization Overview]",
    "contactPhoneNumber": "[Contact Phone]",
    "ceoName": "the CEO",
    "ceoEmail": "ceo@organization.example",
    "cooName": "the COO",
    "cooEmail": "coo@organization.example",
    "ctoName": "the CTO",
    "ctoEmail": "cto@organization.example",
    "securityOfficerName": "the Security Officer",
    "securityOfficerEmail": "security@organization.example",
    "privacyOfficerName": "the Privacy Officer",
    "privacyOfficerEmail": "privacy@organization.example",
    "securityCommitteeMembers": "the Security Committee",
    "securityPolicyURL": "[Security Policy URL]",
    "privacyPolicyURL": "[Privacy Policy URL]",
    "cookiePolicyURL": "[Cookie Policy URL]",
    "sourceControl": "the source control system",
    "ticketingSystem": "the ticketing system",
    "internalHelpdeskURL": "[Internal Helpdesk]",
    "cmPortal": "the change management portal",
    "ciSystem": "the CI/CD system",
    "hrSystem": "the HR system",
    "expenseReporting": "the expense reporting system",
    "devWikiURL": "[Engineering Wiki]",
    "hipaaTrainingURL": "[HIPAA Training Portal]",
    "statusPageURL": "[Status Page]",
    "securityAwarenessTrainingProvider": "the security training platform",
    "IdP": "the identity provider (IdP)",
    "CPA": "the external audit firm",
    "defaultRevision": "Revision 1.0",
    "companyName": "the Organization",
    "companyPhoneNumber": "[Contact Phone]",
    "dataProtectionOfficerName": "the Data Protection Officer",
    "provider": "the managed service provider",
    "securityReportingPeriod": "quarterly",
    "securityScorecardPeriod": "quarterly",
    "securityScorecardURL": "[Security Scorecard]",
}

# Domain prefix -> friendly document title for grouped JupiterOne procedures
J1_PROC_DOMAINS = {
    "access": "Access Control Procedures",
    "asset": "Asset Management Procedures",
    "audit": "Security Auditing Procedures",
    "bcdr": "Business Continuity and Disaster Recovery Procedures",
    "breach": "Data Breach Notification Procedures",
    "ccm": "Change and Configuration Management Procedures",
    "compliance": "Compliance Management Procedures",
    "data": "Data Protection and Lifecycle Procedures",
    "employee": "Employee Security Lifecycle Procedures",
    "events": "Security Event Analysis Procedures",
    "gov": "Security Governance Procedures",
    "hr": "Human Resources Security Procedures",
    "internal": "Internal Communications Procedures",
    "ir": "Incident Response Procedures",
    "ism": "Information Security Management Procedures",
    "mdm": "Mobile Device Management Procedures",
    "physical": "Physical Security Procedures",
    "policy": "Policy Management Procedures",
    "privacy": "Privacy Management Procedures",
    "risk": "Risk Management Procedures",
    "role": "Security Role Assignment Procedures",
    "sanctions": "Security Sanctions Procedures",
    "sdlc": "Secure SDLC Procedures",
    "threat": "Threat Detection and Prevention Procedures",
    "training": "Security Training and Awareness Procedures",
    "vendor": "Vendor Risk Management Procedures",
    "vuln": "Vulnerability Management Procedures",
}

# Sections that are pure boilerplate/stub and add noise for retrieval
SKIP_SECTION_TITLES = {
    "revision history",
    "document control",
    "change history",
    "acknowledgement",
    "acknowledgment",
    "employee acknowledgment",
    "approval",
    "sign-off",
    "version history",
    "table of contents",
}


def download_and_extract(name: str, repo: str, sha: str) -> Path:
    """Download a pinned GitHub tarball and extract it under data/raw/<name>."""
    target = RAW_DIR / name
    marker = target / ".sha"
    if marker.exists() and marker.read_text().strip() == sha:
        print(f"[cache] {name} @ {sha[:8]} already downloaded")
        return target

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    url = f"https://codeload.github.com/{repo}/tar.gz/{sha}"
    tar_path = RAW_DIR / f"{name}.tar.gz"
    print(f"[download] {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "HistRag-dataset-scout"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        tar_path.write_bytes(resp.read())

    # Clear old extraction if any
    if target.exists():
        import shutil
        shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)

    with tarfile.open(tar_path, "r:gz") as tf:
        # Strip the single top-level directory GitHub puts in tarballs
        members = tf.getmembers()
        for m in members:
            parts = m.name.split("/", 1)
            if len(parts) < 2 or not parts[1]:
                continue
            rel = parts[1]
            # Keep only docs/templates we actually need to stay lightweight
            keep = False
            if name == "jupiterone" and rel.startswith(("templates/policies/", "templates/procedures/", "templates/standards/security-questionnaire-example-template.json", "LICENSE")):
                keep = True
            elif name == "strongdm" and rel.startswith(("example/policies/", "example/narratives/", "example/procedures/", "LICENSE.txt")):
                keep = True
            elif name == "hailbytes" and rel.startswith(("policies/", "LICENSE")):
                keep = True
            if keep and m.isfile():
                dest = target / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                extracted = tf.extractfile(m)
                if extracted is not None:
                    dest.write_bytes(extracted.read())

    tar_path.unlink(missing_ok=True)
    marker.write_text(sha + "\n")
    print(f"[ok] extracted {name} -> {target}")
    return target


def parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    """Parse lightweight YAML-like frontmatter (strongDM uses bare frontmatter before `---`)."""
    meta: dict[str, Any] = {}
    body = text

    # Case 1: standard --- ... ---
    if text.startswith("---\n"):
        parts = text.split("\n---\n", 1)
        if len(parts) == 2:
            raw_fm, body = parts[0][4:], parts[1]
            meta = _parse_simple_yaml(raw_fm)
    # Case 2: strongDM style `name: ...\nsatisfies:\n  TSC:\n    - CC6.1\n---\n`
    elif "\n---\n" in text[:1500]:
        head, rest = text.split("\n---\n", 1)
        if re.match(r"^(id|name|acronym|satisfies|title):", head.strip()):
            meta = _parse_simple_yaml(head)
            body = rest

    return meta, body


def _parse_simple_yaml(raw: str) -> dict[str, Any]:
    meta: dict[str, Any] = {}
    controls: list[str] = []
    for line in raw.splitlines():
        m_kv = re.match(r"^(name|acronym|title):\s*(.+)$", line.strip())
        if m_kv:
            meta[m_kv.group(1)] = m_kv.group(2).strip().strip('"\'')
        m_ctrl = re.match(r"^\s*-\s*([A-Z]{1,4}\d+(?:\.\d+)?)\s*$", line)
        if m_ctrl:
            controls.append(m_ctrl.group(1))
    if controls:
        meta["controls"] = controls
    return meta


def clean_jupiterone_template(text: str) -> str:
    """Resolve Mustache conditionals/variables cleanly without altering policy prose."""
    # Remove conditional blocks for optional flags (keep HIPAA=true note? Better remove note blocks cleanly, keep general prose)
    def repl_section(match: re.Match[str]) -> str:
        tag = match.group(1)
        inner = match.group(2)
        if tag in ("needStandardHIPAA", "needStandardGDPR", "needStandardNIST", "needStandardPCI", "needStandardHITRUST", "adoptedHITRUST", "isServiceProvider", "supportBYODandMDM", "haveSecurityScorecard"):
            # Skip optional adapter notes / extra conditional clauses that aren't core universal text
            return ""
        return inner

    # Non-greedy iterative strip for nested Mustache sections {{#tag}}...{{/tag}}
    for _ in range(4):
        new_text = re.sub(r"\{\{#([a-zA-Z0-9_]+)\}\}(.*?)\{\{/\1\}\}", repl_section, text, flags=re.DOTALL)
        new_text = re.sub(r"\{\{\^([a-zA-Z0-9_]+)\}\}(.*?)\{\{/\1\}\}", lambda m: m.group(2), new_text, flags=re.DOTALL)
        if new_text == text:
            break
        text = new_text

    # Replace {{var}} and {{&var}} unescaped Mustache tokens
    def repl_var(match: re.Match[str]) -> str:
        key = match.group(1).strip()
        if key in TEMPLATE_REPLACEMENTS:
            return TEMPLATE_REPLACEMENTS[key]
        return f"[{key}]"

    text = re.sub(r"\{\{&?\s*([a-zA-Z0-9_]+)\s*\}\}", repl_var, text)
    # Collapse duplicated articles like "The the Organization" -> "The Organization"
    text = re.sub(r"\b([Tt]he)\s+the\s+Organization\b", r"\1 Organization", text)
    # Remove MkDocs admonition markers like `!!! Note`
    text = re.sub(r"^!!!\s+\w+.*$", "", text, flags=re.MULTILINE)
    # Collapse excessive blank lines
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def split_markdown_sections(text: str, doc_title_fallback: str) -> tuple[str, list[dict[str, str]]]:
    """Split a Markdown document into structured sections based on H1/H2/H3 headings."""
    lines = text.splitlines()
    doc_title = doc_title_fallback
    sections: list[dict[str, str]] = []

    current_heading = ""
    current_parent = ""
    current_lines: list[str] = []

    def flush() -> None:
        nonlocal current_lines
        body = "\n".join(current_lines).strip()
        # Strip revision badge line like `Revision 1.0`
        body = re.sub(r"^`Revision 1\.0`\s*", "", body).strip()
        body = re.sub(r"\n{3,}", "\n\n", body).strip()
        heading_clean = re.sub(r"\s*\*?\(NIST CSF:[^)]*\)\*?\s*", "", current_heading).strip()
        heading_clean = re.sub(r"^\d+(?:\.\d+)*\.?\s*", "", heading_clean).strip() or current_heading.strip()
        if not heading_clean:
            heading_clean = "Overview"

        # Skip pure boilerplate or very tiny empty sections
        if heading_clean.lower() in SKIP_SECTION_TITLES:
            current_lines = []
            return
        if len(body) < 80:
            current_lines = []
            return

        full_title = (
            f"{current_parent} — {heading_clean}"
            if current_parent and current_parent != heading_clean and current_parent != doc_title
            else heading_clean
        )
        # Extract inline NIST CSF tags if present
        nist_tags = re.findall(r"[A-Z]{2}\.[A-Z]{2}-\d{2}", current_heading)
        sections.append({
            "sectionTitle": full_title,
            "rawHeading": current_heading.strip() or heading_clean,
            "content": body,
            "nistTags": ",".join(nist_tags),
        })
        current_lines = []

    for line in lines:
        m = re.match(r"^(#{1,3})\s+(.+?)\s*$", line)
        if m:
            level = len(m.group(1))
            title = m.group(2).strip()
            if level == 1 and doc_title == doc_title_fallback and not sections and not "".join(current_lines).strip():
                doc_title = title
                current_heading = "Overview"
                current_parent = ""
                continue
            if level == 1:
                flush()
                current_parent = ""
                current_heading = title
            elif level == 2:
                flush()
                current_parent = re.sub(r"\s*\*?\(NIST CSF:[^)]*\)\*?\s*", "", title).strip()
                current_heading = title
            elif level == 3:
                flush()
                current_heading = title
        else:
            current_lines.append(line)

    flush()
    return doc_title, sections


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def build_corpus() -> list[dict[str, Any]]:
    """Build normalized corpus.json from JupiterOne policies + strongDM docs."""
    corpus: list[dict[str, Any]] = []
    j1_dir = RAW_DIR / "jupiterone"
    sdm_dir = RAW_DIR / "strongdm"

    # 1. JupiterOne security policies (skip ref.md.tmpl which is just glossary/index)
    j1_policies = sorted((j1_dir / "templates" / "policies").glob("*.md.tmpl"))
    for path in j1_policies:
        if path.name in ("ref.md.tmpl", "model.md.tmpl"):
            continue
        raw = path.read_text(encoding="utf-8", errors="replace")
        cleaned = clean_jupiterone_template(raw)
        fallback_title = path.name.replace(".md.tmpl", "").replace("-", " ").title() + " Policy"
        doc_title, sections = split_markdown_sections(cleaned, fallback_title)
        doc_id = f"j1-policy-{path.name.replace('.md.tmpl', '')}"
        for idx, sec in enumerate(sections, start=1):
            corpus.append({
                "id": f"{doc_id}::s{idx:02d}",
                "docId": doc_id,
                "docTitle": f"{doc_title} Policy" if "policy" not in doc_title.lower() and "program" not in doc_title.lower() else doc_title,
                "docType": "security_policy",
                "sectionTitle": sec["sectionTitle"],
                "content": sec["content"],
                "metadata": {
                    "source": "JupiterOne/security-policy-templates",
                    "sourcePath": f"templates/policies/{path.name}",
                    "commitSha": SOURCES["jupiterone"]["sha"],
                    "license": SOURCES["jupiterone"]["license"],
                    "organization": "JupiterOne (Template Library)",
                    "charCount": len(sec["content"]),
                    "wordCount": len(sec["content"].split()),
                },
            })

    # 1b. JupiterOne control procedures (grouped by domain prefix into cohesive procedure docs)
    j1_procs_by_domain: dict[str, list[Path]] = {}
    for path in sorted((j1_dir / "templates" / "procedures").glob("cp-*.md.tmpl")):
        parts = path.name.replace(".md.tmpl", "").split("-")
        domain = parts[1] if len(parts) >= 2 else "general"
        if domain not in J1_PROC_DOMAINS:
            continue
        j1_procs_by_domain.setdefault(domain, []).append(path)

    for domain, paths in sorted(j1_procs_by_domain.items()):
        doc_id = f"j1-proc-{domain}"
        doc_title = J1_PROC_DOMAINS[domain]
        sec_idx = 0
        for path in paths:
            raw = path.read_text(encoding="utf-8", errors="replace")
            cleaned = clean_jupiterone_template(raw)
            if not cleaned or len(cleaned) < 80:
                continue
            fallback_heading = path.name.replace(".md.tmpl", "").replace(f"cp-{domain}-", "").replace("-", " ").title()
            _, sections = split_markdown_sections(cleaned, fallback_heading)
            if not sections:
                # Single-block procedure without H1/H2/H3
                heading_m = re.match(r"^###?\s+(.+)$", cleaned.splitlines()[0])
                title = heading_m.group(1).strip() if heading_m else fallback_heading
                body = "\n".join(cleaned.splitlines()[1:]).strip() if heading_m else cleaned
                if len(body) >= 80:
                    sections = [{"sectionTitle": title, "rawHeading": title, "content": body, "nistTags": ""}]
            for sec in sections:
                # Avoid generic "Overview" title for individual procedure files
                sec_title = sec["sectionTitle"]
                if sec_title == "Overview":
                    sec_title = fallback_heading
                sec_idx += 1
                corpus.append({
                    "id": f"{doc_id}::s{sec_idx:02d}",
                    "docId": doc_id,
                    "docTitle": doc_title,
                    "docType": "security_procedure",
                    "sectionTitle": sec_title,
                    "content": sec["content"],
                    "metadata": {
                        "source": "JupiterOne/security-policy-templates",
                        "sourcePath": f"templates/procedures/{path.name}",
                        "commitSha": SOURCES["jupiterone"]["sha"],
                        "license": SOURCES["jupiterone"]["license"],
                        "organization": "JupiterOne (Template Library)",
                        "domain": domain,
                        "charCount": len(sec["content"]),
                        "wordCount": len(sec["content"].split()),
                    },
                })

    # 2. strongDM comply example: policies, narratives, procedures
    sdm_groups = [
        ("policies", "security_policy", "sdm-policy"),
        ("narratives", "compliance_narrative", "sdm-narrative"),
        ("procedures", "security_procedure", "sdm-procedure"),
    ]
    for folder, doc_type, prefix in sdm_groups:
        folder_path = sdm_dir / "example" / folder
        if not folder_path.exists():
            continue
        for path in sorted(folder_path.glob("*.md")):
            if path.name.lower() == "readme.md":
                continue
            raw = path.read_text(encoding="utf-8", errors="replace")
            raw = raw.replace("<insert email address here>", "security@organization.example")
            raw = raw.replace("{{.Name}}", "the Organization")
            raw = re.sub(r"\b([Tt]he)\s+the\s+Organization\b", r"\1 Organization", raw)
            fm, body = parse_frontmatter(raw)
            fallback_title = fm.get("name") or path.stem.replace("-", " ").title()
            doc_title, sections = split_markdown_sections(body, fallback_title)
            if fm.get("name"):
                doc_title = fm["name"]
            doc_id = f"{prefix}-{path.stem}"
            controls = fm.get("controls", [])
            for idx, sec in enumerate(sections, start=1):
                meta: dict[str, Any] = {
                    "source": "strongdm/comply",
                    "sourcePath": f"example/{folder}/{path.name}",
                    "commitSha": SOURCES["strongdm"]["sha"],
                    "license": SOURCES["strongdm"]["license"],
                    "organization": "strongDM (SOC 2 Comply Examples)",
                    "charCount": len(sec["content"]),
                    "wordCount": len(sec["content"].split()),
                }
                if controls:
                    meta["soc2Controls"] = controls
                if fm.get("acronym"):
                    meta["acronym"] = fm["acronym"]
                corpus.append({
                    "id": f"{doc_id}::s{idx:02d}",
                    "docId": doc_id,
                    "docTitle": doc_title,
                    "docType": doc_type,
                    "sectionTitle": sec["sectionTitle"],
                    "content": sec["content"],
                    "metadata": meta,
                })

    return corpus


def build_heldout_candidates() -> dict[str, Any]:
    """Extract held-out documents (HailBytes + JupiterOne Questionnaire) for manual eval curation."""
    hb_dir = RAW_DIR / "hailbytes" / "policies"
    hb_docs: list[dict[str, Any]] = []
    for path in sorted(hb_dir.rglob("*.md")):
        raw = path.read_text(encoding="utf-8", errors="replace")
        # Normalize [Company Name] -> the Organization, etc.
        raw = raw.replace("[Company Name]", "the Organization")
        fallback_title = path.stem.replace("_", " ").title()
        doc_title, sections = split_markdown_sections(raw, fallback_title)
        rel = path.relative_to(RAW_DIR / "hailbytes").as_posix()
        doc_id = f"hb-policy-{slugify(path.stem)}"
        hb_docs.append({
            "docId": doc_id,
            "docTitle": doc_title,
            "sourcePath": rel,
            "domain": path.parent.name,
            "sections": sections,
        })

    q_path = RAW_DIR / "jupiterone" / "templates" / "standards" / "security-questionnaire-example-template.json"
    questionnaire = json.loads(q_path.read_text(encoding="utf-8"))
    return {"hailbytes": hb_docs, "questionnaire": questionnaire}


def main() -> None:
    for name, cfg in SOURCES.items():
        download_and_extract(name, cfg["repo"], cfg["sha"])

    corpus = build_corpus()

    # Sanity check: ensure no leftover raw Mustache template tags exist in corpus
    leftover_tags = [c["id"] for c in corpus if "{{" in c["content"] or "}}" in c["content"]]
    if leftover_tags:
        print(f"[warn] Found leftover Mustache tags in {len(leftover_tags)} sections: {leftover_tags[:10]}")

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    corpus_path = DATA_DIR / "corpus.json"
    corpus_path.write_text(json.dumps(corpus, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Compact index for inspection & manual eval curation
    index_lines = [
        f"{c['id']}\t{c['docType']}\t{c['docTitle']}\t{c['sectionTitle']}\t{c['metadata']['wordCount']}w"
        for c in corpus
    ]
    (RAW_DIR / "corpus_index.txt").write_text("\n".join(index_lines) + "\n", encoding="utf-8")

    # Stats
    doc_ids = sorted({c["docId"] for c in corpus})
    by_source: dict[str, int] = {}
    by_type: dict[str, int] = {}
    for c in corpus:
        src = c["metadata"]["source"]
        by_source[src] = by_source.get(src, 0) + 1
        by_type[c["docType"]] = by_type.get(c["docType"], 0) + 1

    print(f"\n=== CORPUS WRITTEN: {corpus_path} ===")
    print(f"Total sections: {len(corpus)}")
    print(f"Total unique docs: {len(doc_ids)}")
    print(f"By source (sections): {by_source}")
    print(f"By docType (sections): {by_type}")
    avg_words = sum(c["metadata"]["wordCount"] for c in corpus) / max(1, len(corpus))
    print(f"Avg words/section: {avg_words:.1f}")

    # Extract held-out summary for inspection (not written as eval_pairs yet)
    heldout = build_heldout_candidates()
    heldout_path = RAW_DIR / "heldout_candidates.json"
    heldout_path.write_text(json.dumps(heldout, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    hb_sections = sum(len(d["sections"]) for d in heldout["hailbytes"])
    q_items = sum(len(s["requirements"]) for s in heldout["questionnaire"]["sections"])
    print(f"\nHeld-out HailBytes docs: {len(heldout['hailbytes'])} ({hb_sections} sections)")
    print(f"Held-out Security Questionnaire items: {q_items}")


if __name__ == "__main__":
    main()
