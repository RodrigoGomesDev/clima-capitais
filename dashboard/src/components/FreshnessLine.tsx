import { freshness } from '../freshness';
import { longDate } from '../scales';
import type { Badge } from '../types';

const RUNS = 'https://github.com/RodrigoGomesDev/clima-capitais/actions/workflows/daily.yml';

/**
 * The README "data" badge, in the masthead: the newest day, how many checks it passed and,
 * when the daily run has not kept up, how many days the lake is behind.
 */
export function FreshnessLine({ latest, badge, now = new Date() }: { latest: string; badge: Badge | undefined; now?: Date }) {
  const { daysBehind, expected } = freshness(latest, now);
  // The badge message starts with the date it covers; the masthead prints its own date format.
  const checks = badge?.message.split(' · ').filter((part) => part !== latest).join(' · ');
  const tone = daysBehind > 0 ? 'late' : badge?.color === 'brightgreen' ? 'ok' : badge?.color === 'yellow' ? 'warn' : badge?.color === 'red' ? 'bad' : 'none';

  return (
    <span className={`freshness freshness-${tone}`} title={`Newest day in the lake: ${latest}. Expected now: ${expected}.`}>
      Data for {longDate(latest)}
      {checks ? ` · ${checks}` : ''}
      {daysBehind > 0 && (
        <>
          {' · '}
          <a href={RUNS}>{daysBehind === 1 ? '1 day' : `${daysBehind} days`} behind</a>
        </>
      )}
    </span>
  );
}
