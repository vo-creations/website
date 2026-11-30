"use client";

import { useEffect } from "react";

// DECISION 2026-11: the cursor is DOM + rAF, not React state. Native cursor stays.
// See docs/DECISIONS.md (topic: mission-accents-2026-11).
const HOVER = "a, button, .hero-slide, .story-clip, .wk";
const VIDEO = ".hero-slide, .story-clip, .wk";

export default function Cursor() {
  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine) and (hover: hover)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!fine.matches || reduce.matches) return;

    const root = document.createElement("div");
    root.className = "vo-cursor";
    root.setAttribute("aria-hidden", "true");
    const dot = document.createElement("div");
    dot.className = "vo-cursor-dot";
    const ring = document.createElement("div");
    ring.className = "vo-cursor-ring";
    const shape = document.createElement("div");
    shape.className = "vo-cursor-ring-shape";
    const play = document.createElement("span");
    play.className = "vo-cursor-play";
    play.textContent = "PLAY";
    shape.appendChild(play);
    ring.appendChild(shape);
    root.append(dot, ring);
    document.body.appendChild(root);

    let x = 0;
    let y = 0;
    let rx = 0;
    let ry = 0;
    let on = false;
    let grow = false;
    let showPlay = false;
    let raf = 0;

    const paint = () => {
      dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    };

    const tick = () => {
      rx += (x - rx) * 0.16;
      ry += (y - ry) * 0.16;
      paint();
      raf = requestAnimationFrame(tick);
    };

    const setFlags = (target: EventTarget | null) => {
      const el = target instanceof Element ? target : null;
      const nextGrow = !!el?.closest(HOVER);
      const nextPlay = !!el?.closest(VIDEO);
      if (nextGrow === grow && nextPlay === showPlay) return;
      grow = nextGrow;
      showPlay = nextPlay;
      root.dataset.grow = grow ? "1" : "0";
      root.dataset.play = showPlay ? "1" : "0";
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType && event.pointerType !== "mouse") return;
      x = event.clientX;
      y = event.clientY;
      if (!on) {
        on = true;
        rx = x;
        ry = y;
        root.dataset.on = "1";
        paint();
        raf = requestAnimationFrame(tick);
      }
      setFlags(event.target);
    };

    const onLeave = () => {
      on = false;
      root.dataset.on = "0";
      cancelAnimationFrame(raf);
    };

    const disable = () => {
      onLeave();
      root.remove();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    fine.addEventListener("change", () => {
      if (!fine.matches) disable();
    });
    reduce.addEventListener("change", () => {
      if (reduce.matches) disable();
    });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      root.remove();
    };
  }, []);

  return null;
}
