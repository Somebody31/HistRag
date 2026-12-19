"""Deterministic checks and independent DeepSeek LLM-as-Judge for Suite B & C evals."""

from __future__ import annotations

import json
import re
from typing import Any

from openai import OpenAI
from pydantic import BaseModel

from backend.core.confidence import CITATION_RE, NUMBER_OR_STD_RE, TBD_RE, _norm_ws, _split_factual_sentences
from backend.core.types import RetrievalHit

JUDGE_SYSTEM_PROMPT = """You are an independent, strict evaluation judge for a RAG drafting app.
You are NEVER shown the app's own confidence score. Grade ONLY the draft against the
retrieved historical sources and the held-out reference answer.

Scoring rules:
1. faithfulness (0.0 to 1.0): Fraction of atomic factual claims in the draft that are
   directly supported by the cited historical sources (supported=1.0, partial=0.5, unsupported=0.0).
   Ignore [TBD: ...] placeholders when computing faithfulness.
2. completeness (0.0 to 1.0):
   - If query_type is "policy_section_draft": fraction of key facts/requirements from
     REFERENCE_ANSWER covered accurately by the draft (or honestly flagged [TBD] if absent from sources).
   - If query_type is "rfp_security_questionnaire": 1.0 if the draft's yes/no/partial stance
     aligns with REFERENCE_ANSWER without contradicting it, 0.5 if hedging/unclear, 0.0 if contradicted.
3. rubric_quality (0.0 to 1.0): Normalized clarity, tone, conciseness, and absence of copy-paste
   artifacts (e.g., wrong client/vendor names leaked from historical templates).

Return ONLY valid JSON with exact keys:
{
  "faithfulness": 0.0,
  "completeness": 0.0,
  "rubric_quality": 0.0,
  "unsupported_claims": ["list of any unsupported claims"],
  "notes": "one concise sentence explaining the grade"
}
"""


class JudgeResult(BaseModel):
    """Structured score returned by the independent LLM judge."""

    faithfulness: float
    completeness: float
    rubric_quality: float
    unsupported_claims: list[str] = []
    notes: str = ""


def deterministic_draft_checks(draft: str, sources: list[RetrievalHit]) -> dict[str, Any]:
    """Compute free, deterministic citation validity, numeric grounding, and TBD checks."""
    hit_map = {s.label: s.content for s in sources}
    all_source_text = _norm_ws(" ".join(s.content for s in sources))
    cited_raw = CITATION_RE.findall(draft)

    if cited_raw:
        valid_count = sum(1 for lbl in cited_raw if lbl in hit_map)
        citation_validity = valid_count / len(cited_raw)
    else:
        citation_validity = 0.0 if not TBD_RE.search(draft) else 1.0

    sentences = _split_factual_sentences(draft)
    total_tokens = 0
    bad_tokens: list[str] = []
    for sent in sentences:
        scrubbed = TBD_RE.sub("", sent)
        labels = [lbl for lbl in CITATION_RE.findall(scrubbed) if lbl in hit_map]
        haystack = _norm_ws(" ".join(hit_map[lbl] for lbl in labels)) if labels else all_source_text
        for match in NUMBER_OR_STD_RE.finditer(scrubbed):
            total_tokens += 1
            key = _norm_ws(match.group(0))
            if key not in haystack and key.replace(" ", "") not in haystack.replace(" ", ""):
                bad_tokens.append(match.group(0).strip())

    numeric_grounding = (
        max(0.0, 1.0 - (len(bad_tokens) / total_tokens)) if total_tokens > 0 else 1.0
    )
    return {
        "citation_validity": round(citation_validity, 4),
        "numeric_grounding": round(numeric_grounding, 4),
        "unsupported_numbers": bad_tokens,
        "has_tbd": bool(TBD_RE.search(draft)),
        "cited_count": len(cited_raw),
    }


def _strip_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


class DraftJudge:
    """Independent DeepSeek judge (`temperature=0`, JSON mode)."""

    def __init__(self, api_key: str, model: str = "deepseek-flash", base_url: str = "https://api.deepseek.com") -> None:
        if not api_key:
            raise ValueError("DEEPSEEK_API_KEY is missing in `.env`.")
        self._client = OpenAI(api_key=api_key, base_url=base_url, timeout=60.0)
        self.model = model

    def evaluate(
        self,
        question: str,
        query_type: str,
        draft: str,
        sources: list[RetrievalHit],
        reference_answer: str,
    ) -> JudgeResult:
        """Grade a draft independently without passing its own confidence score."""
        src_text = "\n\n---\n\n".join(
            f"[{s.label}] {s.doc_title} | {s.section_title}\n{s.content.strip()}" for s in sources
        )
        user_prompt = (
            f"QUERY_TYPE: {query_type}\n"
            f"QUESTION: {question}\n\n"
            f"REFERENCE_ANSWER:\n{reference_answer}\n\n"
            f"DRAFT_TO_GRADE:\n{draft}\n\n"
            f"RETRIEVED_SOURCES:\n{src_text}"
        )
        resp = self._client.chat.completions.create(
            model=self.model,
            messages=[
                {"role": "system", "content": JUDGE_SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.0,
            response_format={"type": "json_object"},
        )
        content = _strip_fences(resp.choices[0].message.content or "{}")
        data = json.loads(content)
        return JudgeResult(
            faithfulness=max(0.0, min(1.0, float(data.get("faithfulness", 0.0)))),
            completeness=max(0.0, min(1.0, float(data.get("completeness", 0.0)))),
            rubric_quality=max(0.0, min(1.0, float(data.get("rubric_quality", 0.0)))),
            unsupported_claims=[str(x) for x in (data.get("unsupported_claims") or [])],
            notes=str(data.get("notes", "")).strip(),
        )
