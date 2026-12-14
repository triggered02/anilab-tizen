#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ -x ./neko-proxy ]; then
  exec ./neko-proxy
fi
exec python3 proxy_server.py
