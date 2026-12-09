# Toy laser pistol

`pistol.scad` (OpenSCAD, parametric). Export: `openscad -D 'part="left"' -o left.stl pistol.scad`
(parts: left, right, trigger, sight_front, sight_rear; `open` / `all` are previews).

**Print:** as exported, no supports: both halves outside face down, trigger flat, sights standing
on their dovetail feet. Bright colours.

**Sights** slide sideways into the dovetail slots across the top after the halves are screwed
together (rear = V notch, front = post). A drop of glue if they're loose.

**Hardware**
- Omron V-153-1C25 switch, mounted lever-down with its terminal end toward the muzzle; cut the
  lever so it ends about at the body's far end (it rests on the trigger's tail, which runs under
  the whole switch). Its two screws sit in slots: slide the switch up/down until the trigger
  clicks where you like, then tighten. The screws go in from the outside of the left half with the
  nuts on the switch, so the switch fits and adjusts with the gun open (the right half has open
  slots they poke into). Solder wires to the tabs (crimped spades may not fit).
- 6 mm 5 V 650 nm laser module, pushed into the tube on the left half from the back (wires trail
  into the cavity). The tube is fixed at the muzzle and free behind, with a 1.5 mm gap round it
  (about ±5°): power the laser with the gun open, aim at a far wall, warm the tube with a heat gun
  and nudge it true; a drop of glue once it's right.
- 9 V battery + snap, in the grip (open the gun to change it — it lasts a very long time).
- Screws: M3x16 ×2 (switch), M3x12 ×4 (shell), M3 nuts ×6 (4 in hex traps in the right half, 2 on the switch; heads
  in the round recesses on the left). Trigger pivot: 1.75 mm filament, ~28 mm.

**Simple wiring (v1): laser on while the trigger is held**
```
9V+ ── switch COM      switch NO ── 78L05 IN      78L05 OUT ── laser red
9V− ── 78L05 GND ── laser black                   (switch NC unused)
```
Draws nothing at rest (no power switch needed), ~25 mA while held. 78L05 (TO-92) is plenty for
one laser and smaller than a 7805; optional 0.1 µF across the regulator's output and ground.

**Upgrade: one flash per pull** (no chip; same parts + a 1000 µF 16 V capacitor):
```
9V+ ────────── NC ┐
                  COM ── 1000µF 16V (+) ── 9V−
            NO ───┘
NO ── 78L05 IN    78L05 OUT ── laser red    78L05 GND, laser black ── 9V−
```
At rest the capacitor charges straight from the battery through NC (the battery's own ~2 Ω limits
the surge to a few amps for a few ms; fine for the 15 A Omron contacts); pulling the trigger
dumps it through the regulator into the laser. The flash lasts while the capacitor stays above
the regulator's dropout, so it shrinks as the battery runs down: with a 78L05 (needs ~6.7 V)
roughly 90 ms on a fresh 9 V and ~50 ms at 8 V. A low-dropout 5 V regulator (e.g. LP2950-5.0,
needs ~5.4 V) stretches that and makes it far less battery-dependent. Camera frames are 33 ms
apart, so stay well above ~40 ms.
