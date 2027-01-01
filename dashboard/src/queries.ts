/** Panel SQL that has tests of its own. No imports on purpose. */

export const ANOMALY_LIMIT = 12;

export const ANOMALIES_SQL = `SELECT date::VARCHAR AS date, uf, city, metric, value,
       baseline_mean, baseline_std, z_score, count(*) OVER () AS total
FROM anomalies
WHERE is_anomaly
  AND date > (SELECT max(date) FROM anomalies) - INTERVAL 7 DAY
ORDER BY abs(z_score) DESC, date DESC, uf, metric
LIMIT ${ANOMALY_LIMIT}`;

/** Daily extremes of a capital count only with this many observed hours. */
export const MIN_HOURS_FOR_EXTREMES = 18;

/** Per capital over the whole lake. Hourly errors are weighted by the hours behind each day. */
export const VERIFICATION_SQL = `SELECT uf, city, station, any_value(distance_km) AS distance_km,
       count(*) AS days, sum(temp_hours) AS hours,
       sum(temp_bias_c * temp_hours) / sum(temp_hours) AS bias_c,
       sum(temp_mae_c * temp_hours) / sum(temp_hours) AS mae_c,
       sqrt(sum(temp_mse * temp_hours) / sum(temp_hours)) AS rmse_c,
       avg(model_temp_max_c - observed_temp_max_c) FILTER (WHERE temp_hours >= ${MIN_HOURS_FOR_EXTREMES}) AS max_bias_c,
       sum(wind_bias_kmh * wind_hours) / sum(wind_hours) AS wind_bias_kmh
FROM verification
WHERE temp_hours > 0
GROUP BY uf, city, station
ORDER BY mae_c DESC, uf`;
