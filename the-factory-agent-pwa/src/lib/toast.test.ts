import { describe, expect, it, vi, beforeEach } from 'vitest';

const error = vi.fn();
vi.mock('sonner', () => ({ toast: { error, success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

describe('toast', () => {
  beforeEach(() => error.mockClear());

  it('gives identical messages the same id so they replace, not stack', async () => {
    const { toast } = await import('./toast');
    toast.error('Location unavailable', 'Could not get your position.');
    toast.error('Location unavailable', 'Could not get your position.');
    const [a, b] = error.mock.calls.map((c) => c[1].id);
    expect(a).toBe(b);
  });

  it('passes an action button and an explicit id', async () => {
    const { toast } = await import('./toast');
    const onClick = vi.fn();
    toast.error('Location is off', 'Turn it on', { id: 'locate-me', action: { label: 'Turn on', onClick } });
    expect(error.mock.calls[0][1]).toMatchObject({ id: 'locate-me', action: { label: 'Turn on' } });
  });
});
