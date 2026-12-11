import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AlertThresholdSettings } from './AlertThresholdSettings';
import { clampAlertThreshold } from '../domain/budget';

describe('alert threshold settings', () => {
  it('keeps custom sliders behind the compact preset control', () => {
    const onChange = vi.fn();
    render(<AlertThresholdSettings first={50} second={80} onChange={onChange} />);
    expect(screen.getByText('사용 50% · 80% 시, 잔액 50% · 20% 안내')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    const first = screen.getByLabelText('첫 번째 경고 기준');
    const second = screen.getByLabelText('두 번째 경고 기준');
    expect(first).toHaveAttribute('min', '1');
    expect(first).toHaveAttribute('max', '99');
    expect(second).toHaveAttribute('min', '1');
    expect(second).toHaveAttribute('max', '99');
    fireEvent.change(first, { target: { value: '60' } });
    expect(onChange).toHaveBeenCalledWith(0, 60);
    fireEvent.click(screen.getByRole('button', { name: /빠른 경고/ }));
    expect(onChange).toHaveBeenCalledWith(0, 40);
    expect(onChange).toHaveBeenCalledWith(1, 70);
  });

  it('lands every preset exactly, whichever preset was set before', () => {
    // Like App: each change is clamped against the thresholds as they stand after the previous one.
    function Stateful({ start }: { start: [number, number] }) {
      const [thresholds, setThresholds] = useState(start);
      return <AlertThresholdSettings first={thresholds[0]} second={thresholds[1]} onChange={(index, value) => setThresholds((current) => clampAlertThreshold(index, value, current))} />;
    }
    const presets: Array<[string, [number, number]]> = [['빠른 경고', [40, 70]], ['기본', [50, 80]], ['여유', [70, 90]]];
    for (const [, from] of presets) for (const [label, to] of presets) {
      const view = render(<Stateful start={from} />);
      fireEvent.click(screen.getByRole('button', { name: '변경' }));
      fireEvent.click(screen.getByRole('button', { name: new RegExp(label) }));
      expect(screen.getByText(`사용 ${to[0]}% · ${to[1]}% 시, 잔액 ${100 - to[0]}% · ${100 - to[1]}% 안내`)).toBeInTheDocument();
      view.unmount();
    }
  });

  it('clamps only the slider being moved when thresholds would cross', () => {
    expect(clampAlertThreshold(0, 90, [50, 80])).toEqual([79, 80]);
    expect(clampAlertThreshold(1, 40, [50, 80])).toEqual([50, 51]);
  });
});
