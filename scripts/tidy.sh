#!/usr/bin/env bash
# Ship's Log — local tidy. Removes every container, network and volume this
# project starts on a developer machine, and nothing else:
#
#   * Compose projects named `sailing` (the repo-dir default), `ship-log`,
#     `shiplog`, or `shiplog-*` (the demo and the box-shape test stacks).
#   * Helper containers/volumes/networks a test run labels `ship-log.tidy=true`.
#
# It does NOT remove images (they are a build cache, not running state).
#
# SAFETY: this is for a dev machine. A box that runs the real app keeps its
# users volume (hashed passwords, the one thing git cannot regenerate) under the
# `ship-log` project, so the script refuses to run where a `pangolin` network
# exists (a tunnel box) unless SHIPLOG_TIDY_FORCE=1 is set.
set -euo pipefail

if ! docker info >/dev/null 2>&1; then
  echo "tidy: docker is not running; nothing to tidy."
  exit 0
fi

if docker network inspect pangolin >/dev/null 2>&1 && [ "${SHIPLOG_TIDY_FORCE:-}" != "1" ]; then
  echo "tidy: a 'pangolin' network exists, so this looks like a tunnel box." >&2
  echo "tidy: refusing (it would delete the users volume). Set SHIPLOG_TIDY_FORCE=1 to override." >&2
  exit 1
fi

failed=0
warn() { echo "tidy: WARNING: could not remove $1 (still in use?)" >&2; failed=1; }

project_re='^(sailing|ship-log|shiplog|shiplog-.*)$'
label=com.docker.compose.project

projects=$( { docker ps -a --format "{{.Label \"$label\"}}";
              docker network ls --format "{{.Label \"$label\"}}";
              docker volume ls --format "{{.Label \"$label\"}}"; } \
            | grep -E "$project_re" | sort -u || true)

removed=0
for p in $projects; do
  ids=$(docker ps -aq --filter "label=$label=$p")
  [ -n "$ids" ] && { docker rm -f $ids >/dev/null; echo "tidy: removed containers of project $p"; removed=1; }
done
# Helper containers first (they may hold the networks/volumes below).
ids=$(docker ps -aq --filter "label=ship-log.tidy=true")
[ -n "$ids" ] && { docker rm -f $ids >/dev/null; echo "tidy: removed labelled helper containers"; removed=1; }

for p in $projects; do
  # `|| warn`: a network another project's container still uses, or a volume
  # in use, is reported and skipped; the rest of the tidy carries on.
  nets=$(docker network ls -q --filter "label=$label=$p")
  [ -n "$nets" ] && { docker network rm $nets >/dev/null || warn "network(s) of $p"; echo "tidy: removed networks of project $p"; removed=1; }
  vols=$(docker volume ls -q --filter "label=$label=$p")
  [ -n "$vols" ] && { docker volume rm $vols >/dev/null || warn "volume(s) of $p"; echo "tidy: removed volumes of project $p"; removed=1; }
done
nets=$(docker network ls -q --filter "label=ship-log.tidy=true")
[ -n "$nets" ] && { docker network rm $nets >/dev/null || warn "labelled network(s)"; echo "tidy: removed labelled networks"; removed=1; }
vols=$(docker volume ls -q --filter "label=ship-log.tidy=true")
[ -n "$vols" ] && { docker volume rm $vols >/dev/null || warn "labelled volume(s)"; echo "tidy: removed labelled volumes"; removed=1; }

[ "$failed" = 1 ] && { echo "tidy: some items were left (see warnings above)." >&2; exit 1; }

[ "$removed" = 0 ] && echo "tidy: nothing of this project's was running."
exit 0
