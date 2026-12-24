use std::path::Path;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::search::{build_fts_query, fold_turkish, semantic_score};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchIndexDoc {
    pub id: String,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub is_locked: bool,
    #[serde(default)]
    pub is_trashed: bool,
    #[serde(default)]
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    pub score: f64,
    pub exact: bool,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub indexed_count: usize,
    pub db_path: String,
}

pub struct IvoryIndexDb {
    conn: Connection,
    db_path: String,
}

impl IvoryIndexDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("SQLite dizini oluşturulamadı: {e}"))?;
        }
        let conn = Connection::open(path)
            .map_err(|e| format!("SQLite veritabanı açılamadı: {e}"))?;
        let db = Self {
            conn,
            db_path: path.to_string_lossy().to_string(),
        };
        db.configure_and_migrate()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Bellek içi SQLite açılamadı: {e}"))?;
        let db = Self {
            conn,
            db_path: ":memory:".to_string(),
        };
        db.configure_and_migrate()?;
        Ok(db)
    }

    fn configure_and_migrate(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = NORMAL;
                PRAGMA temp_store = MEMORY;

                CREATE TABLE IF NOT EXISTS notes_meta (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    content_preview TEXT NOT NULL,
                    tags_text TEXT NOT NULL,
                    folded_title TEXT NOT NULL,
                    folded_content TEXT NOT NULL,
                    folded_tags TEXT NOT NULL,
                    is_locked INTEGER NOT NULL DEFAULT 0,
                    is_trashed INTEGER NOT NULL DEFAULT 0,
                    updated_at INTEGER NOT NULL DEFAULT 0
                );

                CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                    id UNINDEXED,
                    folded_title,
                    folded_content,
                    folded_tags
                );
                ",
            )
            .map_err(|e| format!("SQLite şema hazırlanamadı: {e}"))
    }

    /// Replaces the local search index atomically in a single WAL transaction.
    /// Locked notes never store plaintext content in SQLite or FTS5.
    pub fn sync_notes(&mut self, docs: &[SearchIndexDoc]) -> Result<IndexStats, String> {
        let tx = self
            .conn
            .transaction()
            .map_err(|e| format!("SQLite transaction başlatılamadı: {e}"))?;

        tx.execute("DELETE FROM notes_meta", [])
            .map_err(|e| format!("notes_meta temizlenemedi: {e}"))?;
        tx.execute("DELETE FROM notes_fts", [])
            .map_err(|e| format!("notes_fts temizlenemedi: {e}"))?;

        let mut indexed_count = 0usize;
        {
            let mut meta_stmt = tx
                .prepare(
                    "INSERT INTO notes_meta (
                        id, title, content_preview, tags_text,
                        folded_title, folded_content, folded_tags,
                        is_locked, is_trashed, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                )
                .map_err(|e| format!("meta insert hazırlanamadı: {e}"))?;

            let mut fts_stmt = tx
                .prepare(
                    "INSERT INTO notes_fts (id, folded_title, folded_content, folded_tags)
                     VALUES (?1, ?2, ?3, ?4)",
                )
                .map_err(|e| format!("fts insert hazırlanamadı: {e}"))?;

            for doc in docs {
                if doc.is_trashed {
                    continue;
                }
                let tags_text = doc.tags.join(" ");
                let safe_content = if doc.is_locked { "" } else { doc.content.as_str() };
                let preview = build_preview(safe_content, doc.is_locked);
                let folded_title = fold_turkish(&doc.title);
                let folded_content = fold_turkish(safe_content);
                let folded_tags = fold_turkish(&tags_text);

                meta_stmt
                    .execute(params![
                        doc.id,
                        doc.title,
                        preview,
                        tags_text,
                        folded_title,
                        folded_content,
                        folded_tags,
                        if doc.is_locked { 1i64 } else { 0i64 },
                        if doc.is_trashed { 1i64 } else { 0i64 },
                        doc.updated_at,
                    ])
                    .map_err(|e| format!("meta insert hatası: {e}"))?;

                fts_stmt
                    .execute(params![doc.id, folded_title, folded_content, folded_tags])
                    .map_err(|e| format!("fts insert hatası: {e}"))?;

                indexed_count += 1;
            }
        }

        tx.commit()
            .map_err(|e| format!("SQLite transaction commit hatası: {e}"))?;

        Ok(IndexStats {
            indexed_count,
            db_path: self.db_path.clone(),
        })
    }

    /// Searches indexed notes using FTS5 candidate retrieval + exact & Turkish semantic scoring.
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>, String> {
        let trimmed = query.trim();
        if trimmed.is_empty() || limit == 0 {
            return Ok(Vec::new());
        }

        let folded_q = fold_turkish(trimmed);
        let raw_q_lower = trimmed.to_lowercase();
        let mut hits: Vec<SearchHit> = Vec::new();

        // Try FTS5 first for fast candidate narrowing.
        let mut rows_data: Vec<(String, String, String, String, String, String, i64, i64)> =
            Vec::new();

        if let Some(fts_q) = build_fts_query(trimmed) {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT m.id, m.title, m.content_preview, m.folded_title, m.folded_content,
                            m.folded_tags, m.is_locked, m.updated_at
                     FROM notes_fts f
                     JOIN notes_meta m ON m.id = f.id
                     WHERE notes_fts MATCH ?1 AND m.is_trashed = 0
                     LIMIT 250",
                )
                .map_err(|e| format!("FTS sorgusu hazırlanamadı: {e}"))?;

            let mapped = stmt
                .query_map(params![fts_q], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, i64>(6)?,
                        row.get::<_, i64>(7)?,
                    ))
                })
                .map_err(|e| format!("FTS sorgusu çalıştırılamadı: {e}"))?;

            for item in mapped {
                rows_data.push(item.map_err(|e| format!("FTS satır hatası: {e}"))?);
            }
        }

        // Fallback scan for short 1-char queries or substring matches missed by token FTS.
        if rows_data.is_empty() && !folded_q.is_empty() {
            let like_pat = format!("%{folded_q}%");
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT id, title, content_preview, folded_title, folded_content,
                            folded_tags, is_locked, updated_at
                     FROM notes_meta
                     WHERE is_trashed = 0
                       AND (folded_title LIKE ?1 OR folded_content LIKE ?1 OR folded_tags LIKE ?1)
                     LIMIT 250",
                )
                .map_err(|e| format!("Fallback sorgusu hazırlanamadı: {e}"))?;

            let mapped = stmt
                .query_map(params![like_pat], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, i64>(6)?,
                        row.get::<_, i64>(7)?,
                    ))
                })
                .map_err(|e| format!("Fallback sorgusu çalıştırılamadı: {e}"))?;

            for item in mapped {
                rows_data.push(item.map_err(|e| format!("Fallback satır hatası: {e}"))?);
            }
        }

        for (id, title, preview, folded_title, folded_content, folded_tags, is_locked, _updated_at) in
            rows_data
        {
            let title_exact = title.to_lowercase().contains(&raw_q_lower)
                || (!folded_q.is_empty() && folded_title.contains(&folded_q));
            let content_exact = is_locked == 0
                && !folded_q.is_empty()
                && folded_content.contains(&folded_q);
            let exact = title_exact || content_exact;

            let title_score = semantic_score(trimmed, &folded_title);
            let content_score = if is_locked == 0 {
                semantic_score(trimmed, &folded_content)
            } else {
                0.0
            };
            let tags_score = semantic_score(trimmed, &folded_tags);
            let semantic = title_score * 0.5 + content_score * 0.35 + tags_score * 0.15;

            if exact || semantic > 0.12 {
                let score = if exact {
                    1.0 + if title_exact { 0.5 } else { 0.0 } + semantic
                } else {
                    semantic
                };
                hits.push(SearchHit {
                    id,
                    score,
                    exact,
                    snippet: preview,
                });
            }
        }

        hits.sort_by(|a, b| {
            b.exact
                .cmp(&a.exact)
                .then_with(|| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal))
        });
        hits.truncate(limit);
        Ok(hits)
    }
}

