"""Independent LLM-as-a-Judge using Fireworks AI (Kimi K3.1 Pro) for DeepEval 4.x.

Using a completely separate model family (Kimi K3.1 Pro on Fireworks) from the
drafter/verifier (DeepSeek) eliminates self-preference bias ("grading your own
homework").

Required `.env` variable:
    FIREWORKS_API_KEY=...
Optional overrides:
    FIREWORKS_BASE_URL=https://api.fireworks.ai/inference/v1
    FIREWORKS_JUDGE_MODEL=accounts/fireworks/models/kimi-k3p1-pro
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import time
from typing import Any, Optional, Type

from deepeval.models.base_model import DeepEvalBaseLLM
from dotenv import load_dotenv
from openai import (
    APIConnectionError,
    APITimeoutError,
    AsyncOpenAI,
    InternalServerError,
    OpenAI,
    RateLimitError,
)
from pydantic import BaseModel, ValidationError

from backend.config import ROOT_DIR

DEFAULT_FIREWORKS_BASE_URL = "https://api.fireworks.ai/inference/v1"
DEFAULT_FIREWORKS_JUDGE_MODEL = "accounts/fireworks/models/kimi-k3p1-pro"

# Only retry transient network/rate-limit/5xx/JSON-format issues — NEVER auth (401/403) or bad-request (400/404).
RETRYABLE_EXCEPTIONS = (
    APIConnectionError,
    APITimeoutError,
    RateLimitError,
    InternalServerError,
    json.JSONDecodeError,
    ValidationError,
)


def _clean_json_text(raw: str) -> str:
    """Strip Markdown fences or leading/trailing prose around a JSON object."""
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
        text = text.strip()
    if not text.startswith("{"):
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            text = text[start : end + 1]
    return text


def _build_schema_prompt(prompt: str, schema: Optional[Type[BaseModel]]) -> str:
    if schema is None:
        return prompt
    schema_json = json.dumps(schema.model_json_schema(), indent=2)
    return (
        f"{prompt}\n\n"
        "IMPORTANT: Return ONLY a single valid JSON object matching this exact JSON Schema "
        "(no markdown code fences, no extra prose):\n"
        f"{schema_json}"
    )


class FireworksKimiJudge(DeepEvalBaseLLM):
    """DeepEval 4.x judge backed by Fireworks AI's OpenAI-compatible API (single retry policy)."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        base_url: Optional[str] = None,
        temperature: float = 0.0,
        timeout: float = 120.0,
        max_retries: int = 2,
    ) -> None:
        load_dotenv(ROOT_DIR / ".env", override=False)
        self.api_key = (api_key or os.getenv("FIREWORKS_API_KEY", "")).strip()
        if not self.api_key:
            raise ValueError(
                "FIREWORKS_API_KEY is missing in `.env`. Add FIREWORKS_API_KEY=... "
                "to run DeepEval LLM-judged suites with Kimi K3.1 Pro."
            )
        self.model_name = (model or os.getenv("FIREWORKS_JUDGE_MODEL", DEFAULT_FIREWORKS_JUDGE_MODEL)).strip()
        self.base_url = (base_url or os.getenv("FIREWORKS_BASE_URL", DEFAULT_FIREWORKS_BASE_URL)).strip().rstrip("/")
        self.temperature = temperature
        self.timeout = timeout
        self.max_retries = max_retries
        # Disable SDK-level retries (max_retries=0) so we have ONE predictable retry policy.
        self._sync_client = OpenAI(
            api_key=self.api_key, base_url=self.base_url, timeout=self.timeout, max_retries=0
        )
        self._async_client = AsyncOpenAI(
            api_key=self.api_key, base_url=self.base_url, timeout=self.timeout, max_retries=0
        )

    def load_model(self) -> OpenAI:
        return self._sync_client

    def get_model_name(self) -> str:
        return self.model_name

    def _parse_response(self, raw_text: str, schema: Optional[Type[BaseModel]]) -> Any:
        if schema is None:
            return raw_text
        cleaned = _clean_json_text(raw_text)
        try:
            return schema.model_validate_json(cleaned)
        except ValidationError:
            data = json.loads(cleaned)
            return schema.model_validate(data)

    def generate(self, prompt: str, schema: Optional[Type[BaseModel]] = None) -> Any:
        final_prompt = _build_schema_prompt(prompt, schema)
        kwargs: dict[str, Any] = {
            "model": self.model_name,
            "messages": [{"role": "user", "content": final_prompt}],
            "temperature": self.temperature,
        }
        if schema is not None:
            kwargs["response_format"] = {"type": "json_object"}

        last_err: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                resp = self._sync_client.chat.completions.create(**kwargs)
                raw = resp.choices[0].message.content or ""
                return self._parse_response(raw, schema)
            except RETRYABLE_EXCEPTIONS as exc:
                last_err = exc
                if attempt < self.max_retries:
                    time.sleep(1.5 * (attempt + 1))
        assert last_err is not None
        raise last_err

    async def a_generate(self, prompt: str, schema: Optional[Type[BaseModel]] = None) -> Any:
        final_prompt = _build_schema_prompt(prompt, schema)
        kwargs: dict[str, Any] = {
            "model": self.model_name,
            "messages": [{"role": "user", "content": final_prompt}],
            "temperature": self.temperature,
        }
        if schema is not None:
            kwargs["response_format"] = {"type": "json_object"}

        last_err: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                resp = await self._async_client.chat.completions.create(**kwargs)
                raw = resp.choices[0].message.content or ""
                return self._parse_response(raw, schema)
            except RETRYABLE_EXCEPTIONS as exc:
                last_err = exc
                if attempt < self.max_retries:
                    await asyncio.sleep(1.5 * (attempt + 1))
        assert last_err is not None
        raise last_err
