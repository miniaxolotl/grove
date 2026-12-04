"use client";

import { useEffect, type RefObject } from "react";

export function useAskComposerVisibility(
  input: RefObject<HTMLTextAreaElement | null>,
) {
  useEffect(() => {
    const element = input.current;
    const composer = element?.form;
    if (!element || !composer?.closest(".app-content > .ask-console")) return;

    let edited = false;
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Textarea growth also runs in a frame. Let native caret/scroll anchoring
        // settle before measuring the footer, or it can undo the page scroll.
        frame = requestAnimationFrame(() => {
          // Passive restores, status updates and reading must not move the page.
          if (!edited || document.activeElement !== element || element.hidden)
            return;
          if (window.getSelection()?.isCollapsed === false) return;
          const footer = composer.querySelector(".ask-composer-footer");
          if (!footer) return;
          const viewport = window.visualViewport;
          const top = viewport?.offsetTop ?? 0;
          const bottom = top + (viewport?.height ?? window.innerHeight);
          const overflow = footer.getBoundingClientRect().bottom + 8 - bottom;
          // Keep the input visible too when a small keyboard viewport cannot fit
          // the whole composer. Scroll only the page, never the conversation.
          const room = element.getBoundingClientRect().top - top - 8;
          const distance = Math.min(overflow, room);
          if (distance > 1)
            window.scrollBy({ top: distance, behavior: "instant" });
        });
      });
    };
    const edit = () => {
      edited = true;
      reveal();
    };
    const leave = () => {
      edited = false;
      cancelAnimationFrame(frame);
    };
    const resize = new ResizeObserver(reveal);
    resize.observe(composer);
    element.addEventListener("input", edit);
    element.addEventListener("blur", leave);
    window.addEventListener("resize", reveal);
    window.visualViewport?.addEventListener("resize", reveal);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      element.removeEventListener("input", edit);
      element.removeEventListener("blur", leave);
      window.removeEventListener("resize", reveal);
      window.visualViewport?.removeEventListener("resize", reveal);
    };
  }, [input]);
}
