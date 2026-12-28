#!/usr/bin/env python3
"""
Build data/eval_pairs.json from HELD-OUT real documents ONLY:
- 25 held-out HailBytes NIST CSF policy sections (completely separate repo!)
- 25 held-out Customer Security Questionnaire RFP items

All expectedSectionIds are manually curated by topic/semantic relevance
against real sections in data/corpus.json (never randomly picked or
auto-generated via BM25, to avoid biasing retrieval benchmarks).

Runnable with `python3 scripts/build-eval-pairs.py`.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
HELDOUT_PATH = DATA_DIR / "raw" / "heldout_candidates.json"
CORPUS_PATH = DATA_DIR / "corpus.json"
EVAL_PATH = DATA_DIR / "eval_pairs.json"

# 25 manually curated HailBytes held-out policy sections
# Format: (eval_id, hb_docId, section_index, expected_section_ids, note)
HAILBYTES_CURATION: list[tuple[str, str, int, list[str]]] = [
    ("eval-hb-01", "hb-policy-multi-factor-authentication-policy", 2, [
        "j1-proc-access::s05", "j1-policy-access::s02", "j1-proc-access::s15"
    ]),
    ("eval-hb-02", "hb-policy-multi-factor-authentication-policy", 3, [
        "j1-proc-access::s05", "j1-proc-access::s15"
    ]),
    ("eval-hb-03", "hb-policy-multi-factor-authentication-policy", 7, [
        "j1-proc-access::s14", "j1-policy-access::s04", "j1-proc-access::s05"
    ]),
    ("eval-hb-04", "hb-policy-password-protection-policy", 2, [
        "j1-proc-access::s06", "sdm-policy-password::s02"
    ]),
    ("eval-hb-05", "hb-policy-password-protection-policy", 6, [
        "j1-proc-access::s06", "sdm-policy-password::s02", "j1-proc-access::s12"
    ]),
    ("eval-hb-06", "hb-policy-remote-work-byod-policy", 4, [
        "j1-proc-access::s17", "sdm-policy-remote::s03", "sdm-narrative-security::s04"
    ]),
    ("eval-hb-07", "hb-policy-remote-work-byod-policy", 6, [
        "j1-proc-mdm::s01", "j1-policy-mdm::s02", "sdm-policy-workstation::s02"
    ]),
    ("eval-hb-08", "hb-policy-change-management-policy", 2, [
        "j1-policy-ccm::s02", "j1-proc-ccm::s03", "j1-proc-ccm::s04", "sdm-policy-change::s03"
    ]),
    ("eval-hb-09", "hb-policy-change-management-policy", 5, [
        "j1-proc-ccm::s08", "j1-policy-ccm::s02", "sdm-policy-change::s03"
    ]),
    ("eval-hb-10", "hb-policy-data-classification-policy", 2, [
        "j1-proc-data::s02", "j1-proc-data::s04", "sdm-policy-classification::s04"
    ]),
    ("eval-hb-11", "hb-policy-vendor-third-party-risk-policy", 3, [
        "j1-proc-vendor::s04", "j1-policy-vendor::s02", "sdm-policy-vendor::s03"
    ]),
    ("eval-hb-12", "hb-policy-vendor-third-party-risk-policy", 4, [
        "j1-proc-vendor::s01", "sdm-policy-vendor::s03", "j1-policy-vendor::s02"
    ]),
    ("eval-hb-13", "hb-policy-vendor-third-party-risk-policy", 6, [
        "j1-proc-vendor::s02", "j1-proc-vendor::s04", "sdm-policy-vendor::s03"
    ]),
    ("eval-hb-14", "hb-policy-data-breach-response-policy", 5, [
        "j1-proc-breach::s03", "j1-proc-breach::s04", "j1-policy-breach::s02"
    ]),
    ("eval-hb-15", "hb-policy-ransomware-response-policy", 2, [
        "j1-proc-data::s01", "j1-proc-bcdr::s02", "sdm-policy-disaster::s03"
    ]),
    ("eval-hb-16", "hb-policy-ransomware-response-policy", 6, [
        "j1-proc-ir::s03", "j1-proc-ir::s02", "sdm-policy-incident::s05"
    ]),
    ("eval-hb-17", "hb-policy-security-response-plan-policy", 2, [
        "j1-proc-ir::s02", "j1-proc-ir::s03", "sdm-policy-incident::s05"
    ]),
    ("eval-hb-18", "hb-policy-cloud-security-policy", 4, [
        "j1-proc-access::s01", "j1-policy-access::s02", "j1-proc-access::s11"
    ]),
    ("eval-hb-19", "hb-policy-cloud-security-policy", 5, [
        "j1-policy-access::s05", "j1-proc-access::s08", "j1-proc-access::s01"
    ]),
    ("eval-hb-20", "hb-policy-cloud-security-policy", 6, [
        "j1-proc-data::s06", "j1-proc-data::s08", "j1-proc-data::s11", "sdm-policy-encryption::s03"
    ]),
    ("eval-hb-21", "hb-policy-server-security-policy", 2, [
        "j1-policy-access::s05", "j1-proc-access::s08", "j1-proc-ccm::s12"
    ]),
    ("eval-hb-22", "hb-policy-server-security-policy", 6, [
        "j1-proc-data::s06", "j1-proc-data::s11", "sdm-policy-encryption::s03"
    ]),
    ("eval-hb-23", "hb-policy-vulnerability-patch-management-policy", 3, [
        "j1-proc-vuln::s02", "j1-policy-vuln-mgmt::s01"
    ]),
    ("eval-hb-24", "hb-policy-vulnerability-patch-management-policy", 4, [
        "j1-proc-sdlc::s11", "sdm-narrative-security::s06", "j1-proc-vuln::s02"
    ]),
    ("eval-hb-25", "hb-policy-vulnerability-patch-management-policy", 6, [
        "j1-proc-vuln::s01", "j1-proc-ccm::s07", "sdm-procedure-patch::s01"
    ]),
]

# 25 manually curated Customer Security Questionnaire RFP items
# Format: (eval_id, req_ref, topic_title, expected_section_ids)
RFP_CURATION: list[tuple[str, str, str, list[str]]] = [
    ("eval-rfp-01", "0.0", "Data Privacy — Privacy Policy Availability", [
        "j1-policy-privacy::s01", "j1-proc-privacy::s01"
    ]),
    ("eval-rfp-02", "0.3", "Data Privacy — Data Subject Access and Deletion Requests", [
        "j1-proc-data::s03", "j1-policy-privacy::s01", "j1-proc-data::s05"
    ]),
    ("eval-rfp-03", "1.0", "Security Governance — Documented Security Program", [
        "j1-policy-program::s01", "j1-proc-ism::s03", "sdm-policy-information::s04"
    ]),
    ("eval-rfp-04", "1.7", "Access Control — Periodic Account Access Reviews", [
        "j1-proc-access::s13", "sdm-narrative-security::s05", "j1-policy-access::s03"
    ]),
    ("eval-rfp-05", "1.8", "Access Control — Shared Accounts and Individual Auditability", [
        "j1-policy-access::s04", "j1-proc-access::s14", "j1-proc-audit::s08"
    ]),
    ("eval-rfp-06", "1.10", "Access Control — Least Privilege and Separation of Duties", [
        "j1-policy-access::s02", "j1-policy-access::s03", "j1-proc-access::s11"
    ]),
    ("eval-rfp-07", "1.11", "Network Security — Remote Access Restrictions", [
        "j1-proc-access::s17", "j1-proc-threat::s01", "sdm-policy-remote::s03"
    ]),
    ("eval-rfp-08", "1.12", "Vendor Security — External System Agreements", [
        "j1-proc-vendor::s01", "j1-policy-vendor::s02", "sdm-policy-vendor::s03"
    ]),
    ("eval-rfp-09", "1.13", "Security Awareness — Basic User Training Program", [
        "j1-proc-training::s01", "j1-proc-training::s03", "j1-policy-rar::s02"
    ]),
    ("eval-rfp-10", "1.15", "Logging & Monitoring — Security Event Logging", [
        "j1-proc-audit::s08", "sdm-policy-log::s03", "j1-policy-system-audit::s01"
    ]),
    ("eval-rfp-11", "1.18", "Logging & Monitoring — Audit Log Integrity and Protection", [
        "j1-proc-audit::s07", "sdm-policy-log::s03"
    ]),
    ("eval-rfp-12", "1.22", "Vulnerability Management — Penetration Testing", [
        "j1-proc-sdlc::s11", "sdm-narrative-security::s06", "j1-proc-vuln::s02"
    ]),
    ("eval-rfp-13", "1.43", "Physical Security — Facility Access Controls", [
        "j1-proc-physical::s03", "j1-policy-facility::s02", "sdm-policy-office::s02", "sdm-policy-datacenter::s03"
    ]),
    ("eval-rfp-14", "1.44", "Asset Management — Physical Asset Tracking", [
        "j1-proc-asset::s03", "j1-policy-asset-mgmt::s02"
    ]),
    ("eval-rfp-15", "1.45", "Personnel Security — Pre-Employment Screening", [
        "j1-proc-employee::s08", "j1-policy-hr::s02"
    ]),
    ("eval-rfp-16", "1.46", "Access Control — Termination and Offboarding Revocation", [
        "j1-proc-employee::s04", "sdm-procedure-offboarding::s01", "sdm-policy-access::s03", "j1-policy-access::s03"
    ]),
    ("eval-rfp-17", "1.50", "Risk Management — Formal Risk Assessment Process", [
        "j1-proc-risk::s01", "j1-proc-risk::s05", "sdm-policy-risk::s03", "sdm-policy-cyber::s03"
    ]),
    ("eval-rfp-18", "1.51", "Vulnerability Management — Vulnerability Scanning", [
        "j1-proc-vuln::s02", "j1-policy-vuln-mgmt::s01"
    ]),
    ("eval-rfp-19", "1.52", "Application Security — Secure Software Development Life Cycle", [
        "j1-proc-sdlc::s05", "j1-policy-sdlc::s02", "sdm-policy-development::s03"
    ]),
    ("eval-rfp-20", "1.59", "Cryptography — Encryption of Data in Transit", [
        "j1-proc-data::s08", "sdm-policy-encryption::s03"
    ]),
    ("eval-rfp-21", "1.60", "Cryptography — Key Management Procedures", [
        "j1-proc-data::s11", "sdm-policy-encryption::s03"
    ]),
    ("eval-rfp-22", "1.61", "Cryptography — Encryption of Data at Rest", [
        "j1-proc-data::s06", "sdm-policy-encryption::s03"
    ]),
    ("eval-rfp-23", "1.63", "Endpoint & Threat Protection — Malware Protection", [
        "j1-proc-threat::s04", "sdm-policy-workstation::s02"
    ]),
    ("eval-rfp-24", "1.64", "Threat Detection — Intrusion Detection and Attack Monitoring", [
        "j1-proc-threat::s02", "j1-proc-threat::s05", "j1-proc-threat::s06", "j1-policy-threat::s01"
    ]),
    ("eval-rfp-25", "1.70", "Data Lifecycle — Client Data Deletion and Return", [
        "j1-proc-data::s03", "sdm-policy-retention::s03", "j1-proc-mdm::s02"
    ]),
]


def main() -> None:
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    corpus_by_id = {c["id"]: c for c in corpus}
    corpus_doc_ids = {c["docId"] for c in corpus}

    heldout = json.loads(HELDOUT_PATH.read_text(encoding="utf-8"))
    hb_by_id = {d["docId"]: d for d in heldout["hailbytes"]}

    # Index questionnaire items by ref
    q_by_ref: dict[str, dict[str, Any]] = {}
    for sec in heldout["questionnaire"]["sections"]:
        for req in sec["requirements"]:
            q_by_ref[req["ref"]] = {**req, "section": sec["title"]}

    eval_pairs: list[dict[str, Any]] = []

    # Build Mode A: Held-out HailBytes policy section drafting queries
    for eval_id, doc_id, sec_idx, expected_ids in HAILBYTES_CURATION:
        doc = hb_by_id[doc_id]
        sec = doc["sections"][sec_idx]
        # Verify zero leakage
        assert doc_id not in corpus_doc_ids, f"LEAKAGE: {doc_id} is in corpus.json!"
        # Verify all expected IDs exist
        for eid in expected_ids:
            assert eid in corpus_by_id, f"Missing expectedSectionId {eid} for {eval_id}"
        expected_doc_ids = sorted({corpus_by_id[eid]["docId"] for eid in expected_ids})

        # Create realistic drafting query from document + section title + brief opening intent
        first_sentence = sec["content"].replace("\n", " ").strip()
        # Use concise section requirement prompt (first ~240 chars) as queryText,
        # full held-out section prose as referenceAnswer.
        query_text = (
            f"Draft the \"{sec['sectionTitle']}\" section for a {doc['docTitle']}. "
            f"Requirements context: {first_sentence[:220].rstrip()}..."
        )
        eval_pairs.append({
            "id": eval_id,
            "queryType": "policy_section_draft",
            "queryDocId": doc_id,
            "queryDocTitle": f"{doc['docTitle']} (HailBytes)",
            "sectionTitle": sec["sectionTitle"],
            "queryText": query_text,
            "expectedDocIds": expected_doc_ids,
            "expectedSectionIds": expected_ids,
            "referenceAnswer": sec["content"],
        })

    # Build Mode B: Held-out Customer Security Questionnaire RFP queries
    for eval_id, ref, topic_title, expected_ids in RFP_CURATION:
        req = q_by_ref[ref]
        q_doc_id = "j1-heldout-customer-security-questionnaire"
        assert q_doc_id not in corpus_doc_ids
        for eid in expected_ids:
            assert eid in corpus_by_id, f"Missing expectedSectionId {eid} for {eval_id}"
        expected_doc_ids = sorted({corpus_by_id[eid]["docId"] for eid in expected_ids})

        baseline_resp = req.get("response", "").strip()
        ref_note = (
            f"Questionnaire baseline response: \"{baseline_resp}\". "
            if baseline_resp else ""
        )
        ref_answer = (
            f"{ref_note}Supporting historical policy/procedure sections: "
            + "; ".join(
                f"{corpus_by_id[eid]['docTitle']} — {corpus_by_id[eid]['sectionTitle']} ({eid})"
                for eid in expected_ids
            )
            + "."
        )
        eval_pairs.append({
            "id": eval_id,
            "queryType": "rfp_security_questionnaire",
            "queryDocId": q_doc_id,
            "queryDocTitle": "Customer Security Questionnaire v1.0",
            "sectionTitle": topic_title,
            "queryText": req["title"],
            "expectedDocIds": expected_doc_ids,
            "expectedSectionIds": expected_ids,
            "referenceAnswer": ref_answer,
        })

    # Final global integrity checks
    seen_ids = set()
    for pair in eval_pairs:
        assert pair["id"] not in seen_ids, f"Duplicate eval id: {pair['id']}"
        seen_ids.add(pair["id"])
        assert pair["queryDocId"] not in corpus_doc_ids
        assert len(pair["expectedSectionIds"]) >= 1
        assert len(pair["expectedSectionIds"]) == len(set(pair["expectedSectionIds"]))

    EVAL_PATH.write_text(json.dumps(eval_pairs, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"=== EVAL PAIRS WRITTEN: {EVAL_PATH} ===")
    print(f"Total eval pairs: {len(eval_pairs)}")
    print(f"  policy_section_draft (HailBytes held-out): {sum(1 for p in eval_pairs if p['queryType']=='policy_section_draft')}")
    print(f"  rfp_security_questionnaire (held-out): {sum(1 for p in eval_pairs if p['queryType']=='rfp_security_questionnaire')}")
    print(f"Unique queryDocIds: {len({p['queryDocId'] for p in eval_pairs})}")
    avg_exp = sum(len(p["expectedSectionIds"]) for p in eval_pairs) / len(eval_pairs)
    print(f"Avg expectedSectionIds/query: {avg_exp:.2f}")
    print("Zero data leakage assertion: PASSED")


if __name__ == "__main__":
    main()
