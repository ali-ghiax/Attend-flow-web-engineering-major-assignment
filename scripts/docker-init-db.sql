CREATE ROLE attendflow_migrator LOGIN PASSWORD 'attendflow_migrator_local' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE attendflow_app LOGIN PASSWORD 'attendflow_app_local' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE attendflow OWNER attendflow_migrator;
CREATE DATABASE attendflow_test OWNER attendflow_migrator;
GRANT CONNECT ON DATABASE attendflow TO attendflow_app, attendflow_migrator;
GRANT CONNECT ON DATABASE attendflow_test TO attendflow_app, attendflow_migrator;
