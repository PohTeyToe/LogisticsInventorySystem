#!/usr/bin/env bash
# Run on a disposable CI runner with a checkout of the base revision and one of the candidate.
set -euo pipefail
docker build -t inventory-base "$1"
docker build -t inventory-candidate "$2"

data=$(mktemp -d)
db="$data/logistics.db"
account='{"email":"upgrade@example.test","password":"sample-user-1"}'
start_api() {
    container=$(docker run -d --rm -p 127.0.0.1::8080 -v "$data:/app/data" "$1")
    url="http://$(docker port "$container" 8080/tcp)"
    curl -fsS --retry 30 --retry-delay 1 --retry-all-errors "$url/api/health" >/dev/null
    curl -fsS "$url/swagger/v1/swagger.json" | jq -e '.paths["/api/Category"].get' >/dev/null
}
trap 'docker stop "$container" >/dev/null' EXIT

start_api inventory-base
token=$(curl -fsS --json "$account" "$url/api/Auth/register" | jq -er .token)
id=$(curl -fsS -H "Authorization: Bearer $token" --json '{"name":"Original"}' "$url/api/Category" | jq -er .id)
docker stop "$container" >/dev/null
# Everything but the table that the upgrade adds.
schema() { sqlite3 -readonly "$db" "SELECT sql FROM sqlite_master WHERE tbl_name <> 'RequestRecords' ORDER BY type, name"; }
schema > "$data/before.sql"

start_api inventory-candidate
token=$(curl -fsS --json "$account" "$url/api/Auth/login" | jq -er .token)
category=(curl -fsS -H "Authorization: Bearer $token" "$url/api/Category/$id")
"${category[@]}" | jq -e '.name == "Original"'
"${category[@]}" -X PUT --json '{"name":"Updated"}' | jq -e '.name == "Updated"'
# A numbered write needs the table that the older file does not have. Twice the same number is one movement, and one Undo.
post() { curl -fsS -H "Authorization: Bearer $token" --json "$2" "$url/api/$1"; }
item=$(post Inventory '{"sku":"UPGRADE-1","name":"Upgraded","quantity":5}' | jq -er .id)
take="{\"inventoryItemId\":$item,\"type\":\"OUT\",\"quantity\":2,\"requestId\":\"upgrade-take\"}"
taken=$(post StockMovement "$take" | jq -er .id)
test "$(post StockMovement "$take" | jq -er .id)" = "$taken"
post "StockMovement/$taken/reverse" '{"requestId":"upgrade-undo"}' | jq -e '.quantity == 2'
if post "StockMovement/$taken/reverse" '{"requestId":"upgrade-again"}'; then exit 1; fi
docker stop "$container" >/dev/null
trap - EXIT

schema | diff -u "$data/before.sql" -
test "$(sqlite3 -readonly "$db" "SELECT Quantity FROM InventoryItems WHERE Id = $item")" = 5
test "$(sqlite3 -readonly "$db" "SELECT count(*) FROM Categories WHERE Name = 'Updated'")" = 1
test "$(sqlite3 -readonly "$db" 'PRAGMA integrity_check')" = ok
