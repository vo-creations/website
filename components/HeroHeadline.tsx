"use client";

import { useLayoutEffect, useState } from "react";

// DECISION 2026-12: types once, after the intro veil, and does not replay on scroll.
// See docs/DECISIONS.md (topic: hero-typing-2026-12).
const PHRASE = "make them remember.";
const LINE1 = "make them";
const LINE2 = "remember.";

// 66–70ms per character. Nineteen steps land near 1.3s.
function delayFor(index: number) {
  return 66 + ((index * 3) % 5);
}

function lines(count: number) {
  if (count <= LINE1.length) return { line1: PHRASE.slice(0, count), line2: "" };
  return { line1: LINE1, line2: PHRASE.slice(LINE1.length + 1, count) };
}

export default function HeroHeadline() {
  const [count, setCount] = useState(0);
  const [run, setRun] = useState(false);
  const [hold, setHold] = useState(false);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("js-motion")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cancelled = false;
    let timer = 0;
    let started = false;

    const step = (next: number) => {
      if (cancelled) return;
      setCount(next);
      if (next >= PHRASE.length) {
        setHold(true);
        return;
      }
      timer = window.setTimeout(() => step(next + 1), delayFor(next));
    };

    const begin = () => {
      if (cancelled || started) return;
      started = true;
      setRun(true);
      setCount(0);
      timer = window.setTimeout(() => step(1), delayFor(0));
    };

    let observer: MutationObserver | null = null;
    if (root.getAttribute("data-intro") === "play") {
      observer = new MutationObserver(() => {
        if (root.getAttribute("data-intro") !== "play") begin();
      });
      observer.observe(root, { attributes: true, attributeFilter: ["data-intro"] });
    } else {
      begin();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, []);

  const { line1, line2 } = lines(count);
  const caretOnSecond = count > LINE1.length;
  const caret = <span className={hold ? "hero-caret is-hold" : "hero-caret"} />;

  return (
    <div className={hold ? "hero-lockup is-typed" : "hero-lockup"}>
      <h1 className="hero-type" aria-label={PHRASE}>
        <span className="hero-type-ghost" aria-hidden="true">
          <span className="l1">
            {LINE1}
            <span className="hero-caret-slot" />
          </span>
          <span className="l2">
            {LINE2}
            <span className="hero-caret-slot" />
          </span>
        </span>
        <span className="hero-type-live" aria-hidden="true">
          <span className="l1">
            {line1}
            {run && !caretOnSecond ? caret : null}
          </span>
          <span className="l2">
            {line2}
            {run && caretOnSecond ? caret : null}
          </span>
        </span>
      </h1>
      <p className="hlead">
        <span className="hlead-offer">Organic UGC for AI and tech apps.</span>
        <span className="hlead-rest">That&apos;s why we have the biggest numbers: 1B+ organic&nbsp;views.</span>
      </p>
    </div>
  );
}
