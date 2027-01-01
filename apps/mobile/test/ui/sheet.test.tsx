import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sheet, useDialog } from '../../src/ui/Dialog';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const sheet = (step?: string) => (
  <Sheet labelledBy="t" step={step} onClose={() => {}}>
    <h2 id="t">Titre</h2>
    <input aria-label="Nom" />
    {step !== 'next' && <button type="button">Parcourir</button>}
    <button type="button">Fin</button>
  </Sheet>
);

describe('a sheet that changes step', () => {
  it('opens its next step at the top, the focus on the sheet again; the same step drawn again leaves both alone', () => {
    const { rerender } = render(sheet());
    const box = screen.getByRole('dialog', { name: 'Titre' });
    screen.getByRole('button', { name: 'Parcourir' }).focus();
    box.scrollTop = 300;
    rerender(sheet());
    expect(box.scrollTop).toBe(300);
    expect(screen.getByRole('button', { name: 'Parcourir' })).toHaveFocus();
    rerender(sheet('next'));
    expect(box.scrollTop).toBe(0);
    expect(box).toHaveFocus();
  });

  it('Tab comes back into the sheet when what had the focus left the page', () => {
    render(sheet());
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByRole('textbox', { name: 'Nom' })).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Fin' })).toHaveFocus();
  });
});

describe('a modal over another', () => {
  function Over({ onClose }: { onClose: () => void }) {
    const box = useRef<HTMLDivElement>(null);
    useDialog(box, onClose, 1);
    return <div ref={box} role="dialog" aria-label="Dessus" tabIndex={-1}><button type="button">Un</button><button type="button">Deux</button></div>;
  }
  const two = (below: () => void, above: (() => void) | null) => <>
    <Sheet labelledBy="a" onClose={below}><h2 id="a">Dessous</h2><button type="button">Bas</button></Sheet>
    {above && <Sheet labelledBy="b" onClose={above}><h2 id="b">Dessus</h2><button type="button">Un</button><button type="button">Deux</button></Sheet>}
  </>;

  it('Escape closes the one on top alone, then the one below', () => {
    const below = vi.fn(), above = vi.fn();
    const { rerender } = render(two(below, null));
    rerender(two(below, above));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect([above.mock.calls.length, below.mock.calls.length]).toEqual([1, 0]);
    rerender(two(below, null));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(below).toHaveBeenCalledTimes(1);
  });

  it('Tab goes on inside the one on top, and still turns there', () => {
    const { rerender } = render(two(() => {}, null));
    rerender(two(() => {}, () => {}));
    screen.getByRole('button', { name: 'Un' }).focus();
    expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(true);
    expect(screen.getByRole('button', { name: 'Un' })).toHaveFocus();
    screen.getByRole('button', { name: 'Deux' }).focus();
    expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
    expect(screen.getByRole('button', { name: 'Un' })).toHaveFocus();
  });

  it('a sheet that comes under a modal drawn above the sheets takes neither its focus nor its keys', () => {
    const over = vi.fn(), sheetClose = vi.fn();
    const both = (late: boolean) => <><Over onClose={over} />{late && <Sheet labelledBy="c" onClose={sheetClose}><h2 id="c">Mise à jour</h2></Sheet>}</>;
    const { rerender } = render(both(false));
    screen.getByRole('button', { name: 'Un' }).focus();
    rerender(both(true));
    expect(screen.getByRole('button', { name: 'Un' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect([over.mock.calls.length, sheetClose.mock.calls.length]).toEqual([1, 0]);
    // Gone before the same key reaches the sheet, as in a browser: that key is spent.
    over.mockImplementation(() => flushSync(() => rerender(<><i />{<Sheet labelledBy="c" onClose={sheetClose}><h2 id="c">Mise à jour</h2></Sheet>}</>)));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Dessus' })).toBeNull();
    expect(sheetClose).not.toHaveBeenCalled();
  });
});

describe('a sheet and the keyboard of a phone, which covers the page without resizing it', () => {
  function viewport(height: number) {
    const v = Object.assign(new EventTarget(), { height, offsetTop: 0, scale: 1 });
    vi.stubGlobal('visualViewport', v);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(844);
    return (next: Partial<{ height: number; offsetTop: number; scale: number }>) => act(() => { Object.assign(v, next); v.dispatchEvent(new Event('resize')); });
  }
  const room = () => { const s = screen.getByRole('dialog').parentElement!.style; return [s.top, s.height]; };

  it('keeps to what the keyboard leaves visible, the field shown, and takes the screen back after', () => {
    const move = viewport(844);
    render(sheet());
    expect(room()).toEqual(['', '']);
    const field = screen.getByRole('textbox', { name: 'Nom' });
    const shown = vi.fn();
    field.scrollIntoView = shown;
    field.focus();
    move({ height: 508, offsetTop: 40 });
    expect(room()).toEqual(['40px', '508px']);
    expect(shown).toHaveBeenCalled();
    move({ height: 844, offsetTop: 0 });
    expect(room()).toEqual(['', '']);
  });

  it('a page zoomed with two fingers, or a browser bar, is no keyboard', () => {
    const move = viewport(844);
    render(sheet());
    move({ height: 422, scale: 2 });
    expect(room()).toEqual(['', '']);
    move({ height: 790, scale: 1 });
    expect(room()).toEqual(['', '']);
  });

  it('opened while the keyboard is up, it is already above it', () => {
    viewport(508);
    render(sheet());
    expect(room()).toEqual(['0px', '508px']);
  });
});
