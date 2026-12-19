import type { Lake } from '../db';
import { fmt, RANKING_LABELS } from '../scales';
import { useQuery } from '../useQuery';
import { SqlPeek } from './SqlPeek';

interface RankRow {
  ranking: string;
  rank: number;
  uf: string;
  city: string;
  value: number | null;
}

const SQL = `SELECT ranking, rank, uf, city, value
FROM rankings
WHERE date = (SELECT max(date) FROM rankings) AND rank <= 5
ORDER BY ranking, rank`;

const ORDER = ['most_polluted_pm2_5', 'highest_us_aqi', 'hottest', 'coldest', 'wettest'];

export function Rankings({ lake, onSelect }: { lake: Lake | undefined; onSelect: (uf: string) => void }) {
  const { result, error } = useQuery<RankRow>(lake, SQL);
  const groups = ORDER.map((id) => ({ id, rows: (result?.rows ?? []).filter((r) => r.ranking === id) }));

  return (
    <section className="panel" aria-labelledby="rank-title">
      <header className="panel-head">
        <h2 id="rank-title">Rankings</h2>
      </header>
      <p className="panel-note">Top five capitals for the latest day, from the <code>rankings</code> model.</p>
      <div className="rank-grid">
        {groups.map(({ id, rows }) => {
          const label = RANKING_LABELS[id] ?? { title: id, unit: '' };
          const max = Math.max(...rows.map((r) => Math.abs(r.value ?? 0)), 1);
          return (
            <div className="rank-card" key={id}>
              <h3>{label.title}</h3>
              <ol>
                {rows.map((r) => (
                  <li key={r.uf}>
                    <button type="button" className="rank-row" onClick={() => onSelect(r.uf)}>
                      <span className="rank-n">{r.rank}</span>
                      <span className="rank-city">{r.city}</span>
                      <span className="rank-value">{fmt(r.value)}<small> {label.unit}</small></span>
                      <span className={`rank-bar rank-bar-${id}`} style={{ width: `${(Math.abs(r.value ?? 0) / max) * 100}%` }} />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>
      <SqlPeek result={result} error={error} />
    </section>
  );
}
