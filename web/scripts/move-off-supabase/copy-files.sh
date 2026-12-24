#!/usr/bin/env bash
#
# Copies the portal's files from Supabase Storage to Cloudflare R2, or checks
# that the copies are identical. Never deletes or changes anything on Supabase,
# and never deletes anything on R2.
#
#   ./copy-files.sh copy     safe to run again: only sends what's new or changed
#   ./copy-files.sh check    downloads both sides and compares every byte
#
#   SUPABASE_S3_ENDPOINT, SUPABASE_S3_REGION,
#   SUPABASE_S3_ACCESS_KEY_ID, SUPABASE_S3_SECRET_ACCESS_KEY
#                            Supabase → Storage → S3 Configuration
#   S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
#   S3_BUCKET, S3_PRIVATE_BUCKET
#                            the same values the portal uses for R2
#   SKIP_VIDEOS=yes          leave out the Everybody Eats, Served videos
#
# Needs rclone 1.66 or later: https://rclone.org/install/

set -euo pipefail

command -v rclone >/dev/null || { echo "Install rclone first: https://rclone.org/install/" >&2; exit 1; }
for name in SUPABASE_S3_ENDPOINT SUPABASE_S3_REGION SUPABASE_S3_ACCESS_KEY_ID \
  SUPABASE_S3_SECRET_ACCESS_KEY S3_ENDPOINT S3_ACCESS_KEY_ID \
  S3_SECRET_ACCESS_KEY S3_BUCKET S3_PRIVATE_BUCKET; do
  [ -n "${!name:-}" ] || { echo "Set $name first" >&2; exit 1; }
done
[ "$S3_BUCKET" != "$S3_PRIVATE_BUCKET" ] || { echo "The public and private buckets must be different" >&2; exit 1; }

# Passed through the environment, so no keys end up in a config file.
export RCLONE_CONFIG_SUPABASE_TYPE=s3
export RCLONE_CONFIG_SUPABASE_PROVIDER=Other
export RCLONE_CONFIG_SUPABASE_ENDPOINT="$SUPABASE_S3_ENDPOINT"
export RCLONE_CONFIG_SUPABASE_REGION="$SUPABASE_S3_REGION"
export RCLONE_CONFIG_SUPABASE_ACCESS_KEY_ID="$SUPABASE_S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_SUPABASE_SECRET_ACCESS_KEY="$SUPABASE_S3_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
# The key is scoped to two buckets and isn't allowed to look for or make others.
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true

each_bucket() {
  "$@" resource-hub "$S3_BUCKET"
  "$@" profile-photos "$S3_BUCKET"
  "$@" van-odometer "$S3_BUCKET"
  [ "${SKIP_VIDEOS:-}" = yes ] || "$@" year-in-review "$S3_PRIVATE_BUCKET"
}

copy_bucket() {
  echo "Copying $1"
  # --metadata brings each file's type and cache time along.
  rclone copy "supabase:$1" "r2:$2/$1" --metadata --stats-one-line --stats 10s -v
}

check_bucket() {
  echo "Checking $1"
  # One way: files uploaded to R2 since the switch aren't a mistake.
  rclone check "supabase:$1" "r2:$2/$1" --one-way --download
}

case "${1:-}" in
  copy) each_bucket copy_bucket ;;
  check) each_bucket check_bucket; echo "Every file matches" ;;
  *) echo "Usage: $0 copy|check" >&2; exit 1 ;;
esac
