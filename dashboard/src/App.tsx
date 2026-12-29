import { useEffect, useState } from 'react';
import { Anomalies } from './components/Anomalies';
import { AqiMap } from './components/AqiMap';
import { CityPanel } from './components/CityPanel';
import { FreshnessLine } from './components/FreshnessLine';
import { Quality } from './components/Quality';
import { Rankings } from './components/Rankings';
import { SqlConsole } from './components/SqlConsole';
import { Verification } from './components/Verification';
import { fetchJson, openLake, type Lake } from './db';
import { fmt, shortDate } from './scales';
import type { Badge, Latest, Manifest, QualityRun } from './types';

const REPO = 'https://github.com/RodrigoGomesDev/clima-capitais';

export function App() {
  const [manifest, setManifest] = useState<Manifest>();
  const [latest, setLatest] = useState<Latest>();
  const [quality, setQuality] = useState<QualityRun[]>();
  const [badge, setBadge] = useState<Badge>();
  const [lake, setLake] = useState<Lake>();
  const [status, setStatus] = useState('Loading manifest…');
  const [fatal, setFatal] = useState<string>();
  const [city, setCity] = useState('SP');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const m = await fetchJson<Manifest>('manifest.json');
      if (cancelled) return;
      setManifest(m);
      void fetchJson<Latest>('marts/latest.json').then((l) => !cancelled && setLatest(l));
      void fetchJson<QualityRun[]>('marts/quality_history.json').then((q) => !cancelled && setQuality(q));
      // Optional: without it the masthead still shows the date and the delay, only not the checks.
      fetchJson<Badge>('marts/badge.json').then((b) => !cancelled && setBadge(b), () => undefined);
      setStatus('Starting DuckDB-WASM…');
      const t0 = performance.now();
      const l = await openLake(m);
      if (cancelled) return;
      setLake(l);
      setStatus(`DuckDB ${l.version} ready in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    })().catch((err: unknown) => !cancelled && setFatal(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, []);

  const files = manifest ? manifest.datasets.daily.length + manifest.datasets.hourly.length : 0;
  const bytes = manifest ? [...manifest.datasets.daily, ...manifest.datasets.hourly].reduce((n, p) => n + p.bytes, 0) : 0;
  const rows = manifest ? [...manifest.datasets.daily, ...manifest.datasets.hourly].reduce((n, p) => n + p.rows, 0) : 0;

  return (
    <>
      <header className="masthead">
        <div className="masthead-top">
          <span>Daily bulletin</span>
          {manifest?.latest_date ? <FreshnessLine latest={manifest.latest_date} badge={badge} /> : <span>…</span>}
          <span className={`engine${lake ? ' is-ready' : ''}`} role="status">{fatal ? 'Error' : status}</span>
        </div>
        <h1>Clima nas Capitais</h1>
        <p className="dek">
          Weather and air quality for Brazil's 27 state capitals, refreshed every morning by a data pipeline. Every chart
          below is a SQL query that DuckDB runs <em>in your browser</em> against Parquet files.
        </p>
      </header>

      {fatal && <p className="sql-error" role="alert">Could not load the data: {fatal}</p>}

      {latest && (
        <section className="headline" aria-label="Headline numbers for the latest day">
          <div><span className="kicker">Hottest</span><strong>{fmt(latest.national.temp_max_c)}°</strong><span>{latest.rankings.hottest?.[0]?.city}</span></div>
          <div><span className="kicker">Coldest</span><strong>{fmt(latest.national.temp_min_c)}°</strong><span>{latest.rankings.coldest?.[0]?.city}</span></div>
          <div><span className="kicker">Worst air (US AQI)</span><strong>{fmt(latest.national.us_aqi_max, 0)}</strong><span>{latest.rankings.highest_us_aqi?.[0]?.city}</span></div>
          <div><span className="kicker">Average PM2.5</span><strong>{fmt(latest.national.pm2_5_mean)}</strong><span>µg/m³ across capitals</span></div>
          <div><span className="kicker">Anomalies, latest day</span><strong>{latest.anomalies.length}</strong><span>vs 30-day baseline</span></div>
        </section>
      )}

      <main className="grid">
        <AqiMap lake={lake} selected={city} onSelect={setCity} />
        <CityPanel lake={lake} city={city} cities={manifest?.cities ?? []} onSelect={setCity} />
        <Rankings lake={lake} onSelect={setCity} />
        <Anomalies lake={lake} onSelect={setCity} />
        <Quality runs={quality} />
        <Verification lake={lake} onSelect={setCity} />
        <SqlConsole lake={lake} setupSql={lake?.setupSql} />
      </main>

      <footer className="footer">
        <div>
          <h2>About the data</h2>
          <p>
            {manifest && latest
              ? `${files} Parquet partitions (${(bytes / 1024 / 1024).toFixed(1)} MB, ${rows.toLocaleString('en')} rows) from ${shortDate(latest.history.first)} to ${shortDate(latest.date)}. `
              : ''}
            Each day covers the previous full local day of every capital. A scheduled GitHub Actions workflow fetches it, validates it,
            writes it to Hive-partitioned Parquet and commits the snapshot to the repository; this page reads those files.
          </p>
          <p>
            Weather data by <a href="https://open-meteo.com/">Open-Meteo.com</a>, licensed under{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Air quality from the Open-Meteo Air Quality API,
            based on Copernicus Atmosphere Monitoring Service (CAMS) forecasts. Values are model estimates; temperature and wind are compared with airport reports from the{' '}
            <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>.
          </p>
        </div>
        <div>
          <h2>Source</h2>
          <p>
            <a href={REPO}>github.com/RodrigoGomesDev/clima-capitais</a> · pipeline in TypeScript, DuckDB and zod · MIT license.
          </p>
          <p className="muted">Built by Rodrigo Gomes.</p>
        </div>
      </footer>
    </>
  );
}
