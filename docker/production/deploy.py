import argparse
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

RELEASE_FILES = {
    "docker-compose.production.yml": 0o644,
    ".env.production.example": 0o644,
    "docker/production/init-db.sh": 0o755,
    "docker/production/init-env.py": 0o644,
    "docker/production/backup-db.py": 0o644,
}


def updated_env(env_file, image_tag):
    if not env_file.is_file() or env_file.stat().st_mode & 0o077:
        raise ValueError(f"Préparez {env_file} sur le VPS avec les permissions 600.")
    content = env_file.read_bytes()
    line = f"IMAGE_TAG={image_tag}".encode()
    content, replacements = re.subn(rb"^IMAGE_TAG=[^\r\n]*", line, content, flags=re.MULTILINE)
    if replacements > 1:
        raise ValueError(f"Le fichier {env_file} contient plusieurs lignes IMAGE_TAG.")
    if replacements == 0:
        separator = b"\n" if content and not content.endswith(b"\n") else b""
        content += separator + line + b"\n"
    return content


def write_env(env_file, image_tag):
    content = updated_env(env_file, image_tag)
    with NamedTemporaryFile(dir=env_file.parent, prefix=".env-production-", delete=False) as output:
        temporary = Path(output.name)
        try:
            output.write(content)
            output.close()
            temporary.replace(env_file)
        finally:
            temporary.unlink(missing_ok=True)


def check_health(url):
    endpoint = f"{url}/api/health"
    for attempt in range(12):
        try:
            with urllib.request.urlopen(endpoint, timeout=5) as response:
                if response.geturl() == endpoint and json.load(response).get("status") == "ok":
                    return
        except (OSError, ValueError, AttributeError):
            pass
        if attempt < 11:
            time.sleep(5)
    raise ValueError(f"Le contrôle HTTPS a échoué sur {endpoint}.")


def deploy(root, incoming, image_tag, url, actor, token, docker_config):
    env_file = root / ".env.production"
    updated_env(env_file, image_tag)
    env = {**os.environ, "IMAGE_TAG": image_tag, "DOCKER_CONFIG": docker_config}
    compose = [
        "docker", "compose", "--project-directory", str(root), "--env-file", str(env_file),
    ]
    compose_candidate = [*compose, "-f", str(incoming / "docker-compose.production.yml")]
    compose_active = [*compose, "-f", str(root / "docker-compose.production.yml")]

    def run(command, **options):
        return subprocess.run(command, cwd=root, env=env, check=True, **options)

    config_output = run([*compose_candidate, "config", "--format", "json"], capture_output=True)
    config = json.loads(config_output.stdout)
    if config["services"]["api"]["environment"]["FRONTEND_URL"] != url:
        raise ValueError("PRODUCTION_URL doit correspondre au domaine dans .env.production.")
    run(
        ["docker", "network", "inspect", config["networks"]["proxy"]["name"]],
        stdout=subprocess.DEVNULL,
    )
    volume = config["volumes"]["postgres_data"]["name"]
    existing_volumes = run(
        ["docker", "volume", "ls", "--format", "{{.Name}}"],
        capture_output=True,
        text=True,
    ).stdout.splitlines()

    run(
        ["docker", "login", "ghcr.io", "--username", actor, "--password-stdin"],
        input=token,
        text=True,
    )
    run([*compose_candidate, "pull", "api", "web"])

    for filename, mode in RELEASE_FILES.items():
        target = root / filename
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(incoming / filename, target)
        target.chmod(mode)

    try:
        if volume in existing_volumes:
            run([*compose_active, "up", "-d", "--wait", "--wait-timeout", "180", "db"])
            run([sys.executable, str(root / "docker/production/backup-db.py")])
        run([*compose_active, "up", "-d", "--wait", "--wait-timeout", "180"])
        check_health(url)
    except (subprocess.CalledProcessError, ValueError):
        subprocess.run([*compose_active, "ps", "-a"], cwd=root, env=env, check=False)
        raise

    write_env(env_file, image_tag)
    print(f"Production vérifiée sur {url}. IMAGE_TAG={image_tag} enregistré.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("image_tag")
    parser.add_argument("url")
    parser.add_argument("actor")
    args = parser.parse_args()

    root = args.root.resolve()
    incoming = Path(__file__).resolve().parents[2]
    if incoming.parent != root or not re.fullmatch(r"\.incoming-\d+-\d+", incoming.name):
        parser.error("Répertoire de transfert de production invalide.")
    if not re.fullmatch(r"sha-[0-9a-f]{40}", args.image_tag):
        parser.error("Tag d’image invalide.")
    token = sys.stdin.readline().strip()
    if not token:
        parser.error("Le jeton de lecture GHCR est absent.")

    os.umask(0o077)
    try:
        with (root / ".deploy.lock").open("a") as lock, TemporaryDirectory() as docker_config:
            fcntl.flock(lock, fcntl.LOCK_EX)
            deploy(
                root, incoming, args.image_tag, args.url, args.actor, f"{token}\n", docker_config,
            )
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Déploiement interrompu. {error}\n")
    finally:
        shutil.rmtree(incoming)


if __name__ == "__main__":
    main()
