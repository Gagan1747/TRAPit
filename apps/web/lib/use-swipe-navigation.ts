"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const MIN_DISTANCE = 60;
const MAX_DURATION_MS = 700;
const EDGE_SLACK = 2;

type Point = { time: number; x: number; y: number };

/**
 * Swipe up moves on and swipe down goes back. On a question taller than the screen the swipe only counts
 * once that edge is already in view, so ordinary scrolling never changes the question.
 */
export function resolveQuestionSwipe(
  start: Point,
  end: Point,
  edges: { bottomVisible: boolean; topVisible: boolean },
): "next" | "previous" | null {
  const distance = end.y - start.y;
  if (end.time - start.time > MAX_DURATION_MS) return null;
  if (Math.abs(distance) < MIN_DISTANCE || Math.abs(distance) < Math.abs(end.x - start.x) * 1.5) return null;
  if (distance < 0) return edges.bottomVisible ? "next" : null;
  return edges.topVisible ? "previous" : null;
}

/** Returns a ref for the question card. */
export function useSwipeNavigation(handlers: { onNext: () => void; onPrevious: () => void }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!node) return;
    let start: (Point & { bottomVisible: boolean; topVisible: boolean }) | null = null;
    const root = document.documentElement;
    const previousOverscroll = root.style.overscrollBehaviorY;
    // Stops a downward swipe from reloading the page on phones.
    root.style.overscrollBehaviorY = "contain";

    function handleStart(event: TouchEvent) {
      const touch = event.touches[0];
      const target = event.target as HTMLElement;
      if (event.touches.length !== 1 || !touch || target.closest("button, a, select, textarea, input[type=text]")) {
        start = null;
        return;
      }
      const box = node!.getBoundingClientRect();
      start = {
        bottomVisible: box.bottom <= window.innerHeight + EDGE_SLACK,
        time: event.timeStamp,
        topVisible: box.top >= -EDGE_SLACK,
        x: touch.clientX,
        y: touch.clientY,
      };
    }

    function handleEnd(event: TouchEvent) {
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const direction = resolveQuestionSwipe(start, { time: event.timeStamp, x: touch.clientX, y: touch.clientY }, start);
      start = null;
      if (!direction) return;
      if (direction === "next") handlersRef.current.onNext();
      else handlersRef.current.onPrevious();
      window.requestAnimationFrame(() => {
        if (node!.isConnected && node!.getBoundingClientRect().top < 0) node!.scrollIntoView({ block: "start" });
      });
    }

    node.addEventListener("touchstart", handleStart, { passive: true });
    node.addEventListener("touchend", handleEnd, { passive: true });

    return () => {
      root.style.overscrollBehaviorY = previousOverscroll;
      node.removeEventListener("touchstart", handleStart);
      node.removeEventListener("touchend", handleEnd);
    };
  }, [node]);

  return useCallback((element: HTMLElement | null) => setNode(element), []);
}
