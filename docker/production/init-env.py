import os
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[2]
template = (root / ".env.production.example").read_text(encoding="utf-8")
target = root / ".env.production"

for name in (
    "POSTGRES_PASSWORD",
    "POSTGRES_MIGRATOR_PASSWORD",
    "POSTGRES_APP_PASSWORD",
    "SECRET_KEY",
    "ADMIN_PASSWORD",
):
    template = template.replace(f"\n{name}=\n", f"\n{name}={secrets.token_hex(32)}\n")

try:
    descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    raise SystemExit(
        ".env.production existe déjà. Les secrets existants ont été conservés."
    ) from None

with os.fdopen(descriptor, "w", encoding="utf-8") as output:
    output.write(template)
print(
    ".env.production a été créé avec des droits 600. Complétez les champs vides dans un éditeur."
)
