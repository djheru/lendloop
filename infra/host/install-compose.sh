#!/bin/bash
# Installs the Docker Compose plugin. Runs on the EC2 host, from cfn-init.
#
#   install-compose.sh <version> <sha256 of the binary>
#
# Amazon Linux 2023 has Docker in its repository, and not the Compose plugin.
# The binary comes from the release page of Docker Compose. The script accepts
# it only if its checksum is the one in the CDK code.
set -euo pipefail

VERSION="$1"
EXPECTED_SHA256="$2"

PLUGIN_PATH=/usr/local/lib/docker/cli-plugins/docker-compose
DOWNLOAD_URL="https://github.com/docker/compose/releases/download/$VERSION/docker-compose-linux-$(uname -m)"

has_expected_checksum() {
  echo "$EXPECTED_SHA256  $1" | sha256sum --check --status
}

if [ -x "$PLUGIN_PATH" ] && has_expected_checksum "$PLUGIN_PATH"; then
  echo "install-compose: Docker Compose $VERSION is installed"
  exit 0
fi

download=$(mktemp)
trap 'rm -f "$download"' EXIT

curl -fsSL --retry 5 --retry-delay 2 -o "$download" "$DOWNLOAD_URL"
if ! has_expected_checksum "$download"; then
  echo "install-compose: the checksum of $DOWNLOAD_URL is not the expected one" >&2
  exit 1
fi

install -D -m 0755 "$download" "$PLUGIN_PATH"
echo "install-compose: installed Docker Compose $VERSION"
