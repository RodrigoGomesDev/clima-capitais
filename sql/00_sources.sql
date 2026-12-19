-- Source: every daily partition of the lake, read through Hive partitioning (the `date`
-- column comes from the `date=YYYY-MM-DD` directory name).
-- union_by_name lets files written under an older schema_version (fewer columns) be read
-- together with newer ones; missing columns come back as NULL.
CREATE OR REPLACE VIEW daily AS
SELECT *
FROM read_parquet('{{lake}}/daily/*/part.parquet', hive_partitioning = true, hive_types = {'date': DATE}, union_by_name = true);
