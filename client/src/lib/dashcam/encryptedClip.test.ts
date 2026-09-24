import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatCameraLoadError, isTeslaEncryptedClip } from "./encryptedClip.ts";

function encryptedHeader(): Uint8Array {
  const bytes = new Uint8Array(0x1100);
  const view = new DataView(bytes.buffer);
  view.setUint32(0x14, 0x1000);
  bytes[0x1004] = 0x04;
  const vin = "5YJ3E1EA7KF000001";
  for (let i = 0; i < vin.length; i++) bytes[0x1045 + i] = vin.charCodeAt(i);
  return bytes;
}

describe("isTeslaEncryptedClip", () => {
  it("recognizes a Tesla encrypted container header", () => {
    assert.equal(isTeslaEncryptedClip(encryptedHeader()), true);
  });

  it("rejects a normal MP4 ftyp header", () => {
    const bytes = encryptedHeader();
    bytes.set([0x66, 0x74, 0x79, 0x70], 4);
    assert.equal(isTeslaEncryptedClip(bytes), false);
  });

  it("rejects a short or unrelated buffer", () => {
    assert.equal(isTeslaEncryptedClip(new Uint8Array(32)), false);
    const bytes = encryptedHeader();
    bytes[0x1045] = 0x00;
    assert.equal(isTeslaEncryptedClip(bytes), false);
  });
});

describe("formatCameraLoadError", () => {
  it("explains encryption without listing every filename", () => {
    const message = formatCameraLoadError({
      encrypted: ["a-front.mp4", "a-back.mp4", "a-left_repeater.mp4"],
      unreadable: [],
      unrecognized: [],
    });
    assert.match(message, /encrypted by your Tesla/);
    assert.match(message, /dashcam\.tesla\.com/);
    assert.match(message, /Encrypt Dashcam Recordings/);
    assert.doesNotMatch(message, /a-front\.mp4/);
  });

  it("keeps parse failures when the files are not encrypted", () => {
    const message = formatCameraLoadError({
      encrypted: [],
      unreadable: ["clip.mp4"],
      unrecognized: [],
    });
    assert.match(message, /Could not load camera video/);
    assert.match(message, /clip\.mp4/);
    assert.doesNotMatch(message, /dashcam\.tesla\.com/);
  });
});
