"""Deterministic client-confidentiality helpers shared by drafting, scoring, and export.

Ensures prior client names from historical RFPs, proposals, and saved approved
answers never leak into prompts, High-confidence scores, or customer exports.
"""

from __future__ import annotations

import re

from backend.core.types import RetrievalHit

CLIENT_SENSITIVE_DOC_TYPES = frozenset({"rfp", "proposal", "approved_response"})

# Common security, RFP, document, and generic business words that are NOT client names.
_GENERIC_TITLE_WORDS = frozenset(
    {
        "a", "about", "access", "accord", "account", "accounts", "addendum", "additional",
        "admin", "administrative", "after", "agreement", "ai", "all", "an", "and", "annual",
        "any", "api", "appendix", "application", "approval", "approvals", "approved",
        "architecture", "archive", "archived", "as", "assessment", "at", "audit", "auditing",
        "authentication", "authorization", "availability", "awareness", "aws", "azure",
        "background", "backup", "backups", "based", "before", "behalf", "bespoke", "breach",
        "bucket", "buckets", "business", "buyer", "by", "ccpa", "cd", "change", "check",
        "ci", "ciso", "classification", "client", "clients", "cloud", "code", "commitment",
        "company", "compliance", "conclusion", "confidential", "contact", "contacts",
        "continuity", "contract", "control", "controls", "corp", "corporation", "cross",
        "custom", "customer", "customers", "cve", "cvss", "data", "database", "databases",
        "date", "day", "days", "dedicated", "definitions", "deletion", "department",
        "deployment", "details", "development", "device", "devices", "disaster", "disposal",
        "doc", "document", "docx", "downtime", "dpo", "draft", "drafting", "dss", "during",
        "each", "effective", "employee", "employees", "encryption", "endpoint", "endpoints",
        "enforcement", "engineering", "enterprise", "environment", "environments", "escalation",
        "every", "example", "exceptions", "external", "facility", "fedramp", "fido2", "file",
        "files", "final", "finance", "financial", "for", "framework", "from", "gcp", "gdpr",
        "general", "generic", "global", "governance", "group", "guidelines", "handbook",
        "handling", "health", "hipaa", "historical", "hitrust", "host", "hosting", "hosts",
        "hour", "hours", "hr", "hsm", "hsms", "iaas", "id", "identity", "in", "inc",
        "incident", "information", "infrastructure", "internal", "into", "introduction",
        "iso", "it", "key", "keys", "kms", "legacy", "legal", "library", "lifecycle",
        "limited", "llc", "logging", "ltd", "management", "manual", "marketing", "master",
        "matrix", "md", "mdm", "media", "metrics", "mfa", "monitoring", "more", "narrative",
        "network", "new", "nist", "no", "none", "not", "note", "notes", "notification",
        "object", "of", "office", "oidc", "old", "on", "operations", "or", "organization",
        "other", "our", "over", "overview", "owner", "ownership", "paas", "part", "partner",
        "party", "password", "passwords", "patching", "pci", "pdf", "penetration", "per",
        "physical", "platform", "policies", "policy", "post", "prepared", "privacy",
        "private", "procedure", "procedures", "product", "production", "program", "project",
        "proposal", "prospect", "protection", "provider", "public", "purpose", "q1", "q2",
        "q3", "q4", "questionnaire", "recovery", "ref", "reference", "references", "region",
        "regions", "release", "remediation", "remote", "report", "reporting", "requirements",
        "residency", "response", "responsibilities", "rest", "retention", "review", "revised",
        "revision", "rfp", "risk", "roles", "rotation", "rpo", "rsa", "rto", "saas", "sales",
        "saml", "scanning", "scope", "sdlc", "section", "security", "server", "servers",
        "service", "services", "sha", "shared", "siem", "sla", "smoke", "soc", "solutions",
        "some", "source", "sources", "sso", "standard", "standards", "statement", "storage",
        "subprocessor", "subprocessors", "summary", "supplier", "support", "system", "systems",
        "table", "tbd", "team", "teams", "technologies", "technology", "tenant", "tenants",
        "terms", "test", "testing", "the", "third", "threat", "tls", "to", "training",
        "transfer", "transfers", "triage", "type", "under", "update", "updated", "uptime",
        "url", "use", "used", "user", "users", "using", "vendor", "version", "via",
        "vulnerability", "we", "with", "within", "workforce", "workspace", "workstation",
        "workstations", "yes", "your", "zero",
        # Generic technical/project nouns that appear in RFP titles/prose and are not client names.
        "alerting", "analytics", "automation", "billing", "catalog", "cluster", "compute",
        "configuration", "container", "containers", "cost", "costs", "dashboard", "delivery",
        "discovery", "edge", "engine", "evaluation", "export", "exports", "feature", "features",
        "firewall", "gateway", "healthcheck", "hybrid", "import", "imports", "index", "ingestion",
        "integration", "integrations", "inventory", "licensing", "migration", "migrations",
        "modernization", "observability", "offboarding", "onboarding", "optimization", "pipeline",
        "pipelines", "portal", "pricing", "provisioning", "readiness", "redaction", "replication",
        "resilience", "roadmap", "rollout", "routing", "runtime", "scaling", "search", "serverless",
        "service", "services", "setup", "telemetry", "template", "templates", "tiering",
        "transformation", "upgrade", "validation", "workflow", "workflows",
        # Common security/cloud vendor & tech names that should never be mistaken for prior clients.
        "amazon", "atlassian", "auth0", "bitbucket", "cis", "cloudflare", "cobaltshield",
        "confluence", "crest", "crowdstrike", "datadog", "docker", "duo", "elastic",
        "elasticsearch", "github", "gitlab", "google", "hailbytes", "hashicorp", "jira",
        "jupiterone", "kafka", "keyvault", "kubernetes", "lacework", "linux", "macos",
        "microsoft", "mongodb", "mysql", "new relic", "okta", "onelogin", "owasp", "pagerduty",
        "postgres", "postgresql", "qualys", "rapid7", "redis", "relic", "salesforce", "sendgrid",
        "sentinelone", "slack", "snowflake", "snyk", "splunk", "stripe", "strongdm",
        "tenable", "terraform", "twilio", "vault", "windows", "wiz", "yubikey", "zoom",
        "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may", "jun",
        "june", "jul", "july", "aug", "august", "sep", "sept", "september", "oct", "october",
        "nov", "november", "dec", "december",
    }
)

