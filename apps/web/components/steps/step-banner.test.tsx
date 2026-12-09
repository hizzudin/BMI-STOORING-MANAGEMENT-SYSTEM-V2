import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StepBanner } from './StepBanner';

afterEach(cleanup);

const base = {
  spkNumber: 'SPK-2611040139',
  licensePlate: 'B 9012 KX',
  sequenceNo: 2,
  stepCount: 4,
  moduleName: 'Part Purchase',
  status: 'Open' as const,
  returned: false,
  moduleIcon: 'cart',
};

describe('REQ-ENG-008 DEC-170 the step banner', () => {
  it('REQ-ENG-008 shows the SPK number, plate, Step n of N, module, status and icon', () => {
    render(<StepBanner {...base} />);
    expect(screen.getByText('SPK-2611040139 · B 9012 KX · Step 2 of 4')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Part Purchase' })).toBeTruthy();
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByTestId('module-icon').getAttribute('data-icon')).toBe('cart');
  });

  it('DEC-170 shows Returned only on an Open step after a Return; a restarted or paused step reads In progress', () => {
    const { rerender } = render(<StepBanner {...base} returned />);
    expect(screen.getByText('Returned')).toBeTruthy();
    rerender(<StepBanner {...base} status="In_Progress" returned />);
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.queryByText('Returned')).toBeNull();
  });

  it('REQ-ENG-008 a null or unknown icon shows the generic grid', () => {
    const { rerender } = render(<StepBanner {...base} moduleIcon={null} />);
    expect(screen.getByTestId('module-icon-grid').getAttribute('data-icon')).toBe('grid');
    rerender(<StepBanner {...base} moduleIcon="not_a_kit_icon" />);
    expect(screen.getByTestId('module-icon-grid').getAttribute('data-icon')).toBe('grid');
  });

  it('REQ-ENG-008 renders the hint only when the screen supplies it', () => {
    const { rerender } = render(<StepBanner {...base} hint="Executor: Field Coordinator" />);
    expect(screen.getByText('Executor: Field Coordinator')).toBeTruthy();
    rerender(<StepBanner {...base} />);
    expect(screen.queryByText('Executor: Field Coordinator')).toBeNull();
  });

  it('REQ-ENG-008 a Locked step carries Back to SPK', () => {
    render(<StepBanner {...base} status="Locked" actions={<a href="/spk/9">Back to SPK</a>} />);
    expect(screen.getByRole('link', { name: 'Back to SPK' }).getAttribute('href')).toBe('/spk/9');
    expect(screen.getByText('Locked')).toBeTruthy();
  });
});
