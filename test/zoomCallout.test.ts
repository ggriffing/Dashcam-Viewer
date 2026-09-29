import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calloutGeometry, calloutOpacity, calloutVisible, drawZoomCalloutAtTime, insetCenter,
  pointerToVideo, type ZoomCallout,
} from "../client/src/lib/dashcam/zoomCallout";
import { buildFrameStartUs } from "../client/src/lib/dashcam/timeline";

const callout: ZoomCallout = {
  camera: "front",
  source: { x: 0.98, y: 0.03 },
  inset: { x: 0.96, y: 0.04 },
  magnification: 3,
  startTimeMs: 1000,
  holdDurationMs: 5000,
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

  it("starts at the chosen media time, holds for five seconds, then fades in half a second", () => {
    assert.equal(calloutOpacity(callout, 999), 0);
    assert.equal(calloutOpacity(callout, 1000), 1);
    assert.equal(calloutOpacity(callout, 6000), 1);
    assert.equal(calloutOpacity(callout, 6250), 0.5);
    assert.equal(calloutOpacity(callout, 6500), 0);
    assert.equal(calloutVisible(callout, 6499), true);
    assert.equal(calloutVisible(callout, 6500), false);
    assert.equal(calloutOpacity({ ...callout, holdDurationMs: 1500 }, 2750), 0.5);
  });

  it("uses variable frame durations, not frame counts or wall-clock time", () => {
    const startUs = buildFrameStartUs([1000, 2000, 3000, 250, 250, 500, 500, 500], 9);
    const mediaMs = (index: number) => startUs[index] / 1000;
    assert.equal(mediaMs(1), 1000);
    assert.equal(calloutOpacity(callout, mediaMs(0)), 0);
    assert.equal(calloutOpacity(callout, mediaMs(1)), 1);
    assert.equal(calloutOpacity(callout, mediaMs(3)), 1);
    assert.equal(calloutOpacity(callout, mediaMs(4)), 0.5);
    assert.equal(calloutOpacity(callout, mediaMs(5)), 0);
    assert.equal(calloutOpacity(callout, mediaMs(1)), 1, "seeking back restores the callout");
  });

  it("draws from the original frame at equal opacity in preview and scaled export layouts", () => {
    const draws: { args: unknown[]; alpha: number }[] = [];
    const strokes: number[] = [];
    const source = { frame: "uncomposited-camera-frame" };
    const stack: number[] = [];
    const ctx = {
      globalAlpha: 1,
      save() { stack.push(this.globalAlpha); },
      restore() { this.globalAlpha = stack.pop()!; },
      beginPath() {}, rect() {}, clip() {},
      arc() {}, stroke() { strokes.push(this.globalAlpha); }, moveTo() {}, lineTo() {},
      drawImage(...args: unknown[]) { draws.push({ args, alpha: this.globalAlpha }); },
    } as unknown as CanvasRenderingContext2D;
    const previewTile = { x: 0, y: 0, width: 1920, height: 1080 };
    const exportTile = { x: 640, y: 0, width: 640, height: 360 };
    // Playback advances past the fade, then seeks back into it.
    for (const mediaTimeMs of [999, 1000, 6500, 6250]) {
      drawZoomCalloutAtTime(ctx, source as CanvasImageSource, 1920, 1080, previewTile, callout, mediaTimeMs);
    }
    assert.equal(draws.length, 2, "only active frames draw, including after a backward seek");
    assert.deepEqual(draws.map(draw => draw.alpha), [1, 0.5]);
    assert.ok(strokes.slice(-2).every(alpha => alpha === 0.5), "the source ring and inset border fade too");
    assert.equal(ctx.globalAlpha, 1, "subsequent export overlays and frames retain full opacity");
    draws.splice(0, 2);
    drawZoomCalloutAtTime(ctx, source as CanvasImageSource, 1920, 1080, previewTile, callout, 6250);
    drawZoomCalloutAtTime(ctx, source as CanvasImageSource, 1920, 1080, exportTile, callout, 6250);
    drawZoomCalloutAtTime(ctx, source as CanvasImageSource, 1920, 1080, exportTile, callout, 6500);
    assert.equal(draws.length, 2);
    assert.equal(draws[0].args[0], source);
    assert.equal(draws[1].args[0], source);
    assert.deepEqual(draws.map(draw => draw.alpha), [0.5, 0.5]);
    (draws[0].args.slice(1, 5) as number[]).forEach((value, index) =>
      assert.ok(Math.abs(value - (draws[1].args[index + 1] as number)) < 0.000001),
    );
    const g = calloutGeometry(callout, 1920, 1080, exportTile)!;
    const actual = draws[1].args.slice(5) as number[];
    [g.cx - g.radius, g.cy - g.radius, 2 * g.radius, 2 * g.radius]
      .forEach((value, index) => assert.ok(Math.abs(actual[index] - value) < 0.000001));
  });
});