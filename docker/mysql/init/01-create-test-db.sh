#!/bin/sh
# Runs once, on first start of the MySQL container (empty data volume).
# Creates the test database and gives the app user access to it.
set -eu

mysql -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
CREATE DATABASE IF NOT EXISTS hotel_agent_test;
GRANT ALL PRIVILEGES ON hotel_agent_test.* TO '$MYSQL_USER'@'%';
FLUSH PRIVILEGES;
SQL
