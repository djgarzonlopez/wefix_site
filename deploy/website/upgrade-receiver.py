#!/usr/bin/python3 -I
"""Human-operated, checksum-pinned replacement of the fixed WeFix receiver.

Not invoked by GitHub Actions, the deploy user or the website. No deployment,
configuration changes, network download, service restart or sudoers changes.
"""
import argparse
import fcntl
import hashlib
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile

ROOT = Path("/opt/apps/wefix")
CONFIG = Path("/etc/wefix")
BACKUPS = Path("/var/backups/wefix")
TARGET = Path("/usr/local/sbin/wefix-deploy")
LIMIT = 256 * 1024
SAFE_ENV = {"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "HOME": "/root", "LANG": "C.UTF-8", "DOCKER_HOST": "unix:///var/run/docker.sock"}


class Hold(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise Hold(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def valid_sha(value):
    return bool(re.fullmatch(r"[a-f0-9]{64}", value))


def safe_file(s, mode):
    return (stat.S_ISREG(s.st_mode) and s.st_uid == 0 and s.st_gid == 0
            and stat.S_IMODE(s.st_mode) == mode and s.st_nlink == 1)


def read_owned(path, mode):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        require(safe_file(os.fstat(f.fileno()), mode), "Unsafe root-owned file")
        data = f.read(LIMIT + 1)
    require(0 < len(data) <= LIMIT, "Unexpected file size")
    return data


def reviewed_source(data, expected):
    require(valid_sha(expected) and digest(data) == expected, "Receiver checksum mismatch")
    require(data.startswith(b"#!/usr/bin/python3 -I\n"), "Unexpected receiver interpreter")
    try:
        compile(data, "reviewed-wefix-deploy", "exec")
    except (SyntaxError, ValueError):
        raise Hold("Receiver syntax validation failed") from None
    return data


def atomic_write(path, data, mode):
    fd, name = tempfile.mkstemp(prefix=".receiver-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchown(f.fileno(), 0, 0)
            os.fchmod(f.fileno(), mode)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        Path(name).unlink(missing_ok=True)


def verify_host():
    require(os.geteuid() == 0 and os.environ.get("SUDO_USER") != "wefix-deploy",
            "Separate trusted root operator required")
    require(os.uname().machine == "x86_64", "Expected amd64 website host")
    require(os.uname().nodename.split(".")[0] != "control" and
            not os.path.lexists("/opt/maistudio/deploy/control.env"), "Refusing GPU control host")
    for path in (ROOT, CONFIG, BACKUPS, ROOT / "releases"):
        s = path.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and s.st_gid == 0 and
                stat.S_IMODE(s.st_mode) == 0o700, "Unsafe or unenrolled host directory")
    s = TARGET.parent.lstat()
    require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022,
            "Unsafe receiver directory")
    require(read_owned(CONFIG / "host-id", 0o600) == Path("/etc/machine-id").read_bytes(),
            "Host enrolment does not match this machine")


def verify_idle():
    require(not os.path.lexists(ROOT / "pending"), "Pending deployment requires reconciliation")
    result = subprocess.run(["docker", "ps", "-aq", "--filter",
                             "name=^/wefix-website-release-candidate$"],
                            env=SAFE_ENV, capture_output=True, timeout=15)
    require(result.returncode == 0 and not result.stdout.strip(),
            "Cannot prove there is no stale release candidate")


def replace_receiver(candidate, expected_old, expected_new, apply=False):
    require(valid_sha(expected_old) and valid_sha(expected_new), "Expected SHA-256 digests required")
    verify_idle()
    old = read_owned(TARGET, 0o755)
    new = reviewed_source(read_owned(candidate, 0o600), expected_new)
    actual = digest(old)
    # A retry after a verified replacement is a no-op, not another backup.
    if actual == expected_new:
        print("WEFIX_RECEIVER_ALREADY_CURRENT sha256=" + expected_new)
        return
    require(actual == expected_old, "Installed receiver differs from reviewed prior revision")
    backup = BACKUPS / ("wefix-deploy." + expected_old + ".py")
    if os.path.lexists(backup):
        require(read_owned(backup, 0o600) == old, "Existing receiver backup differs")
    if not apply:
        print("WEFIX_RECEIVER_PREFLIGHT=PASS old=" + expected_old + " new=" + expected_new)
        return
    if not os.path.lexists(backup):
        atomic_write(backup, old, 0o600)
    require(read_owned(backup, 0o600) == old, "Receiver backup verification failed")
    atomic_write(TARGET, new, 0o755)
    require(read_owned(TARGET, 0o755) == new, "Installed receiver verification failed")
    print("WEFIX_RECEIVER_UPGRADE=PASS old=" + expected_old + " new=" + expected_new)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", required=True, type=Path)
    parser.add_argument("--expected-old", required=True)
    parser.add_argument("--expected-new", required=True)
    parser.add_argument("--apply", action="store_true", help="Replace receiver after operator approval")
    args = parser.parse_args()
    os.umask(0o077)
    verify_host()
    if not args.apply:
        # Read-only snapshot. Apply rechecks state while holding the deploy lock.
        replace_receiver(args.candidate, args.expected_old, args.expected_new)
        return
    fd = os.open(ROOT / "deploy.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    with os.fdopen(fd, "r+b") as lock:
        require(safe_file(os.fstat(lock.fileno()), 0o600), "Unsafe deployment lock")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        replace_receiver(args.candidate, args.expected_old, args.expected_new, apply=True)


if __name__ == "__main__":
    try:
        main()
    except Hold as exc:
        print("HOLD: " + str(exc), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("HOLD: receiver maintenance failed; inspect protected host state", file=sys.stderr)
        sys.exit(1)
