#!/usr/bin/env bash
# Installs SOLO LIVING SCHEDULE (the server version, with sign-in) on a fresh Ubuntu 24.04
# machine, such as an Oracle Cloud Always Free instance. Run it as root, or paste the short
# cloud-init script from docs/DEPLOYMENT.md into Oracle's "Initialization script" box so it
# runs by itself when the machine first starts.
#
# Settings (environment variables):
#   SLS_SITE           the site's address, e.g. mysls.duckdns.org (required)
#   SLS_SETUP_CODE     the code that creates the owner account, 16+ characters (required)
#   SLS_DUCKDNS_TOKEN  Duck DNS token; keeps the address pointed at this machine (optional)
#   SLS_REPO, SLS_BRANCH  where the code comes from (default: this project's source branch)
#   SLS_DIR, SLS_LOG   install folder and log file (defaults: /opt/solo-living-schedule, /var/log/sls-install.log)
#
# Safe to run again: it keeps the existing settings and data, and updates the app.
# Progress is written to /var/log/sls-install.log.
set -euo pipefail

SITE="${SLS_SITE:-}"
SETUP_CODE="${SLS_SETUP_CODE:-}"
DUCKDNS_TOKEN="${SLS_DUCKDNS_TOKEN:-}"
REPO="${SLS_REPO:-https://github.com/Darkninjasea/solo-living-schedule.git}"
BRANCH="${SLS_BRANCH:-source}"
DIR="${SLS_DIR:-/opt/solo-living-schedule}"
LOG="${SLS_LOG:-/var/log/sls-install.log}"

exec > >(tee -a "$LOG") 2>&1
echo "== SOLO LIVING SCHEDULE install, $(date -u +%FT%TZ)"

fail() {
  echo "!! $*"
  exit 1
}

[ "$(id -u)" -eq 0 ] || fail "Run this as root (sudo)."
SITE="${SITE#https://}"
SITE="${SITE#http://}"
SITE="${SITE%%/*}"
[[ "$SITE" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || fail "Set SLS_SITE to your address, e.g. mysls.duckdns.org"
if [ ! -f "$DIR/.env" ]; then
  [ "${#SETUP_CODE}" -ge 16 ] || fail "Set SLS_SETUP_CODE to a code of at least 16 characters"
  [[ "$SETUP_CODE" =~ ^[A-Za-z0-9._~-]+$ ]] || fail "SLS_SETUP_CODE: use only letters, numbers and . _ ~ -"
fi

export DEBIAN_FRONTEND=noninteractive

echo "-- Opening the web ports in this machine's firewall"
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null ||
    iptables -I INPUT 1 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
done
if command -v netfilter-persistent >/dev/null; then netfilter-persistent save || true; fi

memory_mb=$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
small=false
if [ "$memory_mb" -lt 2000 ]; then
  small=true
  if ! grep -q "^/swapfile " /proc/swaps; then
    echo "-- Small machine (${memory_mb} MB): adding 2 GB of swap"
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
fi

if [ -n "$DUCKDNS_TOKEN" ] && [[ "$SITE" == *.duckdns.org ]]; then
  echo "-- Pointing $SITE at this machine (Duck DNS), and keeping it there every 5 minutes"
  name="${SITE%.duckdns.org}"
  install -m 700 -d /etc/sls
  printf 'DUCKDNS_DOMAIN=%s\nDUCKDNS_TOKEN=%s\n' "$name" "$DUCKDNS_TOKEN" >/etc/sls/duckdns
  chmod 600 /etc/sls/duckdns
  cat >/usr/local/bin/sls-duckdns <<'EOS'
#!/bin/sh
. /etc/sls/duckdns
curl -fsS --max-time 20 "https://www.duckdns.org/update?domains=${DUCKDNS_DOMAIN}&token=${DUCKDNS_TOKEN}&ip=" -o /var/log/sls-duckdns.last
EOS
  chmod 700 /usr/local/bin/sls-duckdns
  echo '*/5 * * * * root /usr/local/bin/sls-duckdns' >/etc/cron.d/sls-duckdns
  /usr/local/bin/sls-duckdns || echo "   (Duck DNS didn't answer yet; it is tried again every 5 minutes)"
  echo "   Duck DNS: $(cat /var/log/sls-duckdns.last 2>/dev/null || echo 'no answer')"
fi

echo "-- Installing Docker and git"
apt-get update -q
apt-get install -y -q docker.io docker-compose-v2 git openssl curl ca-certificates
systemctl enable --now docker

echo "-- Getting the app ($BRANCH)"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$DIR" reset --hard FETCH_HEAD
else
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$DIR"
fi
cd "$DIR"

if [ ! -f .env ]; then
  echo "-- Creating the settings, with new random secrets"
  umask 077
  cat >.env <<EOF
# Made by scripts/install-server.sh on $(date -u +%F). Keep HEALTH_DATA_KEY and BACKUP_KEY
# somewhere safe outside this machine too: without them, encrypted health notes and the
# server's automatic backups can't be read.
SITE_ADDRESS=$SITE
APP_URL=https://$SITE
MYSQL_PASSWORD=$(openssl rand -hex 24)
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)
SESSION_SECRET=$(openssl rand -hex 32)
HEALTH_DATA_KEY=$(openssl rand -base64 32)
BACKUP_KEY=$(openssl rand -base64 32)
SETUP_TOKEN=$SETUP_CODE
# Only the owner signs up freely; anyone else joins through the owner's invitation.
REGISTRATION=invite-only
APP_TIMEZONE=Asia/Manila
APP_CURRENCY=PHP
LOG_LEVEL=info
BACKUP_HOUR=2
BACKUP_WEEKLY_DAY=0
BACKUP_KEEP_DAILY=7
BACKUP_KEEP_WEEKLY=5
AI_PROVIDER=none
EOF
  umask 022
else
  echo "-- Keeping the existing settings in $DIR/.env"
fi

compose=(docker compose -f docker-compose.prod.yml)
$small && compose+=(-f docker-compose.small.yml)

cat >/usr/local/bin/sls-update <<EOS
#!/bin/sh
# Updates SOLO LIVING SCHEDULE to the newest version. Settings and data are kept.
set -e
cd $DIR
git fetch --depth 1 origin $BRANCH && git reset --hard FETCH_HEAD
${compose[*]} up -d --build
EOS
chmod 755 /usr/local/bin/sls-update

echo "-- Building and starting (the first build takes 5 to 15 minutes)"
"${compose[@]}" up -d --build

echo "-- Waiting for the app to answer"
ok=false
for _ in $(seq 1 90); do
  if "${compose[@]}" exec -T app node -e "fetch('http://127.0.0.1:4000/api/v1/system/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    ok=true
    break
  fi
  sleep 10
done

if $ok; then
  echo "== Done. Open https://$SITE and create your owner account with your setup code."
  echo "   (The secure certificate can take a few minutes after the address points here.)"
else
  echo "!! The app didn't answer yet. See: cd $DIR && ${compose[*]} logs app"
  exit 1
fi
