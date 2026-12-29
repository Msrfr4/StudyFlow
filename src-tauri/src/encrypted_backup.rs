//! Password-encrypted workspace backups.
//!
//! Format (a single JSON envelope file, `.json` like the plain backup):
//!
//! ```json
//! {
//!   "application": "StudyFlow",
//!   "format": "encrypted-backup",
//!   "formatVersion": 1,
//!   "cipher": "AES-256-GCM",
//!   "kdf": {
//!     "name": "Argon2id", "version": 19,
//!     "memoryKiB": 19456, "iterations": 2, "parallelism": 1,
//!     "salt": "<base64, 32 random bytes>"
//!   },
//!   "nonce": "<base64, 12 random bytes>",
//!   "ciphertext": "<base64, AES-256-GCM ciphertext with the 16-byte tag appended>"
//! }
//! ```
//!
//! The plaintext is exactly the existing plain version-1 workspace backup
//! JSON produced by `exportWorkspace`, so decrypting yields a backup that
//! the existing `restoreWorkspace` / `restore_backup` path already
//! validates. Plain (unencrypted) backups keep importing unchanged; this
//! module only adds an optional encrypted wrapper around them.
//!
//! Key derivation is Argon2id (OWASP-recommended parameters: 19 MiB,
//! 2 iterations, parallelism 1) with a fresh random salt per file, and
//! encryption is AES-256-GCM with a fresh random nonce per file. The whole
//! header (everything except `ciphertext`) is bound as GCM additional
//! authenticated data, so tampering with the version, KDF parameters, salt,
//! or nonce fails authentication exactly like tampering with the
//! ciphertext or using the wrong password — all three are reported with one
//! indistinguishable error. There is no password recovery: a forgotten
//! password means the encrypted backup cannot be restored.

use aes_gcm::aead::{Aead, Payload};
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use rand::rngs::OsRng;
use rand::RngCore;
use serde_json::{json, Value};
use zeroize::Zeroize;

pub const ENCRYPTED_BACKUP_FORMAT: &str = "encrypted-backup";
const FORMAT_VERSION: u64 = 1;
const CIPHER_NAME: &str = "AES-256-GCM";
const KDF_NAME: &str = "Argon2id";
const KDF_VERSION: u64 = 19; // Argon2 version 0x13
const SALT_LEN: usize = 32;
const NONCE_LEN: usize = 12; // 96-bit GCM nonce
const KEY_LEN: usize = 32; // AES-256
const MIN_PASSWORD_CHARS: usize = 8;
const MAX_PASSWORD_CHARS: usize = 1024;
// A workspace backup is study data, not media; these bounds keep a hostile
// or corrupt file from making the KDF/decrypt allocate unbounded memory.
const MAX_PLAINTEXT_BYTES: usize = 64 * 1024 * 1024;
const MAX_ENVELOPE_BYTES: usize = 96 * 1024 * 1024;

#[derive(Clone, Copy)]
struct KdfParams {
    memory_kib: u32,
    iterations: u32,
    parallelism: u32,
}

/// OWASP Password Storage Cheat Sheet parameters for Argon2id.
const PRODUCTION_KDF: KdfParams = KdfParams {
    memory_kib: 19 * 1024,
    iterations: 2,
    parallelism: 1,
};

const DECRYPT_FAILED: &str =
    "Could not decrypt this backup. The password may be wrong, or the file may be damaged or tampered with.";

fn validate_password(password: &str) -> Result<(), String> {
    let chars = password.chars().count();
    if chars < MIN_PASSWORD_CHARS {
        return Err(format!(
            "Choose a backup password of at least {MIN_PASSWORD_CHARS} characters."
        ));
    }
    if chars > MAX_PASSWORD_CHARS {
        return Err("That backup password is too long.".into());
    }
    Ok(())
}

/// Only ever encrypt a genuine StudyFlow version-1 workspace backup, so
/// these commands cannot be used as a general-purpose encryption oracle
/// and a decrypted file is always restorable by the existing path.
fn validate_plaintext_backup(plaintext_json: &str) -> Result<(), String> {
    if plaintext_json.len() > MAX_PLAINTEXT_BYTES {
        return Err("This workspace backup is too large to encrypt.".into());
    }
    let backup: Value = serde_json::from_str(plaintext_json)
        .map_err(|_| "The workspace backup to encrypt is not valid JSON.".to_string())?;
    if backup.get("application").and_then(Value::as_str) != Some("StudyFlow")
        || backup.get("formatVersion").and_then(Value::as_u64) != Some(1)
        || !backup.get("tables").is_some_and(Value::is_object)
    {
        return Err("Only a StudyFlow workspace backup can be encrypted.".into());
    }
    Ok(())
}

