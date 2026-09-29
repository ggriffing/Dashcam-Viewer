import { useEffect, useRef, forwardRef, useImperativeHandle, useCallback } from "react";
import type { CameraAngle, VideoFrame as DashcamVideoFrame, VideoConfig, SeiMetadataRaw } from "@/lib/dashcam/types";
import { buildFrameStartUs, forwardDecodeStart, frameIndexAtTimestampUs } from "@/lib/dashcam/timeline";
import { FrontCameraOverlay } from "./FrontCameraOverlay";
import {
  drawZoomCalloutAtTime, insetCenter, insetRadius, pointerToVideo,
  type Point, type ZoomCallout,
} from "@/lib/dashcam/zoomCallout";

interface VideoPlayerProps {
  angle: CameraAngle;
  frames: DashcamVideoFrame[];
  config: VideoConfig | null;
  currentFrame: number;
  timelineDurations: number[];
  isActive: boolean;
  overlayMetadata?: SeiMetadataRaw | null;
  isPlaying?: boolean;
  callout?: ZoomCallout | null;
  editingCallout?: boolean;
  onCalloutSource?: (angle: CameraAngle, point: Point) => void;
  onCalloutInset?: (point: Point) => void;
}

export interface VideoPlayerHandle {
  renderFrame: (frameIndex: number) => Promise<void>;
  getCanvas: () => HTMLCanvasElement | null;
}

