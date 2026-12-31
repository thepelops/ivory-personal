// Client-side AES-GCM & SHA-256 Implementation (Rust core in Tauri, Web Crypto fallback)

function getTauriInvoke(): (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__;
  if (internals && typeof internals.invoke === 'function') {
    return (internals.invoke as <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>).bind(internals);
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      return await invoke<string>('core_hash_password', { password });
    } catch {
      // Fall back to Web Crypto if native command is unavailable.
    }
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(password + 'ivory_salt_v1');
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function getKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const passwordKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100000,
      hash: 'SHA-256'
    },
    passwordKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const rawData = atob(base64);
  const bytes = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    bytes[i] = rawData.charCodeAt(i);
  }
  return bytes;
}

export async function encryptText(text: string, password: string): Promise<string> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      return await invoke<string>('core_encrypt_text', { text, password });
    } catch {
      // Fall back to Web Crypto if native command is unavailable.
    }
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await getKey(password, salt);
  const encoder = new TextEncoder();

  const encryptedContent = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv },
    key,
    encoder.encode(text)
  );

  const combined = new Uint8Array(salt.length + iv.length + encryptedContent.byteLength);
  combined.set(salt, 0);
  combined.set(iv, salt.length);
  combined.set(new Uint8Array(encryptedContent), salt.length + iv.length);

  return uint8ArrayToBase64(combined);
}

export async function decryptText(encryptedBase64: string, password: string): Promise<string> {
  const trimmedBase64 = encryptedBase64.trim();
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      return await invoke<string>('core_decrypt_text', { encryptedBase64: trimmedBase64, password });
    } catch {
      throw new Error('Şifre çözülemedi. Lütfen şifrenizi kontrol edin.');
    }
  }
  try {
    const combined = base64ToUint8Array(trimmedBase64);

    const salt = combined.slice(0, 16);
    const iv = combined.slice(16, 28);
    const encryptedContent = combined.slice(28);

    const key = await getKey(password, salt);
    const decryptedContent = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      encryptedContent
    );

    const decoder = new TextDecoder();
    return decoder.decode(decryptedContent);
  } catch {
    throw new Error('Şifre çözülemedi. Lütfen şifrenizi kontrol edin.');
  }
}
