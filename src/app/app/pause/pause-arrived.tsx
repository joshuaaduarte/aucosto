"use client";

// Tells the watcher this pause is on screen, so it lifts its cover and stops waiting.

import { useEffect } from "react";
import { PAUSE_ARRIVED } from "../_components/pause-check";

export function PauseArrived() {
  useEffect(() => {
    window.dispatchEvent(new Event(PAUSE_ARRIVED));
  }, []);
  return null;
}
