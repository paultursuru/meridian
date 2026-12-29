import { el, button } from './dom';
import type { Mode } from './state';
import { initHeaderMenu } from './headerMenu';

// The header's menu: which of the three forms the panel shows.
export function initActionsMenu({ onMode }: { onMode: (mode: Mode) => void }) {
  const close = initHeaderMenu('actions');
  el('actions-menu').addEventListener('click', (e) => {
    const choice = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]');
    if (!choice) return;
    close();
    // The choice goes away with the menu: onMode moves focus on from here.
    button('actions-btn').focus();
    onMode(choice.dataset.mode as Mode);
  });
}
