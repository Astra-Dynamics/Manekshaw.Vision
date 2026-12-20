import fs from 'node:fs/promises';
import path from 'node:path';
import {
  areSameSourceNearDuplicates,
  clusterFeedItems,
  computeItemIdentity,
  computeSnippetSimHash,
  type ClusterableItem,
} from '../src/lib/feedUtils';
import { getSourceById } from '../src/lib/newsSources';

type PairLabel = 'same-source-retitled' | 'syndicated' | 'hard-negative';

interface EvalArticle {
  sourceId: string;
  title: string;
  summary: string;
  link: string;
  publishedAt: string;
  guid?: string;
}

interface EvalPair {
  id: string;
  label: PairLabel;
  expectedMerge: boolean;
  notes?: string;
  a: EvalArticle;
  b: EvalArticle;
}

function predictPairMerge(pair: EvalPair): boolean {
  const simA = computeSnippetSimHash(pair.a.summary);
  const simB = computeSnippetSimHash(pair.b.summary);
  const idA = computeItemIdentity({
    sourceId: pair.a.sourceId,
    canonicalUrl: pair.a.link,
    guid: pair.a.guid,
    title: pair.a.title,
  });
  const idB = computeItemIdentity({
    sourceId: pair.b.sourceId,
    canonicalUrl: pair.b.link,
    guid: pair.b.guid,
    title: pair.b.title,
  });

  if (pair.a.sourceId === pair.b.sourceId) {
    return areSameSourceNearDuplicates(
      {
        title: pair.a.title,
        publishedAt: pair.a.publishedAt,
        snippetSimhash: simA,
        identityKey: idA.identityKey,
      },
      {
        title: pair.b.title,
        publishedAt: pair.b.publishedAt,
        snippetSimhash: simB,
        identityKey: idB.identityKey,
      }
    );
  }

  const srcA = getSourceById(pair.a.sourceId);
  const srcB = getSourceById(pair.b.sourceId);
  const items: ClusterableItem[] = [
    {
      id: idA.id,
      title: pair.a.title,
      publishedAt: pair.a.publishedAt,
      sourceId: pair.a.sourceId,
      sourceName: srcA?.name || pair.a.sourceId,
      tier: srcA?.tier || 'media',
      canonicalUrl: pair.a.link,
      snippetSimhash: simA,
      identityKey: idA.identityKey,
    },
    {
      id: idB.id,
      title: pair.b.title,
      publishedAt: pair.b.publishedAt,
      sourceId: pair.b.sourceId,
      sourceName: srcB?.name || pair.b.sourceId,
      tier: srcB?.tier || 'media',
      canonicalUrl: pair.b.link,
      snippetSimhash: simB,
      identityKey: idB.identityKey,
    },
  ];
  const clustered = clusterFeedItems(items, 0.58, 2);
  return clustered.length === 1;
}

async function main() {
  const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/dedupe-eval.json');
  const raw = await fs.readFile(fixturePath, 'utf8');
  const pairs = JSON.parse(raw) as EvalPair[];

  const counts: Record<PairLabel, { total: number; tp: number; fp: number; fn: number; tn: number }> = {
    'same-source-retitled': { total: 0, tp: 0, fp: 0, fn: 0, tn: 0 },
    syndicated: { total: 0, tp: 0, fp: 0, fn: 0, tn: 0 },
    'hard-negative': { total: 0, tp: 0, fp: 0, fn: 0, tn: 0 },
  };

  const errors: Array<{ id: string; label: PairLabel; expected: boolean; predicted: boolean; a: string; b: string }> = [];

  for (const pair of pairs) {
    const predicted = predictPairMerge(pair);
    const bucket = counts[pair.label];
    bucket.total++;
    if (pair.expectedMerge && predicted) bucket.tp++;
    else if (!pair.expectedMerge && predicted) {
      bucket.fp++;
      errors.push({ id: pair.id, label: pair.label, expected: pair.expectedMerge, predicted, a: pair.a.title, b: pair.b.title });
    } else if (pair.expectedMerge && !predicted) {
      bucket.fn++;
      errors.push({ id: pair.id, label: pair.label, expected: pair.expectedMerge, predicted, a: pair.a.title, b: pair.b.title });
    } else {
      bucket.tn++;
    }
  }

  let totalTp = 0;
  let totalFp = 0;
  let totalFn = 0;
  let totalTn = 0;
  for (const b of Object.values(counts)) {
    totalTp += b.tp;
    totalFp += b.fp;
    totalFn += b.fn;
    totalTn += b.tn;
  }

  const fmt = (n: number) => `${(n * 100).toFixed(1)}%`;
  const overallPrecision = totalTp + totalFp > 0 ? totalTp / (totalTp + totalFp) : 1;
  const overallRecall = totalTp + totalFn > 0 ? totalTp / (totalTp + totalFn) : 1;

  console.log(`=== Dedupe Evaluation (${pairs.length} pairs) ===`);
  for (const [label, b] of Object.entries(counts)) {
    if (label === 'hard-negative') {
      const specificity = b.total > 0 ? b.tn / b.total : 1;
      console.log(
        `  ${label.padEnd(22)} total=${b.total} TN=${b.tn} FP=${b.fp} specificity=${fmt(specificity)}`
      );
    } else {
      const recall = b.tp + b.fn > 0 ? b.tp / (b.tp + b.fn) : 1;
      const precision = b.tp + totalFp > 0 ? b.tp / (b.tp + totalFp) : 1;
      console.log(
        `  ${label.padEnd(22)} total=${b.total} TP=${b.tp} FN=${b.fn} recall=${fmt(recall)} (precision_vs_neg=${fmt(precision)})`
      );
    }
  }
  console.log(
    `  OVERALL                TP=${totalTp} FP=${totalFp} FN=${totalFn} TN=${totalTn} precision=${fmt(overallPrecision)} recall=${fmt(overallRecall)}`
  );

  if (errors.length > 0) {
    console.log('\nMisclassified pairs:');
    for (const err of errors) {
      console.log(`  [${err.id}] (${err.label}) expected=${err.expected} got=${err.predicted}`);
      console.log(`    A: ${err.a}`);
      console.log(`    B: ${err.b}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
