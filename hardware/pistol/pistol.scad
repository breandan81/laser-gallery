// Toy laser pistol for Laser Gallery: a chunky cartoon blaster that holds a 9 V battery,
// a microswitch trigger and a 6 mm laser module. Two clam-shell halves split down the middle
// (print OUTSIDE face down, so the inner bosses grow up off the wall; no supports) + a trigger
// (print flat). Joined with M3 screws and nuts: heads sit in round recesses on the left, nuts in
// hex traps on the right. The switch is screwed to the left half alone (nuts on its far face), so it
// can be fitted and adjusted with the gun open; the right half has open slots the nuts poke into.
// Edges are 45° chamfers so they print cleanly on the bed. The trigger pivot is 1.75 mm filament.
// Switch: Omron V-153-1C25 (V series, lever cut short) mounted lever-down above the trigger's
// tail, terminal end forward; pulling the trigger lifts the tail into the lever. Its screws sit in
// short vertical slots so the switch can be slid up or down to set where the trigger clicks.
// The sights are separate pieces that slide into dovetail slots across the top after assembly.
//   openscad -D 'part="left"' -o left.stl pistol.scad
//   parts: left right trigger sight_front sight_rear (print files); open all (previews)
// Units mm. x = forward, y = up, z = across the gun (z = 0 is the split).

part = "all";

// ---- parts you might need to measure -------------------------------------------------
batt = [26.5, 48.5, 17.5];        // 9 V battery: width, length, thickness
laser_d = 6.1;                    // laser module (6 mm OD), pushed into a tube on the left half
// The tube is fixed at the muzzle end and stands free for the rest, in a pocket with laser_gap all
// round, on a thin fin (the support it prints on): warm it with a heat gun to bend the aim true.
laser_wall = 1.6; laser_gap = 1.5; laser_anchor = 8;
sw = [27.8, 15.9, 10.3];          // Omron V switch body: length, height, thickness
sw_pos = [6, 67.6];               // its bottom-rear corner; the lever (actuator) side faces down
// 3.1 mm mounting holes, from that corner: diagonal, 22.2 apart along and 10.3 across. The one at
// the terminal end (front) is 2.8 from the actuator face, the other 2.8 from the opposite face.
sw_holes = [[2.8, 13.1], [25.0, 2.8]];
sw_adjust = 2.5;                  // the switch screws slide this far up or down in their slots
sw_screw_seat = 6.5;              // recess floor for the switch screws (M3x16)
pin_trigger_d = 2.6;              // 1.75 mm filament pivot: loose through the trigger
pin_boss_d = 2.3;                 //   and a snug push fit in the bosses (printed holes shrink)
screw_clear = 3.4; screw_head = 6.4; nut_flats = 5.7;   // M3 (nut is 5.5 across flats)
nut_pass = 7.4;                   // an M3 nut (6.4 across corners) passes freely through this
shell_screw_seat = 4.5;           // recess floor for the shell screws (M3x12)

// ---- shape ---------------------------------------------------------------------------
T = 15;            // half thickness (gun is 30 thick)
R = 4;             // edge chamfer
grip_top = [8, 62]; grip_len = 86; grip_w = 44; grip_ang = 15; // widened to the back only
barrel = [-15, 52, 150, 49];      // x, y, length, height
cav = [2, 56, 110, 39];           // electronics cavity x, y, w, h (switch tabs need the height)
cav_d = 10;                       // cavity depth per half (5 mm side walls)
laser_y = 75;
pivot = [54, 62];
trig_t = 6;
slot = [47.0, 57.5];              // trigger slot through the barrel floor: front = rest stop, back = pull stop
slot_side = 0.7;                  // side clearance each side of the trigger in the slot
screws = [[-7, 78], [124, 63], [124, 93]]; // + one in the grip, below (none in the trigger guard: it printed badly)
$fn = 48;

// point on the grip axis, s mm up from the bottom of the grip
function along(s) = grip_top + (s - grip_len) * [sin(grip_ang), cos(grip_ang)];
grip_screw = along(5);

