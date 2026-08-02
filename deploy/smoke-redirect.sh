#!/usr/bin/env sh
set -eu

repository_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
container_name="avirasphere-redirect-smoke-$$"
nginx_image="${NGINX_IMAGE:-nginx:1.27-alpine}"

cleanup() {
  docker rm -f "$container_name" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

docker run --detach \
  --name "$container_name" \
  --read-only \
  --tmpfs /var/cache/nginx \
  --tmpfs /var/run \
  --publish 127.0.0.1::80 \
  --volume "$repository_root/deploy/nginx.redirect.conf:/etc/nginx/conf.d/default.conf:ro" \
  --volume "$repository_root/deploy/security-headers.conf:/etc/nginx/security-headers.conf:ro" \
  --volume "$repository_root/deploy/business-center-headers.conf:/etc/nginx/business-center-headers.conf:ro" \
  --volume "$repository_root/deploy/embed-headers.conf:/etc/nginx/embed-headers.conf:ro" \
  --volume "$repository_root/apps/studio/dist:/usr/share/nginx/html:ro" \
  "$nginx_image" >/dev/null

host_port=$(docker inspect --format '{{(index (index .NetworkSettings.Ports "80/tcp") 0).HostPort}}' "$container_name")
base_url="http://127.0.0.1:$host_port"

attempt=0
until curl --fail --silent --show-error "$base_url/healthz" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 20 ]; then
    docker logs "$container_name" >&2
    exit 1
  fi
  sleep 1
done

assert_status() {
  expected_status="$1"
  request_url="$2"
  shift 2
  actual_status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "$@" "$request_url")
  if [ "$actual_status" != "$expected_status" ]; then
    echo "Expected HTTP $expected_status from $request_url, received $actual_status." >&2
    exit 1
  fi
}

assert_status 302 "$base_url/"
root_redirect=$(curl --silent --show-error --output /dev/null --write-out '%{redirect_url}' "$base_url/")
if [ "$root_redirect" != "https://avirasphere.com/" ]; then
  echo "Expected the context-free root to redirect to https://avirasphere.com/." >&2
  exit 1
fi

assert_status 200 "$base_url/" --cookie "avirasphere_studio_session=smoke-session"
assert_status 200 "$base_url/?accountId=smoke-account"
assert_status 200 "$base_url/?account_id=smoke-account"
assert_status 200 "$base_url/studio/00000000-0000-4000-8000-000000000000"
assert_status 200 "$base_url/tour/00000000-0000-4000-8000-000000000000"
assert_status 200 "$base_url/pano/00000000-0000-4000-8000-000000000000"
assert_status 200 "$base_url/marketing/avirasphere-360-studio-banner.png"
assert_status 302 "$base_url/not-a-studio-route"

asset_file=$(find "$repository_root/apps/studio/dist/assets" -maxdepth 1 -type f | head -n 1)
if [ -z "$asset_file" ]; then
  echo "The Studio build did not produce a smoke-testable asset." >&2
  exit 1
fi
assert_status 200 "$base_url/assets/$(basename "$asset_file")"

health_body=$(curl --fail --silent --show-error "$base_url/healthz")
if [ "$health_body" != "ok" ]; then
  echo "The redirect service health response is invalid." >&2
  exit 1
fi

echo "Redirect and SSO entry smoke checks passed."
