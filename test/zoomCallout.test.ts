import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calloutGeometry, calloutVisible, drawZoomCalloutAtFrame, insetCenter,
  pointerToVideo, type ZoomCallout,
} from "../client/src/lib/dashcam/zoomCallout";

const callout: ZoomCallout = {
  camera: "front",
  source: { x: 0.98, y: 0.03 },
  inset: { x: 0.96, y: 0.04 },
  magnification: 3,
  startFrame: 10,
  endFrame: 20,
};

describe("video zoom callout", () => {
  it("ignores letterbox clicks and maps a resized camera frame correctly", () => {
    const bounds = { left: 100, top: 50, width: 400, height: 400 };
    // 16:9 content has 87.5px bars above and below in a square cell.
    assert.deepEqual(pointerToVideo(300, 250, bounds, 1920, 1080), { x: 0.5, y: 0.5 });
    assert.equal(pointerToVideo(300, 75, bounds, 1920, 1080), null);
    assert.equal(pointerToVideo(510, 250, bounds, 1920, 1080), null);
  });

  it("clamps the source crop and the entire inset inside a camera tile", () => {
    const tile = { x: 500, y: 200, width: 640, height: 360 };
    const g = calloutGeometry(callout, 1920, 1080, tile)!;
    assert.ok(g.sx >= 0 && g.sx + g.cropWidth <= 1920);
    assert.ok(g.sy >= 0 && g.sy + g.cropHeight <= 1080);
    assert.ok(g.cx - g.radius >= tile.x && g.cx + g.radius <= tile.x + tile.width);
    assert.ok(g.cy - g.radius >= tile.y && g.cy + g.radius <= tile.y + tile.height);
    assert.deepEqual(insetCenter({ x: 0, y: 0 }, 640, 360), {
      x: g.radius + 2, y: g.radius + 2,
    });
  });

  it("shows the callout only inside its inclusive selected range", () => {
    assert.equal(calloutVisible(callout, 9), false);
    assert.equal(calloutVisible(callout, 10), true);
    assert.equal(calloutVisible(callout, 20), true);
    assert.equal(calloutVisible(callout, 21), false);
  });

  it("draws from the original frame in preview and scaled export layouts", () => {
    const draws: unknown[][] = [];
    const source = { frame: "uncomposited-camera-frame" };
    const ctx = {
      save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
      arc() {}, stroke() {}, moveTo() {}, lineTo() {},
      drawImage(...args: unknown[]) { draws.push(args); },
    } as unknown as CanvasRenderingContext2D;
    const previewTile = { x: 0, y: 0, width: 1920, height: 1080 };
    const exportTile = { x: 640, y: 0, width: 640, height: 360 };
    // Playback advances, seeks outside the range, then seeks back into it.
    for (const frame of [9, 10, 21, 15]) {
      drawZoomCalloutAtFrame(ctx, source as CanvasImageSource, 1920, 1080, previewTile, callout, frame);
    }
    assert.equal(draws.length, 2, "only active frames draw, including after a backward seek");
    draws.splice(0, 2);
    drawZoomCalloutAtFrame(ctx, source as CanvasImageSource, 1920, 1080, previewTile, callout, 15);
    drawZoomCalloutAtFrame(ctx, source as CanvasImageSource, 1920, 1080, exportTile, callout, 15);
    drawZoomCalloutAtFrame(ctx, source as CanvasImageSource, 1920, 1080, exportTile, callout, 21);
    assert.equal(draws.length, 2);
    assert.equal(draws[0][0], source);
    assert.equal(draws[1][0], source);
    (draws[0].slice(1, 5) as number[]).forEach((value, index) =>
      assert.ok(Math.abs(value - (draws[1][index + 1] as number)) < 0.000001),
    );
    const g = calloutGeometry(callout, 1920, 1080, exportTile)!;
    const actual = draws[1].slice(5) as number[];
    [g.cx - g.radius, g.cy - g.radius, 2 * g.radius, 2 * g.radius]
      .forEach((value, index) => assert.ok(Math.abs(actual[index] - value) < 0.000001));
  });
});