const ANGLE_LABELS: Record<CameraAngle, string> = {
  front: "FRONT",
  left: "LEFT",
  right: "RIGHT",
  rear: "REAR",
};

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(
  function VideoPlayer({
    angle, frames, config, currentFrame, timelineDurations, isActive, overlayMetadata, isPlaying = false,
    callout, editingCallout = false, onCalloutSource, onCalloutInset,
  }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const zoomCanvasRef = useRef<HTMLCanvasElement>(null);
    const gestureRef = useRef<"focus" | "inset" | null>(null);
    const decoderRef = useRef<VideoDecoder | null>(null);
    const decodingRef = useRef(false);
    const pendingFrameRef = useRef<number | null>(null);
    const currentFrameRef = useRef(currentFrame);
    currentFrameRef.current = currentFrame;
    const targetFrameRef = useRef(0);
    const renderFrameRef = useRef<(frameIndex: number) => Promise<void>>(async () => {});

    // Track decoder state for reuse across frames (key stabilization change).
    // We keep one decoder alive per VideoPlayer while the clip data is valid.
    // We only recreate when we must (backward seek across GOP boundary, new load, error).
    const decoderLastKeyframeRef = useRef<number>(-1);
    const decoderLastFrameRef = useRef<number>(-1);

    // Highest logical frame index we've painted for this player.
    // Used to drop late-arriving outputs from previous decode requests
    // (prevents jitter / jumping backward after the "latest wins" painting change).
    const lastPaintedFrameRef = useRef<number>(-1);
    const visibleFrameRef = useRef<number>(-1);
    const frameStartUsRef = useRef<number[]>([]);
    const timelineStartUsRef = useRef<number[]>([]);
    const redrawRef = useRef<() => void>(() => {});

    const redrawCallout = useCallback(() => {
      const overlay = zoomCanvasRef.current;
      const source = canvasRef.current;
      if (!overlay || !source) return;
      const ctx = overlay.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      if (callout?.camera === angle && visibleFrameRef.current >= 0 && visibleFrameRef.current < frames.length) {
        drawZoomCalloutAtTime(
          ctx, source, source.width, source.height,
          { x: 0, y: 0, width: overlay.width, height: overlay.height }, callout,
          (timelineStartUsRef.current[visibleFrameRef.current] ?? 0) / 1000,
        );
      }
    }, [angle, callout, frames.length]);
    redrawRef.current = redrawCallout;
    useEffect(() => { redrawCallout(); }, [redrawCallout, currentFrame]);

    const pointerPosition = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = zoomCanvasRef.current;
      if (!canvas) return null;
      return pointerToVideo(
        event.clientX, event.clientY, canvas.getBoundingClientRect(),
        canvas.width, canvas.height,
      );
    };

    const moveInset = (point: Point) => {
      if (!config) return;
      const r = insetRadius(config.width, config.height);
      onCalloutInset?.({
        x: Math.max(r / config.width, Math.min(1 - r / config.width, point.x)),
        y: Math.max(r / config.height, Math.min(1 - r / config.height, point.y)),
      });
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (!editingCallout) return;
      const point = pointerPosition(event);
      if (!point || !config) return;
      const center = callout?.camera === angle
        ? insetCenter(callout.inset, config.width, config.height) : null;
      const x = point.x * config.width;
      const y = point.y * config.height;
      gestureRef.current = center && Math.hypot(x - center.x, y - center.y) <= insetRadius(config.width, config.height)
        ? "inset" : "focus";
      event.currentTarget.setPointerCapture(event.pointerId);
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (gestureRef.current !== "inset") return;
      const point = pointerPosition(event);
      if (point) moveInset(point);
    };

    const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const mode = gestureRef.current;
      gestureRef.current = null;
      const point = pointerPosition(event);
      if (!point) return;
      if (mode === "inset") moveInset(point);
      if (mode === "focus") onCalloutSource?.(angle, point);
    };

    const destroyDecoder = useCallback(() => {
      if (decoderRef.current) {
        try {
          decoderRef.current.close();
        } catch {}
        decoderRef.current = null;
      }
      decoderLastKeyframeRef.current = -1;
      decoderLastFrameRef.current = -1;
      // Note: we intentionally do *not* reset lastPaintedFrameRef here.
      // Resetting it on every intra-clip GOP transition was allowing late outputs
      // from the previous decoder (just before close) to paint older frames
      // after we started the new GOP. We only reset on a full new clip load.
    }, []);

    const handleDecoderOutput = useCallback((videoFrame: VideoFrame) => {
      try {
        const logicalIndex = frameIndexAtTimestampUs(videoFrame.timestamp, frameStartUsRef.current);
        const target = targetFrameRef.current;
        // Only paint the requested frame (or one behind, for decoder delay).
        // Never redraw the same index — a later empty EOS output with the same
        // timestamp was overwriting the picture (flash, then blank canvas).
        const canvas = canvasRef.current;
        const outputCtx = canvas?.getContext("2d");
        if (
          outputCtx &&
          logicalIndex <= target &&
          logicalIndex >= target - 1 &&
          logicalIndex > lastPaintedFrameRef.current
        ) {
          outputCtx.drawImage(videoFrame, 0, 0, outputCtx.canvas.width, outputCtx.canvas.height);
          lastPaintedFrameRef.current = logicalIndex;
          visibleFrameRef.current = logicalIndex;
          redrawRef.current();
        }
      } finally {
        videoFrame.close();
      }
    }, []);

    const renderFrame = useCallback(async (frameIndex: number) => {
      if (!frames.length || !config || !canvasRef.current) return;

      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;

      targetFrameRef.current = frameIndex;

      // If we're seeking backward (or to a much earlier frame), reset the
      // painted-frame guard so older frames are allowed to draw again.
      // Without this, dragging the scrubber to the far left would appear
      // to freeze on the first frame (the guard would reject all outputs
      // whose logical index is < the previously painted high number).
      if (frameIndex < lastPaintedFrameRef.current) {
        lastPaintedFrameRef.current = -1;
      }

      // Serialization guard for rapid renderFrame calls.
      // After the Phase 1 decoder reuse work, overlapping decodes on the same
      // player are rare. This guard now mainly protects against pathological
      // cases (very rapid seeking + loading). If a decode is in flight we
      // remember only the most recent requested frame and process it after
      // the current one finishes.
      if (decodingRef.current) {
        pendingFrameRef.current = frameIndex;
        return;
      }

      let keyIdx = frameIndex;
      while (keyIdx >= 0 && !frames[keyIdx].keyframe) keyIdx--;
      if (keyIdx < 0) {
        showError(ctx, config, "No preceding keyframe");
        return;
      }

      const decoderReady =
        decoderRef.current != null && decoderRef.current.state === "configured";

      // Already showing this frame — skip a full re-decode.
      if (decoderReady && decoderLastFrameRef.current === frameIndex) {
        return;
      }

      decodingRef.current = true;

      try {
        // Keep one VideoDecoder alive while playback moves forward, including
        // across the keyframe Tesla writes about every 500ms. Recreating and
        // flush() at that boundary is what made playback hitch: on VideoToolbox
        // flush ends the stream, so the next frame had to reopen the decoder.
        // Reopen only for a cold start, a backward seek, or a long jump.
        const reuseFrom = forwardDecodeStart(
          frameIndex,
          decoderLastFrameRef.current,
          decoderReady,
        );
        const canReuse = reuseFrom !== null;

        if (!canReuse) {
          destroyDecoder();
        }

        const startIdx = canReuse ? reuseFrom : keyIdx;

        if (!canReuse) {
          decoderRef.current = new VideoDecoder({
            output: handleDecoderOutput,
            error: () => {
              destroyDecoder();
            },
          });

          decoderRef.current.configure({
            codec: config.codec,
            codedWidth: config.width,
            codedHeight: config.height,
          });
        }

        const DashcamMP4Class = window.DashcamMP4;
        for (let i = startIdx; i <= frameIndex; i++) {
          const frame = frames[i];
          const sc = new Uint8Array([0, 0, 0, 1]);
          const data = frame.keyframe
            ? DashcamMP4Class.concat(
                sc,
                frame.sps || config.sps,
                sc,
                frame.pps || config.pps,
                sc,
                frame.data
              )
            : DashcamMP4Class.concat(sc, frame.data);

          const chunk = new EncodedVideoChunk({
            type: frame.keyframe ? "key" : "delta",
            timestamp: frameStartUsRef.current[i] ?? 0,
            data,
          });
          decoderRef.current!.decode(chunk);
        }

        decoderLastKeyframeRef.current = keyIdx;
        decoderLastFrameRef.current = frameIndex;

        // A warm decoder emits the next picture on its own. Waiting here, and
        // flushing when that wait loses the race, stalls the picture once per
        // keyframe. Flush only a decoder that has not painted yet: VideoToolbox
        // often holds the first picture until flush, and flush ends the stream.
        if (!canReuse) {
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve());
          });
          if (
            decoderRef.current?.state === "configured" &&
            lastPaintedFrameRef.current < startIdx
          ) {
            try {
              await decoderRef.current.flush();
            } catch {
              // aborted if the decoder was closed
            }
            destroyDecoder();
          }
        }
      } catch (err: any) {
        if (!err.message?.includes("Aborted")) {
          const errCtx = canvasRef.current?.getContext("2d");
          if (errCtx && config) {
            showError(errCtx, config, "Decode failed");
          }
        }
        // On any error we destroy the decoder so the next attempt starts fresh.
        destroyDecoder();
      } finally {
        decodingRef.current = false;

        // If a newer frame request arrived while we were decoding, process it now.
        // This keeps the "latest wins" behavior even under rapid input.
        if (pendingFrameRef.current !== null) {
          const next = pendingFrameRef.current;
          pendingFrameRef.current = null;
          renderFrame(next);
        }
      }
    }, [frames, config, destroyDecoder, handleDecoderOutput]);

    renderFrameRef.current = renderFrame;

    useImperativeHandle(ref, () => ({
      renderFrame,
      getCanvas: () => canvasRef.current,
    }));

    // Size the canvas and paint the first frame when a clip is loaded.
    // Playback and seeking call renderFrame imperatively.
    // Canvas resize must happen in this same effect, before decode — assigning
    // canvas.width clears the bitmap, which is what made the first frame flash
    // then disappear when it ran after a successful paint.
    useEffect(() => {
      frameStartUsRef.current = buildFrameStartUs(config?.durations ?? [], frames.length);
      timelineStartUsRef.current = buildFrameStartUs(timelineDurations, frames.length);
      if (config && canvasRef.current) {
        canvasRef.current.width = config.width;
        canvasRef.current.height = config.height;
        if (zoomCanvasRef.current) {
          zoomCanvasRef.current.width = config.width;
          zoomCanvasRef.current.height = config.height;
        }
      }
      destroyDecoder();
      lastPaintedFrameRef.current = -1;
      visibleFrameRef.current = -1;
      pendingFrameRef.current = null;
      if (isActive && frames.length > 0) {
        void renderFrameRef.current(currentFrameRef.current);
      }
    }, [frames, config, timelineDurations, isActive, destroyDecoder]);

    // Final safety net on unmount.
    useEffect(() => {
      return () => {
        if (decoderRef.current) {
          try {
            decoderRef.current.close();
          } catch {}
        }
      };
    }, []);

    return (
      <div 
        className="relative w-full h-full bg-black"
        style={{ clipPath: 'inset(0)', overflow: 'hidden', contain: 'paint' }}
        data-testid={`video-player-${angle}`}
      >
        <canvas
          ref={canvasRef}
          className="w-full h-full object-contain"
        />
        <div className="absolute top-2 left-2 px-2 py-1 bg-black/70 rounded text-xs font-mono text-[#00FF00]">
          {ANGLE_LABELS[angle]}
        </div>
        {angle === "front" && isActive && (
          <FrontCameraOverlay metadata={overlayMetadata ?? null} isPlaying={isPlaying} />
        )}
        {isActive && config && (
          <canvas
            ref={zoomCanvasRef}
            className={`absolute inset-0 h-full w-full object-contain ${editingCallout ? "cursor-crosshair" : "pointer-events-none"}`}
            style={{ zIndex: 20, touchAction: editingCallout ? "none" : undefined }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { gestureRef.current = null; }}
            aria-label={`Zoom callout selection on ${angle} camera`}
            data-testid={`zoom-callout-canvas-${angle}`}
          />
        )}
        {!isActive && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80">
            <span className="text-muted-foreground text-sm">No video loaded</span>
          </div>
        )}
      </div>
    );
  }
);

function showError(ctx: CanvasRenderingContext2D, config: VideoConfig, msg: string) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, config.width, config.height);
  ctx.fillStyle = "#ff6b6b";
  ctx.font = "bold 18px Roboto, system-ui";
  ctx.textAlign = "center";
  ctx.fillText(msg, config.width / 2, config.height / 2 - 10);
  ctx.fillStyle = "#888";
  ctx.font = "14px Roboto, system-ui";
  ctx.fillText("Check console for details", config.width / 2, config.height / 2 + 18);
}
