import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseFolderFiles, pathIncludesEncryptedClips } from "./teslaDriveTraversal.ts";

function clip(relativePath: string): File {
  const name = relativePath.split("/").pop() ?? relativePath;
  const file = new File([new Uint8Array([0])], name);
  Object.defineProperty(file, "webkitRelativePath", { value: relativePath });
  return file;
}

describe("pathIncludesEncryptedClips", () => {
  it("matches the encrypted folder anywhere in the path", () => {
    assert.equal(
      pathIncludesEncryptedClips(["TESLADRIVE", "TeslaCam", "EncryptedClips", "RecentClips"]),
      true,
    );
    assert.equal(
      pathIncludesEncryptedClips(["TESLADRIVE", "TeslaCam", "RecentClips"]),
      false,
    );
  });
});

describe("parseFolderFiles", () => {
  it("omits Encrypted Clips and keeps playable categories", () => {
    const data = parseFolderFiles([
      clip("TESLADRIVE/TeslaCam/RecentClips/2026-09-23_11-25-30-front.mp4"),
      clip("TESLADRIVE/TeslaCam/EncryptedClips/RecentClips/2026-09-23_10-42-56-front.mp4"),
      clip("TESLADRIVE/TeslaCam/SavedClips/2026-09-23_19-27-28/2026-09-23_19-27-28-back.mp4"),
    ]);

    assert.deepEqual(
      data.categories.map((category) => category.label),
      ["Saved Clips", "Recent Clips"],
    );
    assert.deepEqual(
      data.categories.flatMap((category) => category.events.map((event) => event.name)),
      ["2026-09-23_19-27-28", "2026-09-23_11-25-30"],
    );
  });

  it("explains an Encrypted Clips-only selection", () => {
    assert.throws(
      () =>
        parseFolderFiles([
          clip("TESLADRIVE/TeslaCam/EncryptedClips/RecentClips/2026-09-23_10-42-56-front.mp4"),
        ]),
      /Encrypted Clips are not shown/,
    );
  });
});
