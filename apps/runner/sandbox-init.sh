#!/bin/sh
# Runs as namespace-root inside fresh user/mount/pid/net/ipc/uts namespaces.
# Builds a minimal read-only root, then drops every capability before running the command.
# Usage: sandbox-init.sh <workspace> <empty-root-dir> <command> [tools-dir] [skills-dir]
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
WS=$1
ROOT=$2
CMD=$3
TOOLS=${4:-}
SKILLS=${5:-}

mount --make-rprivate /
mount -t tmpfs -o size=16m,mode=755,nosuid,nodev tmpfs "$ROOT"
mkdir -p "$ROOT/workspace" "$ROOT/tmp" "$ROOT/proc" "$ROOT/dev" "$ROOT/etc" "$ROOT/.old"

for d in /usr /bin /sbin /lib /lib64; do
  if [ -L "$d" ]; then
    ln -s "$(readlink "$d")" "$ROOT$d"
  elif [ -d "$d" ]; then
    mkdir -p "$ROOT$d"
    mount --rbind "$d" "$ROOT$d"
    mount -o remount,bind,ro "$ROOT$d"
  fi
done

if [ -d /etc/alternatives ]; then
  mkdir -p "$ROOT/etc/alternatives"
  mount --rbind /etc/alternatives "$ROOT/etc/alternatives"
  mount -o remount,bind,ro "$ROOT/etc/alternatives"
fi
printf 'sandbox:x:0:0:sandbox:/workspace:/bin/sh\n' > "$ROOT/etc/passwd"
printf 'sandbox:x:0:\n' > "$ROOT/etc/group"

for n in null zero random urandom; do
  : > "$ROOT/dev/$n"
  mount --bind "/dev/$n" "$ROOT/dev/$n"
done
ln -s /proc/self/fd "$ROOT/dev/fd"
# A private pseudo-terminal instance for interactive shells.
mkdir "$ROOT/dev/pts"
mount -t devpts -o newinstance,ptmxmode=0666,mode=620,nosuid,noexec devpts "$ROOT/dev/pts"
ln -s pts/ptmx "$ROOT/dev/ptmx"

if [ -n "$TOOLS" ] && [ -d "$TOOLS" ]; then
  mkdir -p "$ROOT/opt/tools"
  mount --bind "$TOOLS" "$ROOT/opt/tools"
  mount -o remount,bind,ro,nosuid,nodev "$ROOT/opt/tools"
fi

if [ -n "$SKILLS" ] && [ -d "$SKILLS" ]; then
  mkdir -p "$ROOT/opt/skills"
  mount --bind "$SKILLS" "$ROOT/opt/skills"
  mount -o remount,bind,ro,nosuid,nodev "$ROOT/opt/skills"
fi

mount --bind "$WS" "$ROOT/workspace"
mount -o remount,bind,nosuid,nodev "$ROOT/workspace"
mount -t tmpfs -o size=64m,mode=1777,nosuid,nodev tmpfs "$ROOT/tmp"
mount -t proc -o nosuid,nodev,noexec proc "$ROOT/proc"

# Forbid nested user namespaces (which would hand the command fresh capabilities).
echo 0 > /proc/sys/user/max_user_namespaces

cd "$ROOT"
pivot_root . .old
cd /
umount -l /.old
rmdir /.old
mount -o remount,bind,ro,nosuid,nodev /
cd /workspace

exec setpriv --no-new-privs --inh-caps=-all --bounding-set=-all -- \
  prlimit --cpu="${LIMIT_CPU:-60}" --fsize="${LIMIT_FSIZE:-52428800}" --nofile=256 \
          --nproc="${LIMIT_NPROC:-128}" --data="${LIMIT_DATA:-2147483648}" --core=0 -- \
  env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/workspace TMPDIR=/tmp LANG=C.UTF-8 CODEGRAPH_TELEMETRY=0 \
  /bin/sh -c "$CMD"
