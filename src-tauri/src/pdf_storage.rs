use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Manager;

const MAX_PDF_COPY_BYTES: usize = 120 * 1024 * 1024;
const INDEX_FILE: &str = "index.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredPdfEntry {
    pub id: String,
    pub name: String,
    pub file_name: String,
    pub content_hash: String,
    pub size: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfStorageInfo {
    pub dir: String,
    pub count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadPdfResult {
    pub bytes: Vec<u8>,
    pub content_hash: String,
    pub from_source: bool,
    pub synced_copy: bool,
}

fn validate_pdf_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.len() > 120
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Geçersiz PDF kimliği.".to_string());
    }
    Ok(trimmed.to_string())
}

fn reject_symlink(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err("Güvenlik nedeniyle sembolik bağ reddedildi.".to_string())
        }
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Dosya bilgisi okunamadı: {e}")),
    }
}

fn pdfs_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Uygulama veri klasörü çözülemedi: {e}"))?;
    let dir = base.join("pdfs");
    fs::create_dir_all(&dir).map_err(|e| format!("PDF klasörü oluşturulamadı: {e}"))?;
    reject_symlink(&dir)?;
    Ok(dir)
}

fn atomic_write(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "Hedef klasör çözülemedi.".to_string())?;
    reject_symlink(parent)?;
    reject_symlink(target)?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Geçersiz dosya adı.".to_string())?;
    let tmp = parent.join(format!(".tmp.{file_name}.{}.{}", std::process::id(), nanos));
    let res = (|| -> Result<(), String> {
        let mut f =
            fs::File::create(&tmp).map_err(|e| format!("Geçici PDF dosyası açılamadı: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("PDF dosyasına yazılamadı: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("PDF dosyası diske işlenemedi: {e}"))?;
        drop(f);
        fs::rename(&tmp, target).map_err(|e| format!("PDF dosyası kaydedilemedi: {e}"))?;
        Ok(())
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

fn read_index(dir: &Path) -> Vec<StoredPdfEntry> {
    let path = dir.join(INDEX_FILE);
    fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Vec<StoredPdfEntry>>(&bytes).ok())
        .unwrap_or_default()
}

fn write_index(dir: &Path, entries: &[StoredPdfEntry]) -> Result<(), String> {
    let bytes =
        serde_json::to_vec_pretty(entries).map_err(|e| format!("PDF dizini hazırlanamadı: {e}"))?;
    atomic_write(&dir.join(INDEX_FILE), &bytes)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

pub fn write_copy(
    app: &tauri::AppHandle,
    id: &str,
    name: &str,
    content_hash: &str,
    bytes: &[u8],
) -> Result<StoredPdfEntry, String> {
    let clean_id = validate_pdf_id(id)?;
    if bytes.is_empty() {
        return Err("Boş PDF kaydedilemez.".to_string());
    }
    if bytes.len() > MAX_PDF_COPY_BYTES {
        return Err("PDF kopyası boyut sınırını (120 MB) aşıyor.".to_string());
    }
    let dir = pdfs_root(app)?;
    let file_name = format!("{clean_id}.pdf");
    let target = dir.join(&file_name);
    atomic_write(&target, bytes)?;

    let computed_hash = if content_hash.len() == 64 && content_hash.chars().all(|c| c.is_ascii_hexdigit()) {
        content_hash.to_lowercase()
    } else {
        sha256_hex(bytes)
    };
    let entry = StoredPdfEntry {
        id: clean_id.clone(),
        name: name.chars().take(180).collect(),
        file_name,
        content_hash: computed_hash,
        size: bytes.len() as u64,
        updated_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
    };

    let mut entries = read_index(&dir);
    entries.retain(|e| e.id != clean_id);
    entries.push(entry.clone());
    let _ = write_index(&dir, &entries);
    Ok(entry)
}

pub fn read_copy(app: &tauri::AppHandle, id: &str) -> Result<Option<Vec<u8>>, String> {
    let clean_id = validate_pdf_id(id)?;
    let dir = pdfs_root(app)?;
    let target = dir.join(format!("{clean_id}.pdf"));
    reject_symlink(&target)?;
    match fs::read(&target) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Yerel PDF kopyası okunamadı: {e}")),
    }
}

/// Reads from the original `source_path` when available (syncing the app copy if modified),
/// falling back seamlessly to `<app_data_dir>/pdfs/<id>.pdf`.
pub fn read_source_or_copy(
    app: &tauri::AppHandle,
    id: &str,
    source_path: Option<&str>,
) -> Result<Option<ReadPdfResult>, String> {
    let clean_id = validate_pdf_id(id)?;
    if let Some(raw_src) = source_path.map(str::trim).filter(|s| !s.is_empty()) {
        let src = Path::new(raw_src);
        let is_pdf = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("pdf"))
            .unwrap_or(false);
        if src.is_absolute() && is_pdf {
            if let Ok(meta) = fs::symlink_metadata(src) {
                if meta.file_type().is_file() && meta.len() > 0 && meta.len() <= MAX_PDF_COPY_BYTES as u64 {
                    if let Ok(src_bytes) = fs::read(src) {
                        let src_hash = sha256_hex(&src_bytes);
                        let dir = pdfs_root(app)?;
                        let entries = read_index(&dir);
                        let existing_hash = entries
                            .iter()
                            .find(|e| e.id == clean_id)
                            .map(|e| e.content_hash.as_str());
                        let mut synced_copy = false;
                        if existing_hash != Some(src_hash.as_str()) || !dir.join(format!("{clean_id}.pdf")).is_file() {
                            let name = src
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or("document.pdf");
                            if write_copy(app, &clean_id, name, &src_hash, &src_bytes).is_ok() {
                                synced_copy = true;
                            }
                        }
                        return Ok(Some(ReadPdfResult {
                            bytes: src_bytes,
                            content_hash: src_hash,
                            from_source: true,
                            synced_copy,
                        }));
                    }
                }
            }
        }
    }

    if let Some(copy_bytes) = read_copy(app, &clean_id)? {
        let hash = sha256_hex(&copy_bytes);
        return Ok(Some(ReadPdfResult {
            bytes: copy_bytes,
            content_hash: hash,
            from_source: false,
            synced_copy: false,
        }));
    }
    Ok(None)
}

pub fn exists_copy(app: &tauri::AppHandle, id: &str) -> Result<bool, String> {
    let clean_id = validate_pdf_id(id)?;
    let dir = pdfs_root(app)?;
    let target = dir.join(format!("{clean_id}.pdf"));
    match fs::symlink_metadata(&target) {
        Ok(meta) => Ok(meta.file_type().is_file()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("PDF durumu kontrol edilemedi: {e}")),
    }
}

pub fn delete_copy(app: &tauri::AppHandle, id: &str) -> Result<(), String> {
    let clean_id = validate_pdf_id(id)?;
    let dir = pdfs_root(app)?;
    let target = dir.join(format!("{clean_id}.pdf"));
    reject_symlink(&target)?;
    if target.exists() {
        fs::remove_file(&target).map_err(|e| format!("Yerel PDF kopyası silinemedi: {e}"))?;
    }
    let mut entries = read_index(&dir);
    entries.retain(|e| e.id != clean_id);
    let _ = write_index(&dir, &entries);
    Ok(())
}

pub fn storage_info(app: &tauri::AppHandle) -> Result<PdfStorageInfo, String> {
    let dir = pdfs_root(app)?;
    let mut count = 0usize;
    let mut total_bytes = 0u64;
    if let Ok(rd) = fs::read_dir(&dir) {
        for item in rd.flatten() {
            let Ok(ft) = item.file_type() else { continue };
            if !ft.is_file() {
                continue;
            }
            let name = item.file_name().to_string_lossy().into_owned();
            if name.ends_with(".pdf") {
                count += 1;
                total_bytes += item.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    Ok(PdfStorageInfo {
        dir: dir.to_string_lossy().into_owned(),
        count,
        total_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_pdf_ids_and_blocks_traversal() {
        assert!(validate_pdf_id("550e8400-e29b-41d4-a716-446655440000").is_ok());
        assert!(validate_pdf_id("../secret").is_err());
        assert!(validate_pdf_id("a/b").is_err());
        assert!(validate_pdf_id("").is_err());
        assert!(validate_pdf_id("bad name.pdf").is_err());
    }
}
