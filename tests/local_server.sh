#!/bin/bash
# A camera-less copy of the server on this machine for browser tests, so they never touch the
# real game on the TV. Uses a scratch copy of tests/test_config.json (fake calibration).
#   tests/local_server.sh [port] [gun udp port, 8463]    then run tests with url http://localhost:PORT/
cd "$(dirname "$0")/.."
CFG=$(mktemp --suffix=.json)
cp tests/test_config.json "$CFG"
LG_PORT=${1:-8462} LG_GUN_PORT=${2:-8463} LG_CONFIG=$CFG exec .venv-laser-gallery/bin/python server.py
