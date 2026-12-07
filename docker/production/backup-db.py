import fcntl
import os
import subprocess
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from zoneinfo import ZoneInfo

root = Path(__file__).resolve().parents[2]
compose = [
    "docker",
    "compose",
    "--env-file",
    ".env.production",
    "-f",
    "docker-compose.production.yml",
]
backups = root / "backups"

os.umask(0o077)
backups.mkdir(exist_ok=True, mode=0o700)
backups.chmod(0o700)
with (backups / ".lock").open("a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    day = datetime.now(ZoneInfo("Europe/Paris")).isoweekday()
    archive = backups / f"emmaus-{day}.dump"
    with NamedTemporaryFile(dir=backups, prefix=".emmaus-", delete=False) as output:
        temporary = Path(output.name)
        try:
            subprocess.run(
                [
                    *compose,
                    "exec",
                    "-T",
                    "db",
                    "sh",
                    "-c",
                    'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
                ],
                cwd=root,
                stdout=output,
                check=True,
            )
            with temporary.open("rb") as dump:
                subprocess.run(
                    [*compose, "exec", "-T", "db", "pg_restore", "--list"],
                    cwd=root,
                    stdin=dump,
                    stdout=subprocess.DEVNULL,
                    check=True,
                )
            temporary.replace(archive)
        finally:
            temporary.unlink(missing_ok=True)

print(f"Sauvegarde PostgreSQL terminée dans {archive.relative_to(root)}.")
