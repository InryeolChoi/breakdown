#!/usr/bin/python3 -I
"""Daily PostgreSQL backup on the Lightsail host, run by deploy/systemd/breakground-backup.timer.

Dumps the production database with pg_dump -Fc into the directory of `backup_file` from
/etc/breakground-release.json, checks the archive with pg_restore --list, keeps it as
breakground-<UTC time>.dump and then atomically points `backup_file` (the backup the automatic
deployment requires to be under 24 hours old) at it. Only after a successful backup are dated dumps
older than KEEP removed. A failure leaves every existing file as it was and exits non-zero, so the
unit fails and the reason stays in the journal (journalctl -u breakground-backup).

The dumps live on the instance's own disk: losing the instance loses them too (accepted for the beta).
"""
import argparse
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import time

CONFIG_FILE = Path("/etc/breakground-release.json")
STATE_DIR = Path("/var/lib/breakground-release")
DB_USER = DB_NAME = "breakground"
KEEP = datetime.timedelta(days=7)
# A run that starts a little late must still remove the dump from seven days before.
KEEP_SLACK = datetime.timedelta(hours=1)
DATED = re.compile(r"breakground-(\d{8}T\d{6}Z)\.dump")
STAMP = "%Y%m%dT%H%M%SZ"
REQUIRED_ENTRY = re.compile(rb"TABLE DATA public flyway_schema_history ")


def log(message):
    print(f"breakground-backup: {message}", flush=True)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def compose(project):
    return ("docker", "compose", "--project-directory", str(project), "--env-file", str(project / ".env"),
            "-f", str(project / "compose.production.yml"))


def private_directory(path):
    info = path.stat()
    require(stat.S_ISDIR(info.st_mode), f"{path} is not a directory")
    require(info.st_uid == os.geteuid(), f"{path} must belong to the user running the backup")
    require(info.st_mode & 0o077 == 0, f"{path} must not be readable or writable by others (chmod 700)")


def lock(state, wait_seconds, inherited_fd=None):
    path = state / "deploy.lock"
    if inherited_fd is None:
        handle = path.open("a")
    else:
        # The manual release shell holds the lock on this descriptor; locking it again is immediate.
        held, expected = os.fstat(inherited_fd), path.stat()
        require((held.st_dev, held.st_ino) == (expected.st_dev, expected.st_ino), f"--lock-fd is not {path}")
        handle = os.fdopen(inherited_fd, "a", closefd=False)
    deadline = time.monotonic() + wait_seconds
    while True:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return handle
        except BlockingIOError:
            require(time.monotonic() < deadline, f"a deployment held {state / 'deploy.lock'} for {wait_seconds} s")
            time.sleep(5)


def fsync_directory(path):
    descriptor = os.open(path, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def dump(command, directory):
    """Writes a verified archive to a private temporary file in `directory` and returns its path."""
    with tempfile.NamedTemporaryFile(dir=directory, prefix=".breakground-", suffix=".partial", delete=False) as tmp:
        partial = Path(tmp.name)
        try:
            result = subprocess.run((*command, "exec", "-T", "postgres", "pg_dump", "-U", DB_USER, "-Fc", DB_NAME),
                                    stdin=subprocess.DEVNULL, stdout=tmp, stderr=subprocess.PIPE, timeout=1800)
            require(result.returncode == 0, "pg_dump failed: " + result.stderr.decode(errors="replace").strip()[-500:])
            tmp.flush()
            os.fsync(tmp.fileno())
            require(partial.stat().st_size > 0, "pg_dump wrote nothing")
            with partial.open("rb") as archive:
                listing = subprocess.run((*command, "exec", "-T", "postgres", "pg_restore", "--list"),
                                         stdin=archive, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=600)
            require(listing.returncode == 0,
                    "pg_restore --list failed: " + listing.stderr.decode(errors="replace").strip()[-500:])
            require(REQUIRED_ENTRY.search(listing.stdout), "the archive has no flyway_schema_history data")
            return partial
        except BaseException:
            partial.unlink(missing_ok=True)
            raise


def point_at(backup_file, dated, stamp):
    """Atomically makes `backup_file` the new dump (a hard link to it), keeping a standalone old one."""
    directory = backup_file.parent
    if backup_file.exists() and backup_file.stat().st_nlink == 1:
        # Made before this job (by hand): not one of the dated dumps, so keep it next to them.
        previous = backup_file.with_name(f"{backup_file.name}.previous.{stamp}")
        os.link(backup_file, previous)
        log(f"kept the earlier {backup_file.name} as {previous.name}")
    link = directory / f".{backup_file.name}.next"
    link.unlink(missing_ok=True)
    os.link(dated, link)
    os.replace(link, backup_file)
    fsync_directory(directory)


def prune(directory, now, keep_name):
    removed = []
    for path in sorted(directory.iterdir()):
        match = DATED.fullmatch(path.name)
        if match and path.name != keep_name:
            taken = datetime.datetime.strptime(match.group(1), STAMP).replace(tzinfo=datetime.timezone.utc)
            if now - taken > KEEP - KEEP_SLACK:
                path.unlink()
                removed.append(path.name)
        elif path.name.startswith(".breakground-") and path.name.endswith(".partial"):
            # Left by a run that was killed; never the one in progress (this run holds the lock).
            if time.time() - path.stat().st_mtime > 3600:
                path.unlink()
                removed.append(path.name)
    if removed:
        fsync_directory(directory)
    return removed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--config", type=Path, default=CONFIG_FILE)
    parser.add_argument("--state-dir", type=Path, default=STATE_DIR)
    parser.add_argument("--lock-wait", type=int, default=1800, help="seconds to wait for a deployment")
    parser.add_argument("--lock-fd", type=int, help="an inherited descriptor that already holds deploy.lock")
    args = parser.parse_args(argv)
    os.umask(0o077)
    started = time.monotonic()
    config = json.loads(args.config.read_text())
    project, backup_file = Path(config["project_dir"]), Path(config["backup_file"])
    require(project.is_absolute() and backup_file.is_absolute(), "project_dir and backup_file must be absolute")
    directory = backup_file.parent
    private_directory(directory)
    with lock(args.state_dir, args.lock_wait, args.lock_fd):
        now = datetime.datetime.now(datetime.timezone.utc)
        stamp = now.strftime(STAMP)
        dated = directory / f"breakground-{stamp}.dump"
        require(not dated.exists(), f"{dated.name} already exists")
        partial = dump(compose(project), directory)
        os.rename(partial, dated)
        point_at(backup_file, dated, stamp)
        size = dated.stat().st_size
        log(f"wrote {dated} ({size} bytes, pg_restore --list ok) in {time.monotonic() - started:.1f} s; "
            f"{backup_file.name} now points at it")
        for name in prune(directory, now, dated.name):
            log(f"removed {name}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # noqa: BLE001 - the journal gets one line, the unit fails
        print(f"breakground-backup: FAILED: {error}", file=sys.stderr, flush=True)
        sys.exit(1)
