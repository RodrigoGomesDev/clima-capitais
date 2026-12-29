/** Panel SQL that has tests of its own. No imports on purpose. */

export const ANOMALY_LIMIT = 12;

export const ANOMALIES_SQL = `SELECT date::VARCHAR AS date, uf, city, metric, value,
       baseline_mean, baseline_std, z_score, count(*) OVER () AS total
FROM anomalies
WHERE is_anomaly
  AND date > (SELECT max(date) FROM anomalies) - INTERVAL 7 DAY
ORDER BY abs(z_score) DESC, date DESC, uf, metric
LIMIT ${ANOMALY_LIMIT}`;
