import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatMapsEnvMessage,
  formatPostCssFromWarning,
  isPostCssFromWarning,
  mapsApiKey,
} from "./devMessages.ts";

describe("mapsApiKey", () => {
  it("returns the first non-empty maps key", () => {
    assert.equal(
      mapsApiKey({ VITE_GOOGLE_MAPS_API_KEY: " maps-key ", VITE_GOOGLE_API_KEY: "other" }),
      "maps-key",
    );
    assert.equal(mapsApiKey({ VITE_GOOGLE_API_KEY: "other" }), "other");
  });

  it("treats a blank value as missing", () => {
    assert.equal(mapsApiKey({ VITE_GOOGLE_MAPS_API_KEY: "  ", VITE_GOOGLE_API_KEY: "" }), undefined);
  });
});

describe("formatMapsEnvMessage", () => {
  it("names the missing keys and separates them from the PostCSS warning", () => {
    const message = formatMapsEnvMessage({});
    assert.ok(message);
    assert.match(message, /VITE_GOOGLE_MAPS_API_KEY/);
    assert.match(message, /VITE_GOOGLE_API_KEY/);
    assert.match(message, /Video playback still works/);
    assert.match(message, /not the PostCSS warning/);
    assert.match(message, /does not mean an environment variable is missing/);
  });

  it("says nothing when a maps key is set", () => {
    assert.equal(formatMapsEnvMessage({ VITE_GOOGLE_MAPS_API_KEY: "abc" }), null);
  });
});

describe("formatPostCssFromWarning", () => {
  it("recognizes Vite's PostCSS from warning and explains it is not .env", () => {
    const raw =
      "\nA PostCSS plugin did not pass the `from` option to `postcss.parse`. This may cause imported assets to be incorrectly transformed. If you've recently added a PostCSS plugin that raised this warning, please contact the package author to fix the issue.";
    assert.equal(isPostCssFromWarning(raw), true);
    const message = formatPostCssFromWarning();
    assert.match(message, /Tailwind/);
    assert.match(message, /not a missing \.env setting/);
    assert.doesNotMatch(message, /VITE_GOOGLE/);
  });

  it("leaves unrelated warnings alone", () => {
    assert.equal(isPostCssFromWarning("Port 5000 is already in use"), false);
  });
});
