"""SQLite vector store backing the disposable `storage/index.db` file.

Uses Python's built-in `sqlite3` with two simple tables (`documents`, `sections`).
Embeddings are stored as raw `float32` bytes (BLOB) so loading them into NumPy is instant.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path

import numpy as np

from backend.core.types import (
    HistoricalDoc,
    HistoricalDocSummary,
    SectionRecord,
    SectionVectorRow,
)

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS documents (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  doc_type   TEXT NOT NULL,
  source     TEXT NOT NULL,
  filename   TEXT,
  metadata   TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sections (
  id            TEXT PRIMARY KEY,
  doc_id        TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_title TEXT NOT NULL,
  content       TEXT NOT NULL,
  position      INTEGER NOT NULL,
  embedding     BLOB,
  metadata      TEXT NOT NULL DEFAULT '{}'
);
"""


def _vec_to_blob(vec: np.ndarray | list[float] | None) -> bytes | None:
    if vec is None:
        return None
    arr = np.asarray(vec, dtype=np.float32)
    return arr.tobytes()


def _blob_to_vec(blob: bytes | None) -> np.ndarray:
    if not blob:
        return np.array([], dtype=np.float32)
    return np.frombuffer(blob, dtype=np.float32).copy()


class SQLiteStore:
    """Disposable SQLite index implementing the `Store` Protocol."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        # Lock + check_same_thread=False ensures concurrent FastAPI worker threads
        # never interleave queries on the shared SQLite connection.
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON;")
            self._conn.executescript(SCHEMA_SQL)
            self._conn.commit()

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        with self._lock:
            self._conn.close()

    def clear(self) -> None:
        """Delete all documents and sections (used before a clean `ingest` rebuild)."""
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM sections")
            self._conn.execute("DELETE FROM documents")

    def upsert_document(self, doc: HistoricalDoc, sections: list[SectionRecord]) -> None:
        """Insert or replace one document and all of its sections atomically."""
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO documents (id, title, doc_type, source, filename, metadata, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    doc_type = excluded.doc_type,
                    source = excluded.source,
                    filename = excluded.filename,
                    metadata = excluded.metadata,
                    created_at = excluded.created_at
                """,
                (
                    doc.id,
                    doc.title,
                    doc.doc_type,
                    doc.source,
                    doc.filename,
                    json.dumps(doc.metadata),
                    doc.created_at,
                ),
            )
            # Replace old sections for this document so edited docs do not leave orphans.
            self._conn.execute("DELETE FROM sections WHERE doc_id = ?", (doc.id,))
            self._conn.executemany(
                """
                INSERT INTO sections (id, doc_id, section_title, content, position, embedding, metadata)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        s.id,
                        doc.id,
                        s.section_title,
                        s.content,
                        s.position,
                        _vec_to_blob(s.embedding),
                        json.dumps(s.metadata),
                    )
                    for s in sections
                ],
            )

    def delete_document(self, doc_id: str) -> None:
        """Remove a document and cascade-delete all of its sections."""
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))

    def list_documents(self) -> list[HistoricalDocSummary]:
        """List all indexed documents with their section counts."""
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT d.id, d.title, d.doc_type, d.source, d.filename, d.created_at,
                       COUNT(s.id) AS section_count
                FROM documents d
                LEFT JOIN sections s ON s.doc_id = d.id
                GROUP BY d.id
                ORDER BY d.created_at DESC, d.title ASC
                """
            ).fetchall()
        return [
            HistoricalDocSummary(
                id=row["id"],
                title=row["title"],
                doc_type=row["doc_type"],
                source=row["source"],
                filename=row["filename"],
                section_count=int(row["section_count"]),
                created_at=row["created_at"],
            )
            for row in rows
        ]

    def get_all_sections_with_vectors(self) -> list[SectionVectorRow]:
        """Load every indexed section and its embedding vector into memory."""
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT s.id, s.doc_id, d.title AS doc_title, d.doc_type,
                       s.section_title, s.content, d.source, s.position,
                       s.metadata, s.embedding
                FROM sections s
                JOIN documents d ON d.id = s.doc_id
                ORDER BY d.id ASC, s.position ASC
                """
            ).fetchall()
        return [
            SectionVectorRow(
                id=row["id"],
                doc_id=row["doc_id"],
                doc_title=row["doc_title"],
                doc_type=row["doc_type"],
                section_title=row["section_title"],
                content=row["content"],
                source=row["source"],
                position=int(row["position"]),
                metadata=json.loads(row["metadata"] or "{}"),
                vector=_blob_to_vec(row["embedding"]),
            )
            for row in rows
        ]

    def section_count(self) -> int:
        """Return total number of indexed sections."""
        with self._lock:
            row = self._conn.execute("SELECT COUNT(*) AS n FROM sections").fetchone()
        return int(row["n"]) if row and row["n"] is not None else 0
