#!/usr/bin/env bash
# One place to run and manage Gustlog. Run ./gustlog.sh to see the commands.
#
# Local: Postgres, the API and the web app each run in a Docker container.
# Live:  the "deploy" and "live" commands work on the server over SSH.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# Same defaults and overrides as deploy/deploy.sh.
HOST="${GUESTLY_HOST:-ubuntu@ec2-43-204-102-193.ap-south-1.compute.amazonaws.com}"
KEY="${GUESTLY_KEY:-$HOME/Downloads/hack.pem}"

# Local ports listen on this machine only: the demo logins and dev secrets are public.
BIND=127.0.0.1
OVERRIDE=backend/var/compose.dev.yml

# Local commands must never reach another database.
unset DATABASE_URL GUESTLY_ENV GUESTLY_ADDR

usage() {
  cat <<'EOF'
Usage: ./gustlog.sh <command>

Local
  up                 start everything (database, API, web app)
  down               stop everything; data is kept
  restart [service]  restart all, or one of: api, web, db (api is rebuilt first)
  status             show the containers and whether they respond
  logs [service]     follow the logs (Ctrl+C to leave)
  seed               add the demo data
  admin <email>      create or reset a super admin (asks for the password)
  psql               open a database shell
  backup             save the database to backups/
  reset              DELETE the local database and start empty
  test               Go checks, type check and frontend tests
  build              build the API binary and the web app

Live server
  deploy             test, build and ship this folder to the live server
  live status        containers and health on the server
  live logs [service]  follow server logs (api, web, db)
  live restart       restart the live API
  live backup        download the live database to backups/
EOF
}

die() { echo "error: $*" >&2; exit 1; }
need() { for c in "$@"; do command -v "$c" >/dev/null || die "$c is not installed"; done; }

confirm() { # confirm <word> <question>
  local answer
  read -r -p "$2 Type '$1' to continue: " answer || true
  [[ "$answer" == "$1" ]] || die "cancelled"
}

# docker-compose.yml defines Postgres; this adds the API and web containers.
write_override() {
  mkdir -p backend/var/uploads
  cat >"$OVERRIDE" <<EOF
# Written by gustlog.sh on every run. Do not edit.
services:
  api:
    image: alpine:3.20
    container_name: guestly-api
    user: "$(id -u):$(id -g)"
    working_dir: /app
    command: ["/app/bin/api"]
    restart: unless-stopped
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      DATABASE_URL: postgres://guestly:guestly@postgres:5432/guestly?sslmode=disable
      TZ: Asia/Kolkata
    ports: ["$BIND:8080:8080"]
    volumes: ["./backend:/app"]
  web:
    image: node:24-bookworm-slim
    container_name: guestly-web
    user: "$(id -u):$(id -g)"
    working_dir: /app
    command: ["node_modules/.bin/vite", "--host", "0.0.0.0"]
    restart: unless-stopped
    environment:
      HOME: /tmp
    ports: ["$BIND:5180:5180"]
    volumes: ["./frontend:/app"]
EOF
}

dc() {
  need docker
  write_override
  docker compose -f docker-compose.yml -f "$OVERRIDE" "$@"
}

service() { # friendly name -> compose service
  case "$1" in
    api|web) echo "$1" ;;
    db) echo postgres ;;
    *) die "unknown service '$1' (use api, web or db)" ;;
  esac
}

build_api() {
  need go
  echo "==> Building the API"
  # Static, so it runs on the alpine image.
  (cd backend && CGO_ENABLED=0 go build -o bin/api ./cmd/api)
}

frontend_deps() {
  need node npm
  # Install when node_modules is missing or older than the lock file.
  if [[ ! -f frontend/node_modules/.package-lock.json ||
        frontend/package-lock.json -nt frontend/node_modules/.package-lock.json ]]; then
    echo "==> Installing frontend packages"
    (cd frontend && npm ci)
  fi
  (cd frontend && node scripts/ocr-assets.mjs)
}

wait_for() { # wait_for <url> <service>
  for _ in $(seq 1 60); do
    curl -fsS -o /dev/null "$1" 2>/dev/null && return
    sleep 0.5
  done
  dc logs --tail 20 "$2" >&2
  die "$2 did not respond at $1"
}

seed() {
  need go
  dc up -d --wait postgres
  (cd backend && go run ./cmd/seed)
}