fn build_preview(content: &str, is_locked: bool) -> String {
    if is_locked {
        return "🔒 Bu not kilitli".to_string();
    }
    let cleaned: String = content
        .chars()
        .take(120)
        .map(|c| match c {
            '#' | '*' | '`' | '\n' | '\r' => ' ',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if trimmed.is_empty() {
        "İçerik yok".to_string()
    } else {
        trimmed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_docs() -> Vec<SearchIndexDoc> {
        vec![
            SearchIndexDoc {
                id: "n1".into(),
                title: "Aylık Bütçe Planı".into(),
                content: "Kira, fatura ve market harcamaları".into(),
                tags: vec!["finans".into()],
                is_locked: false,
                is_trashed: false,
                updated_at: 100,
            },
            SearchIndexDoc {
                id: "n2".into(),
                title: "Gizli Not".into(),
                content: "çokgizliparola123".into(),
                tags: vec![],
                is_locked: true,
                is_trashed: false,
                updated_at: 200,
            },
            SearchIndexDoc {
                id: "n3".into(),
                title: "Eski Araba Notu".into(),
                content: "Otomobil bakım ve yakıt".into(),
                tags: vec![],
                is_locked: false,
                is_trashed: true,
                updated_at: 300,
            },
            SearchIndexDoc {
                id: "n4".into(),
                title: "Otomobil Bakım".into(),
                content: "Motor yağı ve lastik kontrolü".into(),
                tags: vec!["arac".into()],
                is_locked: false,
                is_trashed: false,
                updated_at: 400,
            },
        ]
    }

    #[test]
    fn sync_excludes_trashed_and_locked_content() {
        let mut db = IvoryIndexDb::open_in_memory().expect("db");
        let stats = db.sync_notes(&sample_docs()).expect("sync");
        assert_eq!(stats.indexed_count, 3);

        // Locked note content must never be searchable or leaked
        let secret = db.search("çokgizliparola123", 10).expect("search");
        assert!(secret.is_empty());

        // Locked note title remains searchable with safe preview
        let locked_by_title = db.search("Gizli", 10).expect("search");
        assert_eq!(locked_by_title.len(), 1);
        assert_eq!(locked_by_title[0].id, "n2");
        assert_eq!(locked_by_title[0].snippet, "🔒 Bu not kilitli");
    }

    #[test]
    fn turkish_semantic_fts_search_works() {
        let mut db = IvoryIndexDb::open_in_memory().expect("db");
        db.sync_notes(&sample_docs()).expect("sync");

        let hits = db.search("araba", 10).expect("search");
        assert!(!hits.is_empty());
        assert_eq!(hits[0].id, "n4");
        assert!(!hits.iter().any(|h| h.id == "n3")); // trashed excluded

        let money = db.search("para", 10).expect("search");
        assert!(!money.is_empty());
        assert_eq!(money[0].id, "n1");
    }
}
