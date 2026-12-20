DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendflow_migrator') THEN
    CREATE ROLE attendflow_migrator LOGIN PASSWORD 'attendflow_migrator_local' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  ELSE
    ALTER ROLE attendflow_migrator WITH LOGIN PASSWORD 'attendflow_migrator_local';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendflow_app') THEN
    CREATE ROLE attendflow_app LOGIN PASSWORD 'attendflow_app_local' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE attendflow_app WITH LOGIN PASSWORD 'attendflow_app_local' NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

SELECT format('CREATE DATABASE %I OWNER attendflow_migrator', dbname)
FROM (VALUES ('attendflow'), ('attendflow_test')) AS d(dbname)
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = d.dbname)
\gexec

GRANT CONNECT ON DATABASE attendflow TO attendflow_app, attendflow_migrator;
GRANT CONNECT ON DATABASE attendflow_test TO attendflow_app, attendflow_migrator;
