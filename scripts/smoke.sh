#!/bin/sh
set -u
export MSYS_NO_PATHCONV=1

PLATFORM="${PLATFORM:-linux/amd64}"
IMAGE="${IMAGE:-cinema-watch:smoke}"
NAME="cinema-watch-smoke"
VOLUME="cinema-watch-smoke"
VOLUME_UID="cinema-watch-smoke-uid"
PORT="${SMOKE_PORT:-18790}"
BASE="http://127.0.0.1:$PORT"
MAX_SIZE_MB=230
MAX_RAM_MB=100
PASSWORD="smoke test password"
FAILED=0

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; FAILED=1; }
check() { if [ "$2" = "0" ]; then pass "$1"; else fail "$1"; fi; }

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm -f "$VOLUME" "$VOLUME_UID" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

sign_in() {
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -H "Origin: $BASE" --data-urlencode "password=$1" "$BASE/login"
}

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  docker build -q --platform "$PLATFORM" --build-arg VERSION=v0.0.0-smoke -t "$IMAGE" . >/dev/null
fi

size=$(docker run --rm --platform "$PLATFORM" --entrypoint du "$IMAGE" -sxm / 2>/dev/null | tail -1 | cut -f1)
[ "$size" -lt "$MAX_SIZE_MB" ]; check "immagine ${size} MB (limite $MAX_SIZE_MB)" $?

docker volume create "$VOLUME" >/dev/null
docker run --rm --platform "$PLATFORM" --entrypoint sh -u 0 -v "$VOLUME:/data" "$IMAGE" -c "touch /data/.root-owned && chown -R 0:0 /data"

run_standard() {
  docker run --platform "$PLATFORM" --read-only --security-opt=no-new-privileges --tmpfs /tmp "$@"
}

run_hardened() {
  docker run --platform "$PLATFORM" --read-only --cap-drop=ALL --security-opt=no-new-privileges --tmpfs /tmp --user 99:100 -v "$VOLUME:/data" "$@"
}

run_standard -d --name "$NAME" -p "$PORT:8790" -v "$VOLUME:/data" "$IMAGE" >/dev/null
health=starting
for _ in $(seq 1 40); do
  health=$(docker inspect -f '{{.State.Health.Status}}' "$NAME")
  [ "$health" = "healthy" ] && break
  sleep 3
done
[ "$health" = "healthy" ]; check "healthy in sola lettura, da una cartella dati di root" $?
docker logs "$NAME" 2>&1 | grep -q 'given to 99:100'; check "cartella dati data a 99:100 all'avvio" $?
uid=$(docker exec "$NAME" sh -c 'stat -c %u:%g /proc/1')
[ "$uid" = "99:100" ]; check "processo dell'app come $uid" $?
capeff=$(docker exec "$NAME" sh -c "sed -n 's/^CapEff:[[:space:]]*//p' /proc/1/status")
[ "$capeff" = "0000000000000000" ]; check "processo dell'app senza capability ($capeff)" $?

target=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/")
[ "$target" = "303 $BASE/setup" ]; check "senza password la home porta a crearla ($target)" $?
session=$(curl -s -o /dev/null -D - -H "Origin: $BASE" --data-urlencode "password=$PASSWORD" --data-urlencode "repeat=$PASSWORD" "$BASE/setup" | sed -n 's/^[Ss]et-[Cc]ookie: \(cw_session=[^;]*\).*/\1/p')
[ -n "$session" ]; check "password creata" $?
status=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $session" "$BASE/")
[ "$status" = "200" ]; check "home 200" $?
curl -s "$BASE/api/status" | grep -q '"version":"v0.0.0-smoke"'; check "/api/status con la versione dell'immagine" $?
worker=$(curl -s "$BASE/sw.js")
[ "$(echo "$worker" | grep -o 'data:image/png;base64,' | wc -l)" -eq 2 ] && ! echo "$worker" | grep -q '/assets/'; check "icone degli avvisi dentro sw.js" $?

