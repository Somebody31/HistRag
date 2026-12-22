"""Generate realistic, messy real-world document fixtures for E2E & parsing evals.

Run once (or automatically from pytest if missing):
    uv run python tests/evals/fixtures/build_fixtures.py
"""

from __future__ import annotations

from pathlib import Path

from docx import Document as DocxDocument

FIXTURES_DIR = Path(__file__).resolve().parent


def _make_multipage_pdf(pages: list[list[str]]) -> bytes:
    """Create a valid multi-page PDF with repeating headers/footers in pure Python."""
    objs: list[bytes] = []
    # Obj 1: Catalog, Obj 2: Pages, Obj 3: Font
    objs.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    page_obj_nums = [4 + 2 * i for i in range(len(pages))]
    kids = " ".join(f"{n} 0 R" for n in page_obj_nums).encode("latin-1")
    objs.append(
        f"2 0 obj\n<< /Type /Pages /Kids [".encode("latin-1")
        + kids
        + f"] /Count {len(pages)} >>\nendobj\n".encode("latin-1")
    )
    objs.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")

    for i, lines in enumerate(pages):
        page_num = 4 + 2 * i
        content_num = page_num + 1
        stream_parts = [b"BT /F1 11 Tf 54 750 Td 16 TL"]
        for idx, line in enumerate(lines):
            safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            if idx == 0:
                stream_parts.append(f"({safe}) Tj".encode("latin-1"))
            else:
                stream_parts.append(f"T* ({safe}) Tj".encode("latin-1"))
        stream_parts.append(b"ET")
        stream = b"\n".join(stream_parts)
        objs.append(
            f"{page_num} 0 obj\n"
            f"<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> "
            f"/MediaBox [0 0 612 792] /Contents {content_num} 0 R >>\nendobj\n".encode("latin-1")
        )
        objs.append(
            f"{content_num} 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("latin-1")
            + stream
            + b"\nendstream\nendobj\n"
        )

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(out)


def build_all(output_dir: Path = FIXTURES_DIR) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)

    # 1. Realistic Word .docx containing BOTH prose headings AND tables (the #1 real-world RFP format!)
    doc = DocxDocument()
    doc.add_heading("Enterprise Security & SLA Matrix", level=1)
    doc.add_paragraph(
        "This document summarizes production encryption, retention, and incident response commitments "
        "used in historical enterprise RFP submissions."
    )
    doc.add_heading("1. Cryptographic Controls Table", level=2)
    table = doc.add_table(rows=4, cols=3)
    headers = ["Control Domain", "Standard / Mechanism", "Verification Cadence"]
    rows_data = [
        ["Data at Rest", "AES-256-GCM via Hardware KMS (KeyVault-Z9)", "Annual automated rotation"],
        ["Data in Transit", "TLS 1.3 enforced on all public endpoints", "Continuous automated scan"],
        ["Backup Retention", "35-day immutable cross-region snapshots", "Quarterly restore drill"],
    ]
    for col, text in enumerate(headers):
        table.rows[0].cells[col].text = text
    for r_idx, row_vals in enumerate(rows_data, start=1):
        for col, text in enumerate(row_vals):
            table.rows[r_idx].cells[col].text = text

    doc.add_heading("2. Incident Escalation", level=2)
    doc.add_paragraph(
        "Confirmed Severity-1 security incidents are escalated to the CISO within 60 minutes "
        "and affected enterprise customers receive formal written notice within 48 hours."
    )
    doc.save(output_dir / "vendor_policy_with_tables.docx")

    # 2. Multi-page PDF with repeating headers, footers, and multiple numbered sections.
    pdf_bytes = _make_multipage_pdf(
        [
            [
                "CONFIDENTIAL - ACME SECURITY HANDBOOK - PAGE 1 OF 3",
                "1. ACCESS CONTROL AND MFA",
                "All production infrastructure requires hardware FIDO2 MFA and SSO via Okta.",
                "Privileged sessions expire automatically after 4 hours of inactivity.",
                "Copyright 2025 Internal Use Only",
            ],
            [
                "CONFIDENTIAL - ACME SECURITY HANDBOOK - PAGE 2 OF 3",
                "2. VULNERABILITY MANAGEMENT",
                "Critical CVEs (CVSS >= 9.0) are patched within 72 hours across all production hosts.",
                "High CVEs (CVSS 7.0-8.9) are remediated within 14 calendar days.",
                "Copyright 2025 Internal Use Only",
            ],
            [
                "CONFIDENTIAL - ACME SECURITY HANDBOOK - PAGE 3 OF 3",
                "3. THIRD-PARTY PENETRATION TESTING",
                "An independent CREST-accredited security firm conducts gray-box penetration tests annually.",
                "Executive summaries are shared with enterprise prospects under mutual NDA.",
                "Copyright 2025 Internal Use Only",
            ],
        ]
    )
    (output_dir / "multi_page_policy.pdf").write_bytes(pdf_bytes)

    # 3. Messy pasted RFP questionnaire (real user copy-paste with blank lines, numbering, and multi-line wrapped questions).
    messy_rfp = (
        "1. How is customer data encrypted at rest and in transit?\n"
        "   Please specify algorithms and key rotation frequency.\n\n"
        "2. Describe your employee offboarding and access revocation process\n"
        "   including both SSO and manually provisioned applications.\n\n"
        "3. Are you FedRAMP High certified? Include Package ID if yes.\n"
    )
    (output_dir / "messy_pasted_rfp.txt").write_text(messy_rfp, encoding="utf-8")


if __name__ == "__main__":
    build_all()
    print(f"Built realistic fixtures in {FIXTURES_DIR}")
