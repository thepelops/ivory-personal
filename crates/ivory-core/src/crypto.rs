use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use hmac::{Hmac, Mac};
use pbkdf2::pbkdf2_hmac;
use rand::{rngs::OsRng, RngCore};
use sha2::{Digest, Sha256};

type HmacSha256 = Hmac<Sha256>;

const PASSWORD_SALT: &str = "ivory_salt_v1";
const PBKDF2_ITERATIONS: u32 = 100_000;
const SALT_LEN: usize = 16;
const IV_LEN: usize = 12;
const TAG_LEN: usize = 16;
const DECRYPT_ERR: &str = "Şifre çözülemedi. Lütfen şifrenizi kontrol edin.";

pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Computes lowercase hex HMAC-SHA256 for authenticated LAN sync requests.
pub fn hmac_sha256_hex(key: &[u8], message: &[u8]) -> Result<String, String> {
    let mut mac = <HmacSha256 as Mac>::new_from_slice(key)
        .map_err(|_| "HMAC anahtarı oluşturulamadı.".to_string())?;
    mac.update(message);
    let result = mac.finalize().into_bytes();
    let mut out = String::with_capacity(64);
    for b in result {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    Ok(out)
}

/// Verifies a 64-char hex HMAC-SHA256 signature in constant time.
pub fn verify_hmac_sha256_hex(key: &[u8], message: &[u8], signature_hex: &str) -> bool {
    let clean = signature_hex.trim();
    if clean.len() != 64 || !clean.is_ascii() {
        return false;
    }
    let mut sig_bytes = [0u8; 32];
    for (i, slot) in sig_bytes.iter_mut().enumerate() {
        let Ok(b) = u8::from_str_radix(&clean[i * 2..i * 2 + 2], 16) else {
            return false;
        };
        *slot = b;
    }
    let Ok(mut mac) = <HmacSha256 as Mac>::new_from_slice(key) else {
        return false;
    };
    mac.update(message);
    mac.verify_slice(&sig_bytes).is_ok()
}

/// Generates `num_bytes` cryptographically secure random bytes encoded as lowercase hex.
pub fn generate_random_bytes_hex(num_bytes: usize) -> Result<String, String> {
    if num_bytes == 0 || num_bytes > 256 {
        return Err("Geçersiz rastgele anahtar uzunluğu.".to_string());
    }
    let mut buf = vec![0u8; num_bytes];
    OsRng.fill_bytes(&mut buf);
    let mut out = String::with_capacity(num_bytes * 2);
    for b in buf {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    Ok(out)
}

/// Mirrors `hashPassword` in `src/utils/crypto.ts`.
pub fn hash_password(password: &str) -> String {
    let mut input = Vec::with_capacity(password.len() + PASSWORD_SALT.len());
    input.extend_from_slice(password.as_bytes());
    input.extend_from_slice(PASSWORD_SALT.as_bytes());
    sha256_hex(&input)
}

fn derive_aes_key(password: &str, salt: &[u8]) -> [u8; 32] {
    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(password.as_bytes(), salt, PBKDF2_ITERATIONS, &mut key);
    key
}

/// Encrypts UTF-8 text using PBKDF2-HMAC-SHA256 (100k) + AES-256-GCM.
/// Wire format is 100% byte-compatible with Web Crypto (`[salt(16) || iv(12) || ct+tag]`, base64).
pub fn encrypt_text(text: &str, password: &str) -> Result<String, String> {
    let mut salt = [0u8; SALT_LEN];
    let mut iv = [0u8; IV_LEN];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut iv);

    let key = derive_aes_key(password, &salt);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "Şifreleme anahtarı oluşturulamadı.".to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&iv), text.as_bytes())
        .map_err(|_| "Şifreleme başarısız oldu.".to_string())?;

    let mut combined = Vec::with_capacity(SALT_LEN + IV_LEN + ciphertext.len());
    combined.extend_from_slice(&salt);
    combined.extend_from_slice(&iv);
    combined.extend_from_slice(&ciphertext);
    Ok(STANDARD.encode(combined))
}

