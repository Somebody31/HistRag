"""Grounded drafting and separate claim verification via DeepSeek (`openai` SDK).

Both calls ask DeepSeek for strict JSON and validate the result with Pydantic:
1. `draft()` writes the answer strictly from `[S1]..[SK]` with inline citations
   and `[TBD: specify ...]` wherever historical sources lack a detail.
2. `verify_claims()` runs as a *separate* judge call so the writer cannot rubber-stamp
   its own output.
"""

from __future__ import annotations

import json
import re
from typing import Any

from openai import OpenAI

from backend.core.types import ClaimVerification, DraftInput, DraftOutput, RetrievalHit

DRAFT_SYSTEM_PROMPT = """You are HistRag, a careful proposal and policy drafter.
Write a clear, tailored response to the user's question using ONLY facts from the
provided historical reference sections labeled [S1], [S2], ..., [SK].

Hard rules:
1. Put inline citations like [S1] or [S2] on every factual sentence.
2. NEVER invent numbers, percentages, SLAs, timeframes, certifications, standards,
   dates, tool names, or customer names that do not appear in the provided sources.
3. If the question asks for something not covered by the sources, explicitly write
   [TBD: specify <exact missing detail>] instead of guessing.
4. Keep the tone professional, concrete, and concise.

Return ONLY valid JSON with these exact keys:
{
  "draft": "string with inline [S1] citations and any [TBD: ...] placeholders",
  "used_section_ids": ["S1", "S2"],
  "missing_details": ["list of missing details noted as TBD, or empty list"]
}
"""

VERIFY_SYSTEM_PROMPT = """You are a strict fact-checking judge.
Compare every factual claim in the draft against the cited historical source(s).

Rules:
1. Split the draft into short, concrete factual claims (ignore [TBD: ...] placeholders
   and pure section headings).
2. For each claim, check whether the cited source label(s) (e.g. [S1]) directly support it:
   - "supported": every fact, number, standard, and qualifier matches the cited source(s).
   - "partial": generally consistent, but slightly overstated, vague, or missing a caveat.
   - "unsupported": contradicts the source, adds an unstated number/fact, or cites the wrong source.
3. Quote a short verbatim snippet from the source in "evidence" (or "" if unsupported).

Return ONLY valid JSON with this exact shape:
{
  "claims": [
    {
      "claim": "short factual statement from draft",
      "cited_label": "S1",
      "status": "supported" | "partial" | "unsupported",
      "evidence": "short verbatim quote from cited source"
    }
  ]
}
"""


def _format_sources(sources: list[RetrievalHit]) -> str:
    blocks = []
    for hit in sources:
        blocks.append(
            f"[{hit.label}] {hit.doc_title} | {hit.section_title} (id: {hit.section_id})\n"
            f"{hit.content.strip()}"
        )
    return "\n\n---\n\n".join(blocks)


def _strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _parse_json_obj(raw: str) -> dict[str, Any]:
    cleaned = _strip_json_fences(raw)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start != -1 and end > start:
            parsed = json.loads(cleaned[start : end + 1])
            return parsed if isinstance(parsed, dict) else {}
        raise


class DeepSeekGenerator:
    """DeepSeek implementation of the `Generator` Protocol using the OpenAI SDK."""

    def __init__(
        self,
        api_key: str,
        model: str = "deepseek-flash",
        base_url: str = "https://api.deepseek.com",
        timeout: float = 60.0,
    ) -> None:
        if not api_key:
            raise ValueError(
                "DEEPSEEK_API_KEY is missing. Set it in `.env` at the repo root before running drafting."
            )
        self.model = model
        self.base_url = base_url
        self._client = OpenAI(api_key=api_key, base_url=base_url, timeout=timeout)

    def _call_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> dict[str, Any]:
        response = self._client.chat.completions.create(
            model=self.model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=temperature,
            response_format={"type": "json_object"},
        )
        content = response.choices[0].message.content or "{}"
        return _parse_json_obj(content)

    def draft(self, req: DraftInput) -> DraftOutput:
        """Generate a grounded draft citing `[S1]..[SK]` and flagging missing details."""
        if not req.sources:
            return DraftOutput(
                draft=f"[TBD: no matching historical sections found to answer: {req.question}]",
                used_section_ids=[],
                missing_details=["Relevant historical reference documents"],
            )

        user_parts = []
        if req.section_title:
            user_parts.append(f"Target section title: {req.section_title}")
        user_parts.append(f"Target question / requirement:\n{req.question}")
        if req.guidance:
            user_parts.append(f"Additional user guidance for this revision:\n{req.guidance}")
        user_parts.append(f"Historical reference sections:\n\n{_format_sources(req.sources)}")

        data = self._call_json(DRAFT_SYSTEM_PROMPT, "\n\n".join(user_parts), temperature=0.2)

        # Normalize label citations ("S1" or "[S1]") back to real section IDs.
        label_to_id = {s.label: s.section_id for s in req.sources}
        valid_ids = {s.section_id for s in req.sources}
        raw_used = data.get("used_section_ids") or []
        resolved_ids: list[str] = []
        for entry in raw_used:
            cleaned = str(entry).strip().strip("[]")
            sid = label_to_id.get(cleaned, cleaned)
            if sid in valid_ids and sid not in resolved_ids:
                resolved_ids.append(sid)

        return DraftOutput(
            draft=str(data.get("draft", "")).strip(),
            used_section_ids=resolved_ids,
            missing_details=[str(item).strip() for item in (data.get("missing_details") or []) if str(item).strip()],
        )

    def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
        """Run a separate judge pass checking every factual claim against its cited source."""
        if not draft.strip() or not sources:
            return []

        user_prompt = (
            f"DRAFT TO VERIFY:\n{draft.strip()}\n\n"
            f"HISTORICAL SOURCES:\n\n{_format_sources(sources)}"
        )
        data = self._call_json(VERIFY_SYSTEM_PROMPT, user_prompt, temperature=0.0)
        raw_claims = data.get("claims") or []
        results: list[ClaimVerification] = []
        for item in raw_claims:
            if not isinstance(item, dict):
                continue
            status = str(item.get("status", "unsupported")).lower().strip()
            if status not in ("supported", "partial", "unsupported"):
                status = "unsupported"
            claim_text = str(item.get("claim", "")).strip()
            if not claim_text:
                continue
            results.append(
                ClaimVerification(
                    claim=claim_text,
                    cited_label=str(item.get("cited_label", "")).strip().strip("[]"),
                    status=status,  # type: ignore[arg-type]
                    evidence=str(item.get("evidence", "")).strip(),
                )
            )
        return results
