import type { SeiMetadataRaw } from "./types";

/**
 * Returns the effective accelerator value (0..1) to display for the ACCEL label.
 *
 * Why this exists:
 * - `acceleratorPedalPosition` is the physical pedal sensor. Under FSD / Autopilot
 *   it is frequently 0 even while the car is actually accelerating.
 * - `linearAccelerationMps2X` is the actual longitudinal acceleration the vehicle
 *   is experiencing (what the overlay visualizes and what the user "feels" in the video).
 *
 * This function prefers the pedal when the driver is clearly pressing it,
 * otherwise derives a sensible 0-100% value from linear accel so the HUD
 * matches what the user sees happening in the video.
 */
export function getDisplayedAccelFraction(m: SeiMetadataRaw | null | undefined): number {
  if (!m) return 0;

  const pedal = m.acceleratorPedalPosition ?? 0;
  if (pedal > 0.06) {
    // Driver is pressing the pedal — use the real pedal value
    return Math.max(0, Math.min(1, pedal));
  }

  const ax = m.linearAccelerationMps2X ?? 0;
  if (ax <= 0.35) {
    // Below deadband (noise / coast / slight decel) → show 0
    return 0;
  }

  // Positive acceleration under FSD / TACC / no-pedal driving.
  // Scale so ~4 m/s² feels like "strong" (100%). This aligns with the
  // visual boost scaling already used in FrontCameraOverlay (ax / 5).
  return Math.max(0, Math.min(1, (ax - 0.35) / 3.65));
}
