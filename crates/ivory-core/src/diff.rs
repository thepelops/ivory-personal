use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffType {
    Added,
    Removed,
    Unchanged,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    #[serde(rename = "type")]
    pub kind: DiffType,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_line_number: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_line_number: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffSummary {
    pub added_count: usize,
    pub removed_count: usize,
    pub lines: Vec<DiffLine>,
}

/// Computes longest common subsequence line diff between two texts.
/// Mirrors `src/utils/textDiff.ts` output while running off the JS main thread.
pub fn compute_line_diff(old_text: &str, new_text: &str) -> DiffSummary {
    let old_lines: Vec<&str> = if old_text.is_empty() {
        Vec::new()
    } else {
        old_text.split('\n').collect()
    };
    let new_lines: Vec<&str> = if new_text.is_empty() {
        Vec::new()
    } else {
        new_text.split('\n').collect()
    };

    let m = old_lines.len();
    let n = new_lines.len();

    if m == 0 && n == 0 {
        return DiffSummary {
            added_count: 0,
            removed_count: 0,
            lines: Vec::new(),
        };
    }

    // Flat contiguous DP table avoids Vec<Vec<_>> allocation overhead.
    let stride = n + 1;
    let mut dp = vec![0u32; (m + 1) * stride];

    for i in 0..m {
        let row = i * stride;
        let next_row = (i + 1) * stride;
        let old_line = old_lines[i];
        for j in 0..n {
            if old_line == new_lines[j] {
                dp[next_row + j + 1] = dp[row + j] + 1;
            } else {
                let up = dp[row + j + 1];
                let left = dp[next_row + j];
                dp[next_row + j + 1] = up.max(left);
            }
        }
    }

    let mut lines = Vec::with_capacity(m + n);
    let mut i = m;
    let mut j = n;
    let mut added_count = 0usize;
    let mut removed_count = 0usize;

    while i > 0 || j > 0 {
        if i > 0 && j > 0 && old_lines[i - 1] == new_lines[j - 1] {
            lines.push(DiffLine {
                kind: DiffType::Unchanged,
                value: old_lines[i - 1].to_string(),
                old_line_number: Some(i),
                new_line_number: Some(j),
            });
            i -= 1;
            j -= 1;
        } else if j > 0 && (i == 0 || dp[i * stride + (j - 1)] >= dp[(i - 1) * stride + j]) {
            lines.push(DiffLine {
                kind: DiffType::Added,
                value: new_lines[j - 1].to_string(),
                old_line_number: None,
                new_line_number: Some(j),
            });
            added_count += 1;
            j -= 1;
        } else {
            lines.push(DiffLine {
                kind: DiffType::Removed,
                value: old_lines[i - 1].to_string(),
                old_line_number: Some(i),
                new_line_number: None,
            });
            removed_count += 1;
            i -= 1;
        }
    }

    lines.reverse();
    DiffSummary {
        added_count,
        removed_count,
        lines,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_inputs() {
        let diff = compute_line_diff("", "");
        assert_eq!(diff.added_count, 0);
        assert_eq!(diff.removed_count, 0);
        assert!(diff.lines.is_empty());
    }

    #[test]
    fn identical_inputs() {
        let diff = compute_line_diff("Merhaba\nDünya", "Merhaba\nDünya");
        assert_eq!(diff.added_count, 0);
        assert_eq!(diff.removed_count, 0);
        assert_eq!(diff.lines.len(), 2);
        assert_eq!(diff.lines[0].kind, DiffType::Unchanged);
        assert_eq!(diff.lines[1].old_line_number, Some(2));
        assert_eq!(diff.lines[1].new_line_number, Some(2));
    }

    #[test]
    fn added_and_removed_turkish_lines() {
        let old = "Başlık\nEski satır\nSabit";
        let new = "Başlık\nYeni satır\nEkstra satır\nSabit";
        let diff = compute_line_diff(old, new);
        assert_eq!(diff.removed_count, 1);
        assert_eq!(diff.added_count, 2);
        assert_eq!(diff.lines[0].kind, DiffType::Unchanged);
        assert!(diff.lines.iter().any(|l| l.kind == DiffType::Removed && l.value == "Eski satır"));
        assert!(diff.lines.iter().any(|l| l.kind == DiffType::Added && l.value == "Ekstra satır"));
    }
}