# Strip Markdown emphasis so `Prepared for **Contoso Health**` or `*Contoso*` still extracts cleanly.
_MD_EMPH_RE = re.compile(r"(\*\*|__|`)")
_MD_SINGLE_EMPH_RE = re.compile(r"(?<!\w)([*_])([^*_\n]+?)\1(?!\w)")


def _strip_md(text: str) -> str:
    out = _MD_EMPH_RE.sub("", text)
    return _MD_SINGLE_EMPH_RE.sub(r"\2", out)


# Capture capitalized client entity spans introduced by explicit client prepositions or labels in sensitive text.
# Preposition/label is case-insensitive (`Prepared for:`, `Client:`) while the entity span stays capitalized.
_PREP_ENTITY_RE = re.compile(
    r"\b(?i:prepared\s+for|specifically\s+for|dedicated\s+to|on\s+behalf\s+of|under)\s*:?\s+"
    r"([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,4})",
)
_LABEL_CLIENT_RE = re.compile(
    r"(?:^|\n)\s*(?i:client|customer|account|prepared\s+for)\s*:\s*"
    r"([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,4})",
)
# Also catch sentence-leading or comma-delimited "For <Client Name>, ..." in sensitive text.
_FOR_CLIENT_RE = re.compile(
    r"(?:^|[.!?]\s+|\n)(?i:for)\s*:?\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,4})(?:\s*,|\s+(?:we|all|our|the)\b)",
)
_TITLE_FOR_CLIENT_RE = re.compile(
    r"\b(?i:for)\s*:?\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,4})",
)
# Capture capitalized word sequences (including ALL-CAPS acronyms/names >= 2 chars).
_CAP_SPAN_RE = re.compile(r"\b[A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,4}\b")


def is_approved_draft_source(hit: RetrievalHit) -> bool:
    """Return True when a retrieved source originated from a previously saved approved draft."""
    return (
        hit.source == "approved_draft"
        or hit.doc_type == "approved_response"
        or hit.doc_id.startswith("approved-")
        or hit.section_id.startswith("approved-")
    )


def is_client_sensitive_source(hit: RetrievalHit) -> bool:
    """Return True for any prior-client RFP, proposal, or saved approved response."""
    return is_approved_draft_source(hit) or hit.doc_type in CLIENT_SENSITIVE_DOC_TYPES


