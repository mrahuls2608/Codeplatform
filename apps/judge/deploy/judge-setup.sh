#!/usr/bin/env bash
# Prepares a judge server: isolate and the six pinned toolchains.
#
#   sudo bash deploy/judge-setup.sh
#
# Supports Ubuntu 24.04 on arm64 (the Oracle Arm server) and amd64 (CI).
# Safe to run again: each step checks what is already there. Every download is
# checked against a pinned checksum, a pinned commit or a signed apt repository.
set -euo pipefail

# ── Pinned versions ──────────────────────────────────────────────────────────
ISOLATE_VERSION=2.7
ISOLATE_COMMIT=8f185bb37f3f23e29b33b0c7727c91c13429abe3
GCC_MAJOR=14
TEMURIN_MAJOR=21
PYTHON_MINOR=3.13
NODE_VERSION=24.23.0
NODE_SHA256_arm64=2887a787e600588c0bac69748f8544b5627aff1e6957634225e6f59940297d7b
NODE_SHA256_x64=2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369
ESBUILD_VERSION=0.28.2
ESBUILD_SHA512_arm64=pW4AC0P3it8c7do9MVM4p51FzHzdM/TZrerurgRcHJ2WTa1VQ1CIq18xncfpBJw4ojkiZZrKW2yIBWBP92j6Ug==
ESBUILD_SHA512_x64=4xTZr1FUmSoQW4XIWmit3tzQrUTZM+N3P0XV8xROKYF50XfI7xeO90+1bZvNwxIufQ9hDQVRJH5YhgPVF8A/HQ==
# Signing keys of the two extra apt repositories, checked by fingerprint.
ADOPTIUM_KEY_FINGERPRINT=3B04D753C9050D9A5D343F39843C48A565F8F04B
DEADSNAKES_KEY_FINGERPRINT=F23C5A6CF475977595C89F51BA6932366A755776

# Toolchains outside /usr live here; the sandbox mounts it read-only.
OPT=/opt/judge
# Paths and versions for the judge and the trial.
ETC=/etc/codeplatform-judge
# isolate's boxes use these user and group ids (one per box).
FIRST_BOX_ID=60000
NUM_BOXES=64

step() { printf '\n\033[1;34m▸ %s\033[0m\n' "$1"; }
fail() { printf '\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }

# ── Checks ───────────────────────────────────────────────────────────────────
step "Checking the server"
[[ $EUID -eq 0 ]] || fail "Run as root: sudo bash $0"
# shellcheck source=/dev/null
. /etc/os-release
[[ ${ID:-} == ubuntu && ${VERSION_ID:-} == 24.04 ]] \
  || fail "Ubuntu 24.04 is required (found ${PRETTY_NAME:-unknown})."
DEB_ARCH=$(dpkg --print-architecture)
case $DEB_ARCH in
  arm64) NODE_ARCH=arm64 NODE_SHA256=$NODE_SHA256_arm64 ESBUILD_SHA512=$ESBUILD_SHA512_arm64 ;;
  amd64) NODE_ARCH=x64 NODE_SHA256=$NODE_SHA256_x64 ESBUILD_SHA512=$ESBUILD_SHA512_x64 ;;
  *) fail "Only arm64 and amd64 are supported (found $DEB_ARCH)." ;;
esac
[[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]] \
  || fail "isolate needs control groups v2 mounted at /sys/fs/cgroup."
[[ -d /run/systemd/system ]] || fail "systemd is required to keep isolate's control group."
echo "Ubuntu $VERSION_ID on $DEB_ARCH, cgroup v2, systemd: OK"

export DEBIAN_FRONTEND=noninteractive

# ── Base packages and GCC ────────────────────────────────────────────────────
step "Base packages and GCC $GCC_MAJOR"
apt-get update -q
apt-get install -y -q --no-install-recommends \
  ca-certificates curl gnupg git make openssl pkg-config xz-utils \
  libcap-dev libseccomp-dev libsystemd-dev "gcc-$GCC_MAJOR" "g++-$GCC_MAJOR"

# Adds a signed apt repository after checking its key's fingerprint.
add_repo() {
  local name=$1 key_url=$2 fingerprint=$3 line=$4
  local keyring=/etc/apt/keyrings/$name.gpg
  install -d -m 755 /etc/apt/keyrings
  if [[ ! -f $keyring ]]; then
    local tmp
    tmp=$(mktemp)
    curl -fsSL "$key_url" -o "$tmp"
    grep -q "^fpr:::::::::$fingerprint:" <<<"$(gpg --batch --show-keys --with-colons "$tmp")" \
      || { rm -f "$tmp"; fail "The $name signing key does not match $fingerprint."; }
    gpg --batch --dearmor <"$tmp" >"$keyring"
    rm -f "$tmp"
  fi
  echo "deb [signed-by=$keyring] $line" >"/etc/apt/sources.list.d/$name.list"
}

# ── Java ─────────────────────────────────────────────────────────────────────
step "Java (Temurin $TEMURIN_MAJOR)"
add_repo adoptium https://packages.adoptium.net/artifactory/api/gpg/key/public \
  "$ADOPTIUM_KEY_FINGERPRINT" "https://packages.adoptium.net/artifactory/deb $VERSION_CODENAME main"

# ── Python ───────────────────────────────────────────────────────────────────
step "Python $PYTHON_MINOR"
add_repo deadsnakes \
  "https://keyserver.ubuntu.com/pks/lookup?op=get&search=0x$DEADSNAKES_KEY_FINGERPRINT" \
  "$DEADSNAKES_KEY_FINGERPRINT" "https://ppa.launchpadcontent.net/deadsnakes/ppa/ubuntu $VERSION_CODENAME main"