up() {
  need curl
  frontend_deps
  build_api
  echo "==> Database and demo data"
  seed
  echo "==> API and web app"
  dc up -d --force-recreate api web
  wait_for http://localhost:8080/healthz api
  wait_for http://localhost:5180/ web
  cat <<'EOF'

Gustlog is up.
  App          http://localhost:5180        owner@guestly.dev / guestly123
  Super admin  http://localhost:5180/admin  admin@guestly.dev / guestly-admin
  API          http://localhost:8080
'./gustlog.sh logs' to watch, './gustlog.sh down' to stop.
EOF
}

status() {
  dc ps
  local name url
  for name in api web; do
    url=http://localhost:5180/
    [[ $name == api ]] && url=http://localhost:8080/healthz
    if curl -fsS -m 5 -o /dev/null "$url" 2>/dev/null; then
      echo "$name: responding"
    else
      echo "$name: not responding"
    fi
  done
}

# save_dump <file> <command that writes SQL to stdout...>
save_dump() {
  local out="$1"
  shift
  umask 077 # backups hold guest data
  mkdir -p backups
  if "$@" | gzip >"$out"; then
    echo "saved $out"
  else
    rm -f "$out"
    die "backup failed"
  fi
}

remote() {
  need ssh
  [[ -f "$KEY" ]] || die "SSH key not found at $KEY (set GUESTLY_KEY)"
  ssh -i "$KEY" "$HOST" "$@"
}

live() {
  case "${1:-}" in
    status) remote 'cd ~/guestly && docker compose ps && curl -fsS localhost/healthz && echo " healthy"' ;;
    logs)
      case "${2:-}" in
        ""|api|web|db) remote -t "cd ~/guestly && docker compose logs -f --tail 100 ${2:-}" ;;
        *) die "unknown service '$2' (use api, web or db)" ;;
      esac ;;
    restart)
      confirm restart "This restarts the live API."
      remote 'cd ~/guestly && docker compose restart api && sleep 3 && curl -fsS localhost/healthz && echo " healthy"' ;;
    backup)
      save_dump "backups/live-$(date +%Y%m%d-%H%M%S).sql.gz" \
        remote 'cd ~/guestly && docker compose exec -T db pg_dump -U guestly guestly' ;;
    *) die "use: live status | logs [service] | restart | backup" ;;
  esac
}

deploy() {
  # deploy.sh mirrors deploy/ to the server and deletes what is missing here. Without
  # this file it would delete the server's secrets, including the guest ID data key.
  [[ -f deploy/.env ]] || die "deploy/.env is missing. Copy it from the server (~/guestly/.env) before deploying."
  [[ -f "$KEY" ]] || die "SSH key not found at $KEY (set GUESTLY_KEY)"
  need go npm rsync ssh
  echo "Branch: $(git branch --show-current)"
  git status --short -- backend frontend deploy
  confirm deploy "This replaces the live app with the code in this folder."
  frontend_deps
  ./deploy/deploy.sh
}

cmd="${1:-help}"
[[ $# -gt 0 ]] && shift

case "$cmd" in
  up) up ;;
  down) dc down ;;
  restart)
    if [[ -z "${1:-}" ]]; then
      up
    else
      name="$(service "$1")"
      [[ $name == api ]] && build_api
      dc restart "$name"
    fi ;;
  status) need curl; status ;;
  logs)
    if [[ -z "${1:-}" ]]; then
      dc logs -f --tail 50
    else
      name="$(service "$1")"
      dc logs -f --tail 100 "$name"
    fi ;;
  seed) seed ;;
  admin)
    [[ -n "${1:-}" ]] || die "use: ./gustlog.sh admin <email>"
    need go
    read -r -s -p "Password: " password
    echo
    dc up -d --wait postgres
    (cd backend && ADMIN_EMAIL="$1" ADMIN_PASSWORD="$password" go run ./cmd/createadmin) ;;
  psql) dc up -d --wait postgres && dc exec postgres psql -U guestly guestly ;;
  backup)
    dc up -d --wait postgres
    save_dump "backups/local-$(date +%Y%m%d-%H%M%S).sql.gz" dc exec -T postgres pg_dump -U guestly guestly ;;
  reset)
    confirm reset "This permanently deletes the LOCAL database."
    dc down -v
    echo "Local database deleted. './gustlog.sh up' creates a new one." ;;
  test) need go npm make; frontend_deps; make test ;;
  build) need go make; frontend_deps; make build ;;
  deploy) deploy ;;
  live) live "$@" ;;
  help|-h|--help) usage ;;
  *) usage; die "unknown command '$cmd'" ;;
esac
