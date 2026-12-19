/**
 * Chunking strategies for comparing section-level vs fixed-size overlapping chunks.
 */

export interface CorpusItem {
  id: string;
  docId: string;
  docTitle: string;
  docType: string;
  sectionTitle: string;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface Chunk {
  chunkId: string;
  parentSectionId: string;
  docId: string;
  docTitle: string;
  sectionTitle: string;
  /** Full text used for indexing (includes section title context). */
  text: string;
}

/**
 * Strategy 1: Keep each historical section intact (1 chunk per section).
 */
export function chunkBySection(corpus: CorpusItem[]): Chunk[] {
  return corpus.map((item) => ({
    chunkId: item.id,
    parentSectionId: item.id,
    docId: item.docId,
    docTitle: item.docTitle,
    sectionTitle: item.sectionTitle,
    text: buildSectionText(item.docTitle, item.sectionTitle, item.content),
  }));
}

/**
 * Strategy 2: Fixed-size overlapping word chunks within each section.
 * Sections shorter than `chunkWords` stay as 1 chunk.
 */
export function chunkFixedWords(
  corpus: CorpusItem[],
  chunkWords = 180,
  overlapWords = 40,
): Chunk[] {
  if (overlapWords >= chunkWords) {
    throw new Error(`overlapWords (${overlapWords}) must be < chunkWords (${chunkWords})`);
  }
  const step = chunkWords - overlapWords;
  const chunks: Chunk[] = [];

  for (const item of corpus) {
    const words = item.content.trim().split(/\s+/).filter(Boolean);
    if (words.length <= chunkWords) {
      chunks.push({
        chunkId: item.id,
        parentSectionId: item.id,
        docId: item.docId,
        docTitle: item.docTitle,
        sectionTitle: item.sectionTitle,
        text: buildSectionText(item.docTitle, item.sectionTitle, item.content),
      });
      continue;
    }

    let idx = 0;
    let part = 0;
    while (idx < words.length) {
      const slice = words.slice(idx, idx + chunkWords).join(" ");
      chunks.push({
        chunkId: `${item.id}::c${part}`,
        parentSectionId: item.id,
        docId: item.docId,
        docTitle: item.docTitle,
        sectionTitle: item.sectionTitle,
        text: buildSectionText(item.docTitle, item.sectionTitle, slice),
      });
      if (idx + chunkWords >= words.length) break;
      idx += step;
      part++;
    }
  }
  return chunks;
}

function buildSectionText(docTitle: string, sectionTitle: string, content: string): string {
  const header = [docTitle.trim(), sectionTitle.trim()].filter(Boolean).join(" | ");
  const body = content.trim();
  return header ? `${header}\n\n${body}` : body;
}

/**
 * Collapse chunk-level ranked scores back to unique parent section IDs,
 * keeping each parent section's highest score (max-pool aggregation).
 */
export function aggregateToParentSections(
  chunkScores: Array<{ id: string; score: number }>,
  chunkToParent: Map<string, string>,
): Array<{ id: string; score: number }> {
  const bestByParent = new Map<string, number>();
  for (const item of chunkScores) {
    const parentId = chunkToParent.get(item.id) ?? item.id;
    const prev = bestByParent.get(parentId);
    if (prev === undefined || item.score > prev) {
      bestByParent.set(parentId, item.score);
    }
  }
  return Array.from(bestByParent.entries())
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score);
}
