#!/usr/bin/env bash
# Lokal GitLab CE + Runner’ni ko‘taradi va Crystal loyihasi uchun sozlaydi.
# Qayta ishga tushirish xavfsiz: bor narsalar qayta yaratilmaydi.
#
#   ./gitlab/setup.sh
#
# Natija: http://localhost:8929/root/crystal-logistics loyihasi va unga biriktirilgan
# docker runner. Maxfiy qiymatlar gitlab/.env da (git’ga kirmaydi).
set -euo pipefail

cd "$(dirname "$0")"
GITLAB_URL="http://localhost:8929"
PROJECT_PATH="root/crystal-logistics"
COMPOSE=(docker compose -f compose.yaml)

command -v docker >/dev/null || { echo "XATO: docker topilmadi (colima start?)" >&2; exit 1; }

# 1. Maxfiy qiymatlar
if [[ ! -f .env ]]; then
  umask 077
  echo "GITLAB_ROOT_PASSWORD=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 24)" > .env
  echo "gitlab/.env yaratildi"
fi
# shellcheck disable=SC1091
source .env

# 2. Konteynerlar
"${COMPOSE[@]}" up --detach

echo -n "GitLab ishga tushishini kutyapman (birinchi marta 5–10 daqiqa)"
for _ in $(seq 1 180); do
  if [[ "$(curl -s -o /dev/null -w '%{http_code}' "$GITLAB_URL/users/sign_in")" == 200 ]]; then
    echo " tayyor"; break
  fi
  echo -n "."; sleep 5
done
[[ "$(curl -s -o /dev/null -w '%{http_code}' "$GITLAB_URL/users/sign_in")" == 200 ]] \
  || { echo; echo "XATO: GitLab javob bermadi: ${COMPOSE[*]} logs gitlab" >&2; exit 1; }

# 3. root uchun API token (bir marta, gitlab-rails orqali)
if [[ -z "${GITLAB_TOKEN:-}" ]]; then
  echo "root uchun API token yaratilyapti (gitlab-rails, ~1 daqiqa)..."
  GITLAB_TOKEN=$("${COMPOSE[@]}" exec -T gitlab gitlab-rails runner "
    u = User.find_by_username('root')
    t = u.personal_access_tokens.create!(name: 'crystal-setup', scopes: [:api, :write_repository],
                                         expires_at: 90.days.from_now)
    puts \"TOKEN=#{t.token}\"" | sed -n 's/^TOKEN=//p')
  [[ -n "$GITLAB_TOKEN" ]] || { echo "XATO: token yaratilmadi" >&2; exit 1; }
  echo "GITLAB_TOKEN=$GITLAB_TOKEN" >> .env
fi
api() { curl -fsS -H "PRIVATE-TOKEN: $GITLAB_TOKEN" "$@"; }
json() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

# 4. Loyiha
ENCODED=${PROJECT_PATH//\//%2F}
if PROJECT_ID=$(api "$GITLAB_URL/api/v4/projects/$ENCODED" 2>/dev/null | json 'd["id"]' 2>/dev/null); then
  echo "Loyiha bor: $PROJECT_PATH (id $PROJECT_ID)"
else
  PROJECT_ID=$(api -X POST "$GITLAB_URL/api/v4/projects" \
    --data-urlencode "name=crystal-logistics" \
    --data-urlencode "path=crystal-logistics" \
    --data-urlencode "visibility=private" \
    --data-urlencode "initialize_with_readme=false" \
    --data-urlencode "description=Crystal Logistics — PDP University Unit 4 DevOps" | json 'd["id"]')
  echo "Loyiha yaratildi: $PROJECT_PATH (id $PROJECT_ID)"
fi

# 5. Runner
if "${COMPOSE[@]}" exec -T gitlab-runner grep -q "url = \"$GITLAB_URL\"" /etc/gitlab-runner/config.toml 2>/dev/null; then
  echo "Runner allaqachon ro‘yxatdan o‘tgan"
else
  RUNNER_TOKEN=$(api -X POST "$GITLAB_URL/api/v4/user/runners" \
    --data-urlencode "runner_type=project_type" \
    --data-urlencode "project_id=$PROJECT_ID" \
    --data-urlencode "description=crystal-local-docker" \
    --data-urlencode "run_untagged=true" | json 'd["token"]')
  "${COMPOSE[@]}" exec -T gitlab-runner gitlab-runner register --non-interactive \
    --url "$GITLAB_URL" --clone-url "$GITLAB_URL" --token "$RUNNER_TOKEN" \
    --executor docker --docker-image docker:27-cli \
    --docker-pull-policy if-not-present \
    --docker-network-mode host \
    --docker-volumes /var/run/docker.sock:/var/run/docker.sock \
    --docker-volumes /builds:/builds \
    --docker-volumes /srv/crystal:/srv/crystal \
    --docker-volumes /cache \
    --builds-dir /builds
  echo "Runner ro‘yxatdan o‘tdi"
fi

cat <<EOF

Tayyor.
  GitLab:  $GITLAB_URL   (root / gitlab/.env dagi GITLAB_ROOT_PASSWORD)
  Loyiha:  $GITLAB_URL/$PROJECT_PATH

Kodni yuborish (pipeline avtomatik boshlanadi):
  git remote add gitlab $GITLAB_URL/$PROJECT_PATH.git
  git push gitlab main
EOF