def _clean_token(tok: str) -> str:
    return tok.strip(".,;:!?\"'()[]{}—–-").rstrip("'’sS" if tok.endswith(("'s", "’s")) else "")


def _is_distinctive_client_word(word: str) -> bool:
    cleaned = word.strip(".,;:!?\"'()[]{}—–-")
    if cleaned.endswith(("'s", "’s")):
        cleaned = cleaned[:-2]
    if len(cleaned) < 2 or cleaned.isdigit():
        return False
    # Ignore pure standard/code tokens like AES-256, FIDO2, ISO27001, Q2.
    if re.fullmatch(r"(?:AES|TLS|SHA|RSA|SOC|ISO|NIST|FIDO|CVE|CVSS|Q[1-4])[-0-9A-Za-z.]*", cleaned, re.IGNORECASE):
        return False
    return cleaned.lower() not in _GENERIC_TITLE_WORDS


def _extract_candidates_from_span(span: str) -> list[str]:
    """Turn a capitalized span like 'Contoso Health Systems Security RFP' into distinctive client identifiers."""
    raw_words = [w.strip(".,;:!?\"'()[]{}") for w in span.split() if w.strip()]
    words: list[str] = []
    for w in raw_words:
        if w.endswith(("'s", "’s")):
            w = w[:-2]
        if w:
            words.append(w)

    # Skip whole-span known vendor/product phrases like "New Relic".
    if " ".join(w.lower() for w in words) in _GENERIC_TITLE_WORDS:
        return []

    # Trim leading/trailing generic words while keeping the core organization phrase intact
    # (e.g. "Contoso Health Systems Security RFP" -> "Contoso Health Systems").
    # Do not strip leading "New" when it starts a multi-word proper name (e.g. "New Relic", "New York").
    start = 0
    while start < len(words) and not _is_distinctive_client_word(words[start]):
        if words[start].lower() == "new" and start + 1 < len(words):
            break
        start += 1
    if start >= len(words):
        return []

    # Stop at the first hard document/section keyword after a distinctive word.
    stop_after = {
        "rfp", "proposal", "response", "security", "confidential", "questionnaire",
        "assessment", "review", "policy", "procedure", "standard", "accord", "addendum",
        "agreement", "contract", "overview", "encryption", "governance", "prepared",
    }
    end = start
    while end < len(words):
        low = words[end].lower()
        if end > start and low in stop_after:
            break
        end += 1

    core = words[start:end]
    while core and core[-1].lower() in {"for", "of", "the", "and", "in", "on", "to", "with"}:
        core.pop()
    if not core or not any(_is_distinctive_client_word(w) for w in core):
        return []

    candidates: list[str] = []
    full_phrase = " ".join(core)
    if len(full_phrase) >= 2:
        candidates.append(full_phrase)
    # Also include distinctive leading prefix tokens (e.g. "Contoso" from "Contoso Health Systems")
    # so shortened references like "Contoso" are also caught.
    distinctive_prefix: list[str] = []
    for w in core:
        if _is_distinctive_client_word(w):
            distinctive_prefix.append(w)
            phrase = " ".join(distinctive_prefix)
            if phrase not in candidates and len(phrase) >= 2:
                candidates.append(phrase)
            if w not in candidates and len(w) >= 3:
                candidates.append(w)
        else:
            break
    return candidates


def _phrase_present(phrase: str, text: str) -> bool:
    escaped = re.escape(phrase.strip())
    if not escaped:
        return False
    pattern = r"(?<![0-9a-zA-Z])" + escaped + r"(?![0-9a-zA-Z])"
    return bool(re.search(pattern, text, re.IGNORECASE))


