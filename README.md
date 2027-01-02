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

## Deer Season

Shot-placement and identification practice (`static/hunt.js`). Whitetail bucks, does, button, shed
and spike bucks, fallow, axis and hogs, in good and bad positions; every shot is judged miss, injured
or kill from the anatomy along the bullet's path, with drop, flight time and penetration for a
.30-30 or a .270 (`static/hunt_model.js`). On an antlerless hunt, spikes and bucks are to be let go.

- **Head hits:** the brain, or the skull right beside it, kills; the edge of the skull only stuns, and the
  animal gets up after a few seconds unless it is shot again; the jaw and snout are a wound. The sizes go
  with the energy left (`huntHead` in `hunt_model.js`) and are estimates.
- **Scope offset:** Sight in the scope, hold on the crosshair, shoot ten. The average gap is kept in
  the TV's browser and only applied in this game. Redo it if the gun, scope, laser or distance changes.
- **Scale:** `HUNT.distIn` (gun to screen, 132 in) and `HUNT.screenIn` (picture width, 96 in) at the
  top of `hunt.js` set the true size of things. Change them if yours differ.
- **Art:** `art/hunt_art.py` makes the poses, `art/make_hunt.py` cuts them out and lines every deer up
  with the buck. `tests/hunt_rigs.cjs` draws the anatomy over each one to check by eye.
- **Tests:** `tests/hunt_model_test.cjs` (no browser), `tests/hunt_test.cjs`.

**Small Game** (`static/hunt_small.js`, own menu button) is the quick version for kids: rabbits and
squirrels with a .22, head or chest counts, plus a one-minute machine gun mode (hold the laser on). Its own setting says whether to use the scope offset.
Test: `tests/hunt_small_test.cjs`.

The numbers are rounded, for average animals: practice, not a promise about a real shot.
