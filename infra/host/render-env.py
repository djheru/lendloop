#!/usr/bin/env python3
"""Writes the two environment files of the n8n stack. Runs on the EC2 host.

The systemd unit lendloop-n8n.service runs this script before it starts the
containers. The script reads the secrets from AWS Secrets Manager with the
role of the instance, and writes two files into the runtime directory of the
unit, which is in memory (/run/lendloop):

- init.env: every setting and every secret, for the one-shot init container.
- n8n.env:  the encryption key only, for the long-running n8n container.

The script prints no value of a secret.
"""

import base64
import hashlib
import hmac
import json
import os
import subprocess
import sys

HOST_SETTINGS_FILE = "/opt/lendloop/host.env"
DEFAULT_RUNTIME_DIRECTORY = "/run/lendloop"
PRIVATE_FILE_MODE = 0o600

# Settings that the init container reads as they are in host.env.
INIT_SETTINGS = [
    "LENDLOOP_API_BASE_URL",
    "LENDLOOP_APP_URL",
    "LENDLOOP_EMAIL_FROM",
    "LENDLOOP_SMTP_HOST",
    "LENDLOOP_SMTP_PORT",
    "LENDLOOP_SMTP_SECURE",
    "GENERIC_TIMEZONE",
]

# Constants of the Amazon SES algorithm that turns the secret access key of an
# IAM user into an SMTP password. See "Obtaining Amazon SES SMTP credentials"
# in the Amazon SES Developer Guide.
SES_SMTP_DATE = "11111111"
SES_SMTP_SERVICE = "ses"
SES_SMTP_MESSAGE = "SendRawEmail"
SES_SMTP_TERMINAL = "aws4_request"
SES_SMTP_VERSION = 0x04


def fail(message):
    print(f"render-env: {message}", file=sys.stderr)
    sys.exit(1)


def read_settings(path):
    """Reads NAME=value lines. A value can hold spaces and has no quotes."""
    settings = {}
    with open(path, encoding="utf-8") as settings_file:
        for line in settings_file:
            line = line.strip()
            if line == "" or line.startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            settings[name.strip()] = value.strip()
    return settings


def read_secret(secret_id, region):
    """The text of a secret. The AWS CLI uses the role of the instance."""
    result = subprocess.run(
        [
            "aws",
            "secretsmanager",
            "get-secret-value",
            "--region",
            region,
            "--secret-id",
            secret_id,
            "--query",
            "SecretString",
            "--output",
            "text",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        # The error text of the AWS CLI names the secret and the reason. It holds no value.
        fail(f"could not read the secret {secret_id}: {result.stderr.strip()}")
    return result.stdout.strip()


def sign(key, message):
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()


def ses_smtp_password(secret_access_key, region):
    """The SMTP password that Amazon SES accepts for an IAM access key."""
    signature = sign(("AWS4" + secret_access_key).encode("utf-8"), SES_SMTP_DATE)
    signature = sign(signature, region)
    signature = sign(signature, SES_SMTP_SERVICE)
    signature = sign(signature, SES_SMTP_TERMINAL)
    signature = sign(signature, SES_SMTP_MESSAGE)
    return base64.b64encode(bytes([SES_SMTP_VERSION]) + signature).decode("utf-8")


def write_private(path, values):
    """Writes NAME=value lines to a file that only root can read."""
    for name, value in values.items():
        if "\n" in value or "\r" in value:
            fail(f"the value of {name} has a line break")
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, PRIVATE_FILE_MODE)
    with os.fdopen(descriptor, "w", encoding="utf-8") as env_file:
        for name, value in values.items():
            env_file.write(f"{name}={value}\n")


def main():
    # A test gives another file. The host has one settings file.
    settings_file = sys.argv[1] if len(sys.argv) > 1 else HOST_SETTINGS_FILE
    settings = read_settings(settings_file)
    required = INIT_SETTINGS + [
        "AWS_REGION",
        "SECRET_ID_ENCRYPTION_KEY",
        "SECRET_ID_WEBHOOK",
        "SECRET_ID_API",
        "SECRET_ID_SMTP",
    ]
    missing = [name for name in required if settings.get(name, "") == ""]
    if missing:
        fail(f"{settings_file} has no value for: {', '.join(missing)}")

    region = settings["AWS_REGION"]
    encryption_key = read_secret(settings["SECRET_ID_ENCRYPTION_KEY"], region)
    smtp_key = json.loads(read_secret(settings["SECRET_ID_SMTP"], region))

    init_values = {name: settings[name] for name in INIT_SETTINGS}
    init_values.update(
        {
            "N8N_ENCRYPTION_KEY": encryption_key,
            "LENDLOOP_WEBHOOK_SECRET": read_secret(settings["SECRET_ID_WEBHOOK"], region),
            "LENDLOOP_API_SECRET": read_secret(settings["SECRET_ID_API"], region),
            "LENDLOOP_SMTP_USER": smtp_key["accessKeyId"],
            "LENDLOOP_SMTP_PASSWORD": ses_smtp_password(smtp_key["secretAccessKey"], region),
        }
    )

    runtime_directory = os.environ.get("RUNTIME_DIRECTORY", DEFAULT_RUNTIME_DIRECTORY)
    write_private(os.path.join(runtime_directory, "init.env"), init_values)
    write_private(os.path.join(runtime_directory, "n8n.env"), {"N8N_ENCRYPTION_KEY": encryption_key})
    print(f"render-env: wrote init.env and n8n.env to {runtime_directory}")


if __name__ == "__main__":
    main()
