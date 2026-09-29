import { useState } from "react";
import { Focus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CameraAngle } from "@/lib/dashcam/types";
import { clamp, type ZoomCallout } from "@/lib/dashcam/zoomCallout";

interface Props {
  callout: ZoomCallout | null;
  editing: boolean;
  currentFrame: number;
  currentTimeMs: number;
  availableCameras: CameraAngle[];
  onEditingChange: (editing: boolean) => void;
  onChange: (callout: ZoomCallout | null) => void;
}

export function ZoomCalloutControls({
  callout, editing, currentTimeMs, availableCameras, onEditingChange, onChange,
}: Props) {
  const [showPosition, setShowPosition] = useState(false);
  const update = (change: Partial<ZoomCallout>) => {
    if (callout) onChange({ ...callout, ...change });
  };
  const formatTime = (ms: number) => {
    const seconds = ms / 1000;
    return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
  };

  return (
    <div className="border-t border-[#393C41] bg-[#202124] px-4 py-2 text-xs text-white/85" data-testid="zoom-callout-controls">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={editing ? "default" : "outline"}
          onClick={() => onEditingChange(!editing)}
          aria-pressed={editing}
          data-testid="button-edit-zoom"
        >
          <Focus className="mr-1.5 h-4 w-4" />
          {callout ? (editing ? "Done editing zoom" : "Edit zoom callout") : "Add zoom callout"}
        </Button>
        {editing && (
          <span className="text-white/60">
            {callout ? "Click to change focus; drag the circle to move it." : "Pause and click a detail in any camera."}
          </span>
        )}
        {callout && (
          <>
            <label className="flex items-center gap-2">
              Camera
              <select
                value={callout.camera}
                onChange={e => update({
                  camera: e.target.value as CameraAngle,
                  source: { x: 0.5, y: 0.5 },
                })}
                className="rounded border border-white/25 bg-[#181818] px-2 py-1 text-white"
                aria-label="Zoom callout camera"
              >
                {availableCameras.map(camera => (
                  <option key={camera} value={camera}>{camera}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              Magnification
              <input
                type="range" min="1.5" max="5" step="0.1"
                value={callout.magnification}
                onChange={e => update({ magnification: Number(e.target.value) })}
                aria-label="Callout magnification"
              />
              <span className="w-8 font-mono">{callout.magnification.toFixed(1)}×</span>
            </label>
            <Button type="button" size="sm" variant="outline" onClick={() => setShowPosition(v => !v)}>
              {showPosition ? "Hide position" : "Position"}
            </Button>
            <Button
              type="button" size="sm" variant="outline"
              onClick={() => update({ startTimeMs: currentTimeMs })}
            >
              Start at playhead
            </Button>
            <span className="font-mono text-white/65" data-testid="zoom-callout-start">
              Starts {formatTime(callout.startTimeMs)}
            </span>
            <label className="flex items-center gap-2">
              Hold for
              <input
                type="number" min="0.1" max="600" step="0.1"
                value={callout.holdDurationMs / 1000}
                onChange={e => {
                  const value = Number(e.target.value);
                  if (e.target.value !== "" && Number.isFinite(value)) {
                    update({ holdDurationMs: Math.round(clamp(value, 0.1, 600) * 1000) });
                  }
                }}
                className="w-16 rounded border border-white/25 bg-[#181818] px-2 py-1 text-white"
                aria-label="Zoom callout hold duration in seconds"
                data-testid="zoom-callout-duration"
              />
              seconds, then fade out over 0.5s
            </label>
            <Button type="button" size="sm" variant="ghost" onClick={() => { onChange(null); onEditingChange(false); }}>
              <X className="mr-1 h-3.5 w-3.5" /> Remove
            </Button>
          </>
        )}
      </div>
      {callout && showPosition && (
        <div className="mt-2 flex flex-wrap gap-4">
          {(["x", "y"] as const).map((axis) => (
            <label key={axis} className="flex items-center gap-2">
              Inset {axis === "x" ? "horizontal" : "vertical"}
              <input
                type="range" min="20" max="80" step="1"
                value={Math.round(callout.inset[axis] * 100)}
                onChange={e => update({ inset: { ...callout.inset, [axis]: Number(e.target.value) / 100 } })}
              />
              <span className="w-8 font-mono">{Math.round(callout.inset[axis] * 100)}%</span>
            </label>
          ))}
          {(["x", "y"] as const).map((axis) => (
            <label key={`focus-${axis}`} className="flex items-center gap-2">
              Focus {axis === "x" ? "horizontal" : "vertical"}
              <input
                type="range" min="0" max="100" step="1"
                value={Math.round(callout.source[axis] * 100)}
                onChange={e => update({ source: { ...callout.source, [axis]: Number(e.target.value) / 100 } })}
              />
              <span className="w-8 font-mono">{Math.round(callout.source[axis] * 100)}%</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}