module rounded(r) { offset(r) offset(-r) children(); }
module grip2d(w = grip_w, s0 = 0, s1 = grip_len, r = 8) {
  translate(grip_top) rotate(-grip_ang) translate([-w / 2, s0 - grip_len]) rounded(min(r, w / 2 - 0.01)) square([w, s1 - s0]);
}
module barrel2d() { translate([barrel[0], barrel[1]]) rounded(8) square([barrel[2], barrel[3]]); }
module body2d() { union() { barrel2d(); grip2d(); guard2d(); } }
module guard2d() {
  difference() {
    translate([8, 22]) rounded(7) square([82, 34]);
    translate([10, 29]) rounded(4) square([70, 30]);
  }
}
// Sights: separate pieces with a dovetail foot that slides sideways into a slot across the top of
// the assembled gun (a drop of glue if loose). Printed standing up: the foot narrows upward and the
// rear V opens at 45°, so no supports. The front post's tip shows 3 mm up inside the V: aim by
// putting the tip, centred in the V, on the target.
top_y = barrel[1] + barrel[3];
dove = [10, 7, 3];                // dovetail slot: bottom width, top width, depth
dove_fit = 0.15;                  // clearance per side on the sight's foot
sight_x = [-1, 121];              // slot centres: rear, front
sight_y = top_y + 5;              // height of the V's point (the sight line)
module dove2d(grow = 0) {         // the slot (grow > 0) or foot (grow < 0) profile, in x-y at x = 0
  polygon([[-dove[0] / 2 - grow, top_y - dove[2] - grow], [dove[0] / 2 + grow, top_y - dove[2] - grow],
           [dove[1] / 2 + grow, top_y + 1], [-dove[1] / 2 - grow, top_y + 1]]);
}
module dove_slots() { for (x = sight_x) translate([x, 0, -1]) linear_extrude(T + 2) dove2d(0.01); }
// a profile across the gun (u = z, v = y), run along x for len, centred on x = 0
module across(len, profile) {
  translate([-len / 2, 0, 0]) rotate([90, 0, 90]) linear_extrude(len) polygon([for (p = profile) [p[1], p[0]]]);
}
module sight_foot() {
  intersection() {
    translate([0, 0, -11]) linear_extrude(22) dove2d(-dove_fit);
    translate([-10, 0, -20]) cube([20, top_y, 40]);    // just the part below the top surface
  }
}
module sight_rear() {
  w = dove[1] - 2 * dove_fit; y = sight_y;
  sight_foot();
  across(w, [[-6, top_y], [6, top_y], [6, y + 5], [5, y + 5], [0, y], [-5, y + 5], [-6, y + 5]]);
}
module sight_front() {
  sight_foot();
  across(4, [[-1.5, top_y], [1.5, top_y], [1.5, sight_y + 3], [-1.5, sight_y + 3]]);
}

// a 2D shape extruded to height t with a 45° chamfer of r on its top edge
module rext(t, r, steps = 8) {
  linear_extrude(t - r) children();
  for (i = [0 : steps - 1])
    translate([0, 0, t - r + r * i / steps]) linear_extrude(r / steps + 0.01) offset(delta = -r * (i + 1) / steps) children();
}

module trigger2d() {
  difference() {
    union() {
      translate([48.3, 47]) square([8.4, 15]);                // shank, from the pivot down through the slot
      // the finger blade: a C curving forward, concave face to the front, tip forward at the bottom
      offset(1.5) offset(-1.5) intersection() {
        translate([64, 41]) difference() { circle(17); circle(9); }
        translate([40, 33]) square([22, 16]);
      }
      translate(pivot) circle(5);
      translate([cav[0] + 1, 59]) square([pivot[0] - cav[0] - 1, 5]); // tail, under the whole switch and lever tip
    }
    translate(pivot) circle(d = pin_trigger_d);
  }
}

module half(left) {
  difference() { // switch screws: through the left half and the switch, nut on the switch's far
    union() { shell(left); switch_bosses(left); }   // face; the right half just leaves room for them
    for (h = sw_holes) translate(sw_pos + h)
      if (left) screw_hole(true, sw_screw_seat, sw_adjust);
      else hull() for (dy = [-sw_adjust, sw_adjust]) translate([0, dy, -1]) cylinder(d = nut_pass, h = 40);
  }
}

// an M3 hole with a recess from the outside: round for the head (left), hex nut trap (right).
// slide > 0 stretches it into a vertical slot (the nut's flats run along it, so it can't turn)
module screw_hole(left, seat, slide = 0) {
  module run() { hull() for (dy = [-slide, slide]) translate([0, dy, 0]) children(); }
  run() translate([0, 0, -1]) cylinder(d = screw_clear, h = 40);
  run() translate([0, 0, seat]) if (left) cylinder(d = screw_head, h = 40);
                                else rotate(30) cylinder(d = nut_flats / cos(30), h = 40, $fn = 6);
}

// the switch is clamped between a boss on each half, at the middle of the gun
// (the right half's are rings round the nut slot, wider to keep a wall)
module switch_bosses(left) {
  for (h = sw_holes) translate([sw_pos[0] + h[0], sw_pos[1] + h[1], sw[2] / 2 + 0.1])
    hull() for (dy = [-sw_adjust, sw_adjust]) translate([0, dy, 0]) cylinder(d = left ? 10 : nut_pass + 3.6, h = cav_d - sw[2] / 2);
}

