import { setScrubberRibbon } from '../lib/ui.js';

// The colours along the scrubber: the sun on the tab's route, hour by hour.
// Like the panel, each hour shows the route that is sunniest, or shadiest, then.

type Row = { t: number; routes: { points: number }[] };
type Point = { minutes: number; points: number };

let byTab: { sunny: Point[]; shady: Point[] } | null = null;

// Called on every scrubber tick through selectRoute.
export function syncSunRibbon(tab: string) {
  setScrubberRibbon(byTab && byTab[tab === 'shady' ? 'shady' : 'sunny']);
}

export function setSunRibbon(rows: Row[], minutesOf: (t: number) => number, tab: string) {
  const along = (pick: (...points: number[]) => number) => rows.map(({ t, routes }) => (
    { minutes: minutesOf(t), points: pick(...routes.map(r => r.points)) }));
  byTab = { sunny: along(Math.max), shady: along(Math.min) };
  syncSunRibbon(tab);
}

export function clearSunRibbon() {
  byTab = null;
  syncSunRibbon('sunny');
}