movie=$(curl -s -H "Cookie: $session" "$BASE/api/movies?theatres=uci-cinemas-verona" | sed 's/},{/}\n{/g' | grep "\"firstDay\":\"$(TZ=Europe/Rome date +%F)\"" | head -1 | sed -n 's/.*"slug":"\([a-z0-9-]*\)".*/\1/p')
[ -n "$movie" ]; check "film in programmazione a Verona: ${movie:-nessuno}" $?

created=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -H "Cookie: $session" -H "Origin: $BASE" \
  --data-urlencode "name=Smoke" \
  --data-urlencode "theatre=uci-cinemas-verona" \
  --data-urlencode "movieKind=listed" \
  --data-urlencode "movieListed=$movie" \
  --data-urlencode "windowKind=next" \
  --data-urlencode "windowDays=14" \
  --data-urlencode "together=3" \
  --data-urlencode "threshold=10" \
  --data-urlencode "notify=newShowings" \
  --data-urlencode "enabled=1" \
  "$BASE/hunts")
echo "$created" | grep -q "^303 $BASE/hunts/.*saved=1"; check "caccia aggiunta dal form" $?

perms=$(docker exec "$NAME" stat -c '%a %u:%g' /data/config.json)
[ "$perms" = "600 99:100" ]; check "config.json $perms" $?
perms=$(docker exec "$NAME" stat -c '%a %u:%g' /data/access.json)
[ "$perms" = "600 99:100" ]; check "access.json $perms" $?

recovered=$(docker exec "$NAME" node dist/reset-password.js | sed -n 's/^New password: //p')
[ -n "$recovered" ]; check "password nuova dal comando di recupero" $?
perms=$(docker exec "$NAME" stat -c '%a %u:%g' /data/access.json)
[ "$perms" = "600 99:100" ]; check "access.json dopo il recupero $perms" $?
status=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $session" "$BASE/")
[ "$status" = "303" ]; check "dopo il recupero i dispositivi di prima sono fuori" $?
old=$(sign_in "$PASSWORD"); new=$(sign_in "$recovered")
[ "$old" = "400 " ] && [ "$new" = "303 $BASE/" ]; check "senza riavvio entra solo la password nuova" $?
owner=$(docker exec "$NAME" stat -c '%u:%g' /data)
[ "$owner" = "99:100" ]; check "/data $owner" $?

sleep 5
ram=$(docker stats --no-stream --format '{{.MemUsage}}' "$NAME" | sed 's/MiB.*//' | cut -d. -f1)
host=$(docker info --format '{{.Architecture}}' | sed 's/x86_64/amd64/; s/aarch64/arm64/')
if [ "linux/$host" = "$PLATFORM" ]; then
  [ "$ram" -lt "$MAX_RAM_MB" ]; check "RAM ${ram} MiB (limite $MAX_RAM_MB)" $?
else
  echo "--   RAM ${ram} MiB non misurata: $PLATFORM emulata su $host"
fi

docker stop -t 20 "$NAME" >/dev/null
docker logs "$NAME" 2>&1 | grep -q '"msg":"stopped"'; check "arresto pulito su SIGTERM" $?
errors=$(docker logs "$NAME" 2>&1 | grep -c '"level":"error"' || true)
[ "$errors" = "0" ]; check "log senza errori ($errors)" $?
docker rm -f "$NAME" >/dev/null

again=$(run_standard --rm -v "$VOLUME:/data" "$IMAGE" sh -c 'stat -c "%a %u:%g" /data/config.json' 2>&1)
[ "$again" = "600 99:100" ]; check "riavvio sulla cartella già di 99:100: nessun chown, config.json $again" $?

docker run --rm --platform "$PLATFORM" --entrypoint sh -u 0 -v "$VOLUME:/data" "$IMAGE" -c "touch /data/restored-as-root && ln -s /etc/passwd /data/link-out"
fixed=$(run_standard --rm -v "$VOLUME:/data" "$IMAGE" sh -c 'stat -c "%u:%g" /data/restored-as-root; stat -c "%u:%g" /etc/passwd' 2>/dev/null | grep -v '^{' | tr '\n' ' ')
[ "$fixed" = "99:100 0:0 " ]; check "file di root dentro una cartella di 99:100: dato a 99:100, il link verso fuori non seguito ($fixed)" $?
docker run --rm --platform "$PLATFORM" --entrypoint sh -u 0 -v "$VOLUME:/data" "$IMAGE" -c "rm -f /data/restored-as-root /data/link-out"

