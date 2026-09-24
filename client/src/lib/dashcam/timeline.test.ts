import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FALLBACK_FRAME_DURATION_MS,
  buildFrameStartUs,
  catchUpFrameIndex,
  forwardDecodeStart,
  frameDurationMs,
  frameIndexAtTimestampUs,
  timeMsAtFrame,
  timestampUsAtFrame,
  totalDurationMs,
} from "./timeline.ts";

describe("frameDurationMs", () => {
  it("uses the per-frame duration when present", () => {
    assert.equal(frameDurationMs(1, [10, 40, 10]), 40);
  });

  it("falls back when the duration is missing or non-positive", () => {
    assert.equal(frameDurationMs(5, [33]), FALLBACK_FRAME_DURATION_MS);
    assert.equal(frameDurationMs(0, [0]), FALLBACK_FRAME_DURATION_MS);
    assert.equal(frameDurationMs(0, [-1]), FALLBACK_FRAME_DURATION_MS);
  });
});

describe("timeMsAtFrame / totalDurationMs", () => {
  const vfr = [40, 20, 60];

  it("reports time at the start of a frame as the sum of prior durations", () => {
    assert.equal(timeMsAtFrame(0, vfr), 0);
    assert.equal(timeMsAtFrame(1, vfr), 40);
    assert.equal(timeMsAtFrame(2, vfr), 60);
    assert.equal(timeMsAtFrame(3, vfr), 120);
  });

  it("does not use average frame duration for VFR clips", () => {
    const avgBasedTimeAtFrame2 = 2 * ((40 + 20 + 60) / 3);
    assert.notEqual(timeMsAtFrame(2, vfr), avgBasedTimeAtFrame2);
  });

  it("totals duration for a given frame count, padding missing entries", () => {
    assert.equal(totalDurationMs(vfr, 3), 120);
    assert.equal(totalDurationMs(vfr, 4), 120 + FALLBACK_FRAME_DURATION_MS);
    assert.equal(totalDurationMs([], 2), 2 * FALLBACK_FRAME_DURATION_MS);
  });
});

describe("timestampUsAtFrame / frameIndexAtTimestampUs", () => {
  const vfr = [40, 20, 60];

  it("converts frame index to microseconds from cumulative durations", () => {
    assert.equal(timestampUsAtFrame(0, vfr), 0);
    assert.equal(timestampUsAtFrame(1, vfr), 40_000);
    assert.equal(timestampUsAtFrame(2, vfr), 60_000);
  });

  it("does not assume a fixed 30fps 33333us tick", () => {
    assert.notEqual(timestampUsAtFrame(2, vfr), 2 * 33333);
  });

  it("round-trips index through timestamp lookup", () => {
    const startUs = buildFrameStartUs(vfr, 3);
    for (let i = 0; i < 3; i++) {
      assert.equal(frameIndexAtTimestampUs(startUs[i], startUs), i);
    }
  });

  it("maps timestamps slightly off a frame start to the nearest frame", () => {
    const startUs = buildFrameStartUs(vfr, 3);
    assert.equal(frameIndexAtTimestampUs(39_000, startUs), 1);
    assert.equal(frameIndexAtTimestampUs(1_000, startUs), 0);
  });
});

describe("forwardDecodeStart", () => {
  it("continues a live decoder across the next keyframe", () => {
    assert.equal(forwardDecodeStart(18, 17, true), 18);
  });

  it("reopens the decoder for a backward seek or a long jump", () => {
    assert.equal(forwardDecodeStart(10, 40, true), null);
    assert.equal(forwardDecodeStart(100, 10, true), null);
    assert.equal(forwardDecodeStart(1, -1, true), null);
    assert.equal(forwardDecodeStart(1, 0, false), null);
  });
});

describe("catchUpFrameIndex", () => {
  it("advances through every frame whose start time has passed", () => {
    const durations = [10, 10, 10, 10];
    assert.deepEqual(catchUpFrameIndex(25, durations, 4, 0, 0), { index: 2, startMs: 20 });
  });

  it("stays put when the next frame has not started", () => {
    assert.deepEqual(catchUpFrameIndex(9, [10, 10], 2, 0, 0), { index: 0, startMs: 0 });
  });
});