/// Decrypts base64 payload produced by either Rust or Web Crypto `encryptText`.
pub fn decrypt_text(encrypted_base64: &str, password: &str) -> Result<String, String> {
    let combined = STANDARD
        .decode(encrypted_base64.trim())
        .map_err(|_| DECRYPT_ERR.to_string())?;
    if combined.len() < SALT_LEN + IV_LEN + TAG_LEN {
        return Err(DECRYPT_ERR.to_string());
    }

    let salt = &combined[..SALT_LEN];
    let iv = &combined[SALT_LEN..SALT_LEN + IV_LEN];
    let ciphertext = &combined[SALT_LEN + IV_LEN..];

    let key = derive_aes_key(password, salt);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| DECRYPT_ERR.to_string())?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(iv), ciphertext)
        .map_err(|_| DECRYPT_ERR.to_string())?;

    String::from_utf8(plaintext).map_err(|_| DECRYPT_ERR.to_string())
}

pub fn encrypt_batch(items: &[String], password: &str) -> Result<Vec<String>, String> {
    items.iter().map(|s| encrypt_text(s, password)).collect()
}

pub fn decrypt_batch(items: &[String], password: &str) -> Result<Vec<String>, String> {
    items.iter().map(|s| decrypt_text(s, password)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const WEB_PW: &str = "İstanbul-2026!Şifre";
    const WEB_MSG: &str = "Çalışma notu: 42 — öğün, bütçe ve şifreli veri 🔒";
    const WEB_HASH: &str = "2447d115b7ec37a1733fcbcbf9ef2056c7691279269145d04503bf0d427608be";
    const WEB_CT: &str = "qYIlPOnEyaBu0NDD1xOPkg/4DTqMmsJVJxoOhSKXD/JyyAVbotHCw+jzvpxjmCNIasc/YMi8PqvkbIDUIgF4NQJjwJT3pqoKmTXu9JH1/hkS4Lqel7ZWs7mHdJJhzYneRaK2GIWCEYdUMA==";

    #[test]
    fn matches_web_crypto_hash_vector() {
        assert_eq!(hash_password(WEB_PW), WEB_HASH);
    }

    #[test]
    fn decrypts_real_web_crypto_ciphertext() {
        let plain = decrypt_text(WEB_CT, WEB_PW).expect("web crypto vector should decrypt");
        assert_eq!(plain, WEB_MSG);
    }

    #[test]
    fn round_trips_turkish_utf8_and_rejects_bad_inputs() {
        let ct = encrypt_text(WEB_MSG, WEB_PW).expect("encrypt");
        assert_eq!(decrypt_text(&ct, WEB_PW).expect("decrypt"), WEB_MSG);
        assert!(decrypt_text(&ct, "yanlis-sifre").is_err());
        assert!(decrypt_text("bozuk-base64!!!", WEB_PW).is_err());
    }

    #[test]
    fn batch_round_trip() {
        let items = vec!["Birinci".to_string(), "İkinci ğüşiöç".to_string()];
        let encrypted = encrypt_batch(&items, "parola").expect("encrypt batch");
        let decrypted = decrypt_batch(&encrypted, "parola").expect("decrypt batch");
        assert_eq!(decrypted, items);
    }

    #[test]
    fn hmac_sha256_matches_rfc4231_and_verifies_strictly() {
        // RFC 4231 Test Case 2 (key = "Jefe", data = "what do ya want for nothing?")
        let mac = hmac_sha256_hex(b"Jefe", b"what do ya want for nothing?").expect("hmac");
        assert_eq!(
            mac,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        assert!(verify_hmac_sha256_hex(
            b"Jefe",
            b"what do ya want for nothing?",
            &mac
        ));
        assert!(!verify_hmac_sha256_hex(
            b"Wrong",
            b"what do ya want for nothing?",
            &mac
        ));
        assert!(!verify_hmac_sha256_hex(
            b"Jefe",
            b"tampered message",
            &mac
        ));
        assert!(!verify_hmac_sha256_hex(b"Jefe", b"x", "not-hex"));
    }
}
