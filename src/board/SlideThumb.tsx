import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * A highlight that slides to whichever child of its parent matches `selector`, as in a segmented
 * control. The parent needs `position: relative`. It appears in place (no slide from the corner)
 * and fades out when nothing matches. `tone` is passed through as data-tone for the CSS.
 */
export function SlideThumb({ selector, tone, className = "" }: { selector: string; tone?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(false);
  const place = useRef(() => {});

  // Every render: the chosen child may have changed.
  useLayoutEffect(() => {
    place.current = () => {
      const el = ref.current;
      const box = el?.parentElement;
      if (!el || !box) return;
      const on = box.querySelector<HTMLElement>(selector);
      if (!on) {
        el.style.opacity = "0";
        shown.current = false;
        return;
      }
      const at = () => {
        el.style.width = `${on.offsetWidth}px`;
        el.style.height = `${on.offsetHeight}px`;
        el.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
      };
      if (shown.current) at();
      else {
        el.style.transition = "none";
        at();
        void el.offsetWidth;
        el.style.transition = "";
        el.style.opacity = "1";
        shown.current = true;
      }
    };
    place.current();
  });

  // Once per mount: layout changes (panel width, narrow toolbar) move the target without a render.
  // The first report only repeats the placement above; later ones wait a frame so nothing writes
  // layout inside the observer callback (WebKit reports a ResizeObserver loop then).
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    let first = true;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => place.current());
    });
    ro.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, []);

  return <span ref={ref} className={`slide-thumb ${className}`.trim()} data-tone={tone} aria-hidden="true" />;
}
