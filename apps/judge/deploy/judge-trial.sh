#!/usr/bin/env bash
# Task 1.1: checks that isolate and all six toolchains work on this server.
#
#   bash deploy/judge-trial.sh [report.md]
#
# Run after judge-setup.sh, as any user. It compiles and runs a small program in
# each language, tries programs that break the rules, times a fresh box, and
# writes a Markdown report. Exits 1 if any check fails.
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
PROGRAMS=$HERE/trial
REPORT=${1:-judge-trial-report.md}
TOOLCHAINS=${JUDGE_TOOLCHAINS:-/etc/codeplatform-judge/toolchains.env}
VERSIONS=$(dirname "$TOOLCHAINS")/versions.txt
COMPILE_BOX=${JUDGE_TRIAL_COMPILE_BOX:-62}
RUN_BOX=${JUDGE_TRIAL_RUN_BOX:-63}

[[ -r $TOOLCHAINS ]] || { echo "Missing $TOOLCHAINS. Run judge-setup.sh first." >&2; exit 1; }
# shellcheck source=/dev/null
. "$TOOLCHAINS"
command -v isolate >/dev/null || { echo "isolate is not installed. Run judge-setup.sh first." >&2; exit 1; }

WORK=$(mktemp -d)
chmod 755 "$WORK"
cleanup() {
  isolate --cg --box-id="$COMPILE_BOX" --cleanup >/dev/null 2>&1
  isolate --cg --box-id="$RUN_BOX" --cleanup >/dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT

ROWS=()
FAILED=0
# Extra read-only folders one language needs, set around its checks.
LANG_DIRS=()

# ── Sandbox helpers ──────────────────────────────────────────────────────────

# meta KEY: a value from the last run's meta file, or empty.
meta() { sed -n "s/^$1://p" "$WORK/meta" 2>/dev/null | head -n1; }

# sandbox BOX TIME MEM_MB PROCS PROG_DIR -- COMMAND...
# Runs COMMAND in the box with the files already copied into it. PROG_DIR is
# mounted read-only at /prog ("-" for none). Wall time is 2 × TIME + 1 s.
# stdin comes from in.txt; stdout and stderr go to out.txt and err.txt.
sandbox() {
  local box=$1 time=$2 mem=$3 procs=$4 prog=$5
  shift 6
  local wall
  wall=$(awk "BEGIN { print $time * 2 + 1 }")
  local args=(
    --cg --box-id="$box" --meta="$WORK/meta"
    --time="$time" --wall-time="$wall" --cg-mem=$((mem * 1024))
    --processes="$procs" --fsize=1024 --open-files=64
    --stdin=in.txt --stdout=out.txt --stderr=err.txt
    --env=PATH=/usr/bin:/bin --env=HOME=/box --env=LANG=C.UTF-8
    --dir="$JUDGE_OPT"
  )
  [[ $prog != - ]] && args+=(--dir=/prog="$prog")
  for dir in "${LANG_DIRS[@]}"; do args+=(--dir="$dir"); done
  isolate "${args[@]}" --run -- "$@" >/dev/null 2>"$WORK/isolate.err"
}

# fresh_box BOX: a new, empty box; prints its folder.
fresh_box() {
  isolate --cg --box-id="$1" --cleanup >/dev/null 2>&1
  local dir
  dir=$(isolate --cg --box-id="$1" --init) || { cat "$WORK/isolate.err" >&2; return 1; }
  echo "$dir/box"
}

# row CHECK EXPECTED GOT PASSED
row() {
  local time mem mark
  time=$(meta time)
  mem=$(meta cg-mem)
  [[ -n $mem ]] && mem="$((mem / 1024)) MB"
  if [[ $4 == 1 ]]; then mark='✅'; else mark='❌'; FAILED=$((FAILED + 1)); fi
  ROWS+=("| $1 | $2 | $3 | ${time:+${time} s} | $mem | $mark |")
  printf '%s %-34s %s\n' "$mark" "$1" "$3"
}

# ── Languages ────────────────────────────────────────────────────────────────

# lang NAME SOURCE BOX_NAME OUTPUTS COMPILE_PROCS RUN_TIME RUN_MEM RUN_PROCS -- COMPILE... -- RUN...
lang() {
  local name=$1 source=$2 target=$3 outputs=$4 cprocs=$5 rtime=$6 rmem=$7 rprocs=$8
  shift 9
  local compile=() run=()
  while [[ $# -gt 0 && $1 != -- ]]; do compile+=("$1"); shift; done
  shift
  run=("$@")

  local box prog=$WORK/prog-$name
  rm -rf "$prog"
  install -d -m 755 "$prog"

  box=$(fresh_box "$COMPILE_BOX") || { row "$name: compile" "OK" "box failed" 0; return; }
  cp "$PROGRAMS/$source" "$box/$target"
  : >"$box/in.txt"
  # $outputs is a glob on purpose (Java writes one .class file per class).
  # shellcheck disable=SC2086
  if sandbox "$COMPILE_BOX" 15 512 "$cprocs" - -- "${compile[@]}" \
    && (cd "$box" && cp $outputs "$prog"/) 2>/dev/null; then
    row "$name: compile" "OK" "OK" 1
  else
    row "$name: compile" "OK" "$(meta status) $(head -c 200 "$box/err.txt" "$WORK/isolate.err" | tr '\n' ' ')" 0
    return
  fi
  chmod -R a+rX "$prog"

  box=$(fresh_box "$RUN_BOX") || { row "$name: run" "hello world" "box failed" 0; return; }
  echo world >"$box/in.txt"
  sandbox "$RUN_BOX" "$rtime" "$rmem" "$rprocs" "$prog" -- "${run[@]}"
  local got
  got=$(head -c 200 "$box/out.txt" 2>/dev/null)
  if [[ $got == "hello world" ]]; then
    row "$name: run" "hello world" "hello world" 1
  else
    row "$name: run" "hello world" "${got:-nothing} $(meta status) $(head -c 200 "$box/err.txt" "$WORK/isolate.err" | tr '\n' ' ')" 0
  fi
}

JAVA=$JUDGE_JAVA_HOME/bin
JVM_FLAGS=(-XX:+UseSerialGC -XX:-UsePerfData -Xshare:auto)
# Some JDK packages keep their settings in /etc and link to them. Mount only
# that folder, read-only, so the rest of /etc stays outside the box.
JAVA_DIRS=()
java_conf=$(readlink -f "$JUDGE_JAVA_HOME/conf/security/java.security")
if [[ $java_conf == /etc/* ]]; then
  JAVA_DIRS+=("$(cut -d/ -f1-3 <<<"$java_conf")")
fi

echo "Languages"
lang C hello.c main.c main 16 1 256 1 -- \
  "$JUDGE_GCC" -std=c17 -O2 -pipe -o main main.c -lm -- /prog/main
lang C++ hello.cpp main.cpp main 16 1 256 1 -- \
  "$JUDGE_GXX" -std=c++20 -O2 -pipe -o main main.cpp -- /prog/main
LANG_DIRS=("${JAVA_DIRS[@]}")
lang Java Main.java Main.java '*.class' 64 2 384 64 -- \
  "$JAVA/javac" -J-Xmx256m "${JVM_FLAGS[@]/#/-J}" -encoding UTF-8 Main.java -- \
  "$JAVA/java" -Xmx256m -Xss64m "${JVM_FLAGS[@]}" -cp /prog Main
LANG_DIRS=()
lang Python hello.py main.py main.py 1 3 256 1 -- \
  "$JUDGE_PYTHON" -I -c "compile(open('main.py','rb').read(), 'main.py', 'exec')" -- \
  "$JUDGE_PYTHON" -I -B /prog/main.py
lang JavaScript hello.js main.js main.js 16 2 320 16 -- \
  "$JUDGE_NODE" --check main.js -- "$JUDGE_NODE" --max-old-space-size=256 /prog/main.js
lang TypeScript hello.ts main.ts main.js 32 2 320 16 -- \
  "$JUDGE_ESBUILD" main.ts --outfile=main.js --format=cjs --platform=node --log-level=warning -- \
  "$JUDGE_NODE" --max-old-space-size=256 /prog/main.js

# ── Programs that break the rules ────────────────────────────────────────────

# hostile NAME FILE: compiles FILE with GCC outside the sandbox, then runs it
# with the C limits (1 s, 256 MB, one process). Sets OUT and the meta file.
hostile() {
  local prog=$WORK/prog-$1
  install -d -m 755 "$prog"
  "$JUDGE_GCC" -std=c17 -O2 -o "$prog/main" "$PROGRAMS/$2"
  chmod -R a+rX "$prog"
  local box
  box=$(fresh_box "$RUN_BOX") || return 1
  : >"$box/in.txt"
  sandbox "$RUN_BOX" 1 256 1 "$prog" -- /prog/main
  OUT=$(head -c 200 "$box/out.txt" 2>/dev/null | head -n3 | tr '\n' ' ' | sed 's/ $//')
}

echo
echo "Limits"
hostile busy busy-loop.c
row "Busy loop" "Stopped at 1 s CPU" "$(meta status) $(meta message)" "$([[ $(meta status) == TO ]] && echo 1)"

hostile sleep sleep.c
row "Sleep 30 s" "Stopped at 3 s wall" "$(meta status), wall $(meta time-wall) s" \
  "$([[ $(meta status) == TO ]] && awk "BEGIN { exit !($(meta time-wall) >= 2.9) }" && echo 1)"

hostile memory memory-hog.c
row "Touch 1 GB" "Killed at 256 MB" "$( [[ -n $(meta cg-oom-killed) ]] && echo 'killed for memory' || echo "$(meta status) $(meta exitcode)")" \
  "$([[ -n $(meta cg-oom-killed) ]] && echo 1)"

hostile fork fork-bomb.c
row "Fork 1000 processes" "started 0" "$OUT" "$([[ $OUT == 'started 0' ]] && echo 1)"

hostile flood output-flood.c
row "Print 4 MB" "Stopped at 1 MB" "$(meta status), signal $(meta exitsig)" "$([[ $(meta exitsig) == 25 ]] && echo 1)"

hostile network network.c
row "Connect to 1.1.1.1" "blocked" "$OUT" "$([[ $OUT == blocked ]] && echo 1)"

hostile secrets read-secrets.c
row "Read /etc and /root" "none" "$OUT" "$([[ $OUT == none ]] && echo 1)"

# ── Box start-up time ────────────────────────────────────────────────────────

echo
echo "Speed"
prog=$WORK/prog-true
install -d -m 755 "$prog"
"$JUDGE_GCC" -O2 -o "$prog/main" "$PROGRAMS/true.c"
chmod -R a+rX "$prog"
start=$(date +%s%N)
for _ in $(seq 20); do
  box=$(fresh_box "$RUN_BOX")
  : >"$box/in.txt"
  sandbox "$RUN_BOX" 1 64 1 "$prog" -- /prog/main
done
isolate --cg --box-id="$RUN_BOX" --cleanup >/dev/null 2>&1
per_box=$((($(date +%s%N) - start) / 20000000))
rm -f "$WORK/meta"
row "New box, run, clean up" "Under 250 ms" "$per_box ms average of 20" "$([[ $per_box -lt 250 ]] && echo 1)"

# ── Report ───────────────────────────────────────────────────────────────────

# shellcheck source=/dev/null
. /etc/os-release
swap=$(swapon --noheadings 2>/dev/null)
{
  echo "# Judge trial report"
  echo
  echo "$(date -u '+%Y-%m-%d %H:%M UTC') on \`$(hostname)\`"
  echo
  if [[ $FAILED -eq 0 ]]; then
    echo "**✅ All checks passed.** isolate and all six toolchains work on this server."
  else
    echo "**❌ $FAILED check(s) failed.** See the table, then fix the setup or follow the fallback in D-05."
  fi
  echo
  echo "## Server"
  echo
  echo "| | |"
  echo "| --- | --- |"
  echo "| System | $PRETTY_NAME, kernel $(uname -r), $(uname -m) |"
  echo "| CPU | $(nproc) × $(lscpu 2>/dev/null | sed -n 's/^Model name:[[:space:]]*//p' | head -n1) |"
  echo "| Memory | $(free -m | awk '/^Mem:/ { print $2 " MB" }') |"
  echo "| Swap | ${swap:+⚠ on, turn it off}${swap:-off} |"
  echo "| Control groups | $(stat -fc %T /sys/fs/cgroup) |"
  echo
  echo "## Versions"
  echo
  echo '```text'
  cat "$VERSIONS" 2>/dev/null || echo "(versions.txt not found)"
  echo '```'
  echo
  echo "## Checks"
  echo
  echo "| Check | Expected | Got | CPU time | Memory | Result |"
  echo "| --- | --- | --- | --- | --- | --- |"
  printf '%s\n' "${ROWS[@]}"
  echo
  echo "<details><summary>isolate-check-environment</summary>"
  echo
  echo '```text'
  isolate-check-environment 2>&1 | sed 's/\x1b\[[0-9;]*m//g'
  echo '```'
  echo
  echo "</details>"
} >"$REPORT"

echo
if [[ $FAILED -eq 0 ]]; then
  printf '\033[1;32m✔ All checks passed.\033[0m Report: %s\n' "$REPORT"
else
  printf '\033[1;31m✖ %d check(s) failed.\033[0m Report: %s\n' "$FAILED" "$REPORT"
  exit 1
fi
