import { useEffect, useRef, useState, type ReactNode } from 'react';

type Props = { label: string; open: boolean; onOpenChange: (open: boolean) => void; onDelete: () => void; radius?: number; children: ReactNode };

const ACTION_WIDTH = 88;
const OPEN_THRESHOLD = 44;

/**
 * Decision 2026-12-03: pushing a payment row to the left shows a [삭제] button behind it.
 * A vertical scroll never opens it, and a tap on an open row only closes it.
 * An open row closes again when the list scrolls or anything outside it is touched;
 * it never closes on a timer, so the button cannot vanish under a finger.
 * [삭제] responds to the touch itself, so it works right after a quick swipe too.
 */
export function SwipeDeleteRow({ label, open, onOpenChange, onDelete, radius = 14, children }: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const horizontal = useRef(false);
  // The click a browser may fire right after a swipe must not open the row.
  const swipedAt = useRef(0);
  const [drag, setDrag] = useState<number | null>(null);
  const offset = drag ?? (open ? -ACTION_WIDTH : 0);
  const rowRef = useRef<HTMLDivElement>(null);
  const deleteTouch = useRef<{ x: number; y: number } | null>(null);
  const close = useRef(onOpenChange);
  close.current = onOpenChange;
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!rowRef.current?.contains(event.target as Node)) close.current(false); };
    const scrolled = () => close.current(false);
    document.addEventListener('touchstart', outside, true);
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      document.removeEventListener('touchstart', outside, true);
      document.removeEventListener('mousedown', outside, true);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, [open]);
  return <div ref={rowRef} className={`swipe-row${open ? ' is-open' : ''}`} style={{ borderRadius: radius }}>
    <button
      type="button"
      className="swipe-row__delete"
      style={{ borderRadius: radius }}
      aria-label={`${label} 삭제`}
      tabIndex={open ? 0 : -1}
      // A quick swipe leaves the WebView in a fling for about a second, and it turns the next
      // tap into "stop the fling" without a click. Touches still arrive, so a touch that lifts
      // where it landed deletes at once; the click stays for mouse and keyboard.
      onTouchStart={(event) => {
        const touch = event.touches[0];
        deleteTouch.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchMove={(event) => {
        const touch = event.touches[0];
        const start = deleteTouch.current;
        if (start && touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) deleteTouch.current = null;
      }}
      onTouchEnd={(event) => {
        const tapped = deleteTouch.current !== null && open;
        deleteTouch.current = null;
        if (!tapped) return;
        event.preventDefault(); // no click follows, so the row is not deleted twice
        onDelete();
      }}
      onClick={onDelete}
    >삭제</button>
    <div
      className={`swipe-row__content${drag === null ? '' : ' is-dragging'}`}
      style={offset ? { transform: `translateX(${offset}px)` } : undefined}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        if (!touch) return;
        start.current = { x: touch.clientX, y: touch.clientY };
        horizontal.current = false;
      }}
      onTouchMove={(event) => {
        const touch = event.touches[0];
        if (!start.current || !touch) return;
        const dx = touch.clientX - start.current.x;
        const dy = touch.clientY - start.current.y;
        if (!horizontal.current) {
          if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy)) return;
          horizontal.current = true;
        }
        setDrag(Math.max(-ACTION_WIDTH, Math.min(0, (open ? -ACTION_WIDTH : 0) + dx)));
      }}
      onTouchEnd={() => {
        if (horizontal.current) swipedAt.current = Date.now();
        if (horizontal.current && drag !== null) onOpenChange(drag < -OPEN_THRESHOLD);
        setDrag(null);
        start.current = null;
      }}
      onClickCapture={(event) => {
        const afterSwipe = Date.now() - swipedAt.current < 400;
        if (!afterSwipe && !open) return;
        event.preventDefault();
        event.stopPropagation();
        if (!afterSwipe) onOpenChange(false);
      }}
    >
      {children}
    </div>
  </div>;
}