hardened=$(run_hardened --rm "$IMAGE" sh -c 'node dist/reset-password.js && stat -c "%a %u:%g" /data/access.json' 2>&1)
echo "$hardened" | grep -q '^New password: ' && echo "$hardened" | grep -q '^600 99:100$'; check "recupero anche con --user 99:100 e cap-drop=ALL" $?
variable=$(run_hardened --rm -e UI_PASSWORD=segreta "$IMAGE" node dist/reset-password.js 2>&1)
echo "$variable" | grep -q 'comes from UI_PASSWORD' && ! echo "$variable" | grep -q 'New password'; check "recupero con UI_PASSWORD: nessuna password nuova" $?

started=$(date +%s)
run_hardened --rm "$IMAGE" node dist/server.js --dry-run >/dev/null 2>&1; dry=$?
check "giro completo a secco con --user 99:100 e cap-drop=ALL in $(( $(date +%s) - started )) s" $dry
pngs=$(docker run --rm --platform "$PLATFORM" --entrypoint sh -v "$VOLUME:/data" "$IMAGE" -c 'ls /data/dry-run/*.png 2>/dev/null | wc -l')
messages=$(docker run --rm --platform "$PLATFORM" --entrypoint sh -v "$VOLUME:/data" "$IMAGE" -c 'ls /data/dry-run/messages-*.json 2>/dev/null | wc -l')
[ "$messages" -ge 1 ] && [ "$pngs" -ge 1 ]; check "messaggi ($messages) e piante PNG ($pngs) del giro" $?

moved=$(run_standard --rm -e PUID=1000 -e PGID=1000 -v "$VOLUME:/data" "$IMAGE" sh -c 'stat -c "%a %u:%g" /data/config.json; echo $(id -u):$(id -g)' 2>/dev/null | grep -v '^{' | tr '\n' ' ')
[ "$moved" = "600 1000:1000 1000:1000 " ]; check "PUID e PGID 1000: config.json e processo $moved" $?

docker volume create "$VOLUME_UID" >/dev/null
fresh=$(run_standard --rm -e PUID=1000 -e PGID=1000 -v "$VOLUME_UID:/data" "$IMAGE" sh -c 'stat -c %u:%g /data' 2>/dev/null | grep -v '^{')
[ "$fresh" = "1000:1000" ]; check "volume nuovo con PUID e PGID 1000: /data $fresh" $?

bad=$(run_standard --rm -e PUID=abc -v "$VOLUME_UID:/data" "$IMAGE" 2>&1); code=$?
[ "$code" != "0" ] && echo "$bad" | grep -q 'PUID and PGID must be numbers'; check "PUID non numerico: si ferma con un errore chiaro" $?

asroot=$(run_standard --rm -e PUID=0 -e PGID=0 -v "$VOLUME_UID:/data" "$IMAGE" true 2>&1)
echo "$asroot" | grep -q 'PUID=0'; check "PUID 0: parte e avvisa che l'app gira come root" $?

sent=$(run_hardened --rm "$IMAGE" sh -c 'node -e "require(\"http\").createServer((q, r) => { q.on(\"data\", (d) => console.log(String(d))); q.on(\"end\", () => r.end()); }).listen(9000)" & sleep 1; echo "smoke body" | APPRISE_URLS=json://127.0.0.1:9000/ HOME=/tmp apprise -i text; echo "exit $?"; kill %1' 2>/dev/null)
echo "$sent" | grep -q 'smoke body' && echo "$sent" | grep -q 'exit 0'; check "apprise invia dal container in sola lettura con --user 99:100" $?

old=$(run_standard --rm --cap-drop=ALL -v "$VOLUME_UID:/data" "$IMAGE" 2>&1); code=$?
[ "$code" != "0" ] && echo "$old" | grep -q 'add --user'; check "cap-drop=ALL senza --user: si ferma e dice come correggere" $?

if [ "$FAILED" = "0" ]; then echo "smoke $PLATFORM: tutto ok"; else echo "smoke $PLATFORM: qualcosa non va"; fi
exit "$FAILED"
