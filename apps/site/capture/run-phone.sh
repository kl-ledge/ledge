#!/usr/bin/env bash
# Regenerates phone.mp4 and the phone stills (phone-poster.png, its poster, phone-sessions.png, phone-mockup.png, phone-rig-detail.png):
# builds the PWA the e2e harness serves, copies zz-rec.ts, zz-phone.ts and zz-phone-video.spec.ts into apps/mobile/e2e, runs them, removes
# them, then assembles the video's frames. French into $SITE_CAPTURE_OUT/video/; ZZ_LANG=en ./run-phone.sh, English into $SITE_CAPTURE_OUT/en/.
# ONLY=stills or ONLY=video runs one of the two. BUILD=0 keeps the PWA already built.
# CLIP=docs/whats-up/<version>/<id>.spec.ts records that « What's up ? » clip of the phone instead, beside its story.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"; E2E=$REPO/apps/mobile/e2e
SPEC="$HERE/zz-phone-video.spec.ts"
if [ -n "${CLIP:-}" ]; then SPEC="$REPO/$CLIP"; export ZZ_OUT="$(dirname "$SPEC")/"; fi
if [ -z "${CLIP:-}" ] && [ "${ZZ_LANG:-fr}" = en ]; then export ZZ_OUT="${SITE_CAPTURE_OUT:-/tmp/ledge-site-capture}/en/"; fi
OUT="${ZZ_OUT:-${SITE_CAPTURE_OUT:-/tmp/ledge-site-capture}/video/}"
cd "$REPO" || exit 1
if [ "${BUILD:-1}" = 1 ]; then pnpm --filter @ledge/mobile build >/dev/null || exit 1; fi
cp "$HERE/zz-rec.ts" "$HERE/zz-phone.ts" "$E2E/"; cp "$SPEC" "$E2E/zz-phone-guest.spec.ts"
pnpm --filter @ledge/mobile exec playwright test e2e/zz-phone-guest.spec.ts --project=chromium --workers=1 "$@"; RC=$?
rm -f "$E2E/zz-rec.ts" "$E2E/zz-phone.ts" "$E2E/zz-phone-guest.spec.ts"
if [ $RC = 0 ] && [ -f "$OUT/phone-frames.txt" ]; then
  /usr/bin/ffmpeg -y -loglevel error -f concat -safe 0 -i "$OUT/phone-frames.txt" -vf "fps=30,scale=780:-2:flags=lanczos" -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -movflags +faststart -an "$OUT/phone.mp4" || RC=1
  rm -rf "$OUT/phone-frames" "$OUT/phone-frames.txt"
fi
exit $RC
