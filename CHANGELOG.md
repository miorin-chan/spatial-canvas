# Changelog

## 0.1.2 — 2026-12-30

- Repaint edges whenever their colors change, wherever on the page the theme is switched.
- Zoom at the pointer again after the page has scrolled or moved the canvas.
- Leave fingers alone in a dialog that opened from the canvas, and export `isOnCanvas`, which tells the two apart.

## 0.1.1 — 2026-12-30

- Pan with one finger and pinch to zoom around the point between two fingers.
  Continue panning when one finger lifts, and let scrollable content handle gestures while it can still scroll.

## 0.1.0

- Extract the camera geometry, camera state machine, counter-scale registry, and canvas edge layer
  from `@miorin/resonance` 0.1.4.
