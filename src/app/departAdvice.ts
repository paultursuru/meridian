import type { pickDeparture } from '../lib/bestDeparture.js';
import { formatTimeInZone, minutesInZone } from '../lib/timezone.js';
import { travelTo } from '../lib/ui.js';
import { tr, type TranslationKey } from '../lib/i18n.js';
import { track } from '../lib/analytics.js';
import { el, input, button } from './dom';

// The line over the scrubber saying when to leave. It lands once the day is
// scored, well after the routes, and follows the route on screen.

type Advice = ReturnType<typeof pickDeparture>;
type ByTab = { sunny: Advice; shady: Advice; sunnyGoal: 'sunny' | 'shady' };

let current: ByTab | null = null;
let timeZone = '';
let shown: Advice = null;
let counted = false;

const goalOf = (tab: string) => (tab === 'shady' ? 'shady' : current?.sunnyGoal ?? 'sunny');

export function initDepartAdvice() {
  button('depart-advice-go').addEventListener('click', () => {
    if (!shown) return;
    track('depart_advice', { stage: 'clicked', kind: shown.kind });
    travelTo(minutesInZone(new Date(shown.from), timeZone));
  });
}

// The scrubber already stands at the time the advice points to.
function reached({ kind, from, to }: NonNullable<Advice>) {
  if (kind === 'now') return false;
  const at = Number(input('scrubber-range').value);
  return at >= minutesInZone(new Date(from), timeZone) && at <= minutesInZone(new Date(to), timeZone);
}

// Called on every scrubber tick through selectRoute: only a change is written,
// since each write is read out.
export function syncDepartAdvice(tab: string) {
  const forTab = current ? current[tab === 'shady' ? 'shady' : 'sunny'] : null;
  const advice = forTab && !reached(forTab) ? forTab : null;
  if (advice === shown) return;
  shown = advice;
  const go = button('depart-advice-go');
  const text = el('depart-advice-text');
  // Tapped, then gone on arrival: the focus goes on to what it moved.
  if (!advice && document.activeElement === go) input('scrubber-range').focus();
  go.hidden = !advice || advice.kind === 'now';
  text.hidden = advice?.kind !== 'now';
  go.textContent = text.textContent = '';
  if (!advice) return;
  const hm = (t: number) => formatTimeInZone(new Date(t), timeZone);
  (advice.kind === 'now' ? text : go).textContent = tr(`advice_${goalOf(tab)}_${advice.kind}` as TranslationKey, {
    time: advice.to > advice.from ? `${hm(advice.from)}-${hm(advice.to)}` : hm(advice.from),
    min: String(advice.minutes),
  });
  // Once per search, whichever tab shows one first.
  if (!counted) {
    counted = true;
    track('depart_advice', { stage: 'shown', kind: advice.kind, goal: goalOf(tab) });
  }
}

export function setDepartAdvice(next: ByTab, zone: string, tab: string) {
  current = next;
  timeZone = zone;
  counted = false;
  syncDepartAdvice(tab);
}

export function clearDepartAdvice() {
  current = null;
  syncDepartAdvice('sunny');
}
