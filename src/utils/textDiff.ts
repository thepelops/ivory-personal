export type DiffType = 'added' | 'removed' | 'unchanged';

export interface DiffLine {
  type: DiffType;
  value: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface DiffSummary {
  addedCount: number;
  removedCount: number;
  lines: DiffLine[];
}

/**
 * Computes longest common subsequence line diff between two texts.
 * Pure TypeScript, fast and robust for offline markdown note comparison.
 */
export function computeLineDiff(oldText: string, newText: string): DiffSummary {
  const oldLines = oldText ? oldText.split('\n') : [];
  const newLines = newText ? newText.split('\n') : [];

  const m = oldLines.length;
  const n = newLines.length;

  if (m === 0 && n === 0) {
    return { addedCount: 0, removedCount: 0, lines: [] };
  }

  // DP table for LCS
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      if (oldLines[i] === newLines[j]) {
        dp[i + 1][j + 1] = dp[i][j] + 1;
      } else {
        dp[i + 1][j + 1] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = m;
  let j = n;
  let addedCount = 0;
  let removedCount = 0;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      result.unshift({
        type: 'unchanged',
        value: oldLines[i - 1],
        oldLineNumber: i,
        newLineNumber: j,
      });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.unshift({
        type: 'added',
        value: newLines[j - 1],
        newLineNumber: j,
      });
      addedCount++;
      j--;
    } else if (i > 0) {
      result.unshift({
        type: 'removed',
        value: oldLines[i - 1],
        oldLineNumber: i,
      });
      removedCount++;
      i--;
    }
  }

  return { addedCount, removedCount, lines: result };
}
