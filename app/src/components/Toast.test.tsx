import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Toast } from './Toast';

describe('toast', () => {
  it('shows an undo button when an action is given', () => {
    const undo = vi.fn();
    render(<Toast message="결제 내역을 삭제했습니다." action={{ label: '되돌리기', onClick: undo }} />);
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('renders nothing without a message', () => {
    const { container } = render(<Toast message={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
