#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

fly config validate
npm run build
python3 -m unittest discover -s tests
npm test

# Keep the remote build context limited to the reviewed static release.
fly deploy --config fly.toml --remote-only --ha=false --strategy rolling
fly checks list
host="https://us-ipos-html.fly.dev"
for path in readyz index.html ownership.html data.html analysts.html lab/analysts.gz ownership/latest.gz lab/financials.gz; do
  curl --fail --silent --show-error --retry 5 --retry-all-errors --max-time 25 --output /dev/null "$host/$path"
done
printf 'Dashboard ready at %s\n' "$host"
