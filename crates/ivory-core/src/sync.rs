use std::collections::HashMap;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::crypto::sha256_hex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeRecord {
    pub id: String,
    pub updated_at: f64,
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeOutput {
    pub merged: Vec<Value>,
    pub changed: Vec<Value>,
    pub added_count: usize,
    pub updated_count: usize,
}

/// Last-Write-Wins merge honoring deletion tombstones, preserving existing record order.
pub fn merge_lww_records(
    incoming: Vec<MergeRecord>,
    existing: Vec<MergeRecord>,
    deleted: &HashMap<String, f64>,
) -> MergeOutput {
    let mut order: Vec<String> = Vec::with_capacity(existing.len() + incoming.len());
    let mut map: HashMap<String, MergeRecord> = HashMap::with_capacity(existing.len() + incoming.len());

    for rec in existing {
        if !map.contains_key(&rec.id) {
            order.push(rec.id.clone());
        }
        map.insert(rec.id.clone(), rec);
    }

    let mut added_count = 0usize;
    let mut updated_count = 0usize;
    let mut changed: Vec<Value> = Vec::new();

    for rec in incoming {
        if rec.id.is_empty() || !rec.updated_at.is_finite() {
            continue;
        }
        if let Some(current) = map.get(&rec.id) {
            if rec.updated_at > current.updated_at {
                changed.push(rec.payload.clone());
                map.insert(rec.id.clone(), rec);
                updated_count += 1;
            }
        } else {
            if let Some(&deleted_at) = deleted.get(&rec.id) {
                if rec.updated_at <= deleted_at {
                    continue;
                }
            }
            order.push(rec.id.clone());
            changed.push(rec.payload.clone());
            map.insert(rec.id.clone(), rec);
            added_count += 1;
        }
    }

    let mut merged = Vec::with_capacity(order.len());
    for id in order {
        if let Some(rec) = map.remove(&id) {
            merged.push(rec.payload);
        }
    }

    MergeOutput {
        merged,
        changed,
        added_count,
        updated_count,
    }
}

/// Validates `assets/<64-hex-sha256>.<ext>` path (rejecting traversal) and verifies payload SHA-256.
pub fn verify_logo_asset_sha256(asset_path: &str, base64_data: &str) -> Option<Vec<u8>> {
    let rest = asset_path.strip_prefix("assets/")?;
    if rest.contains('/') || rest.contains('\\') || rest.contains("..") {
        return None;
    }
    let (hash_part, ext_part) = rest.split_once('.')?;
    if hash_part.len() != 64 || !hash_part.chars().all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c)) {
        return None;
    }
    if ext_part.is_empty()
        || ext_part.len() > 8
        || !ext_part
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
    {
        return None;
    }

    let raw = STANDARD.decode(base64_data.trim()).ok()?;
    if raw.is_empty() {
        return None;
    }
    let actual = sha256_hex(&raw);
    if actual != hash_part {
        return None;
    }
    Some(raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn merges_lww_and_respects_tombstones() {
        let existing = vec![
            MergeRecord { id: "a".into(), updated_at: 10.0, payload: json!({"id": "a", "v": 1}) },
            MergeRecord { id: "b".into(), updated_at: 20.0, payload: json!({"id": "b", "v": 1}) },
        ];
        let incoming = vec![
            MergeRecord { id: "a".into(), updated_at: 15.0, payload: json!({"id": "a", "v": 2}) }, // update
            MergeRecord { id: "b".into(), updated_at: 5.0, payload: json!({"id": "b", "v": 0}) },  // stale
            MergeRecord { id: "c".into(), updated_at: 10.0, payload: json!({"id": "c", "v": 1}) }, // tombstoned
            MergeRecord { id: "d".into(), updated_at: 30.0, payload: json!({"id": "d", "v": 1}) }, // newer than tombstone
        ];
        let mut deleted = HashMap::new();
        deleted.insert("c".to_string(), 12.0);
        deleted.insert("d".to_string(), 25.0);

        let out = merge_lww_records(incoming, existing, &deleted);
        assert_eq!(out.added_count, 1);
        assert_eq!(out.updated_count, 1);
        assert_eq!(out.merged.len(), 3);
        assert_eq!(out.merged[0]["v"], 2);
        assert_eq!(out.merged[1]["v"], 1);
        assert_eq!(out.merged[2]["id"], "d");
    }

    #[test]
    fn verifies_logo_asset_sha256_and_blocks_traversal() {
        let data = b"ivory-logo-bytes";
        let hash = sha256_hex(data);
        let b64 = STANDARD.encode(data);
        let valid_path = format!("assets/{hash}.png");

        assert_eq!(verify_logo_asset_sha256(&valid_path, &b64).as_deref(), Some(&data[..]));
        assert!(verify_logo_asset_sha256("assets/../etc/passwd.png", &b64).is_none());
        assert!(verify_logo_asset_sha256(&valid_path, &STANDARD.encode(b"tampered")).is_none());
    }
}
