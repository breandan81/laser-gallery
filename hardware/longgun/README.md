# Laser long gun (shotgun/rifle size)

`longgun.scad` (OpenSCAD, parametric) — a full-size long gun for the hunting games: realistic
stock and forearm, the pistol's trigger and switch, and the laser out at the muzzle with a
590 mm sight radius. Export a part: `openscad -D 'part="stock"' -o stock.stl longgun.scad`
(the STLs here are already exported). Previews: `part="assembled"` / `"open"`.

| | |
|---|---|
| Overall | ~840 mm with the pad (~870 with the spacer) |
| Length of pull | ~300 mm (10-year-old); ~330 mm with the spacer fitted |
| Drop at comb / heel | 38 / 55 mm below the sight line |
| Sight radius | ~590 mm (rear notch on the receiver to front post on the muzzle) |
| Forearm | 42 wide x 51 deep, grip grooves |

## Print (QIDI Max4, 390 x 390 x 340)

All as exported, no supports except under the left action half's tenon (below), bright or wood-ish colours. PLA or PETG, 3 walls, 15–20% infill.

| part | qty | orientation | notes |
|---|---|---|---|
| action_left, action_right | 1 each | outside face down | 340 mm long; action_left: **supports from the build plate under the tenon** (the tongue off the back starts 9 mm above the bed); nothing else needs them |
| barrel_left, barrel_right | 1 each | split face down, **rotate 45° on the bed** | 460 mm: goes on diagonally (~45 mm to spare each way); no brim on the long sides |
| stock | 1 | on its side (as exported) | the tenon socket's roof bridges 23 mm: no supports |
| butt_pad | 1 | outer face up | TPU if you have it (grippy and soft); PLA works |
| spacer | 1 | flat | only for adult length |
| muzzle | 1 | front face down (as exported) | |
| trigger | 1 | flat | |
| sight_rear | 1 | standing on its dovetail | |

## Parts to buy

- Omron V-153-1C25 microswitch, 6 mm 5 V laser module, 9 V battery + snap, 78L05 — **same as the
  pistol** (and its 1000 µF capacitor for one flash per pull).
- **2 x 1/4-20 x 1" hex bolts + 2 nuts** — the stock bolts (not longer: a 2" bolt is wider than the stock).
- M3: 8 x M3x12 + nuts (shell), 2 x M3x16 + nuts (switch), 3 x M3x10 (laser aim; they thread
  straight into the plastic).
- M4: 2 x M4x30 (pad only) **or** 2 x M4x60 (pad + spacer). Pan or countersunk head; they self-tap
  into the stock.
- 1.75 mm filament: ~28 mm trigger pivot, 10 x 10 mm barrel alignment pins.
- Optional "auto" mini toggle (6 mm bushing, SPST or SPDT): see wiring.
- CA glue or epoxy for the barrel.

## Assembly

1. **Barrel.** Push 10 filament pins into one half (holes along both sides of the bore), glue the
   halves (keep glue out of the bore and off the square flange). Thread **two thin wires** (laser +
   and −, ~65 cm) through the bore from the muzzle end and out of the slot underneath, 95 mm in
   front of the flange.
2. **Laser.** Solder the laser to the wires. Feed the wires into the **front** of the muzzle cap and
   out of its spigot, then push the laser in after them (turn it so the little board at its back
   goes through the slot in the front hole). Stand the cap face-down on the table so the laser's
   front sits flush with the face, and start the three M3x10 aim screws until they just touch it.
   Glue the cap's spigot into the barrel (pull the slack wire back into the bore).
3. **Action.** Lay the left half open: trigger on its pivot (filament), switch screwed on (slotted
   holes set where the trigger clicks, as the pistol), battery in the forearm pocket, wires through
   the channel between them. Lay the barrel in (flange in its square pocket, wires down through the
   slot into the battery pocket). Close with the right half, 8 x M3x12.
4. **Stock.** The left action half has a 60 mm tongue angled down off the back of the receiver;
   the stock's socket fits over it (sand the tongue if it's tight). Drop a 1/4-20 nut into each hex
   pocket on the tongue's right face (a dab of tape keeps them in), slide the stock on until it
   seats against the receiver, and put both bolts in from the left side (heads sit flush in the
   wide recesses; 7/16" socket). Each bolt goes through the stock's left wall and the tongue into its
   nut. Then the spacer (optional) and pad with 2 M4 screws. The stock comes off again with the two
   bolts; don't glue it unless you never want it off (the right half still opens either way).

   **Opening it later** (battery, switch, wiring): take out the 8 shell screws and lift the right
   half off sideways. The stock (bolted to the left half's tongue), barrel and everything else stay
   on the left half.
5. **Rear sight** slides sideways into the dovetail on the receiver; glue if loose.

## Aiming the laser

Shoot from where you play. With the gun open or closed: hold it on a mark with the sights (the
front post's tip centred in the rear V), switch the laser on (auto toggle, or hold the switch), and
turn the three muzzle screws to walk the dot onto the mark (loosen one, tighten the others). The
laser sits ~16 mm below the sight line, so it's exact at the distance you aim it at and within a
centimetre or so anywhere in the room.

## Wiring

As the pistol (see `../pistol/README.md`): one flash per pull through the capacitor. **Auto mode**
(for Siege Breaker's machine gun): a toggle from **9 V+ to the switch's COM**. Off = one flash per
pull as usual; on = COM sits at battery voltage, so the beam stays on while the trigger's held. The
receiver has a 6.4 mm hole for its bushing on the left side, above the trigger (3 mm wall: room for
the nut). `auto_switch = false` leaves it out.