fn derive_key(password: &str, salt: &[u8], params: KdfParams) -> Result<[u8; KEY_LEN], String> {
    let argon_params = Params::new(
        params.memory_kib,
        params.iterations,
        params.parallelism,
        Some(KEY_LEN),
    )
    .map_err(|_| "The encrypted backup has invalid key-derivation parameters.".to_string())?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);
    let mut key = [0u8; KEY_LEN];
    argon
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|_| "Could not derive a key from that password.".to_string())?;
    Ok(key)
}

/// The authenticated header: every envelope field except `ciphertext`.
/// Serialized deterministically (serde_json sorts object keys without the
/// `preserve_order` feature), so encrypt and decrypt build identical AAD.
fn header_value(params: KdfParams, salt: &[u8], nonce: &[u8]) -> Value {
    json!({
        "application": "StudyFlow",
        "format": ENCRYPTED_BACKUP_FORMAT,
        "formatVersion": FORMAT_VERSION,
        "cipher": CIPHER_NAME,
        "kdf": {
            "name": KDF_NAME,
            "version": KDF_VERSION,
            "memoryKiB": params.memory_kib,
            "iterations": params.iterations,
            "parallelism": params.parallelism,
            "salt": BASE64.encode(salt),
        },
        "nonce": BASE64.encode(nonce),
    })
}

fn encrypt_with(
    plaintext_json: &str,
    password: &str,
    params: KdfParams,
    salt: &[u8],
    nonce: &[u8],
) -> Result<String, String> {
    validate_password(password)?;
    validate_plaintext_backup(plaintext_json)?;
    let mut key = derive_key(password, salt, params)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "Could not initialize backup encryption.".to_string())?;
    key.zeroize();
    let header = header_value(params, salt, nonce);
    let aad = serde_json::to_vec(&header).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: plaintext_json.as_bytes(),
                aad: &aad,
            },
        )
        .map_err(|_| "Could not encrypt this backup.".to_string())?;
    let mut envelope = header;
    envelope["ciphertext"] = Value::String(BASE64.encode(ciphertext));
    serde_json::to_string_pretty(&envelope).map_err(|e| e.to_string())
}

fn encrypt_backup_json(
    plaintext_json: &str,
    password: &str,
    params: KdfParams,
) -> Result<String, String> {
    let mut salt = [0u8; SALT_LEN];
    let mut nonce = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);
    encrypt_with(plaintext_json, password, params, &salt, &nonce)
}

fn reject_unknown_keys(
    object: &serde_json::Map<String, Value>,
    allowed: &[&str],
) -> Result<(), String> {
    if object.keys().any(|key| !allowed.contains(&key.as_str())) {
        return Err("This encrypted backup has unrecognized fields and was rejected.".into());
    }
    Ok(())
}

fn decode_base64(value: Option<&Value>, what: &str) -> Result<Vec<u8>, String> {
    let text = value
        .and_then(Value::as_str)
        .ok_or_else(|| format!("This encrypted backup is missing its {what}."))?;
    BASE64
        .decode(text)
        .map_err(|_| format!("This encrypted backup has a corrupt {what}."))
}

