#!/bin/bash
# Gives the instance its Elastic IP address. Runs on the EC2 host, first of all
# cfn-init steps.
#
#   associate-address.sh <allocation id> <address> <region>
#
# The DNS record points at the Elastic IP address. Caddy must have that address
# before it asks Let's Encrypt for a certificate, and CloudFormation can
# associate an address only after the instance reported success. So the
# instance takes the address itself. A new instance that replaces this one
# takes the address over in the same way.
set -euo pipefail

ALLOCATION_ID="$1"
ADDRESS="$2"
REGION="$3"

METADATA_URL="http://169.254.169.254/latest"
TOKEN_TTL_SECONDS=300
WAIT_SECONDS=120

metadata() {
  local token
  token=$(curl -fsS -X PUT "$METADATA_URL/api/token" \
    -H "X-aws-ec2-metadata-token-ttl-seconds: $TOKEN_TTL_SECONDS")
  curl -fsS -H "X-aws-ec2-metadata-token: $token" "$METADATA_URL/meta-data/$1"
}

if [ "$(metadata public-ipv4 || true)" = "$ADDRESS" ]; then
  echo "associate-address: the instance already has $ADDRESS"
  exit 0
fi

aws ec2 associate-address \
  --region "$REGION" \
  --allocation-id "$ALLOCATION_ID" \
  --instance-id "$(metadata instance-id)" \
  --allow-reassociation \
  --output text >/dev/null

for _ in $(seq "$WAIT_SECONDS"); do
  if [ "$(metadata public-ipv4 || true)" = "$ADDRESS" ]; then
    echo "associate-address: the instance has $ADDRESS"
    exit 0
  fi
  sleep 1
done

echo "associate-address: the instance did not get $ADDRESS in $WAIT_SECONDS seconds" >&2
exit 1
