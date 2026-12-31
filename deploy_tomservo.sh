#!/bin/bash
# Sync to tomservo and (re)start the laser-gallery user service (http://tomservo.local:8452/).
# Never touched there: rec/ (its recordings) and .gitignore (tomservo's keeps the private hardware
# files out of the PUBLIC GitHub repo, which is only ever pushed from tomservo).
set -e
cd "$(dirname "$0")"
HOST=tomservo.local
DEST=AIML/laser-gallery
rsync -a --delete --exclude .git --exclude '.venv-*' --exclude __pycache__ \
  --exclude config.json --exclude 'cal_*.jpg' --exclude /rec/ --exclude /.gitignore --exclude /.claude/ \
  --exclude '*.bak*' ./ "$HOST:$DEST/"
ssh "$HOST" "cd $DEST && ( [ -d .venv-laser-gallery ] || python3 -m venv .venv-laser-gallery ) \
  && .venv-laser-gallery/bin/pip install -q --disable-pip-version-check -r requirements.txt \
  && mkdir -p ~/.config/systemd/user && cp laser-gallery.service ~/.config/systemd/user/ \
  && systemctl --user daemon-reload && systemctl --user enable -q laser-gallery \
  && systemctl --user restart laser-gallery && echo deployed"
