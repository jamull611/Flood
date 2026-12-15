#!/usr/bin/env bash
# Builds the folder Cloudflare Pages publishes (claimtrackerapp.com): ONLY the website files.
# Cloudflare: build command `bash tools/build-site.sh`, deploy command `npx wrangler deploy` (wrangler.jsonc publishes site/).
# Anything not listed here (server functions, tests, notes, app source) is never published.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf site && mkdir -p site/icons
cp adjuster-claim-tracker.html index.html sw.js manifest.webmanifest privacy.html bookmark.html adstrat-bookmark.js site/
cp icons/*.png site/icons/
echo "Built site/ with $(find site -type f | wc -l) files."
