"use client";

import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";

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
    let finished = false;

    const revealNow = () => {
      const page = window as Window & { __voIntro?: string };
      page.__voIntro = "done";
      if (root.getAttribute("data-intro") === "play") root.setAttribute("data-intro", "done");
      root.classList.add("hero-type-instant");
      setRun(true);
      setCount(PHRASE.length);
      setHold(true);
    };

    const finish = () => {
      if (cancelled || finished) return;
      finished = true;
      started = true;
      window.clearTimeout(timer);
      revealNow();
    };

    // A click's default action scrolls before React would otherwise paint.
    const finishBeforeScroll = () => {
      if (cancelled || finished) return;
      finished = true;
      started = true;
      window.clearTimeout(timer);
      const page = window as Window & { __voIntro?: string };
      page.__voIntro = "done";
      if (root.getAttribute("data-intro") === "play") root.setAttribute("data-intro", "done");
      root.classList.add("hero-type-instant");
      flushSync(() => {
        setRun(true);
        setCount(PHRASE.length);
        setHold(true);
      });
    };

    const step = (next: number) => {
      if (cancelled || finished) return;
      setCount(next);
      if (next >= PHRASE.length) {
        finished = true;
        setHold(true);
        return;
      }
      timer = window.setTimeout(() => step(next + 1), delayFor(next));
    };

    const begin = () => {
      if (cancelled || started || finished) return;
      started = true;
      setRun(true);
      setCount(0);
      timer = window.setTimeout(() => step(1), delayFor(0));
    };

    const onClick = (event: MouseEvent) => {
      if (finished) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!link) return;
      const href = link.getAttribute("href") || "";
      const hashAt = href.indexOf("#");
      if (hashAt < 0) return;
      const hash = href.slice(hashAt);
      if (hash.length < 2) return;
      const url = new URL(href, window.location.href);
      const here = window.location.pathname.replace(/\/$/, "") || "/";
      const there = url.pathname.replace(/\/$/, "") || "/";
      if (there !== here) return;
      finishBeforeScroll();
    };

    const onHash = () => {
      if (window.location.hash) finish();
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("hashchange", onHash);

    let observer: MutationObserver | null = null;
    if (root.classList.contains("hero-type-instant") || window.location.hash) {
      finish();
    } else if (root.getAttribute("data-intro") === "play") {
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
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("hashchange", onHash);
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
