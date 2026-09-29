import type { CameraAngle } from "./types";

export interface Point {
  x: number;
  y: number;
}

export interface ZoomCallout {
  camera: CameraAngle;
  source: Point;
  inset: Point;
  magnification: number;
  startTimeMs: number;
  holdDurationMs: number;
}

export const DEFAULT_INSET: Point = { x: 0.77, y: 0.28 };
export const INSET_RADIUS_FRACTION = 0.19;
export const DEFAULT_HOLD_DURATION_MS = 5000;
export const FADE_OUT_DURATION_MS = 500;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function calloutOpacity(callout: ZoomCallout, mediaTimeMs: number): number {
  const elapsed = mediaTimeMs - callout.startTimeMs;
  if (elapsed < 0 || !Number.isFinite(elapsed)) return 0;
  if (elapsed <= callout.holdDurationMs) return 1;
  return clamp(1 - (elapsed - callout.holdDurationMs) / FADE_OUT_DURATION_MS, 0, 1);
}

export function calloutVisible(callout: ZoomCallout, mediaTimeMs: number): boolean {
  return calloutOpacity(callout, mediaTimeMs) > 0;
}

export function insetRadius(width: number, height: number): number {
  return Math.min(width, height) * INSET_RADIUS_FRACTION;
}

export function insetCenter(point: Point, width: number, height: number): Point {
  const radius = insetRadius(width, height);
  return {
    x: clamp(point.x * width, radius + 2, width - radius - 2),
    y: clamp(point.y * height, radius + 2, height - radius - 2),
  };
}

// Canvas object-fit: contain may create letterboxing when the cell is resized.
// Ignore clicks in the bars instead of selecting the wrong source pixels.
export function pointerToVideo(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number; width: number; height: number },
  videoWidth: number,
  videoHeight: number,
): Point | null {
  if (bounds.width <= 0 || bounds.height <= 0 || videoWidth <= 0 || videoHeight <= 0) return null;
  const scale = Math.min(bounds.width / videoWidth, bounds.height / videoHeight);
  const shownWidth = videoWidth * scale;
  const shownHeight = videoHeight * scale;
  const x = (clientX - bounds.left - (bounds.width - shownWidth) / 2) / shownWidth;
  const y = (clientY - bounds.top - (bounds.height - shownHeight) / 2) / shownHeight;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export function calloutGeometry(
  callout: ZoomCallout,
  sourceWidth: number,
  sourceHeight: number,
  tile: { x: number; y: number; width: number; height: number },
) {
  if (sourceWidth <= 0 || sourceHeight <= 0 || tile.width <= 0 || tile.height <= 0) return null;
  const radius = insetRadius(tile.width, tile.height);
  const center = insetCenter(callout.inset, tile.width, tile.height);
  const zoom = clamp(callout.magnification, 1.5, 5);
  const cropWidth = Math.min(sourceWidth, (2 * radius / zoom) * (sourceWidth / tile.width));
  const cropHeight = Math.min(sourceHeight, (2 * radius / zoom) * (sourceHeight / tile.height));
  return {
    cx: tile.x + center.x,
    cy: tile.y + center.y,
    sx: clamp(callout.source.x * sourceWidth - cropWidth / 2, 0, sourceWidth - cropWidth),
    sy: clamp(callout.source.y * sourceHeight - cropHeight / 2, 0, sourceHeight - cropHeight),
    cropWidth,
    cropHeight,
    sourceX: tile.x + callout.source.x * tile.width,
    sourceY: tile.y + callout.source.y * tile.height,
    radius,
    sourceRadius: radius / zoom,
  };
}

export function drawZoomCallout(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  tile: { x: number; y: number; width: number; height: number },
  callout: ZoomCallout,
): void {
  const g = calloutGeometry(callout, sourceWidth, sourceHeight, tile);
  if (!g) return;

  ctx.save();
  // Confine both the connector and the inset to their camera tile.
  ctx.beginPath();
  ctx.rect(tile.x, tile.y, tile.width, tile.height);
  ctx.clip();

  ctx.lineWidth = Math.max(2, g.radius * 0.015);
  ctx.strokeStyle = "#E82127";
  ctx.beginPath();
  ctx.arc(g.sourceX, g.sourceY, g.sourceRadius, 0, Math.PI * 2);
  ctx.stroke();

  const distance = Math.hypot(g.cx - g.sourceX, g.cy - g.sourceY);
  if (distance > g.radius + g.sourceRadius + 4) {
    const ux = (g.cx - g.sourceX) / distance;
    const uy = (g.cy - g.sourceY) / distance;
    ctx.beginPath();
    ctx.moveTo(g.sourceX + ux * g.sourceRadius, g.sourceY + uy * g.sourceRadius);
    ctx.lineTo(g.cx - ux * g.radius, g.cy - uy * g.radius);
    ctx.stroke();
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(
    sourceImage, g.sx, g.sy, g.cropWidth, g.cropHeight,
    g.cx - g.radius, g.cy - g.radius, g.radius * 2, g.radius * 2,
  );
  ctx.restore();

  ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
  ctx.shadowBlur = g.radius * 0.08;
  ctx.lineWidth = Math.max(2, g.radius * 0.018);
  ctx.strokeStyle = "white";
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawZoomCalloutAtTime(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  tile: { x: number; y: number; width: number; height: number },
  callout: ZoomCallout,
  mediaTimeMs: number,
): void {
  const opacity = calloutOpacity(callout, mediaTimeMs);
  if (opacity <= 0) return;
  ctx.save();
  ctx.globalAlpha *= opacity;
  try {
    drawZoomCallout(ctx, sourceImage, sourceWidth, sourceHeight, tile, callout);
  } finally {
    ctx.restore();
  }
}