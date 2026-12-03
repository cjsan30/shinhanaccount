import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SwipeDeleteRow } from './SwipeDeleteRow';

function Row({ onDelete, onTap }: { onDelete: () => void; onTap: () => void }) {
  const [open, setOpen] = useState(false);
  return <SwipeDeleteRow label="GS25" open={open} onOpenChange={setOpen} onDelete={onDelete}><button type="button" onClick={onTap}>GS25 5,000원</button></SwipeDeleteRow>;
}
const swipe = (target: HTMLElement, dx: number, dy = 0) => {
  fireEvent.touchStart(target, { touches: [{ clientX: 300, clientY: 100 }] });
  fireEvent.touchMove(target, { touches: [{ clientX: 300 + dx, clientY: 100 + dy }] });
  fireEvent.touchEnd(target, { changedTouches: [{ clientX: 300 + dx, clientY: 100 + dy }] });
};

describe('swipe delete row', () => {
  afterEach(() => vi.useRealTimers());
  it('opens on a left push, closes on a tap, and keeps the delete button reachable', () => {
    const onDelete = vi.fn();
    const onTap = vi.fn();
    const { container } = render(<Row onDelete={onDelete} onTap={onTap} />);
    const row = screen.getByRole('button', { name: 'GS25 5,000원' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00+09:00'));
    swipe(row, -120);
    expect(container.querySelector('.swipe-row.is-open')).not.toBeNull();
    fireEvent.click(row); // the click that follows the swipe itself
    expect(container.querySelector('.swipe-row.is-open')).not.toBeNull();
    vi.setSystemTime(new Date('2026-12-03T10:00:01+09:00'));
    fireEvent.click(row);
    expect(onTap).not.toHaveBeenCalled();
    expect(container.querySelector('.swipe-row.is-open')).toBeNull();
    fireEvent.click(row);
    expect(onTap).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'GS25 삭제' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('deletes on the touch itself, since a tap right after a quick swipe gets no click', () => {
    const onDelete = vi.fn();
    render(<Row onDelete={onDelete} onTap={vi.fn()} />);
    swipe(screen.getByRole('button', { name: 'GS25 5,000원' }), -120);
    const remove = screen.getByRole('button', { name: 'GS25 삭제' });
    fireEvent.touchStart(remove, { touches: [{ clientX: 380, clientY: 100 }] });
    const lift = fireEvent.touchEnd(remove, { changedTouches: [{ clientX: 380, clientY: 100 }] });
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(lift).toBe(false); // default prevented, so the browser adds no second click

    fireEvent.touchStart(remove, { touches: [{ clientX: 380, clientY: 100 }] });
    fireEvent.touchMove(remove, { touches: [{ clientX: 380, clientY: 160 }] });
    fireEvent.touchEnd(remove, { changedTouches: [{ clientX: 380, clientY: 160 }] });
    expect(onDelete).toHaveBeenCalledTimes(1); // a finger sliding off is not a tap
  });

  it('does not delete from a touch while the row is closed', () => {
    const onDelete = vi.fn();
    render(<Row onDelete={onDelete} onTap={vi.fn()} />);
    const remove = screen.getByRole('button', { name: 'GS25 삭제' });
    fireEvent.touchStart(remove, { touches: [{ clientX: 380, clientY: 100 }] });
    fireEvent.touchEnd(remove, { changedTouches: [{ clientX: 380, clientY: 100 }] });
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('ignores a vertical scroll and a short push', () => {
    const { container } = render(<Row onDelete={vi.fn()} onTap={vi.fn()} />);
    const row = screen.getByRole('button', { name: 'GS25 5,000원' });
    swipe(row, -60, -200);
    expect(container.querySelector('.swipe-row.is-open')).toBeNull();
    swipe(row, -30);
    expect(container.querySelector('.swipe-row.is-open')).toBeNull();
  });

  it('closes when the list scrolls or something else is touched', () => {
    const { container } = render(<><Row onDelete={vi.fn()} onTap={vi.fn()} /><button type="button">다른 곳</button></>);
    const row = screen.getByRole('button', { name: 'GS25 5,000원' });
    swipe(row, -120);
    fireEvent.scroll(document);
    expect(container.querySelector('.swipe-row.is-open')).toBeNull();
    swipe(row, -120);
    fireEvent.touchStart(screen.getByRole('button', { name: 'GS25 삭제' }));
    expect(container.querySelector('.swipe-row.is-open')).not.toBeNull();
    fireEvent.touchStart(screen.getByRole('button', { name: '다른 곳' }));
    expect(container.querySelector('.swipe-row.is-open')).toBeNull();
  });
});
