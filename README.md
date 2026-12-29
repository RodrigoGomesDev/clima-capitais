# Clima nas Capitais

[![ci](https://github.com/RodrigoGomesDev/clima-capitais/actions/workflows/ci.yml/badge.svg)](https://github.com/RodrigoGomesDev/clima-capitais/actions/workflows/ci.yml)
[![daily](https://github.com/RodrigoGomesDev/clima-capitais/actions/workflows/daily.yml/badge.svg)](https://github.com/RodrigoGomesDev/clima-capitais/actions/workflows/daily.yml)
[![data](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRodrigoGomesDev%2Fclima-capitais%2Fmain%2Fdata%2Fmarts%2Fbadge.json)](data/quality)

A small, complete data pipeline for daily **weather and air quality in Brazil's 27 state capitals**.
Every morning a scheduled GitHub Actions run fetches the previous day from
[Open-Meteo](https://open-meteo.com/), checks it against data contracts and quality rules, writes it
into a Hive-partitioned Parquet lake with DuckDB, rebuilds a few SQL models, and commits the snapshot
to this repository. The [dashboard](https://rodrigogomesdev.github.io/clima-capitais/) has no backend:
it runs **DuckDB-WASM in the browser** and queries those Parquet files over HTTP, showing the SQL
behind every panel and letting you run your own.

![Dashboard](docs/screenshot.png)

## Architecture

```
                 ┌──────────────────────── GitHub Actions: daily.yml (06:17 São Paulo) ────────────────────────┐
                 │                                                                                             │
 Open-Meteo      │  extract            validate                 load                     transform              │
 Forecast API ───┼─▶ 27 capitals  ──▶  zod source contracts ─▶ DuckDB appender ──────▶ sql/*.sql models        │
 Air-Quality API │   × 2 APIs          row contracts            COPY … TO Parquet         rolling_7d             │
                 │   retries/backoff   18 quality checks        one file per day          anomalies (30-day z)   │
                 │   4 in flight       report + job summary     replace, never append     rankings               │
                 │                          │                        │                        │                  │
                 └──────────────────────────┼────────────────────────┼────────────────────────┼──────────────────┘
                                            ▼                        ▼                        ▼
                                  data/quality/DATE.json   data/hourly/date=…/part.parquet   data/marts/*.parquet
                                                           data/daily/date=…/part.parquet    data/marts/latest.json
                                                                     │                       data/manifest.json
                                                                     ▼
                              git commit "data: snapshot DATE (N rows, M checks passed)"  ──▶  pages.yml
                                                                                                    │
                                                                                                    ▼
                                         GitHub Pages: React + DuckDB-WASM ── HTTP (parallel GETs) ──▶ Parquet
```

| Layer | Where | What it does |
|---|---|---|
| Extract | [`src/extract`](src/extract) | One request per capital and API for the whole window (a day, or a backfill range). Per-attempt timeout, retries on network errors, timeouts, 429 and 5xx with exponential backoff and jitter, honours `Retry-After`, at most 4 requests in flight. Other 4xx fail at once. |
| Validate | [`src/contracts.ts`](src/contracts.ts), [`src/validate`](src/validate) | zod contracts for the raw API payloads and for the rows we write; 18 quality checks per day (plus a warning-level one for small air-quality gaps); a JSON report per day and a Markdown summary for `$GITHUB_STEP_SUMMARY`. |
| Load | [`src/load`](src/load) | Validated rows go through the DuckDB appender into Parquet (zstd), one file per day and dataset. Idempotent: see below. |
| Transform | [`sql/`](sql) | Plain DuckDB SQL models, run in file order, exported as Parquet marts plus one small JSON for the page header. |
| Serve | [`dashboard/`](dashboard) | Vite + React + TypeScript. DuckDB-WASM registers each Parquet URL under its lake path, so the same Hive layout works in the browser. |

### The lake

```
data/
├── hourly/date=2026-12-17/part.parquet     648 rows (27 capitals × 24 local hours)
├── daily/date=2026-12-17/part.parquet       27 rows
├── quality/2026-12-17.json                  quality report for that day
├── marts/rolling_7d.parquet                 7-day rolling averages per capital
├── marts/anomalies.parquet                  every metric scored against its 30-day baseline
├── marts/rankings.parquet                   daily rankings (most polluted, hottest, …)
├── observed/date=2026-12-17/part.parquet    airport METAR readings of that day, by local hour
├── marts/verification.parquet               model error against those readings
├── marts/latest.json, quality_history.json  small JSON for the page header and quality panel
├── marts/badge.json                         shields.io endpoint for the README "data" badge and the page masthead
└── manifest.json                            list of partitions with row counts and SHA-256
```

A "day" is the **local calendar day of each capital** (Rio Branco is UTC-5, Manaus UTC-4, most of
the coast UTC-3), so daily maxima and minima mean what you expect. The run targets the previous full
day; the 06:17 São Paulo schedule is late enough for it to have ended in every capital, and a manual
run made too early for the western capitals fails its freshness check.

**Hourly** columns: `schema_version, uf, city, ibge_code, time_local, hour, utc_offset_seconds,
temperature_c, relative_humidity_pct, apparent_temperature_c, precipitation_mm, wind_speed_kmh,
cloud_cover_pct, weather_code, pm2_5, pm10, o3, no2, european_aqi, us_aqi` (+ `date` from the path).

**Daily** columns: the API's daily weather aggregates (`temp_max_c, temp_min_c, temp_mean_c,
precipitation_mm, wind_speed_max_kmh, weather_code`) plus air quality aggregated from the 24 hours
(`pm2_5_mean, pm2_5_max, pm10_mean, o3_max, no2_mean, european_aqi_max, us_aqi_max, aq_hours`).

## Data contracts and quality checks

Two layers of contracts, both in [`src/contracts.ts`](src/contracts.ts):

- **Source contracts** (`WeatherResponse`, `AirQualityResponse`): every requested variable is
  present, timestamps are `YYYY-MM-DDTHH:mm`, and every series has exactly as many values as `time`.
  A capital whose payload breaks the contract is dropped and reported, never half-loaded.
- **Lake contracts** (`HourlyRow`, `DailyRow`): strict objects (unknown keys rejected), the current
  `schema_version`, required weather fields non-null. Air-quality fields may be null, because the
  CAMS model occasionally has gaps; the checks decide how many gaps are acceptable.

Checks run per day ([`src/validate/checks.ts`](src/validate/checks.ts)). Error-level checks fail the
day; a failed day is **not loaded**, its report is still written, and the run exits non-zero so the
workflow never commits it.

| Category | Check | Rule |
|---|---|---|
| contract | `contract.source` | all 54 responses match the source schema |
| contract | `contract.timezone` | each response is in the capital's own timezone |
| contract | `contract.rows` | every row matches the lake contract |
| completeness | `completeness.cities` | all 27 capitals in hourly and daily |
| completeness | `completeness.hours` | exactly 24 hourly rows per capital |
| completeness | `completeness.air_quality` | at least 18/24 air-quality hours per capital |
| completeness | `completeness.air_quality_gaps` | warning only, added when some capital has 18–23 air-quality hours |
| range | `range.temperature` | air temperature within −10..50 °C (hourly and daily) |
| range | `range.apparent_temperature`, `range.humidity_and_cloud`, `range.precipitation`, `range.wind` | physical bounds |
| range | `range.pollutants` | PM2.5, PM10, O₃, NO₂ non-negative and below a sanity cap |
| range | `range.aqi` | European and US AQI within 0..500 |
| uniqueness | `uniqueness.hourly`, `uniqueness.daily` | no duplicate `(uf, time_local)` / `uf` |
| consistency | `consistency.daily_vs_hourly` | API daily max/min are not inside the hourly range (beyond rounding) nor more than 4 °C outside it, max ≥ min |
| freshness | `freshness.complete_day` | the target day is over in every capital, including Rio Branco (UTC-5) |
| freshness | `freshness.last_hour` | every capital has temperature and US AQI at 23:00 |

Failing checks list a few offending values (`AC 2026-12-05T03:00 temperature_c=57.2`), so a red run is
debuggable from the job summary alone. Reports contain no timestamps, so they only change when the
data does.

## Verification against weather stations

The lake holds model estimates. `npm run observe` measures how far they are from measurements:

- **Ground truth:** routine METAR reports of one airport per capital
  ([`src/observe/stations.ts`](src/observe/stations.ts)), from the
  [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/request/download.phtml).
- **Contract:** the CSV header and every value are checked; implausible readings become null; the
  report closest to each full hour (within 10 minutes) is assigned to the capital's local hour.
- **Lake:** `data/observed/date=…/part.parquet` (temperature, dew point, wind), one row per capital and
  local hour with a report. Nothing is written unless all stations answer, and a partition is never
  replaced by one with fewer rows.
- **Mart:** `data/marts/verification.parquet` ([`sql/verification.sql`](sql/verification.sql)): per
  capital and day, matched hours, bias, MAE and mean squared error (model minus station), observed and
  model extremes over the matched hours.
- **Schedule:** a separate step of the daily workflow, allowed to fail without holding back the
  snapshot. It covers the days still without observations and re-reads the newest two.

History was backfilled with `npm run observe -- --from 2026-11-04 --to 2026-12-28`. Over that range:
35,299 matched hours, temperature MAE 1.00 °C, bias −0.11 °C.

Limits: the airport is not the model's point (1 to 20 km apart), METAR temperature is reported in
whole degrees, and Belo Horizonte's station (SBBH) does not report all day. Precipitation and air
quality are not verified.

## Idempotency and backfill

Re-running any day is safe and, when the source has not changed, a no-op:

1. **One file per partition, replaced as a whole.** A day's rows are written to
   `date=…/part.parquet.tmp` and atomically renamed over the old file. Loading a day twice can
   never append duplicates.
2. **Deterministic bytes.** Rows are sorted by their key before `COPY`, DuckDB runs single-threaded,
   Parquet options are fixed, and nothing time-dependent (no `ingested_at`) goes into the data.
3. **Compare before replacing.** If the new file has the same SHA-256 as the old one, the temp file
   is discarded and the old one is left untouched. The same goes for the marts, the manifest and
   the reports, so `git status` stays clean and the workflow has nothing to commit.

Proof from a local run (two consecutive runs of the same day):

```console
$ npm run daily -- --date 2026-12-17
load hourly/date=2026-12-17: 648 rows, created
load daily/date=2026-12-17: 27 rows, created
Partitions: 2 created, 0 updated, 0 unchanged · files changed: 9

$ npm run daily -- --date 2026-12-17
load hourly/date=2026-12-17: 648 rows, unchanged
load daily/date=2026-12-17: 27 rows, unchanged
Partitions: 0 created, 0 updated, 2 unchanged · files changed: 0
```

The test suite checks the same property ([`tests/lake.test.ts`](tests/lake.test.ts),
[`tests/pipeline.test.ts`](tests/pipeline.test.ts)): byte-identical files, input order irrelevant, no
duplicate keys after re-loading.

**Backfill** fetches a whole range with one request per capital and API, then validates and loads
each day on its own:

```sh
npm run backfill -- --from 2026-11-04 --to 2026-12-16
```

The history in this repository started that way (43 days), and the daily workflow appends from
there. Open-Meteo keeps about 92 past days on these endpoints; the CLI refuses older ranges and days
that are not complete yet.

## Transform models

Plain SQL in [`sql/`](sql), run in file order against a `daily` view over all partitions:

- `10_rolling_7d.sql`: 7-day rolling means of temperature, PM2.5 and US AQI, and 7-day rain totals.
  The window is `RANGE BETWEEN INTERVAL 6 DAYS PRECEDING AND CURRENT ROW`, so a missing day
  shortens the window instead of silently pulling in older data.
- `20_anomalies.sql`: `UNPIVOT`s five metrics and scores each day against the same capital's
  previous 30 days (`z = (x − mean) / sd`). Scored only with 14+ baseline days; `|z| ≥ 2` is flagged.
- `30_rankings.sql`: per-day rankings with deterministic tie-breaking: most polluted (PM2.5), highest
  US AQI, hottest, coldest, wettest.

## Schema evolution

Every row carries `schema_version` (currently `1`, from [`src/config.ts`](src/config.ts)). The rules:

- **Additive changes** (a new nullable column, such as `uv_index`): add it to the contract and the
  column list, bump `SCHEMA_VERSION`, and leave old partitions as they are. Every reader uses
  `read_parquet(…, union_by_name = true)`, so old files return `NULL` for the new column, and queries
  can filter or branch on `schema_version`.
- **Breaking changes** (rename, type change, different meaning): bump `SCHEMA_VERSION`, then rewrite
  the affected history with `npm run backfill` over the range Open-Meteo still serves. Older
  partitions beyond that range are migrated in SQL (`COPY (SELECT … FROM read_parquet(old)) TO new`),
  one partition at a time, with the same compare-before-replace step.
- The lake contract is strict and pinned to the current version, so a row from a half-migrated
  writer fails `contract.rows` instead of slipping in.

## How the daily automation works

This repository is updated by a schedule, and the commits say so:

- [`.github/workflows/daily.yml`](.github/workflows/daily.yml) runs every day at 09:17 UTC
  (06:17 in São Paulo) and on manual dispatch (optionally for a given `date`).
- It runs `npm run daily`. Besides the previous day, the run loads any earlier day a skipped or
  failed run left out of the lake (as far back as the source serves). Only the target day can fail
  the run; an older day that still does not pass is reported and stays out.
- If any quality check of the target day fails, the job fails, the summary shows which checks
  and values, and **nothing is committed**.
- If the data changed, it commits `data/` with the message
  `data: snapshot YYYY-MM-DD (N rows, M checks passed)`. **These data commits are made by the
  scheduled workflow, not by hand**: the author is set to Rodrigo Gomes (the owner of the
  pipeline) and the committer is `github-actions[bot]`, so GitHub shows both. If nothing changed,
  there is no commit.
- The **data** badge at the top is read by shields.io from `data/marts/badge.json`, which every run
  rebuilds from the newest quality report: the day it covers and how many checks passed (yellow with
  warnings, red if that day failed). Because a failing run commits nothing, the badge on `main`
  never turns red: a broken pipeline shows up as a date that stops moving, next to a red
  `daily` badge.
- The dashboard masthead reads the same `badge.json` and also compares the newest day with the day
  the lake should hold by now (the previous day, from 22:00 UTC on: GitHub queues scheduled runs for
  hours). When runs are missing it says how many days behind the data is and links to
  the workflow runs, so a stalled pipeline is visible on the page too, not only in the README.
- [`pages.yml`](.github/workflows/pages.yml) rebuilds the dashboard after each successful daily run.
  [`ci.yml`](.github/workflows/ci.yml) runs lint, typecheck, tests and the build on every code change.

## Running locally

Requires Node 24+.

```sh
npm ci
npm run daily                                    # previous full day in São Paulo
npm run daily -- --date 2026-12-17               # a specific day
npm run backfill -- --from 2026-11-04 --to 2026-12-16
npm run transform                                # rebuild marts + manifest only
npm run observe                                  # station observations + verification mart

npm run lint && npm run typecheck && npm test    # tests run with HTTP mocked
npm run dev                                      # dashboard at http://localhost:5180/clima-capitais/
npm run build && npm run preview                 # production build at http://localhost:4180/clima-capitais/
```

The dashboard copies `data/` next to the app at build time, so it reads exactly the files in the
repository. Every panel has a "show query" toggle with the SQL and its run time, and the console at
the bottom accepts any DuckDB SQL against the views `daily`, `hourly`, `rolling_7d`, `anomalies`,
`rankings` and `verification`.

## Limitations

- **Model data, not measurements.** See the station comparison above for the size of the error. Weather comes from Open-Meteo's forecast models for past days
  (best-match blend), and air quality from CAMS global forecasts at roughly 40 km resolution. They
  are good for comparing capitals and spotting trends, not a substitute for local monitoring
  stations.
- **One point per capital.** Each city is a single coordinate, not an average over its area.
- **Revisions.** Open-Meteo may refine recent past days. Re-running an older day can then update its
  partition (the run reports `updated`); history is not frozen.
- **History depth.** These endpoints keep ~92 past days, so a backfill cannot go further back.
- **DuckDB-WASM size.** The browser downloads the DuckDB engine (~8 MB compressed) once.
- **Anomalies need history.** The first 14 days of the lake have no z-scores.

## Data source and attribution

Weather data by [Open-Meteo.com](https://open-meteo.com/), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Air-quality data from the
[Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api), based on the
Copernicus Atmosphere Monitoring Service (CAMS). The data in `data/` is derived from those sources
and is shared under the same CC BY 4.0 terms. Station reports
(`data/observed/`) are airport METARs as archived by the Iowa Environmental Mesonet. Municipality codes are from IBGE.

## License

Code: [MIT](LICENSE) © 2026 Rodrigo Gomes. Data: CC BY 4.0, see above.