def extract_prior_client_identifiers(
    sources: list[RetrievalHit],
    allowed_context: str = "",
) -> list[str]:
    """Extract likely previous-client names from client-sensitive sources, excluding allowed target context."""
    found: list[str] = []
    seen_lower: set[str] = set()

    def _add(cand: str) -> None:
        clean = " ".join(cand.split()).strip()
        if len(clean) < 2:
            return
        low = clean.lower()
        if low in seen_lower or low in _GENERIC_TITLE_WORDS:
            return
        if allowed_context and _phrase_present(clean, allowed_context):
            return
        seen_lower.add(low)
        found.append(clean)

    for hit in sources:
        if not is_client_sensitive_source(hit):
            continue

        # 1. Project title / RFP document title (where prior client names live).
        title_fields: list[str] = []
        proj_title = str((hit.metadata or {}).get("project_title") or "").strip()
        if proj_title:
            title_fields.append(proj_title)
        if hit.doc_title:
            # For approved drafts titled "{project_title} — {section_title}", inspect the project-title side
            # so a generic topic heading like "Data Encryption" or "Okta MFA" is not treated as a client name.
            parts = [part.strip() for part in hit.doc_title.split("—") if part.strip()]
            title_fields.append(parts[0] if (is_approved_draft_source(hit) and len(parts) > 1) else hit.doc_title)

        for field_text in title_fields:
            clean_field = _strip_md(field_text)
            for pat in (_PREP_ENTITY_RE, _LABEL_CLIENT_RE, _TITLE_FOR_CLIENT_RE):
                for m in pat.finditer(clean_field):
                    for cand in _extract_candidates_from_span(m.group(1)):
                        _add(cand)
            for m in _CAP_SPAN_RE.finditer(clean_field):
                for cand in _extract_candidates_from_span(m.group(0)):
                    _add(cand)

        # Check section_title only for explicit client-addressed patterns (e.g. "Encryption for Contoso Health").
        if hit.section_title:
            clean_sec = _strip_md(hit.section_title)
            for pat in (_PREP_ENTITY_RE, _LABEL_CLIENT_RE, _TITLE_FOR_CLIENT_RE):
                for m in pat.finditer(clean_sec):
                    for cand in _extract_candidates_from_span(m.group(1)):
                        _add(cand)

        # 2. Explicit client-addressed spans inside sensitive source body content
        #    (e.g. "For Contoso Health, all production databases...", "Prepared for: Contoso Health").
        if hit.content:
            clean_body = _strip_md(hit.content)
            for pat in (_PREP_ENTITY_RE, _LABEL_CLIENT_RE, _FOR_CLIENT_RE):
                for m in pat.finditer(clean_body):
                    for cand in _extract_candidates_from_span(m.group(1)):
                        _add(cand)

    # Sort longest-first so multi-word names like "Contoso Health Systems" redact cleanly before "Contoso".
    found.sort(key=lambda s: (-len(s), s.lower()))
    return found


def find_leaked_client_identifiers(
    text: str,
    sources: list[RetrievalHit],
    allowed_context: str = "",
    extra_identifiers: list[str] | None = None,
) -> list[str]:
    """Return prior-client identifiers from sensitive sources (or preserved list) that appear in `text`."""
    if not text.strip():
        return []
    candidates = extract_prior_client_identifiers(sources, allowed_context=allowed_context)
    seen_low = {c.lower() for c in candidates}
    for extra in extra_identifiers or []:
        clean = " ".join(str(extra).split()).strip()
        if clean and clean.lower() not in seen_low and (not allowed_context or not _phrase_present(clean, allowed_context)):
            seen_low.add(clean.lower())
            candidates.append(clean)
    candidates.sort(key=lambda s: (-len(s), s.lower()))

    leaked: list[str] = []
    for cand in candidates:
        if _phrase_present(cand, text):
            # Avoid redundant sub-matches when a longer phrase containing this token was already matched.
            if any(_phrase_present(cand, longer) for longer in leaked):
                continue
            leaked.append(cand)
    return leaked


def redact_leaked_client_identifiers(
    text: str,
    sources: list[RetrievalHit],
    allowed_context: str = "",
    replacement: str = "[REDACTED]",
    extra_identifiers: list[str] | None = None,
) -> str:
    """Deterministically scrub prior-client identifiers from customer-facing export text."""
    if not text:
        return text
    candidates = extract_prior_client_identifiers(sources, allowed_context=allowed_context)
    seen_low = {c.lower() for c in candidates}
    for extra in extra_identifiers or []:
        clean = " ".join(str(extra).split()).strip()
        if clean and clean.lower() not in seen_low and (not allowed_context or not _phrase_present(clean, allowed_context)):
            seen_low.add(clean.lower())
            candidates.append(clean)
    if not candidates:
        return text
    candidates.sort(key=lambda s: (-len(s), s.lower()))
    redacted = text
    for cand in candidates:
        pattern = re.compile(r"(?<![0-9a-zA-Z])" + re.escape(cand) + r"(?:['’]s)?(?![0-9a-zA-Z])", re.IGNORECASE)
        redacted = pattern.sub(replacement, redacted)
    return redacted
