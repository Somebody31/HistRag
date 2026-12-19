import type { ScoredId } from "./metrics.js";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "if", "in",
  "into", "is", "it", "no", "not", "of", "on", "or", "such", "that", "the",
  "their", "then", "there", "these", "they", "this", "to", "was", "will", "with",
  "from", "have", "has", "had", "were", "which", "who", "whom", "what", "when",
  "where", "how", "why", "can", "could", "should", "would", "shall", "may", "might",
  "do", "does", "did", "we", "our", "you", "your", "all", "any", "each", "also",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length > 1 && !STOPWORDS.has(tok));
}

export interface BM25Doc {
  id: string;
  text: string;
}

/**
 * Simple, readable Okapi BM25 lexical retriever (no black box).
 * IDF formula uses the non-negative Lucene/BM25+ form:
 *   idf(t) = ln((N - df + 0.5) / (df + 0.5) + 1)
 * Scoring sums over unique query terms (set-of-terms Okapi BM25).
 */
export class BM25Index {
  private readonly k1: number;
  private readonly b: number;
  private readonly docCount: number;
  private readonly avgDocLen: number;
  private readonly docIds: string[];
  private readonly docLens: number[];
  private readonly termFreqs: Array<Map<string, number>>;
  private readonly idf: Map<string, number>;

  constructor(docs: BM25Doc[], opts: { k1?: number; b?: number } = {}) {
    this.k1 = opts.k1 ?? 1.5;
    this.b = opts.b ?? 0.75;
    this.docCount = docs.length;
    this.docIds = [];
    this.docLens = [];
    this.termFreqs = [];

    const docFreq = new Map<string, number>();
    let totalLen = 0;

    for (const doc of docs) {
      const tokens = tokenize(doc.text);
      const tf = new Map<string, number>();
      for (const tok of tokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      for (const tok of tf.keys()) {
        docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
      }
      this.docIds.push(doc.id);
      this.docLens.push(tokens.length);
      this.termFreqs.push(tf);
      totalLen += tokens.length;
    }

    this.avgDocLen = this.docCount > 0 ? totalLen / this.docCount : 0;
    this.idf = new Map<string, number>();
    for (const [term, df] of docFreq.entries()) {
      this.idf.set(term, Math.log((this.docCount - df + 0.5) / (df + 0.5) + 1));
    }
  }

  search(query: string, topK = this.docCount): ScoredId[] {
    const queryTerms = new Set(tokenize(query));
    const results: ScoredId[] = [];
    if (queryTerms.size === 0 || this.avgDocLen === 0) {
      return this.docIds.slice(0, topK).map((id) => ({ id, score: 0 }));
    }

    for (let i = 0; i < this.docCount; i++) {
      const tfMap = this.termFreqs[i];
      const dl = this.docLens[i];
      const norm = this.k1 * (1 - this.b + this.b * (dl / this.avgDocLen));
      let score = 0;

      for (const term of queryTerms) {
        const tf = tfMap.get(term);
        if (!tf) continue;
        const termIdf = this.idf.get(term) ?? 0;
        score += termIdf * ((tf * (this.k1 + 1)) / (tf + norm));
      }

      results.push({ id: this.docIds[i], score });
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, topK);
  }
}
