// Test-only Vite entry. Exercises the actual player, controls and exporter without authentication
// or checked-in dashcam footage; the browser test supplies generated MP4 files.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VideoPlayer, type VideoPlayerHandle } from "@/components/VideoPlayer";
import { PlaybackControls } from "@/components/PlaybackControls";
import { ZoomCalloutControls } from "@/components/ZoomCalloutControls";
import { VideoExportDialog } from "@/components/VideoExportDialog";
import type { CameraAngle, VideoFrame, VideoConfig } from "@/lib/dashcam/types";
import { DEFAULT_HOLD_DURATION_MS, type ZoomCallout } from "@/lib/dashcam/zoomCallout";
import { timeMsAtFrame } from "@/lib/dashcam/timeline";
import "../index.css";

type Camera = { angle: CameraAngle; file: File; frames: VideoFrame[]; config: VideoConfig; isActive: true };
const angles: CameraAngle[] = ["front", "left", "right", "rear"];

function Harness() {
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [callout, setCallout] = useState<ZoomCallout | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const player = useRef<VideoPlayerHandle>(null);
  const front = cameras.find(c => c.angle === "front");
  const total = front?.frames.length ?? 0;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setFrame(f => Math.min(f + 1, total - 1)), 100);
    return () => clearInterval(timer);
  }, [playing, total]);
  useEffect(() => { if (playing && frame === total - 1) setPlaying(false); }, [frame, total, playing]);

  async function load(files: FileList | null) {
    if (!files) return;
    const loaded = await Promise.all(Array.from(files).map(async (file) => {
      const angle = angles.find(a => file.name.includes(a));
      if (!angle) throw new Error(`Unknown camera: ${file.name}`);
      const mp4 = new window.DashcamMP4(await file.arrayBuffer());
      const config = mp4.getConfig();
      const frames = mp4.parseFrames(null);
      if (!frames.length) throw new Error(`No frames in ${file.name}`);
      // Generated clip has no private telemetry. Synthetic GPS enables the real map export path.
      if (angle === "front") frames.forEach(f => { f.sei = { latitudeDeg: 37, longitudeDeg: -122 }; });
      return { angle, file, config, frames, isActive: true as const };
    }));
    setCameras(loaded);
    setFrame(0);
    setCallout(null);
  }

  return (
    <div className="bg-[#181818] text-white min-h-screen p-4">
      <input aria-label="Generated camera clips" type="file" multiple onChange={e => void load(e.target.files)} />
      {front && (
        <>
          <div style={{ width: 480, height: 360 }}>
            <VideoPlayer ref={player} angle="front" frames={front.frames} config={front.config}
              currentFrame={frame} timelineDurations={front.config.durations}
              isActive isPlaying={playing} callout={callout} editingCallout={editing}
              onCalloutSource={(angle, source) => setCallout(previous => ({
                camera: angle, source, inset: { x: 0.77, y: 0.72 },
                magnification: 3,
                startTimeMs: previous?.startTimeMs ?? timeMsAtFrame(frame, front.config.durations),
                holdDurationMs: previous?.holdDurationMs ?? DEFAULT_HOLD_DURATION_MS,
              }))}
              onCalloutInset={inset => setCallout(c => c && { ...c, inset })} />
          </div>
          <ZoomCalloutControls callout={callout} editing={editing} currentFrame={frame}
            currentTimeMs={timeMsAtFrame(frame, front.config.durations)}
            availableCameras={cameras.map(c => c.angle)} onEditingChange={setEditing} onChange={setCallout} />
          <PlaybackControls isPlaying={playing} currentFrame={frame} totalFrames={total}
            currentTime={frame / 10} duration={total / 10} disabled={false}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onSeek={next => { setFrame(next); void player.current?.renderFrame(next); }}
            onExportVideo={() => { setPlaying(false); setExportOpen(true); }} />
          <VideoExportDialog open={exportOpen} onOpenChange={setExportOpen} cameras={cameras}
            frameDurations={front.config.durations} primaryFilename={front.file.name} callout={callout} />
          <output data-testid="current-frame">{frame}</output>
        </>
      )}
    </div>
  );
}

const queryClient = new QueryClient();
queryClient.setQueryData(["/api/map-available"], { available: true });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}><Harness /></QueryClientProvider>,
);