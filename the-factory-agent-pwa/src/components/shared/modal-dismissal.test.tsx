import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SwipeableSheet } from './SwipeableSheet';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import { areFormValuesEqual, useModalDismissal } from './useModalDismissal';

function simulateSwipeDown(element: HTMLElement, distance = 120) {
  fireEvent.touchStart(element, {
    touches: [{ clientX: 100, clientY: 100 }],
  });
  fireEvent.touchMove(element, {
    touches: [{ clientX: 100, clientY: 100 + distance }],
  });
  fireEvent.touchEnd(element);
}

function StandardModalHarness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(true);
  const handleClose = () => {
    setOpen(false);
    onClose();
  };
  const dismissal = useModalDismissal({
    open,
    mode: 'standard',
    onClose: handleClose,
  });

  if (!open) return <div data-testid="closed">Closed</div>;

  return (
    <div>
      <div data-testid="backdrop" onClick={dismissal.handleBackdropClick} />
      <SwipeableSheet
        data-testid="sheet"
        onClose={dismissal.requestClose}
        swipeDisabled={dismissal.swipeDisabled}
      >
        <p>Standard info modal</p>
        <button type="button" onClick={dismissal.requestClose}>
          Close
        </button>
      </SwipeableSheet>
    </div>
  );
}

function FormModalHarness({
  initialTitle = '',
  initialTags = [] as string[],
  submitShouldFail = false,
  isSubmitting = false,
  onClose,
  onSubmitSuccess,
}: {
  initialTitle?: string;
  initialTags?: string[];
  submitShouldFail?: boolean;
  isSubmitting?: boolean;
  onClose: () => void;
  onSubmitSuccess?: (title: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [title, setTitle] = useState(initialTitle);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [submitError, setSubmitError] = useState('');

  const isDirty = !areFormValuesEqual(
    { title, tags },
    { title: initialTitle, tags: initialTags },
  );

  const dismissal = useModalDismissal({
    open,
    mode: 'form',
    isDirty,
    isSubmitting,
    onClose: () => {
      setOpen(false);
      onClose();
    },
    onDiscard: () => {
      setTitle(initialTitle);
      setTags(initialTags);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitShouldFail) {
      setSubmitError('Server error');
      return;
    }
    setSubmitError('');
    onSubmitSuccess?.(title);
    dismissal.forceClose();
  };

  if (!open) return <div data-testid="closed">Closed</div>;

  return (
    <div>
      <div data-testid="backdrop" onClick={dismissal.handleBackdropClick} />
      <SwipeableSheet
        data-testid="sheet"
        onClose={dismissal.requestClose}
        dismissMode="form"
        interceptDismiss={isDirty}
        swipeDisabled={dismissal.swipeDisabled}
      >
        <button type="button" aria-label="Close" onClick={dismissal.requestClose}>
          X
        </button>
        <form onSubmit={handleSubmit}>
          <input
            aria-label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setTags((prev) => [...prev, 'urgent'])}
          >
            Add Tag
          </button>
          {submitError && <p role="alert">{submitError}</p>}
          <button type="button" onClick={dismissal.requestClose}>
            Cancel
          </button>
          <button type="submit">Save</button>
        </form>
      </SwipeableSheet>
      <UnsavedChangesDialog {...dismissal.unsavedDialogProps} />
    </div>
  );
}

function ConfirmationModalHarness({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(true);
  const dismissal = useModalDismissal({
    open,
    mode: 'confirmation',
    onClose: () => {
      setOpen(false);
      onCancel();
    },
  });

  if (!open) return <div data-testid="closed">Closed</div>;

  return (
    <div role="alertdialog" aria-modal="true">
      <div data-testid="backdrop" onClick={dismissal.handleBackdropClick} />
      <SwipeableSheet
        data-testid="sheet"
        onClose={dismissal.requestClose}
        dismissMode="confirmation"
        swipeDisabled={dismissal.swipeDisabled}
      >
        <h3>Delete Record</h3>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onCancel();
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onConfirm();
          }}
        >
          Delete
        </button>
      </SwipeableSheet>
    </div>
  );
}

describe('Context-aware modal dismissal system', () => {
  it('1. closes a standard modal when clicking outside', () => {
    const onClose = vi.fn();
    render(<StandardModalHarness onClose={onClose} />);
    fireEvent.click(screen.getByTestId('backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('closed')).toBeTruthy();
  });

  it('2. closes a standard modal when swiping down', () => {
    vi.useFakeTimers();
    try {
      const onClose = vi.fn();
      render(<StandardModalHarness onClose={onClose} />);
      simulateSwipeDown(screen.getByTestId('sheet'), 130);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('3. closes an untouched form modal normally without warning', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    fireEvent.click(screen.getByTestId('backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('4. displays unsaved changes warning when clicking outside a modified form', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Client visit' } });
    fireEvent.click(screen.getByTestId('backdrop'));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(
      screen.getByText(
        'You have unsaved changes. Are you sure you want to close this form? Your changes will be lost.',
      ),
    ).toBeTruthy();
  });

  it('5. displays unsaved changes warning when swiping down a modified form', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Client visit' } });
    simulateSwipeDown(screen.getByTestId('sheet'), 140);

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('6. displays unsaved changes warning when clicking Close on a modified form', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('7. displays unsaved changes warning when clicking Cancel on a modified form', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('8. Continue Editing dismisses only the warning and preserves entered info', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    const input = screen.getByLabelText('Title') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Preserved title' } });
    fireEvent.click(screen.getByTestId('backdrop'));

    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue Editing' }));

    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Preserved title');
  });

  it('9. Discard Changes closes both warning and form', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'To discard' } });
    fireEvent.click(screen.getByTestId('backdrop'));

    fireEvent.click(screen.getByRole('button', { name: 'Discard Changes' }));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('closed')).toBeTruthy();
  });

  it('10. confirmation dialogs cannot be dismissed via outside click, swipe-down, or Escape', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmationModalHarness onCancel={onCancel} onConfirm={onConfirm} />);

    fireEvent.click(screen.getByTestId('backdrop'));
    simulateSwipeDown(screen.getByTestId('sheet'), 150);
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText('Delete Record')).toBeTruthy();
  });

  it('11. confirmation dialogs close through explicit action buttons', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmationModalHarness onCancel={onCancel} onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('closed')).toBeTruthy();
  });

  it('12. successful form submission closes without triggering unsaved changes warning', () => {
    const onClose = vi.fn();
    const onSubmitSuccess = vi.fn();
    render(<FormModalHarness onClose={onClose} onSubmitSuccess={onSubmitSuccess} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Saved task' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSubmitSuccess).toHaveBeenCalledWith('Saved task');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('13. failed form submission preserves entered information and dirty state', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} submitShouldFail />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Keep on error' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert').textContent).toBe('Server error');
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Keep on error');
    expect(onClose).not.toHaveBeenCalled();

    // Still dirty after failed submit.
    fireEvent.click(screen.getByTestId('backdrop'));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('14. prepopulated edit forms are not marked dirty until modified', () => {
    const onClose = vi.fn();
    render(
      <FormModalHarness
        initialTitle="Existing Task"
        initialTags={['sales']}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId('backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('15. reverting fields to their initial values clears dirty state', () => {
    const onClose = vi.fn();
    render(<FormModalHarness initialTitle="Original" onClose={onClose} />);

    const input = screen.getByLabelText('Title');
    fireEvent.change(input, { target: { value: 'Edited' } });
    fireEvent.change(input, { target: { value: 'Original' } });

    fireEvent.click(screen.getByTestId('backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('16. multiple dismissal attempts do not create duplicate warning dialogs', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Modified' } });
    fireEvent.click(screen.getByTestId('backdrop'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('17. prevents dismissal while a form submission is in progress', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} isSubmitting />);

    fireEvent.click(screen.getByTestId('backdrop'));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('18. nested unsaved changes dialog blocks Escape and backdrop clicks from closing either modal', () => {
    const onClose = vi.fn();
    render(<FormModalHarness onClose={onClose} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Nested test' } });
    fireEvent.click(screen.getByTestId('backdrop'));

    const warningDialog = screen.getByRole('alertdialog');
    fireEvent.click(warningDialog);
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('19. areFormValuesEqual accurately compares nested arrays, objects, dates, and primitives', () => {
    const d1 = new Date('2026-12-01T10:00:00Z');
    const d2 = new Date('2026-12-01T10:00:00Z');
    const d3 = new Date('2026-12-02T10:00:00Z');

    expect(areFormValuesEqual({ a: 1, b: ['x', 'y'], d: d1 }, { a: 1, b: ['x', 'y'], d: d2 })).toBe(true);
    expect(areFormValuesEqual({ a: 1, b: ['x'] }, { a: 1, b: ['x', 'y'] })).toBe(false);
    expect(areFormValuesEqual({ d: d1 }, { d: d3 })).toBe(false);
    expect(areFormValuesEqual({ flag: false }, { flag: true })).toBe(false);
  });
});