fn decrypt_backup_json(envelope_json: &str, password: &str) -> Result<String, String> {
    if envelope_json.len() > MAX_ENVELOPE_BYTES {
        return Err("This encrypted backup file is too large.".into());
    }
    // No minimum-length check on decrypt: report the same generic failure
    // for a short/wrong password as for any other wrong password.
    if password.chars().count() > MAX_PASSWORD_CHARS {
        return Err(DECRYPT_FAILED.into());
    }
    let envelope: Value = serde_json::from_str(envelope_json)
        .map_err(|_| "The selected file is not a valid encrypted StudyFlow backup.".to_string())?;
    let object = envelope
        .as_object()
        .ok_or("The selected file is not a valid encrypted StudyFlow backup.")?;
    reject_unknown_keys(
        object,
        &[
            "application",
            "format",
            "formatVersion",
            "cipher",
            "kdf",
            "nonce",
            "ciphertext",
        ],
    )?;
    if object.get("application").and_then(Value::as_str) != Some("StudyFlow")
        || object.get("format").and_then(Value::as_str) != Some(ENCRYPTED_BACKUP_FORMAT)
    {
        return Err("The selected file is not an encrypted StudyFlow backup.".into());
    }
    if object.get("formatVersion").and_then(Value::as_u64) != Some(FORMAT_VERSION) {
        return Err(
            "This encrypted backup uses a format version this StudyFlow cannot read. Update StudyFlow and try again."
                .into(),
        );
    }
    if object.get("cipher").and_then(Value::as_str) != Some(CIPHER_NAME) {
        return Err("This encrypted backup uses an unsupported cipher.".into());
    }
    let kdf = object
        .get("kdf")
        .and_then(Value::as_object)
        .ok_or("This encrypted backup is missing its key-derivation settings.")?;
    reject_unknown_keys(
        kdf,
        &[
            "name",
            "version",
            "memoryKiB",
            "iterations",
            "parallelism",
            "salt",
        ],
    )?;
    if kdf.get("name").and_then(Value::as_str) != Some(KDF_NAME)
        || kdf.get("version").and_then(Value::as_u64) != Some(KDF_VERSION)
    {
        return Err("This encrypted backup uses unsupported key derivation.".into());
    }
    let param = |name: &str| -> Result<u32, String> {
        kdf.get(name)
            .and_then(Value::as_u64)
            .and_then(|value| u32::try_from(value).ok())
            .ok_or_else(|| {
                "This encrypted backup has invalid key-derivation parameters.".to_string()
            })
    };
    let params = KdfParams {
        memory_kib: param("memoryKiB")?,
        iterations: param("iterations")?,
        parallelism: param("parallelism")?,
    };
    // Bounds are checked before running Argon2 so a crafted header cannot
    // demand gigabytes of memory or minutes of CPU. They comfortably cover
    // the production parameters and plausible future increases.
    if !(8 * 1024..=256 * 1024).contains(&params.memory_kib)
        || !(1..=10).contains(&params.iterations)
        || !(1..=4).contains(&params.parallelism)
    {
        return Err("This encrypted backup has invalid key-derivation parameters.".into());
    }
    let salt = decode_base64(kdf.get("salt"), "salt")?;
    if !(16..=64).contains(&salt.len()) {
        return Err("This encrypted backup has a corrupt salt.".into());
    }
    let nonce = decode_base64(object.get("nonce"), "nonce")?;
    if nonce.len() != NONCE_LEN {
        return Err("This encrypted backup has a corrupt nonce.".into());
    }
    let ciphertext = decode_base64(object.get("ciphertext"), "ciphertext")?;
    if ciphertext.len() > MAX_PLAINTEXT_BYTES + 16 {
        return Err("This encrypted backup file is too large.".into());
    }

    let mut key = derive_key(password, &salt, params)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "Could not initialize backup decryption.".to_string())?;
    key.zeroize();
    // Rebuild the header from the parsed fields; any tampering with a
    // header value changes the AAD (and usually the key/nonce too), so
    // authentication fails below.
    let header = header_value(params, &salt, &nonce);
    let aad = serde_json::to_vec(&header).map_err(|e| e.to_string())?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &ciphertext,
                aad: &aad,
            },
        )
        .map_err(|_| DECRYPT_FAILED.to_string())?;
    let plaintext_json = String::from_utf8(plaintext).map_err(|_| DECRYPT_FAILED.to_string())?;
    // Authenticated plaintext must still be a restorable workspace backup.
    validate_plaintext_backup(&plaintext_json).map_err(|_| DECRYPT_FAILED.to_string())?;
    Ok(plaintext_json)
}

/// Encrypt a plain workspace backup JSON string, returning the envelope
/// JSON string for the frontend to save as a file. Main window only.
/// Argon2 runs on a blocking thread so the UI stays responsive.
#[tauri::command]
pub async fn encrypt_backup(
    window: tauri::WebviewWindow,
    plaintext_json: String,
    password: String,
) -> Result<String, String> {
    crate::require_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut plaintext_json = plaintext_json;
        let mut password = password;
        let result = encrypt_backup_json(&plaintext_json, &password, PRODUCTION_KDF);
        plaintext_json.zeroize();
        password.zeroize();
        result
    })
    .await
    .map_err(|_| "Backup encryption was interrupted.".to_string())?
}

