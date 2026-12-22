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

from backend.core.chunk import section_content_hash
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
        self._inode: int | None = None
        self._conn = self._open_connection()

    def _open_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(SCHEMA_SQL)
        conn.commit()
        try:
            self._inode = self.db_path.stat().st_ino
        except OSError:
            self._inode = None
        return conn

    def db_signature(self) -> tuple[int, int, int, int]:
        """Return `(inode, mtime_ns, size, data_version)` and reopen if DB file was replaced or unlinked."""
        with self._lock:
            try:
                st = self.db_path.stat()
                cur_inode, mtime_ns, size = st.st_ino, st.st_mtime_ns, st.st_size
            except OSError:
                cur_inode, mtime_ns, size = -1, -1, -1
            # Reopen whenever the DB file was replaced (different inode) OR unlinked from disk (`cur_inode == -1`).
            if self._inode is not None and cur_inode != self._inode:
                try:
                    self._conn.close()
                except Exception:
                    pass
                self._conn = self._open_connection()
                try:
                    st = self.db_path.stat()
                    cur_inode, mtime_ns, size = st.st_ino, st.st_mtime_ns, st.st_size
                except OSError:
                    cur_inode, mtime_ns, size = -1, -1, -1
            row = self._conn.execute("PRAGMA data_version").fetchone()
            data_ver = int(row[0]) if row else 0
            return (cur_inode, mtime_ns, size, data_ver)

    def get_section_revisions(self) -> dict[str, tuple[str, str, str]]:
        """Return `{section_id: (content_hash, doc_type, source)}` for every section currently in SQLite."""
        self.db_signature()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT s.id, s.section_title, s.content, d.doc_type, d.source
                FROM sections s
                JOIN documents d ON d.id = s.doc_id
                """
            ).fetchall()
        return {
            row["id"]: (section_content_hash(row["section_title"], row["content"]), row["doc_type"], row["source"])
            for row in rows
        }

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        with self._lock:
            self._conn.close()

    def clear(self) -> None:
        """Delete all documents and sections (used before a clean `ingest` rebuild)."""
        self.db_signature()
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM sections")
            self._conn.execute("DELETE FROM documents")

    def upsert_document(self, doc: HistoricalDoc, sections: list[SectionRecord]) -> None:
        """Insert or replace one document and all of its sections atomically."""
        self.db_signature()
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
        self.db_signature()
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))

    def list_documents(self) -> list[HistoricalDocSummary]:
        """List all indexed documents with their section counts."""
        self.db_signature()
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
        """Load every indexed section and its embedding vector into memory (merging doc-level metadata)."""
        self.db_signature()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT s.id, s.doc_id, d.title AS doc_title, d.doc_type,
                       s.section_title, s.content, d.source, s.position,
                       d.metadata AS doc_metadata, s.metadata, s.embedding
                FROM sections s
                JOIN documents d ON d.id = s.doc_id
                ORDER BY d.id ASC, s.position ASC
                """
            ).fetchall()
        results: list[SectionVectorRow] = []
        for row in rows:
            doc_meta = json.loads(row["doc_metadata"] or "{}")
            sec_meta = json.loads(row["metadata"] or "{}")
            merged_meta = {**doc_meta, **sec_meta} if isinstance(doc_meta, dict) and isinstance(sec_meta, dict) else {}
            results.append(
                SectionVectorRow(
                    id=row["id"],
                    doc_id=row["doc_id"],
                    doc_title=row["doc_title"],
                    doc_type=row["doc_type"],
                    section_title=row["section_title"],
                    content=row["content"],
                    source=row["source"],
                    position=int(row["position"]),
                    metadata=merged_meta,
                    vector=_blob_to_vec(row["embedding"]),
                )
            )
        return results

    def section_count(self) -> int:
        """Return total number of indexed sections."""
        self.db_signature()
        with self._lock:
            row = self._conn.execute("SELECT COUNT(*) AS n FROM sections").fetchone()
        return int(row["n"]) if row and row["n"] is not None else 0
