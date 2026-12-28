use std::collections::HashSet;

const SYNONYMS: &[(&str, &[&str])] = &[
    ("araba", &["arac", "tasit", "otomobil", "yakit", "benzin", "motor"]),
    ("arac", &["araba", "tasit", "otomobil", "yakit"]),
    ("pasta", &["kek", "borek", "tatli", "tarif", "firin", "pisir", "yemek"]),
    ("kek", &["pasta", "tatli", "tarif", "firin", "pisir"]),
    ("yemek", &["tarif", "mutfak", "kahvalti", "aksam", "ogle", "pisir", "lezzet"]),
    ("para", &["butce", "finans", "nakit", "fiyat", "maliyet", "harcama", "gider", "gelir"]),
    ("butce", &["para", "finans", "hesap", "harcama", "gider", "gelir", "masraf"]),
    ("kod", &["yazilim", "program", "gelistirici", "developer", "script", "kodlama"]),
    ("yazilim", &["kod", "program", "uygulama", "app", "developer", "script"]),
    ("gorev", &["todo", "yapilacak", "is", "kanban", "madde", "checklist"]),
    ("hata", &["sorun", "problem", "bug", "aksaklik", "cozum"]),
    ("guvenlik", &["sifre", "parola", "kilit", "crypto", "gizli", "koruma"]),
    ("sifre", &["parola", "kilit", "guvenlik", "pin", "key"]),
    ("not", &["defter", "sayfa", "karalama", "metin", "yazi"]),
    ("kitap", &["defter", "okuma", "roman", "sayfa", "kutuphane"]),
];

const SUFFIXES: &[&str] = &[
    "lerden", "lardan", "lerinin", "larinin",
    "lerin", "larin", "lerde", "larda", "lere", "lara",
    "den", "dan", "ten", "tan",
    "nin", "nin", "nun", "nun",
    "in", "un",
    "de", "da", "te", "ta",
    "ye", "ya", "e", "a",
    "i", "u",
    "lik", "luk",
    "ler", "lar",
    "ci", "cu",
];

/// Folds Turkish diacritics into ASCII lowercase and replaces punctuation with spaces.
pub fn fold_turkish(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        let mapped = match ch {
            'ğ' | 'Ğ' => 'g',
            'ü' | 'Ü' => 'u',
            'ş' | 'Ş' => 's',
            'ı' | 'I' | 'İ' | 'i' => 'i',
            'ö' | 'Ö' => 'o',
            'ç' | 'Ç' => 'c',
            c if c.is_ascii_alphanumeric() => c.to_ascii_lowercase(),
            c if c.is_whitespace() => ' ',
            _ => ' ',
        };
        out.push(mapped);
    }
    out.trim().to_string()
}

/// Light Turkish suffix stemmer operating on already-folded ASCII tokens.
pub fn stem_token(token: &str) -> &str {
    if token.len() <= 3 {
        return token;
    }
    for s in SUFFIXES {
        if token.ends_with(s) && token.len().saturating_sub(s.len()) >= 3 {
            return &token[..token.len() - s.len()];
        }
    }
    token
}

fn synonyms_for(key: &str) -> Option<&'static [&'static str]> {
    SYNONYMS.iter().find(|(k, _)| *k == key).map(|(_, list)| *list)
}

/// Tokenizes and expands words with Turkish stems and offline synonyms.
pub fn expand_tokens(text: &str) -> HashSet<String> {
    let clean = fold_turkish(text);
    let mut result = HashSet::new();

    for raw in clean.split_whitespace() {
        let stem = stem_token(raw);
        result.insert(raw.to_string());
        result.insert(stem.to_string());

        if let Some(syns) = synonyms_for(raw).or_else(|| synonyms_for(stem)) {
            for s in syns {
                result.insert((*s).to_string());
                result.insert(stem_token(s).to_string());
            }
        }
    }

    result
}

/// Computes semantic similarity score between query and document text (0.0..=1.0).
pub fn semantic_score(query: &str, doc_text: &str) -> f64 {
    if query.is_empty() || doc_text.is_empty() {
        return 0.0;
    }

    let query_tokens = expand_tokens(query);
    let doc_tokens = expand_tokens(doc_text);
    if query_tokens.is_empty() || doc_tokens.is_empty() {
        return 0.0;
    }

    let mut matches = 0.0f64;
    for q in &query_tokens {
        if doc_tokens.contains(q) {
            matches += 1.5;
        } else if doc_tokens.iter().any(|d| d.starts_with(q) || q.starts_with(d)) {
            matches += 0.8;
        }
    }

    let denom = ((query_tokens.len() * doc_tokens.len()) as f64).sqrt();
    if denom == 0.0 {
        0.0
    } else {
        (matches / denom).min(1.0)
    }
}

/// Builds a sanitized FTS5 prefix/OR query string including Turkish synonym expansions.
/// Returns `None` if no alphanumeric tokens remain.
pub fn build_fts_query(raw_query: &str) -> Option<String> {
    let tokens = expand_tokens(raw_query);
    if tokens.is_empty() {
        return None;
    }

    let mut parts: Vec<String> = tokens
        .into_iter()
        .filter(|t| t.len() >= 2 && t.chars().all(|c| c.is_ascii_alphanumeric()))
        .collect();
    parts.sort();
    parts.truncate(24);

    if parts.is_empty() {
        None
    } else {
        Some(
            parts
                .into_iter()
                .map(|t| format!("\"{t}\"*"))
                .collect::<Vec<_>>()
                .join(" OR "),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_turkish_characters() {
        assert_eq!(fold_turkish("İstanbul Şeker Çalışma!"), "istanbul seker calisma");
        assert_eq!(fold_turkish("Bütçe / 2026 - Öğün"), "butce   2026   ogun");
    }

    #[test]
    fn stems_common_turkish_suffixes() {
        assert_eq!(stem_token("notlardan"), "not");
        assert_eq!(stem_token("kitaplar"), "kitap");
    }

    #[test]
    fn matches_synonyms_semantically() {
        let s = semantic_score("araba", "Otomobil bakım ve yakıt listesi");
        assert!(s > 0.25, "expected positive synonym score, got {s}");
        let s2 = semantic_score("para", "Aylık bütçe ve harcama planı");
        assert!(s2 > 0.25, "expected positive budget synonym score, got {s2}");
    }

    #[test]
    fn sanitizes_fts_query() {
        let q = build_fts_query("araba:* \"test\"").expect("query");
        assert!(q.contains("\"araba\"*"));
        assert!(q.contains("\"otomobil\"*"));
        assert!(!q.contains(':'));
    }
}