/// Decrypt an encrypted backup envelope, returning the plain workspace
/// backup JSON for the existing restore path. Main window only; the
/// password is used in memory only and never stored or logged.
#[tauri::command]
pub async fn decrypt_backup(
    window: tauri::WebviewWindow,
    envelope_json: String,
    password: String,
) -> Result<String, String> {
    crate::require_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut password = password;
        let result = decrypt_backup_json(&envelope_json, &password);
        password.zeroize();
        result
    })
    .await
    .map_err(|_| "Backup decryption was interrupted.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    // Fast parameters for tests only; production uses PRODUCTION_KDF.
    const TEST_KDF: KdfParams = KdfParams {
        memory_kib: 8 * 1024,
        iterations: 1,
        parallelism: 1,
    };
    const PLAINTEXT: &str = r#"{"application":"StudyFlow","formatVersion":1,"exportedAt":"2026-12-29T00:00:00.000Z","tables":{"subjects":[],"tasks":[{"id":"t1","title":"Review EPON"}]}}"#;
    const PASSWORD: &str = "correct horse battery";

    fn encrypted() -> String {
        encrypt_backup_json(PLAINTEXT, PASSWORD, TEST_KDF).expect("encrypt")
    }

    #[test]
    fn production_kdf_is_owasp_argon2id() {
        assert_eq!(PRODUCTION_KDF.memory_kib, 19 * 1024);
        assert_eq!(PRODUCTION_KDF.iterations, 2);
        assert_eq!(PRODUCTION_KDF.parallelism, 1);
    }

    #[test]
    fn roundtrip_restores_exact_plaintext() {
        let envelope = encrypted();
        // Envelope carries header/version/salt/nonce and no plaintext.
        let parsed: Value = serde_json::from_str(&envelope).unwrap();
        assert_eq!(parsed["format"], ENCRYPTED_BACKUP_FORMAT);
        assert_eq!(parsed["formatVersion"], 1);
        assert_eq!(parsed["cipher"], "AES-256-GCM");
        assert_eq!(parsed["kdf"]["name"], "Argon2id");
        assert_eq!(
            BASE64
                .decode(parsed["kdf"]["salt"].as_str().unwrap())
                .unwrap()
                .len(),
            SALT_LEN
        );
        assert_eq!(
            BASE64
                .decode(parsed["nonce"].as_str().unwrap())
                .unwrap()
                .len(),
            NONCE_LEN
        );
        assert!(!envelope.contains("Review EPON"));
        assert_eq!(decrypt_backup_json(&envelope, PASSWORD).unwrap(), PLAINTEXT);
    }

    #[test]
    fn each_encryption_uses_fresh_salt_and_nonce() {
        let first: Value = serde_json::from_str(&encrypted()).unwrap();
        let second: Value = serde_json::from_str(&encrypted()).unwrap();
        assert_ne!(first["kdf"]["salt"], second["kdf"]["salt"]);
        assert_ne!(first["nonce"], second["nonce"]);
        assert_ne!(first["ciphertext"], second["ciphertext"]);
    }

    #[test]
    fn wrong_password_is_rejected() {
        let envelope = encrypted();
        let error = decrypt_backup_json(&envelope, "wrong password entirely").unwrap_err();
        assert!(error.contains("password may be wrong"), "{error}");
    }

    #[test]
    fn tampered_ciphertext_is_rejected() {
        let mut parsed: Value = serde_json::from_str(&encrypted()).unwrap();
        let mut bytes = BASE64
            .decode(parsed["ciphertext"].as_str().unwrap())
            .unwrap();
        bytes[0] ^= 0x01;
        parsed["ciphertext"] = Value::String(BASE64.encode(bytes));
        let error = decrypt_backup_json(&parsed.to_string(), PASSWORD).unwrap_err();
        assert!(error.contains("password may be wrong"), "{error}");
    }

    #[test]
    fn tampered_header_is_rejected() {
        // Changing KDF iterations changes both the derived key and the AAD.
        let mut parsed: Value = serde_json::from_str(&encrypted()).unwrap();
        parsed["kdf"]["iterations"] = json!(2);
        assert!(decrypt_backup_json(&parsed.to_string(), PASSWORD).is_err());
        // Swapping in a different valid salt likewise fails authentication.
        let mut parsed: Value = serde_json::from_str(&encrypted()).unwrap();
        parsed["kdf"]["salt"] = Value::String(BASE64.encode([7u8; SALT_LEN]));
        assert!(decrypt_backup_json(&parsed.to_string(), PASSWORD).is_err());
        // An added unknown field is rejected outright.
        let mut parsed: Value = serde_json::from_str(&encrypted()).unwrap();
        parsed["note"] = json!("trust me");
        assert!(decrypt_backup_json(&parsed.to_string(), PASSWORD).is_err());
    }

    #[test]
    fn plain_backup_is_not_an_envelope_and_short_passwords_are_refused() {
        assert!(decrypt_backup_json(PLAINTEXT, PASSWORD).is_err());
        assert!(encrypt_backup_json(PLAINTEXT, "short", TEST_KDF).is_err());
        assert!(encrypt_backup_json(r#"{"hello":"world"}"#, PASSWORD, TEST_KDF).is_err());
    }

    #[test]
    fn absurd_kdf_parameters_are_rejected_before_deriving() {
        let mut parsed: Value = serde_json::from_str(&encrypted()).unwrap();
        parsed["kdf"]["memoryKiB"] = json!(u32::MAX);
        let error = decrypt_backup_json(&parsed.to_string(), PASSWORD).unwrap_err();
        assert!(error.contains("key-derivation"), "{error}");
    }
    #[test]
    fn arabic_and_avatar_backup_roundtrips_and_rejects_wrong_password_and_tampering() {
        // The exact content most likely to break an encoding-naive path:
        // Arabic user text plus the base64 profile-avatar data URL that
        // rides in settings. Decryption must return it byte-for-byte.
        let avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
        let plaintext = json!({
            "application": "StudyFlow",
            "formatVersion": 1,
            "exportedAt": "2026-12-29T00:00:00.000Z",
            "tables": {
                "subjects": [{"id": "s1", "name": "شبكات الحاسب"}],
                "tasks": [{"id": "t1", "title": "مراجعة التوجيه", "notes": "توقفت عند صفحة ٤٢"}],
                "settings": [
                    {"key": "display_name", "value": "محمد المجتبى"},
                    {"key": "profile_avatar", "value": avatar},
                    {"key": "onboarding_complete", "value": "true"}
                ]
            }
        }).to_string();
        let envelope = encrypt_backup_json(&plaintext, PASSWORD, TEST_KDF).expect("encrypt");
        // Neither the Arabic text nor the avatar leaks into the envelope.
        assert!(!envelope.contains("شبكات"));
        assert!(!envelope.contains("profile_avatar"));
        assert!(!envelope.contains(avatar));
        assert_eq!(decrypt_backup_json(&envelope, PASSWORD).unwrap(), plaintext);

        // Wrong password: same indistinguishable failure as tampering.
        let error = decrypt_backup_json(&envelope, "wrong password entirely").unwrap_err();
        assert!(error.contains("password may be wrong"), "{error}");

        // Tampered ciphertext, nonce, and salt each fail authentication.
        for field in ["ciphertext", "nonce"] {
            let mut parsed: Value = serde_json::from_str(&envelope).unwrap();
            let mut bytes = BASE64.decode(parsed[field].as_str().unwrap()).unwrap();
            bytes[0] ^= 0x01;
            parsed[field] = Value::String(BASE64.encode(bytes));
            assert!(decrypt_backup_json(&parsed.to_string(), PASSWORD).is_err(),
                "tampered {field} must be rejected");
        }
        let mut parsed: Value = serde_json::from_str(&envelope).unwrap();
        let mut salt = BASE64.decode(parsed["kdf"]["salt"].as_str().unwrap()).unwrap();
        salt[0] ^= 0x01;
        parsed["kdf"]["salt"] = Value::String(BASE64.encode(salt));
        assert!(decrypt_backup_json(&parsed.to_string(), PASSWORD).is_err(),
            "tampered salt must be rejected");
    }

}
