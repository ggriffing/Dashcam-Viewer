/** Default Tesla dashcam frame duration when stts data is missing (ms). */
export const FALLBACK_FRAME_DURATION_MS = 33.33;

export function frameDurationMs(index: number, durationsMs: number[]): number {
  const duration = durationsMs[index];
  return duration != null && duration > 0 ? duration : FALLBACK_FRAME_DURATION_MS;
}

/** Media time at the start of `index`, in milliseconds. */
export function timeMsAtFrame(index: number, durationsMs: number[]): number {
  const count = Math.max(0, index);
  let timeMs = 0;
  for (let i = 0; i < count; i++) {
    timeMs += frameDurationMs(i, durationsMs);
  }
  return timeMs;
}

export function totalDurationMs(durationsMs: number[], frameCount: number): number {
  let timeMs = 0;
  for (let i = 0; i < frameCount; i++) {
    timeMs += frameDurationMs(i, durationsMs);
  }
  return timeMs;
}

/** WebCodecs timestamps are microseconds. */
export function timestampUsAtFrame(index: number, durationsMs: number[]): number {
  return Math.round(timeMsAtFrame(index, durationsMs) * 1000);
}

export function buildFrameStartUs(durationsMs: number[], frameCount: number): number[] {
  const starts = new Array<number>(frameCount);
  let timeMs = 0;
  for (let i = 0; i < frameCount; i++) {
    starts[i] = Math.round(timeMs * 1000);
    timeMs += frameDurationMs(i, durationsMs);
  }
  return starts;
}

/**
 * How many not-yet-decoded frames we will feed into the live decoder.
 * Playback steps one frame at a time. A short catch-up, including the
 * keyframe Tesla inserts about every 500ms, stays on that decoder.
 * A longer jump reopens at the preceding keyframe instead.
 */
export const MAX_DECODER_FORWARD_GAP = 24;

/**
 * First frame to feed the current decoder, or null when the decoder must
 * be reopened at `keyframeIndex` (cold start, backward seek, or a long jump).
 */
export function forwardDecodeStart(
  frameIndex: number,
  decodedThrough: number,
  decoderReady: boolean,
  maxGap = MAX_DECODER_FORWARD_GAP,
): number | null {
  if (!decoderReady || decodedThrough < 0) return null;
  const gap = frameIndex - decodedThrough;
  if (gap <= 0 || gap > maxGap) return null;
  return decodedThrough + 1;
}

/**
 * Frame that should be on screen at `mediaMs`, walking forward from a known
 * frame so a late tick catches up instead of inserting a pause.
 */
export function catchUpFrameIndex(
  mediaMs: number,
  durationsMs: number[],
  frameCount: number,
  fromIndex: number,
  fromStartMs: number,
): { index: number; startMs: number } {
  let index = Math.max(0, fromIndex);
  let startMs = fromStartMs;
  if (frameCount <= 0) return { index: 0, startMs: 0 };

  while (index + 1 < frameCount) {
    const nextStart = startMs + frameDurationMs(index, durationsMs);
    if (mediaMs < nextStart) break;
    startMs = nextStart;
    index++;
  }
  return { index, startMs };
}

/** Map a decoder output timestamp to the nearest frame start. */
export function frameIndexAtTimestampUs(timestampUs: number, startUs: number[]): number {
  if (startUs.length === 0) return 0;

  let lo = 0;
  let hi = startUs.length - 1;
  let lastAtOrBefore = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (startUs[mid] <= timestampUs) {
      lastAtOrBefore = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (lastAtOrBefore + 1 < startUs.length) {
    const distPrev = timestampUs - startUs[lastAtOrBefore];
    const distNext = startUs[lastAtOrBefore + 1] - timestampUs;
    if (distNext < distPrev) return lastAtOrBefore + 1;
  }

  return lastAtOrBefore;
}
