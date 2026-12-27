const PRESSED = 'button, a[href], summary, [role="button"], input:is([type="checkbox"], [type="radio"], [type="submit"], [type="button"])';

/**
 * One press of a key is one step. While Enter or Space is held, a browser repeats it, and the focus moves on to the next
 * button meanwhile, so a held key would approve, ship and receive an order in one go.
 */
export function onePressOneStep() {
  let began: EventTarget | null = null;
  const down = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (!e.repeat) { began = e.target; return; }
    const target = e.target instanceof Element ? e.target : null;
    // Enter in a field sends its form, too. In a text it makes new lines, and Space writes.
    if (target?.closest(e.key === 'Enter' ? `${PRESSED}, input, select` : PRESSED)) e.preventDefault();
  };
  // A button is also pressed by letting go of Space on it, wherever the key went down.
  const up = (e: KeyboardEvent) => {
    if (e.key !== ' ') return;
    if (began !== e.target && e.target instanceof Element && e.target.closest(PRESSED)) e.preventDefault();
    began = null;
  };
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); };
}
