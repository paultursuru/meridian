import { el } from './dom';

// A menu in the header: a disclosure that a second click, Escape, a click
// elsewhere or Tab out of it closes. `name` prefixes the three ids. Returns
// what closes it.
export function initHeaderMenu(name: 'lang' | 'actions') {
  const picker = el(`${name}-picker`);
  const btn = el(`${name}-btn`);
  const menu = el(`${name}-menu`);
  const setOpen = (open: boolean) => {
    btn.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
  };
  btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));
  picker.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || menu.hidden) return;
    setOpen(false);
    btn.focus();
  });
  document.addEventListener('click', (e) => {
    if (!picker.contains(e.target as Node)) setOpen(false);
  });
  // Only when focus lands somewhere: Safari doesn't focus a clicked link,
  // and closing on that blur would swallow the click.
  picker.addEventListener('focusout', (e: FocusEvent) => {
    if (e.relatedTarget && !picker.contains(e.relatedTarget as Node)) setOpen(false);
  });
  return () => setOpen(false);
}
