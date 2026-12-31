#!/usr/bin/env bash
# Regenerates missions.mp4, browser.mp4 and packs.mp4; with ZZ_STILL=1, their posters (desktop-*.png), desktop-issues.png and the setup page's stills
# (setup-*.png). Copies the temporary files into apps/desktop/e2e, runs them, removes them.
set -u
# ZZ_LANG=en records the English version into $SITE_CAPTURE_OUT/en/ (French, into $SITE_CAPTURE_OUT/video/, otherwise).
if [ "${ZZ_LANG:-fr}" = en ]; then export ZZ_OUT="${SITE_CAPTURE_OUT:-/tmp/ledge-site-capture}/en/"; fi
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"; E2E=$REPO/apps/desktop/e2e
cp "$HERE/zz-rec.ts" "$E2E/zz-rec.ts"; cp "$HERE/zz-day-video.spec.ts" "$E2E/zz-day-video.spec.ts"
cd "$REPO" && pnpm --filter desktop exec playwright test e2e/zz-day-video.spec.ts --workers=$([ -n "${ZZ_STILL:-}" ] && echo 2 || echo 1) "$@"; RC=$?
rm -f "$E2E/zz-rec.ts" "$E2E/zz-day-video.spec.ts"
exit $RC
