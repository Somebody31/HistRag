/**
 * Pure, dependency-free retrieval metrics and rank fusion helpers.
 * All metrics operate on a single query's ranked list of section IDs.
 */

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error(`Vector dimension mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Standard IR Recall@K: fraction of all expected relevant IDs found in top K.
 * Example: if 2 sections are expected and 1 is in top 3, Recall@3 = 0.5.
 */
export function recallAtK(rankedIds: string[], expected: Set<string>, k: number): number {
  if (expected.size === 0) return 0;
  const topK = rankedIds.slice(0, k);
  let hits = 0;
  const seen = new Set<string>();
  for (const id of topK) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (expected.has(id)) hits++;
  }
  return hits / expected.size;
}

/**
 * HitRate@K: 1 if at least one expected relevant ID appears in top K, else 0.
 */
export function hitRateAtK(rankedIds: string[], expected: Set<string>, k: number): number {
  const topK = rankedIds.slice(0, k);
  return topK.some((id) => expected.has(id)) ? 1 : 0;
}

/**
 * Reciprocal Rank@K: 1 / rank of the FIRST relevant ID within top K (1-indexed), else 0.
 */
export function reciprocalRankAtK(rankedIds: string[], expected: Set<string>, k: number): number {
  const limit = Math.min(k, rankedIds.length);
  for (let i = 0; i < limit; i++) {
    if (expected.has(rankedIds[i])) {
      return 1 / (i + 1);
    }
  }
  return 0;
}

/**
 * Normalized Discounted Cumulative Gain (binary relevance)@K.
 * DCG@K  = sum_{i=0..k-1} rel_i / log2(i + 2)
 * IDCG@K = sum_{i=0..min(k, |expected|)-1} 1 / log2(i + 2)
 */
export function ndcgAtK(rankedIds: string[], expected: Set<string>, k: number): number {
  if (expected.size === 0) return 0;
  let dcg = 0;
  const limit = Math.min(k, rankedIds.length);
  const seen = new Set<string>();
  for (let i = 0; i < limit; i++) {
    const id = rankedIds[i];
    if (seen.has(id)) continue;
    seen.add(id);
    if (expected.has(id)) {
      dcg += 1 / Math.log2(i + 2);
    }
  }
  let idcg = 0;
  const idealCount = Math.min(k, expected.size);
  for (let i = 0; i < idealCount; i++) {
    idcg += 1 / Math.log2(i + 2);
  }
  return idcg === 0 ? 0 : dcg / idcg;
}

export interface ScoredId {
  id: string;
  score: number;
}

/**
 * Reciprocal Rank Fusion (RRF): combines multiple ranked lists without needing
 * scores to be on the same scale.
 *   score(d) = sum_list( weight / (kRrf + rank_1_indexed(d)) )
 */
export function reciprocalRankFusion(
  lists: Array<{ ids: string[]; weight?: number }>,
  kRrf = 60,
): ScoredId[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    const w = list.weight ?? 1;
    const seen = new Set<string>();
    for (let i = 0; i < list.ids.length; i++) {
      const id = list.ids[i];
      if (seen.has(id)) continue;
      seen.add(id);
      const contrib = w / (kRrf + i + 1);
      scores.set(id, (scores.get(id) ?? 0) + contrib);
    }
  }
  return Array.from(scores.entries())
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Min-max weighted fusion over raw scores from two systems.
 * Each list is independently scaled to [0, 1] over the candidate union/list before weighting.
 */
export function weightedScoreFusion(
  denseScores: ScoredId[],
  bm25Scores: ScoredId[],
  denseWeight: number,
): ScoredId[] {
  const normalize = (items: ScoredId[]): Map<string, number> => {
    const map = new Map<string, number>();
    if (items.length === 0) return map;
    let min = Infinity;
    let max = -Infinity;
    for (const it of items) {
      if (it.score < min) min = it.score;
      if (it.score > max) max = it.score;
    }
    const span = max - min;
    for (const it of items) {
      map.set(it.id, span > 0 ? (it.score - min) / span : 0);
    }
    return map;
  };

  const dMap = normalize(denseScores);
  const bMap = normalize(bm25Scores);
  const allIds = new Set<string>([...dMap.keys(), ...bMap.keys()]);
  const bm25Weight = 1 - denseWeight;

  const fused: ScoredId[] = [];
  for (const id of allIds) {
    const score = denseWeight * (dMap.get(id) ?? 0) + bm25Weight * (bMap.get(id) ?? 0);
    fused.push({ id, score });
  }
  return fused.sort((a, b) => b.score - a.score);
}

export interface EvalSummary {
  queries: number;
  recallAt1: number;
  recallAt3: number;
  recallAt5: number;
  hitRateAt1: number;
  hitRateAt3: number;
  hitRateAt5: number;
  mrrAt5: number;
  ndcgAt5: number;
}

export function averageMetrics(perQuery: Array<Omit<EvalSummary, "queries">>): EvalSummary {
  const n = perQuery.length;
  if (n === 0) {
    return {
      queries: 0,
      recallAt1: 0,
      recallAt3: 0,
      recallAt5: 0,
      hitRateAt1: 0,
      hitRateAt3: 0,
      hitRateAt5: 0,
      mrrAt5: 0,
      ndcgAt5: 0,
    };
  }
  const sum = perQuery.reduce(
    (acc, m) => ({
      recallAt1: acc.recallAt1 + m.recallAt1,
      recallAt3: acc.recallAt3 + m.recallAt3,
      recallAt5: acc.recallAt5 + m.recallAt5,
      hitRateAt1: acc.hitRateAt1 + m.hitRateAt1,
      hitRateAt3: acc.hitRateAt3 + m.hitRateAt3,
      hitRateAt5: acc.hitRateAt5 + m.hitRateAt5,
      mrrAt5: acc.mrrAt5 + m.mrrAt5,
      ndcgAt5: acc.ndcgAt5 + m.ndcgAt5,
    }),
    {
      recallAt1: 0,
      recallAt3: 0,
      recallAt5: 0,
      hitRateAt1: 0,
      hitRateAt3: 0,
      hitRateAt5: 0,
      mrrAt5: 0,
      ndcgAt5: 0,
    },
  );
  return {
    queries: n,
    recallAt1: sum.recallAt1 / n,
    recallAt3: sum.recallAt3 / n,
    recallAt5: sum.recallAt5 / n,
    hitRateAt1: sum.hitRateAt1 / n,
    hitRateAt3: sum.hitRateAt3 / n,
    hitRateAt5: sum.hitRateAt5 / n,
    mrrAt5: sum.mrrAt5 / n,
    ndcgAt5: sum.ndcgAt5 / n,
  };
}
