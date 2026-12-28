#!/usr/bin/env bash
# Puts the last commit on Home. It builds in a new folder first, so a build that fails never touches the running site.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.fly/bin:$PATH"
home=(-o personal -s ytc-home)
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then echo "Commit your changes first." >&2; exit 1; fi
release="$(git rev-parse --short HEAD)"

echo "Sending $release"
git archive --format=tar.gz HEAD -- package.json pnpm-lock.yaml pnpm-workspace.yaml next.config.ts tsconfig.json docs/design-system migrations public scripts src |
  fly sprites exec --stdin "${home[@]}" -- bash -c "mkdir -p ~/releases/$release && tar xz -C ~/releases/$release"

echo "Building"
fly sprites exec "${home[@]}" -- bash -lc "sprite-env keep-awake --for 15m >/dev/null; cd ~/releases/$release && npx -y pnpm@12.3.4 install --frozen-lockfile --reporter=append-only 2>&1 | tail -3 && node_modules/.bin/next build 2>&1 | tail -5 && test -f .next/BUILD_ID"

echo "Switching"
fly sprites exec "${home[@]}" -- bash -lc "set -e
  export DATABASE_PATH=\$HOME/data/ytc.db
  cd ~/releases/$release
  node -e 'new (require(\"better-sqlite3\"))(process.env.DATABASE_PATH).backup(process.env.HOME + \"/data/before-$release.db\").then(() => process.exit())'
  node_modules/.bin/tsx src/db/seed.ts
  if [ -d ~/app ] && [ ! -L ~/app ]; then mv ~/app ~/releases/before-releases; fi
  ln -sfn ~/releases/$release ~/app"
db=(--env DATABASE_PATH=/home/sprite/data/ytc.db --env NODE_ENV=production --cwd /home/sprite/app)
fly sprites services register "${home[@]}" http --description "The site" --port 3000 "${db[@]}" -- /bin/bash -lc 'exec node node_modules/next/dist/bin/next start -p 3000' >/dev/null
fly sprites services register "${home[@]}" worker --description "Runs visits" --stop-grace 20s "${db[@]}" -- /bin/bash -lc 'exec node --import tsx src/worker/main.ts' >/dev/null
for service in http worker; do fly sprites services restart "${home[@]}" "$service" >/dev/null; done

echo "Checking"
fly sprites exec "${home[@]}" -- bash -lc 'for i in $(seq 30); do curl -fsS localhost:3000/api/health && exit 0; sleep 1; done; echo "The site is not healthy" >&2; exit 1'
echo
echo "Done: $release"