// the laser tube, along x from the cavity's front wall to the muzzle, centred on the split
laser_x0 = cav[0] + cav[2] - 1; muzzle = barrel[0] + barrel[2];
tube_r = laser_d / 2 + laser_wall;
module along_x(x0, len) { translate([x0, laser_y, 0]) rotate([0, 90, 0]) children(); }
module laser_cuts(left) {
  along_x(laser_x0 - 1, 50) translate([0, 0, -1]) cylinder(d = laser_d, h = 60);
  along_x(laser_x0 - 1, 0) cylinder(r = tube_r + laser_gap, h = muzzle - laser_anchor - laser_x0 + 1); // room to bend
  if (!left) along_x(laser_x0 - 1, 0) cylinder(r = tube_r + 0.3, h = 60);  // clears the tube's other half
}
module laser_tube() {
  along_x(laser_x0, 0) difference() {
    cylinder(r = tube_r, h = muzzle - laser_x0);
    translate([0, 0, -1]) cylinder(d = laser_d, h = 60);
  }
  // the fin it stands on, down to the pocket floor (straight down when printed: no overhang)
  translate([laser_x0, laser_y - 0.6, tube_r - 0.6]) cube([muzzle - laser_anchor - laser_x0, 1.2, laser_gap + 1.2]);
}

module shell(left) {
  difference() {
    union() {
      rext(T, R) body2d();
    }
    // electronics cavity, battery bay, trigger slot, laser bore
    translate([0, 0, -1]) linear_extrude(cav_d + 1) difference() {
      union() {
        translate([cav[0], cav[1]]) rounded(4) square([cav[2], cav[3]]);
        grip2d(batt[0] + 1, 10, grip_len + 4, 2);
      }
      for (p = concat(screws, [grip_screw])) translate(p) circle(d = 10);
    }
    translate([0, 0, -1]) linear_extrude(trig_t / 2 + slot_side + 1) translate([slot[0], 30]) square([slot[1] - slot[0], 30]);
    laser_cuts(left);
    for (p = concat(screws, [grip_screw])) translate(p) screw_hole(left, shell_screw_seat);
    dove_slots();
    // decorative rings round the barrel
    for (x = [98, 104]) translate([x, 40, T - 1.2]) cube([2, 70, 5]);
  }
  if (left) laser_tube();
  // trigger pivot boss
  translate([pivot[0], pivot[1], trig_t / 2 + 0.3]) difference() {
    cylinder(d = 8, h = cav_d - trig_t / 2 - 0.3 + 0.01);
    translate([0, 0, -1]) cylinder(d = pin_boss_d, h = cav_d);
  }
}

module trigger() { linear_extrude(trig_t) trigger2d(); }

// the switch and battery in place, for checking fit
module ghosts() {
  %translate([sw_pos[0], sw_pos[1], -sw[2] / 2]) { cube(sw); translate([sw[0], 3, 1]) cube([12, 9, sw[2] - 2]); } // + its terminals
  // its lever (cut short): hinged at the terminal end, running back under the body to the far end
  %hull() { translate([sw_pos[0] + sw[0] - 3, sw_pos[1] - 1, -2]) cube([0.5, 0.5, 4]); translate([sw_pos[0], sw_pos[1] - 3.5, -2]) cube([0.5, 0.5, 4]); }
  %translate(grip_top) rotate(-grip_ang) translate([-batt[0] / 2, 10 - grip_len, -batt[2] / 2]) cube(batt);
  %translate([cav[0] + cav[2] + 1, laser_y, 0]) rotate([0, 90, 0]) cylinder(d = 6, h = 12);
}

// outside face on the bed, as the assembled parts (rotated, never mirrored: a mirror is the wrong hand)
module print(left) {
  if (left) translate([0, 0, T]) rotate([180, 0, 0]) half(true);  // assembled: outside at z = +T
  else translate([0, 0, T]) mirror([0, 0, 1]) half(false);       // assembled exactly like this
}

if (part == "left") print(true);
else if (part == "right") print(false);
else if (part == "trigger") trigger();
else if (part == "sight_front") translate([0, 0, dove[2] - dove_fit - top_y]) rotate([90, 0, 0]) sight_front(); // standing up
else if (part == "sight_rear") translate([0, 0, dove[2] - dove_fit - top_y]) rotate([90, 0, 0]) sight_rear();
else if (part == "open") { half(true); translate([0, 0, -trig_t / 2]) color("orange") trigger(); ghosts(); }
else { // assembled
  color("orangered") half(true);
  color("gold") mirror([0, 0, 1]) half(false);
  color("dimgray") translate([0, 0, -trig_t / 2]) trigger();
  color("dimgray") { translate([sight_x[0], 0, 0]) sight_rear(); translate([sight_x[1], 0, 0]) sight_front(); }
}
