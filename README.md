# Laser Gallery

Shooting gallery for a laser training pistol: a webcam on tomservo watches the projector
screen, spots the red laser flash, and sends hits to a game page running fullscreen in a
browser on the projector's streaming stick.

- Game: http://tomservo.local:8452/ (TV Bro cursor clicks press buttons; games have a cursor-only
  Pause button with Menu/Recalibrate; add `?mouse=1` to make mouse clicks shoot, for testing)
- Sounds test page: http://tomservo.local:8452/sounds
- Camera debug (phone): http://tomservo.local:8452/debug (live view, exposure/gain/level, calibrate).
  OFF by default because it streams video of the room: set `"debug_view": true` in config.json on
  tomservo and restart the service to turn it on.
- The camera only runs while a game page is open (off after 60 s without one).
- Deploy: `./deploy_tomservo.sh` (systemd --user service `laser-gallery`)
- Tests: `.venv-laser-gallery/bin/python tests/test_detector.py`;
  `NODE_PATH=~/AIML/artillery-vr/node_modules node tests/<page|marsh|cursor|aim>_test.cjs`

Keep red/orange out of the game art: detection looks for pixels suddenly redder than usual.

- Browser tests run against a camera-less local copy so they never touch the TV:
  `tests/local_server.sh &` then e.g. `node tests/dog_test.cjs http://localhost:8462/`
