"""Local PyTorch embedding engine using `Qwen/Qwen3-Embedding-0.6B`.

Follows the official Qwen3-Embedding specification:
- Left padding + `last_token` pooling + L2 normalization -> `float32` vectors.
- Queries get the official `query_instruction` prefix; documents get NO prefix.
- Defaults to `float32` on CUDA because on GTX 1660 SUPER (TU116/cu132), `fp32` is
  7.1x faster than `fp16`. Automatically falls back to CPU if CUDA is unavailable.
"""

from __future__ import annotations

import logging

import numpy as np
import torch
import torch.nn.functional as F
from transformers import AutoModel, AutoTokenizer

logger = logging.getLogger(__name__)


def _last_token_pool(last_hidden_states: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
    """Pick the final non-padding token embedding from each sequence."""
    left_padding = attention_mask[:, -1].sum() == attention_mask.shape[0]
    if left_padding:
        return last_hidden_states[:, -1]
    sequence_lengths = attention_mask.sum(dim=1) - 1
    batch_size = last_hidden_states.shape[0]
    return last_hidden_states[torch.arange(batch_size, device=last_hidden_states.device), sequence_lengths]


def _resolve_dtype(name: str) -> torch.dtype:
    mapping = {
        "float32": torch.float32,
        "fp32": torch.float32,
        "float16": torch.float16,
        "fp16": torch.float16,
        "bfloat16": torch.bfloat16,
        "bf16": torch.bfloat16,
    }
    return mapping.get(name.lower(), torch.float32)


class QwenEmbedder:
    """Lazy-loading Qwen3-Embedding implementation of the `Embedder` Protocol."""

    def __init__(
        self,
        model_name: str = "Qwen/Qwen3-Embedding-0.6B",
        device: str = "cuda",
        dtype: str = "float32",
        max_length: int = 1024,
        batch_size: int = 4,
        query_instruction: str = (
            "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:"
        ),
    ) -> None:
        self.model_name = model_name
        if device.startswith("cuda") and not torch.cuda.is_available():
            logger.warning("CUDA requested but unavailable; falling back to CPU.")
            device = "cpu"
        self.device = device
        self.dtype_name = dtype
        self.dtype = _resolve_dtype(dtype)
        self.max_length = max_length
        self.batch_size = batch_size
        self.query_instruction = query_instruction

        self._tokenizer: AutoTokenizer | None = None
        self._model: AutoModel | None = None

    def _ensure_loaded(self) -> tuple[AutoTokenizer, AutoModel]:
        """Load tokenizer and model weights only on the first embed call."""
        if self._tokenizer is None or self._model is None:
            self._tokenizer = AutoTokenizer.from_pretrained(self.model_name, padding_side="left")
            self._model = AutoModel.from_pretrained(self.model_name, dtype=self.dtype)
            self._model.to(self.device)
            self._model.eval()
        return self._tokenizer, self._model

    @torch.inference_mode()
    def _encode(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.empty((0, 0), dtype=np.float32)
        tokenizer, model = self._ensure_loaded()

        # Sort by length so short sections do not get padded to 1024 tokens in a mixed batch.
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
        sorted_texts = [texts[i] for i in order]
        batches: list[np.ndarray] = []

        for start in range(0, len(sorted_texts), self.batch_size):
            batch = sorted_texts[start : start + self.batch_size]
            encoded = tokenizer(
                batch,
                padding=True,
                truncation=True,
                max_length=self.max_length,
                return_tensors="pt",
            ).to(self.device)
            outputs = model(**encoded)
            pooled = _last_token_pool(outputs.last_hidden_state, encoded["attention_mask"])
            normalized = F.normalize(pooled.float(), p=2, dim=1)
            batches.append(normalized.cpu().numpy().astype(np.float32))

        stacked = np.vstack(batches)
        restored = np.empty_like(stacked)
        for sorted_pos, orig_idx in enumerate(order):
            restored[orig_idx] = stacked[sorted_pos]
        return restored

    def embed_documents(self, texts: list[str]) -> np.ndarray:
        """Embed historical section texts with NO instruction prefix."""
        return self._encode(texts)

    def embed_query(self, text: str) -> np.ndarray:
        """Embed a single query with the official Qwen3 retrieval instruction."""
        prefixed = f"{self.query_instruction} {text}" if self.query_instruction else text
        return self._encode([prefixed])[0]
