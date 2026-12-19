-- 7-day rolling averages per capital. The window is defined on calendar days (RANGE), not
-- rows, so a missing day shortens the window instead of silently pulling in older data.
CREATE OR REPLACE TABLE rolling_7d AS
SELECT
    date,
    uf,
    city,
    region,
    temp_mean_c,
    round(avg(temp_mean_c) OVER w, 2)      AS temp_mean_7d,
    round(avg(temp_max_c) OVER w, 2)       AS temp_max_7d,
    round(sum(precipitation_mm) OVER w, 1) AS precipitation_7d_mm,
    pm2_5_mean,
    round(avg(pm2_5_mean) OVER w, 2)       AS pm2_5_mean_7d,
    round(avg(us_aqi_max) OVER w, 2)       AS us_aqi_max_7d,
    count(*) OVER w                        AS days_in_window
FROM daily
WINDOW w AS (PARTITION BY uf ORDER BY date RANGE BETWEEN INTERVAL 6 DAYS PRECEDING AND CURRENT ROW)
ORDER BY date, uf;
