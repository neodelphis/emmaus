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


def updated_env(env_file, values):
    if not env_file.is_file() or env_file.stat().st_mode & 0o077:
        raise ValueError(f"Préparez {env_file} sur le VPS avec les permissions 600.")
    content = env_file.read_bytes()
    newline = b"\r\n" if b"\r\n" in content else b"\n"
    for key, value in values.items():
        line = f"{key}={value}".encode()
        pattern = rf"^{key}=[^\r\n]*".encode()
        content, replacements = re.subn(pattern, line, content, flags=re.MULTILINE)
        if replacements > 1:
            raise ValueError(f"Le fichier {env_file} contient plusieurs lignes {key}.")
        if replacements == 0:
            separator = newline if content and not content.endswith(b"\n") else b""
            content += separator + line + newline
    return content


def write_env(env_file, values):
    content = updated_env(env_file, values)
    with NamedTemporaryFile(dir=env_file.parent, prefix=".env-production-", delete=False) as output:
        temporary = Path(output.name)
        try:
            output.write(content)
            output.close()
            temporary.replace(env_file)
        finally:
            temporary.unlink(missing_ok=True)


def check_endpoint(endpoint, key, expected):
    for attempt in range(12):
        try:
            with urllib.request.urlopen(endpoint, timeout=5) as response:
                if response.geturl() == endpoint and json.load(response).get(key) == expected:
                    return
        except (OSError, ValueError, AttributeError):
            pass
        if attempt < 11:
            time.sleep(5)
    raise ValueError(f"Le contrôle HTTPS a échoué sur {endpoint}.")


def deploy(root, incoming, image_tag, url, actor, token, docker_config, *, app_version):
    env_file = root / ".env.production"
    deployed_values = {"IMAGE_TAG": image_tag, "APP_VERSION": app_version}
    updated_env(env_file, deployed_values)
    env = {**os.environ, **deployed_values, "DOCKER_CONFIG": docker_config}
    compose = [
        "docker", "compose", "--project-directory", str(root), "--env-file", str(env_file),
    ]
    compose_candidate = [*compose, "-f", str(incoming / "docker-compose.production.yml")]
    compose_active = [*compose, "-f", str(root / "docker-compose.production.yml")]

    def run(command, **options):
        return subprocess.run(command, cwd=root, env=env, check=True, **options)

    config_output = run([*compose_candidate, "config", "--format", "json"], capture_output=True)
    config = json.loads(config_output.stdout)
    api_environment = config["services"]["api"]["environment"]
    if api_environment["FRONTEND_URL"] != url:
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
        check_endpoint(f"{url}/api/health", "status", "ok")
        if "APP_VERSION" in api_environment:
            check_endpoint(f"{url}/api/version", "version", app_version)
    except (subprocess.CalledProcessError, ValueError):
        subprocess.run([*compose_active, "ps", "-a"], cwd=root, env=env, check=False)
        raise

    write_env(env_file, deployed_values)
    print(f"Production vérifiée sur {url}. IMAGE_TAG={image_tag} enregistré.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("image_tag")
    parser.add_argument("url")
    parser.add_argument("actor")
    parser.add_argument("--app-version")
    args = parser.parse_args()

    root = args.root.resolve()
    incoming = Path(__file__).resolve().parents[2]
    if incoming.parent != root or not re.fullmatch(r"\.incoming-\d+-\d+", incoming.name):
        parser.error("Répertoire de transfert de production invalide.")
    if not re.fullmatch(r"sha-[0-9a-f]{40}", args.image_tag):
        parser.error("Tag d’image invalide.")
    app_version = args.app_version or args.image_tag
    if app_version != args.image_tag and not re.fullmatch(r"\d+\.\d+\.\d+", app_version):
        parser.error("Version d’application invalide.")
    token = sys.stdin.readline().strip()
    if not token:
        parser.error("Le jeton de lecture GHCR est absent.")

    os.umask(0o077)
    try:
        with (root / ".deploy.lock").open("a") as lock, TemporaryDirectory() as docker_config:
            fcntl.flock(lock, fcntl.LOCK_EX)
            deploy(
                root, incoming, args.image_tag, args.url, args.actor, f"{token}\n", docker_config,
                app_version=app_version,
            )
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Déploiement interrompu. {error}\n")
    finally:
        shutil.rmtree(incoming)


if __name__ == "__main__":
    main()
