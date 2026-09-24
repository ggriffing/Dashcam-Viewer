/** Bytes needed to recognize a Tesla 2026.20 encrypted dashcam container. */
export const TESLA_ENCRYPTED_HEADER_BYTES = 0x1100;

/**
 * Tesla firmware 2026.20+ writes EncryptedClips as eCryptfs-style containers
 * that still use a .mp4 name. A real MP4 starts with an `ftyp` box. These
 * files instead store a metadata page offset of 4096 and an EC public key.
 */
export function isTeslaEncryptedClip(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 0x1056) return false;
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return false;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0x14) !== 0x1000) return false;
  if (bytes[0x1004] !== 0x04) return false;

  for (let i = 0; i < 17; i++) {
    const code = bytes[0x1045 + i];
    const isDigit = code >= 0x30 && code <= 0x39;
    const isUpper = code >= 0x41 && code <= 0x5a;
    if (!isDigit && !isUpper) return false;
  }

  return true;
}

export function formatCameraLoadError(options: {
  encrypted: string[];
  unreadable: string[];
  unrecognized: string[];
}): string {
  const { encrypted, unreadable, unrecognized } = options;

  if (encrypted.length > 0 && unreadable.length === 0 && unrecognized.length === 0) {
    const count = encrypted.length === 1 ? "This clip is" : `These ${encrypted.length} clips are`;
    return (
      `${count} encrypted by your Tesla and cannot be played here. ` +
      "Decrypt them at https://dashcam.tesla.com with your Tesla account (the video stays on this computer), then load the decrypted MP4s. " +
      "Future recordings stay unencrypted if you turn off Controls → Safety → Encrypt Dashcam Recordings."
    );
  }

  const parts: string[] = [];
  if (encrypted.length > 0) {
    const noun = encrypted.length === 1 ? "clip is" : "clips are";
    parts.push(
      `${encrypted.length} ${noun} encrypted by your Tesla. Decrypt them at https://dashcam.tesla.com, then load the decrypted MP4s`,
    );
  }
  if (unreadable.length > 0) {
    parts.push(`could not parse ${unreadable.join(", ")}`);
  }
  if (unrecognized.length > 0) {
    parts.push(`unrecognized filenames: ${unrecognized.join(", ")}`);
  }
  return `Could not load camera video. ${parts.join(". ")}.`;
}