apt-get update -q
apt-get install -y -q --no-install-recommends "temurin-$TEMURIN_MAJOR-jdk" "python$PYTHON_MINOR"

# ── Node.js and esbuild ──────────────────────────────────────────────────────
install -d -m 755 "$OPT"

step "Node.js $NODE_VERSION"
node_dir=$OPT/node-v$NODE_VERSION
if [[ ! -x $node_dir/bin/node ]]; then
  tmp=$(mktemp -d)
  file=node-v$NODE_VERSION-linux-$NODE_ARCH.tar.xz
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$file" -o "$tmp/$file"
  echo "$NODE_SHA256  $tmp/$file" | sha256sum -c --quiet || fail "Node.js checksum does not match."
  install -d "$node_dir"
  tar -xJf "$tmp/$file" -C "$node_dir" --strip-components=1 --no-same-owner
  rm -rf "$tmp"
fi
ln -sfn "$node_dir" "$OPT/node"

step "esbuild $ESBUILD_VERSION"
esbuild_dir=$OPT/esbuild-$ESBUILD_VERSION
if [[ ! -x $esbuild_dir/bin/esbuild ]]; then
  tmp=$(mktemp -d)
  curl -fsSL "https://registry.npmjs.org/@esbuild/linux-$NODE_ARCH/-/linux-$NODE_ARCH-$ESBUILD_VERSION.tgz" \
    -o "$tmp/esbuild.tgz"
  [[ $(openssl dgst -sha512 -binary "$tmp/esbuild.tgz" | base64 -w0) == "$ESBUILD_SHA512" ]] \
    || fail "esbuild checksum does not match."
  install -d "$esbuild_dir"
  tar -xzf "$tmp/esbuild.tgz" -C "$esbuild_dir" --strip-components=1 --no-same-owner
  rm -rf "$tmp"
fi
ln -sfn "$esbuild_dir" "$OPT/esbuild"

# ── isolate ──────────────────────────────────────────────────────────────────
step "isolate $ISOLATE_VERSION"
if ! grep -q "isolate $ISOLATE_VERSION\b" <<<"$(isolate --version 2>/dev/null)"; then
  tmp=$(mktemp -d)
  git -c advice.detachedHead=false clone -q --depth 1 --branch "v$ISOLATE_VERSION" \
    https://github.com/ioi/isolate "$tmp/isolate"
  [[ $(git -C "$tmp/isolate" rev-parse HEAD) == "$ISOLATE_COMMIT" ]] \
    || fail "isolate v$ISOLATE_VERSION is not the pinned commit $ISOLATE_COMMIT."
  # Only the programs, config and units: the manual pages would need asciidoc.
  # Built with the pinned GCC: Ubuntu's plain "gcc" is not installed.
  make -C "$tmp/isolate" -s CC="gcc-$GCC_MAJOR" isolate isolate-cg-keeper default.cf systemd/isolate.service
  make -C "$tmp/isolate" -s CC="gcc-$GCC_MAJOR" install
  rm -rf "$tmp"
fi

# Our own settings instead of the default subuid block.
cat >/usr/local/etc/isolate <<CONF
# Written by judge-setup.sh. Rerun the script instead of editing by hand.
box_root = /var/local/lib/isolate
lock_root = /run/isolate/locks
cg_root = auto:/run/isolate/cgroup
first_uid = $FIRST_BOX_ID
first_gid = $FIRST_BOX_ID
num_boxes = $NUM_BOXES
# All system call restrictions on (keyrings, vsock, inode locks, io_uring, legacy arch).
CONF
chmod 644 /usr/local/etc/isolate

systemctl daemon-reload
systemctl enable --now isolate.service
systemctl is-active --quiet isolate.service || fail "isolate.service did not start."

# Memory limits don't cover swapped-out pages, so the judge runs without swap.
if [[ -n $(swapon --noheadings 2>/dev/null) ]]; then
  echo "⚠ Swap is on. Turn it off (swapoff -a, and remove it from /etc/fstab) before judging."
fi

# ── Paths and versions ───────────────────────────────────────────────────────
step "Recording paths and versions"
install -d -m 755 "$ETC"
java_home=/usr/lib/jvm/temurin-$TEMURIN_MAJOR-jdk-$DEB_ARCH
cat >"$ETC/toolchains.env" <<ENV
# Written by judge-setup.sh. Read by the judge and by judge-trial.sh.
JUDGE_OPT=$OPT
JUDGE_GCC=/usr/bin/gcc-$GCC_MAJOR
JUDGE_GXX=/usr/bin/g++-$GCC_MAJOR
JUDGE_JAVA_HOME=$java_home
JUDGE_PYTHON=/usr/bin/python$PYTHON_MINOR
JUDGE_NODE=$OPT/node/bin/node
JUDGE_ESBUILD=$OPT/esbuild/bin/esbuild
ENV

first_line() { "$@" 2>&1 | head -n1; }
cat >"$ETC/versions.txt" <<TXT
isolate     $(first_line isolate --version)
C, C++      $(first_line "gcc-$GCC_MAJOR" --version)
Java        $(first_line "$java_home/bin/java" -version)
Python      $(first_line "python$PYTHON_MINOR" --version)
Node.js     $(first_line "$OPT/node/bin/node" --version)
esbuild     $(first_line "$OPT/esbuild/bin/esbuild" --version)
TXT
cat "$ETC/versions.txt"

printf '\n\033[1;32m✔ Judge server ready.\033[0m Next: \033[1msudo bash deploy/judge-trial.sh\033[0m\n'
