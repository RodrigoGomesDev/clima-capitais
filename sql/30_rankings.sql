-- Daily rankings of the 27 capitals. One row per (date, ranking, capital).
CREATE OR REPLACE TABLE rankings AS
WITH metrics AS (
    SELECT date, uf, city, 'most_polluted_pm2_5' AS ranking, pm2_5_mean AS value, pm2_5_mean AS sort_key FROM daily
    UNION ALL
    SELECT date, uf, city, 'highest_us_aqi', us_aqi_max, us_aqi_max FROM daily
    UNION ALL
    SELECT date, uf, city, 'hottest', temp_max_c, temp_max_c FROM daily
    UNION ALL
    SELECT date, uf, city, 'coldest', temp_min_c, -temp_min_c FROM daily
    UNION ALL
    SELECT date, uf, city, 'wettest', precipitation_mm, precipitation_mm FROM daily
)
SELECT
    date,
    ranking,
    -- ties broken by UF so the output is deterministic
    row_number() OVER (PARTITION BY date, ranking ORDER BY sort_key DESC NULLS LAST, uf) AS rank,
    uf,
    city,
    value
FROM metrics
ORDER BY date, ranking, rank;
