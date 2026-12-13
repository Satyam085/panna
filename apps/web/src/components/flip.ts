// FLIP for keyed children: call capture() right before a state change that moves them. After React
// commits, each child that moved slides from where it was to its new place (Web Animations, no library).
// Children are the container's direct [data-key] elements; one marked data-lifted follows the pointer
// instead. Skipped under prefers-reduced-motion.
import { type RefObject, useLayoutEffect, useRef } from 'react';

type Shot = { at: Map<string, { x: number; y: number }>; raise: Set<string>; show?: string; focus: Element | null };

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useFlip(box: RefObject<HTMLElement | null>, duration = 260) {
  const first = useRef<Shot | null>(null);

  useLayoutEffect(() => {
    const shot = first.current;
    const el = box.current;
    if (!shot || !el) return;
    first.current = null;
    // React moves keyed nodes with insertBefore, which drops focus: put it back
    if (shot.focus instanceof HTMLElement && shot.focus.isConnected && document.activeElement !== shot.focus)
      shot.focus.focus({ preventScroll: true });
    // scroll before measuring: an in-flight slide would skew where it scrolls to
    if (shot.show) el.querySelector(`:scope > [data-key="${CSS.escape(shot.show)}"]`)?.scrollIntoView({ block: 'nearest' });
    for (const child of el.querySelectorAll<HTMLElement>(':scope > [data-key]')) {
      const key = child.dataset.key ?? '';
      const was = shot.at.get(key);
      if (!was || child.dataset.lifted) continue;
      for (const a of child.getAnimations()) if (a.id === 'flip') a.cancel();
      const r = child.getBoundingClientRect();
      // page coordinates, so a scroll between capture and commit doesn't fake a move
      const dx = was.x - (r.left + scrollX);
      const dy = was.y - (r.top + scrollY);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      const wasTop = was.y - scrollY;
      // ponytail: off screen before and after means nothing to see; long grids only animate what's visible
      if ((r.bottom < 0 || r.top > innerHeight) && (wasTop + r.height < 0 || wasTop > innerHeight)) continue;
      const up = shot.raise.has(key);
      if (up) child.style.zIndex = '6';
      const a = child.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], {
        duration,
        easing: 'cubic-bezier(.2, .8, .2, 1)',
        id: 'flip',
      });
      const done = () => {
        if (up) child.style.zIndex = '';
      };
      a.finished.then(done, done);
    }
  });

  return {
    /** Remember where every child is now. `raise` keys stay on top while they travel; `show` is scrolled into view. */
    capture(raise: Iterable<string> = [], show?: string) {
      const el = box.current;
      if (!el) return;
      const at = new Map<string, { x: number; y: number }>();
      // reduced motion: nothing slides, but focus and scrolling are still looked after
      if (!reduced())
        for (const child of el.querySelectorAll<HTMLElement>(':scope > [data-key]')) {
          const r = child.getBoundingClientRect();
          at.set(child.dataset.key ?? '', { x: r.left + scrollX, y: r.top + scrollY });
        }
      const focus = el.contains(document.activeElement) ? document.activeElement : null;
      first.current = { at, raise: new Set(raise), show, focus };
    },
  };
}
