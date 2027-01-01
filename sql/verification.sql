-- Model against airport observation, hour by hour, one row per capital and day. Not part of the
-- numbered models: it runs from `npm run observe`, over the views `hourly`, `observed` and the
-- table `stations`. Errors are model minus observation; only hours both sides have are compared.
CREATE OR REPLACE TABLE verification AS
SELECT
    o.date,
    o.uf,
    m.city,
    o.station,
    s.distance_km,
    count(*) FILTER (WHERE o.temperature_c IS NOT NULL)::SMALLINT              AS temp_hours,
    round(avg(m.temperature_c - o.temperature_c), 3)                           AS temp_bias_c,
    round(avg(abs(m.temperature_c - o.temperature_c)), 3)                      AS temp_mae_c,
    round(avg(pow(m.temperature_c - o.temperature_c, 2)), 3)                   AS temp_mse,
    max(o.temperature_c)                                                       AS observed_temp_max_c,
    max(m.temperature_c) FILTER (WHERE o.temperature_c IS NOT NULL)            AS model_temp_max_c,
    min(o.temperature_c)                                                       AS observed_temp_min_c,
    min(m.temperature_c) FILTER (WHERE o.temperature_c IS NOT NULL)            AS model_temp_min_c,
    count(o.wind_speed_kmh)::SMALLINT                                          AS wind_hours,
    round(avg(m.wind_speed_kmh - o.wind_speed_kmh), 3)                         AS wind_bias_kmh,
    round(avg(abs(m.wind_speed_kmh - o.wind_speed_kmh)), 3)                    AS wind_mae_kmh
FROM observed AS o
JOIN hourly AS m ON m.date = o.date AND m.uf = o.uf AND m.time_local = o.time_local
JOIN stations AS s ON s.uf = o.uf
GROUP BY ALL
ORDER BY o.date, o.uf;
