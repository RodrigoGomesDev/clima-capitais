-- Anomalies against a trailing 30-day baseline (the 30 days before each date, excluding it).
-- z = (value - baseline mean) / baseline stddev. A z-score is only reported with at least 14
-- baseline days, and |z| >= 2 is flagged.
CREATE OR REPLACE TABLE anomalies AS
WITH long AS (
    UNPIVOT (SELECT date, uf, city, temp_max_c, temp_min_c, pm2_5_mean, o3_max, us_aqi_max FROM daily)
    ON temp_max_c, temp_min_c, pm2_5_mean, o3_max, us_aqi_max
    INTO NAME metric VALUE value
),
scored AS (
    SELECT
        date,
        uf,
        city,
        metric,
        value,
        avg(value)          OVER w AS baseline_mean,
        stddev_samp(value)  OVER w AS baseline_std,
        count(value)        OVER w AS baseline_days
    FROM long
    WINDOW w AS (
        PARTITION BY uf, metric ORDER BY date
        RANGE BETWEEN INTERVAL 30 DAYS PRECEDING AND INTERVAL 1 DAY PRECEDING
    )
)
SELECT
    date,
    uf,
    city,
    metric,
    value,
    round(baseline_mean, 2) AS baseline_mean,
    round(baseline_std, 2)  AS baseline_std,
    baseline_days,
    CASE WHEN baseline_days >= 14 AND baseline_std > 0
         THEN round((value - baseline_mean) / baseline_std, 2) END AS z_score,
    coalesce(baseline_days >= 14 AND baseline_std > 0 AND abs((value - baseline_mean) / baseline_std) >= 2, false) AS is_anomaly
FROM scored
ORDER BY date, uf, metric;
