---
name: Video callout compositing
description: Consistent magnified video details in playback and exported footage
---

Sample zoom callouts from the uncomposited camera frame, rather than from a canvas that already includes HUD, maps, or callouts. Keep the source and destination coordinates relative to the selected camera image, not the whole multi-camera output. In exports, place the finished inset above other overlays.

**Why:** Sampling a composited frame can recursively magnify the inset or include unrelated overlays. A map drawn after the inset can also cover the area the user was trying to highlight.

**How to apply:** Use the same geometry and active-frame rules for live viewing and exported footage, including different camera tile sizes and layouts. Keep all video pixels in the browser.