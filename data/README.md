# HistRag Historical Document Datasets

Real, publicly available security & compliance policy documents normalized for benchmarking and demonstrating **"Generate Documents from Historical Similar Contents"** (matching incoming policy sections and RFP/security questionnaire items to historical organizational documents).

All sources are pinned to exact GitHub commit SHAs for reproducibility. No synthetic or fabricated placeholder documents are used.

## Sources & Licenses

| Role | Repository | Pinned Commit SHA | License | Content Included |
| --- | --- | --- | --- | --- |
| Corpus (`corpus.json`) | [JupiterOne/security-policy-templates](https://github.com/JupiterOne/security-policy-templates) | `3b433626dbe1c355777ac9b7ff83805cdfa43dc9` | CC-BY-SA-4.0 | 23 security policies + 27 domain-grouped control procedure documents (184 sections) |
| Corpus (`corpus.json`) | [strongdm/comply](https://github.com/strongdm/comply) | `aab484948d71417e35a079c0395bcf42e16a8dd9` | Apache-2.0 | 25 SOC 2 policies + 4 compliance narratives + 4 procedures (117 sections, includes `TSC` control mappings) |
| Held-out Eval (`eval_pairs.json`) | [HailBytes/security-policy-templates](https://github.com/HailBytes/security-policy-templates) | `c16a680f5cbf0301323532f1c97d2d5662921f2e` | MPL-2.0 | 25 policy sections from 12 completely separate NIST CSF policy documents |
| Held-out Eval (`eval_pairs.json`) | [JupiterOne/security-policy-templates](https://github.com/JupiterOne/security-policy-templates) (`templates/standards/security-questionnaire-example-template.json`) | `3b433626dbe1c355777ac9b7ff83805cdfa43dc9` | CC-BY-SA-4.0 | 25 enterprise vendor security questionnaire / RFP items (excluded from `corpus.json`) |

## Dataset Stats

### `data/corpus.json` (593 KB)
- **301** structured historical sections across **83** documents (**57,701** words total, **191.7** avg words/section)
- By source (sections):
  - `JupiterOne/security-policy-templates`: **184** sections (50 docs: 23 policies, 27 grouped procedure docs)
  - `strongdm/comply`: **117** sections (33 docs: 25 policies, 4 narratives, 4 procedures)
- By `docType` (sections):
  - `security_procedure`: **143**
  - `security_policy`: **125**
  - `compliance_narrative`: **33**

### `data/eval_pairs.json` (60 KB)
- **50** held-out query items across **13** unique query documents (**0** overlap with `corpus.json`)
  - **25** `policy_section_draft`: Real sections drawn from 12 held-out HailBytes NIST CSF policy documents (`eval-hb-01` .. `eval-hb-25`)
  - **25** `rfp_security_questionnaire`: Real vendor security questionnaire questions (`eval-rfp-01` .. `eval-rfp-25`)
- Average `expectedSectionIds` per query: **2.88** (hand-curated by topic/semantic relevance after inspecting real corpus section text — never generated via BM25 or random IDs)

## Schemas

### `data/corpus.json`
Array of section objects:
```json
{
  "id": "j1-proc-access::s05",
  "docId": "j1-proc-access",
  "docTitle": "Access Control Procedures",
  "docType": "security_procedure",
  "sectionTitle": "Multi-factor Authentication",
  "content": "...",
  "metadata": {
    "source": "JupiterOne/security-policy-templates",
    "sourcePath": "templates/procedures/cp-access-mfa.md.tmpl",
    "commitSha": "3b433626dbe1c355777ac9b7ff83805cdfa43dc9",
    "license": "CC-BY-SA-4.0",
    "organization": "JupiterOne (Template Library)",
    "domain": "access",
    "charCount": 820,
    "wordCount": 124
  }
}
```
Note: `strongdm/comply` entries include optional `soc2Controls` (e.g. `["CC6.1", "CC7.3"]`) and `acronym` fields in `metadata`.

### `data/eval_pairs.json`
Array of held-out query items:
```json
{
  "id": "eval-hb-01",
  "queryType": "policy_section_draft",
  "queryDocId": "hb-policy-multi-factor-authentication-policy",
  "queryDocTitle": "Multi-Factor Authentication (MFA) Policy (HailBytes)",
  "sectionTitle": "MFA Requirements — Mandatory MFA Coverage",
  "queryText": "Draft the \"MFA Requirements — Mandatory MFA Coverage\" section...",
  "expectedDocIds": ["j1-policy-access", "j1-proc-access"],
  "expectedSectionIds": ["j1-proc-access::s05", "j1-policy-access::s02", "j1-proc-access::s15"],
  "referenceAnswer": "..."
}
```

## Normalization & Zero-Leakage Notes

- **Template cleanup:** JupiterOne `.md.tmpl` files use Mustache tokens (`{{companyShortName}}`, `{{&devWikiURL}}`, etc.) and optional framework blocks (`{{#needStandardHIPAA}}`, etc.). `scripts/download-data.py` substitutes the 29 variable tokens with neutral generic terms (e.g., `the Organization`, `the ticketing system`) and strips optional conditional blocks. No raw `{{...}}` tags remain in `corpus.json`. One minor grammar artifact remains in a few sentences where `"Many the Organization"` or `"the Organization"` appears mid-sentence; prose is otherwise verbatim from the upstream repositories.
- **strongDM cleanup:** Go-template `{{.Name}}` tokens and the single `<insert email address here>` placeholder in `incident.md` are replaced cleanly. YAML-style frontmatter is stripped from section bodies and parsed into `metadata.soc2Controls` / `metadata.acronym`.
- **Zero leakage:**
  - All 12 HailBytes query documents (`hb-*`) come from a completely separate repository/organization and are excluded from `corpus.json`.
  - The Customer Security Questionnaire (`j1-heldout-customer-security-questionnaire`) is completely excluded from `corpus.json`.
  - Item `1.9` (which referenced a specific third-party company name) was skipped during curation.
  - Both `scripts/build-eval-pairs.py` and spot-checks confirm zero `docId` overlap and zero verbatim 120-character prefix overlap between `eval_pairs.json` and `corpus.json`.
- **Reference answers:**
  - For `policy_section_draft` queries, `referenceAnswer` is the full real held-out HailBytes section text.
  - For `rfp_security_questionnaire` queries, the upstream JSON provides only the question text and optional short `"yes"/"no"` baseline response (no prose answer), so `referenceAnswer` records that baseline response verbatim along with the supporting historical section citations.
- **Boilerplate removal:** Pure metadata sections (`Revision History`, `Document Control`, `Approval`, etc.) and stubs under 80 characters are excluded from `corpus.json`.

## Reproducing Locally

Pure Python standard library (zero extra packages needed):

```bash
python3 scripts/download-data.py
python3 scripts/build-eval-pairs.py
```

Raw downloaded files are cached under `data/raw/` (plus `data/raw/corpus_index.txt` and `data/raw/heldout_candidates.json` for inspection).
