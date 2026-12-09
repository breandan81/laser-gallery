// Laser long gun for Laser Gallery's hunting games: a shotgun/rifle-sized gun with a realistic
// stock (length of pull, drop at comb and heel, semi-pistol grip) and forearm. Same insides as the
// pistol (../pistol): Omron V-153-1C25 microswitch trigger, 9 V battery, one-flash circuit. The
// laser sits in the MUZZLE, aimed with three set screws, so the barrel is just a light tube with
// the wires inside, and the sight radius (rear notch on the receiver to front post on the muzzle
// cap) is a long-gun-like 590 mm.
//
// Parts (all fit a 390 x 390 x 340 bed; the barrel halves go on DIAGONALLY):
//   action_left / action_right  receiver + forearm, clam-shell halves (outside face down), M3 screws
//   barrel_left / barrel_right  glued together with filament pins (split face down; 460 mm long)
//   muzzle    the cap: holds the laser on its 3 set screws, carries the front sight (print upright)
//   stock     one piece, printed on its side; slides onto a long tenon on the LEFT action half only,
//             held by two 1/4-20 x 1" hex bolts from the left into nuts trapped in the tenon; the right
//             half still comes off (8 screws) to get at the switch and wiring
//   butt_pad, spacer   the butt pad (youth length) and a spacer under it (adult length)
//   trigger, sight_rear   the trigger (flat), the rear sight (standing on its dovetail)
//   assembled / open      previews
//   openscad -D 'part="stock"' -o stock.stl longgun.scad
// Units mm. x = forward (x = 0: the receiver's back face), y = up (y = 0: the barrel's axis),
// z = across (z = 0: the split).

part = "assembled";

// ---- things you might change -----------------------------------------------------------
spacer_t = 30;           // the spacer: length of pull goes from ~300 mm (10-year-old) to ~330
pad_t = 12;              // butt pad thickness
auto_switch = true;      // a hole for a mini toggle (6 mm bushing) in the left receiver: "auto" mode
                         // (beam stays on while the trigger's held: Siege Breaker's machine gun)

// ---- bought parts --------------------------------------------------------------------
batt = [26.5, 48.5, 17.5];        // 9 V battery: width, length, thickness
laser_d = 6.2;                    // 6 mm laser module (5.95 brass, 9.6 long; front end sits in a collar)
laser_len = 9.6;                  // brass length (a 6.2 wide board sticks out the back)
board_slot = [7.0, 3.2];          // the front hole's slot that lets the back board (6.2 wide, with its
                                  // resistor and solder) through: width, height
sw = [27.8, 15.9, 10.3];          // Omron V switch body: length, height, thickness
sw_holes = [[2.8, 13.1], [25.0, 2.8]];
sw_adjust = 2.5; sw_screw_seat = 6.5;
pin_trigger_d = 2.6; pin_boss_d = 2.3;
screw_clear = 3.4; screw_head = 6.4; nut_flats = 5.7; nut_pass = 7.4;
shell_screw_seat = 4.5;           // M3x12 shell screws (head recess / nut trap floor from the split)
pilot4 = 3.3; clear4 = 4.5;       // M4 butt-pad screws: pilot in the stock, clearance in pad/spacer
toggle_d = 6.4; toggle_seat = 14; // mini toggle: bushing hole, counterbore from outside (3 mm wall left)
fpin = 1.9;
// stock bolts: 1/4-20 x 1" hex bolts + nuts. Head recess wide enough for a 7/16" socket, deep enough
// that the head sits flush; each nut drops into a pocket in the tenon's right face
bolt_clear = 6.8; bolt_recess = [18, 4.2]; bolt_nut_flats = 11.4; bolt_nut_floor = 2;                       // 1.75 mm filament alignment pins in the barrel halves

// ---- shape ---------------------------------------------------------------------------
$fn = 48;
TR = 21; TF = 21; TS = 21;        // half thicknesses: receiver, forearm, stock (one, so each action
                                  // half prints flat on its outside face)
top_y = 16;                       // receiver top = barrel rib top (the sight plane's base)
rec_bot = -38;                    // receiver bottom
fore = [120, 330, -46, 5];        // forearm x0, x1, bottom, top (wraps the lower barrel)
barrel_r = 12; bore_r = 4.5;
bar_x = [110, 570];               // barrel: from its square flange in the receiver to the muzzle
flange = [6, 26];                 // flange length, square size (stops it turning and sliding)
muzzle_len = 30; spigot = [15, 12]; // muzzle cap: length, spigot length and diameter
muzzle_x = bar_x[1] + muzzle_len;
rib = [8, 4];                     // the flat rib along the barrel top: width, height
cav_d = 10;                       // receiver cavity depth per half (the switch needs the 20)
cav = [14, -34, 86, 42];          // receiver cavity x, y, w, h
fcav = [135, -42, 80, -15];       // forearm (battery) cavity x0, y0, length, y1
fcav_d = 9.5;
wire_up_x = 205;                  // where the wires go up from the forearm into the barrel
stock_len = 225;                  // stock, receiver face to butt (pad and spacer go behind)
ten_ang = 20;                     // the tenon runs back and down the wrist from (0, ten_y)
ten_y = -18;
ten_bolts = [18, 45];             // the stock bolts, this far back along the tenon
tenon = [60, 22, 12];             // receiver tenon into the stock: length, height, half width
// the pistol's trigger/switch layout, moved: pistol (x, y) + D
D = [15, -90];
sw_pos = [6, 67.6] + D; pivot = [54, 62] + D; slot = [47.0, 57.5] + [15, 15]; slot_side = 0.7; trig_t = 6;
screws = [[7, 6], [7, -30], [104, -31], [104, 4], [128, -30], [232, -38], [275, -38], [314, -36]];
dove = [10, 7, 3]; dove_fit = 0.15; sight_x_rear = 8; sight_y = top_y + 5;

module rounded(r) { offset(r) offset(-r) children(); }
// a 2D shape extruded to t with a 45° chamfer of r on its top edge
module rext(t, r, steps = 8) {
  linear_extrude(t - r) children();
  for (i = [0 : steps - 1])
    translate([0, 0, t - r + r * i / steps]) linear_extrude(r / steps + 0.01) offset(delta = -r * (i + 1) / steps) children();
}
// both faces chamfered, centred on z = 0
module rext2(t, r) { rext(t, r) children(); mirror([0, 0, 1]) rext(t, r) children(); }
// along +x from x0
module along_x(x0, y = 0) { translate([x0, y, 0]) rotate([0, 90, 0]) children(); }

// ---- the stock tenon: a long tongue off the receiver's back, angled down the wrist, all of it on the
// left action half (it's behind the receiver, so it can cross the split). The stock bolts onto it;
// the right half ends at the receiver's back face and lifts off without touching the stock.
ten_dir = [-cos(ten_ang), -sin(ten_ang)];
ten_up = [-sin(ten_ang), cos(ten_ang)];
function ten_at(s) = [0, ten_y] + s * ten_dir;      // s > 0: behind the receiver face
module tenon2d(grow = 0) {
  h = tenon[1] / 2 + grow;
  a = ten_at(-3); b = ten_at(tenon[0] + grow);
  polygon([a + h * ten_up, b + h * ten_up, b - h * ten_up, a - h * ten_up]);
}

// ---- 2D side views
module receiver2d() {
  translate([0, rec_bot]) rounded(5) square([fore[0] + 10, top_y - rec_bot]);
  guard2d();
}
module guard2d() {
  difference() {
    translate([8, 22] + D) rounded(7) square([82, 34]);
    translate([10, 29] + D) rounded(4) square([70, 30]);
  }
}
module forearm2d() {
  hull() {
    translate([fore[0] + 10, fore[2] + 10]) circle(10);
    translate([fore[1] - 14, fore[2] + 14]) circle(14);
    translate([fore[0], fore[3] - 1]) square([1, 1]);
    translate([fore[1] - 8, fore[3] - 8]) circle(8);
  }
}
module stock2d() {
  // top: wrist into the comb (38 mm below the sight plane at the nose), heel 55 below; semi-pistol grip
  sp = sight_y;
  rounded(5) polygon([[0.01, top_y], [-15, 10], [-50, sp - 38], [-stock_len, sp - 55],
                      [-stock_len, sp - 55 - 134], [-70, -92], [-45, -80], [-20, -58], [0.01, rec_bot]]);
}

// ---- trigger (the pistol's, moved)
module trigger2d() {
  translate(D) difference() {
    union() {
      translate([48.3, 47]) square([8.4, 15]);
      offset(1.5) offset(-1.5) intersection() {
        translate([64, 41]) difference() { circle(17); circle(9); }
        translate([40, 33]) square([22, 16]);
      }
      translate([54, 62]) circle(5);
      translate([cav[0] - D[0] + 1, 59]) square([54 - (cav[0] - D[0]) - 1, 5]);
    }
    translate([54, 62]) circle(d = pin_trigger_d);
  }
}
module trigger() { linear_extrude(trig_t) trigger2d(); }

// ---- screw holes (as the pistol)
module screw_hole(left, seat, slide = 0) {
  module run() { hull() for (dy = [-slide, slide]) translate([0, dy, 0]) children(); }
  run() translate([0, 0, -1]) cylinder(d = screw_clear, h = 40);
  run() translate([0, 0, seat]) if (left) cylinder(d = screw_head, h = 40);
                                else rotate(30) cylinder(d = nut_flats / cos(30), h = 40, $fn = 6);
}
module switch_bosses(left) {
  for (h = sw_holes) translate([sw_pos[0] + h[0], sw_pos[1] + h[1], sw[2] / 2 + 0.1])
    hull() for (dy = [-sw_adjust, sw_adjust]) translate([0, dy, 0]) cylinder(d = left ? 10 : nut_pass + 3.6, h = cav_d - sw[2] / 2);
}

// ---- the action: receiver + forearm, one half (z from 0 out to the outside face)
module action_half(left) {
  difference() {
    union() {
      rext(TR, 4) receiver2d();
      rext(TF, 5) forearm2d();
      // tenon into the stock (left half only; edges eased so it finds the socket)
      if (left) rext2(tenon[2], 1.5) tenon2d();
      switch_bosses(left);
    }
    // stock bolts through the tenon, nut pockets open on its right face (facing up as printed)
    if (left) for (t = ten_bolts) translate([ten_at(t)[0], ten_at(t)[1], 0]) {
      translate([0, 0, -tenon[2] - 1]) cylinder(d = bolt_clear, h = 2 * tenon[2] + 2);
      translate([0, 0, -tenon[2] - 1]) rotate(30) cylinder(d = bolt_nut_flats / cos(30), h = tenon[2] + 1 - bolt_nut_floor, $fn = 6);
    }
    // receiver cavity (switch, trigger, circuit) and forearm cavity (battery)
    translate([0, 0, -1]) linear_extrude(cav_d + 1) difference() {
      translate([cav[0], cav[1]]) rounded(3) square([cav[2], cav[3]]);
      for (p = screws) translate(p) circle(d = 10);
    }
    translate([0, 0, -1]) linear_extrude(fcav_d + 1) difference() {
      translate([fcav[0], fcav[1]]) rounded(4) square([fcav[2], fcav[3] - fcav[1]]);
      for (p = screws) translate(p) circle(d = 10);
    }
    // wire channels: receiver -> forearm, and forearm cavity -> barrel
    translate([cav[0] + cav[2] - 2, -24, -1]) cube([fcav[0] - cav[0] - cav[2] + 6, 6, 3.5]);
    translate([wire_up_x, fcav[3] - 1, -1]) cube([8, 6, 3.5]);
    // the barrel: square flange pocket, channel (+ room for the rib inside the receiver)
    translate([bar_x[0] - 0.3, -flange[1] / 2 - 0.3, -1]) cube([flange[0] + 0.6, flange[1] + 0.6, flange[1] / 2 + 1.3]);
    along_x(bar_x[0] + flange[0]) cylinder(r = barrel_r + 0.25, h = fore[1] - bar_x[0]);
    translate([bar_x[0], barrel_r - 1.5, -1]) cube([fore[0] + 12 - bar_x[0], rib[1] + 2, rib[0] / 2 + 1.3]);
    // trigger slot through the receiver floor
    translate([0, 0, -1]) linear_extrude(trig_t / 2 + slot_side + 1) translate([slot[0], rec_bot - 30 + 8]) square([slot[1] - slot[0], 30]);
    // switch screws (left: through, nut on the switch; right: room for the nuts)
    for (h = sw_holes) translate(sw_pos + h)
      if (left) screw_hole(true, sw_screw_seat, sw_adjust);
      else hull() for (dy = [-sw_adjust, sw_adjust]) translate([0, dy, -1]) cylinder(d = nut_pass, h = 40);
    // shell screws
    for (p = screws) translate(p) screw_hole(left, shell_screw_seat);
    // rear sight dovetail across the top
    translate([sight_x_rear, 0, -1]) linear_extrude(TR + 2) dove2d(0.01);
    // grip grooves along the forearm sides
    for (i = [0 : 13]) translate([175 + i * 9, -31, TF - 1.2]) cube([2.4, 29, 5]);  // (clear of the screws)
    if (left && auto_switch) {
      translate([30, 0, -1]) cylinder(d = toggle_d, h = 40);
      translate([30, 0, cav_d + 3]) cylinder(d = toggle_seat, h = 40);
    }
  }
  // trigger pivot boss
  translate([pivot[0], pivot[1], trig_t / 2 + 0.3]) difference() {
    cylinder(d = 8, h = cav_d - trig_t / 2 - 0.3 + 0.01);
    translate([0, 0, -1]) cylinder(d = pin_boss_d, h = cav_d);
  }
}

// ---- sights (the pistol's dovetail system; the front post is part of the muzzle cap)
module dove2d(grow = 0) {
  polygon([[-dove[0] / 2 - grow, top_y - dove[2] - grow], [dove[0] / 2 + grow, top_y - dove[2] - grow],
           [dove[1] / 2 + grow, top_y + 1], [-dove[1] / 2 - grow, top_y + 1]]);
}
module across(len, profile) {
  translate([-len / 2, 0, 0]) rotate([90, 0, 90]) linear_extrude(len) polygon([for (p = profile) [p[1], p[0]]]);
}
module sight_rear() {
  w = dove[1] - 2 * dove_fit; y = sight_y;
  intersection() {
    translate([0, 0, -12]) linear_extrude(24) dove2d(-dove_fit);
    translate([-10, 0, -20]) cube([20, top_y, 40]);
  }
  across(w, [[-7, top_y], [7, top_y], [7, y + 6], [6, y + 6], [0, y], [-6, y + 6], [-7, y + 6]]);
}

// ---- barrel: one piece as designed, split into halves for printing
module barrel_whole() {
  difference() {
    union() {
      along_x(bar_x[0] + flange[0]) cylinder(r = barrel_r, h = bar_x[1] - bar_x[0] - flange[0]);
      translate([bar_x[0], -flange[1] / 2, -flange[1] / 2]) cube([flange[0], flange[1], flange[1]]);
      hull() { // the rib, chamfered on top
        translate([bar_x[0] + flange[0], barrel_r - 2, -rib[0] / 2]) cube([bar_x[1] - bar_x[0] - flange[0], 0.1, rib[0]]);
        translate([bar_x[0] + flange[0], top_y - 0.1, -rib[0] / 2 + 1]) cube([bar_x[1] - bar_x[0] - flange[0], 0.1, rib[0] - 2]);
      }
    }
    along_x(bar_x[0] - 1) cylinder(r = bore_r, h = bar_x[1] - bar_x[0]);
    along_x(bar_x[1] - spigot[0] - 1) cylinder(d = spigot[1] + 0.4, h = spigot[0] + 2);      // muzzle socket
    translate([wire_up_x, -barrel_r - 1, -2.5]) cube([8, barrel_r - bore_r + 2, 5]);     // wires in
    // rib grooves (light-gathering lines, like a vent rib)
    for (x = [bar_x[0] + 40 : 12 : bar_x[1] - 20]) translate([x, top_y - 0.8, -5]) cube([1.2, 2, 10]);
  }
}
module barrel_half(left) {
  difference() {
    intersection() {
      barrel_whole();
      translate([bar_x[0] - 1, -40, left ? 0 : -40]) cube([bar_x[1] - bar_x[0] + 2, 80, 40]);
    }
    for (x = [bar_x[0] + 50 : 100 : bar_x[1] - 30], y = [-8.3, 8.3]) translate([x, y, -6]) cylinder(d = fpin, h = 12);
  }
}

// ---- muzzle cap: laser collar at the front, 3 set screws at the laser's back end, front post
module muzzle() {
  x0 = bar_x[1];
  difference() {
    union() {
      along_x(x0) cylinder(r = barrel_r, h = muzzle_len);
      along_x(x0 - spigot[0]) cylinder(d = spigot[1], h = spigot[0] + 1);
      // rib and front post run right to the front face, so they start on the bed (printed front down)
      translate([x0, barrel_r - 2, -rib[0] / 2]) cube([muzzle_len, top_y - barrel_r + 2, rib[0]]);
      // front post: its tip 3 mm up into the rear notch's V
      translate([muzzle_x - 6, top_y - 1, -1.6]) cube([6, sight_y + 3 - top_y + 1, 3.2]);
    }
    along_x(x0 - spigot[0] - 1) cylinder(d = 7, h = spigot[0] + 2);               // wires
    // the laser goes in from the FRONT, wires first (out through the spigot), board through the slot
    // in the front hole; stand the cap face-down on a table so its front sits flush, then the screws.
    // Its front pivots in a SHORT collar (2 mm: it can tilt ~±4°), then the bore opens out at 45°
    // (prints front-down) into a chamber where the back end swings
    lx = muzzle_x;                                                                 // the brass's front
    // (the chamber's back end narrows at 45° to the wire hole, so the cap is closed behind and the
    // spigot stands on solid plastic; the laser still goes in from behind: 7 mm hole, 6.2 mm board)
    along_x(x0 + 3.7) cylinder(r = 7.2, h = lx - 6.1 - x0 - 3.7 + 0.01);
    along_x(x0 - 0.01) cylinder(r1 = 3.5, r2 = 7.2, h = 3.71);
    along_x(lx - 6.1) cylinder(r1 = 7.2, r2 = laser_d / 2, h = 4.1);
    along_x(lx - 2) cylinder(d = laser_d, h = 3);                                  // front collar
    translate([lx - 3, -board_slot[1] / 2, -board_slot[0] / 2]) cube([4, board_slot[1], board_slot[0]]);  // board slot
    // set screws (M3, threaded into the plastic), 6.2 mm back from the brass's front: an M3 tip
    // covers 5–7.5 mm, well inside the 9.6 mm brass, at 120° (none at the top)
    for (a = [60, 180, 300]) translate([lx - 6.2, 0, 0]) rotate([a, 0, 0]) rotate([-90, 0, 0]) cylinder(d = 2.6, h = barrel_r + 2);
  }
}

// ---- stock, butt pad, spacer
pad_screws = [-55, -150];         // y of the two M4 pad screws
module stock() {
  difference() {
    rext2(TS, 6) stock2d();
    // socket for the tenon (0.3 mm all round; open at the front face)
    translate([0, 0, -tenon[2] - 0.3]) linear_extrude(2 * tenon[2] + 0.6) tenon2d(0.3);
    // the two bolts, through the left wall only; heads flush in recesses wide enough for a socket
    for (t = ten_bolts) translate([ten_at(t)[0], ten_at(t)[1], 0]) {
      cylinder(d = bolt_clear, h = TS + 1);
      translate([0, 0, TS - bolt_recess[1]]) cylinder(d = bolt_recess[0], h = bolt_recess[1] + 1);
    }
    // pad screws
    for (y = pad_screws) translate([-stock_len - 1, y, 0]) rotate([0, 90, 0]) cylinder(d = pilot4, h = 36);
  }
}
butt = [sight_y - 55, sight_y - 55 - 134];   // butt top, bottom
module butt2d() { rounded(6) translate([-TS, butt[1]]) square([2 * TS, butt[0] - butt[1]]); } // (u = z, v = y)
module slab(t, pad) { // in the butt's plane, from x = 0 back to -t
  difference() {
    rotate([0, -90, 0]) rext(t, pad ? 3 : 0.01) butt2d();
    for (y = pad_screws) translate([1, y, 0]) rotate([0, -90, 0]) {
      cylinder(d = clear4, h = t + 2);
      if (pad) translate([0, 0, t - 3]) cylinder(d1 = clear4, d2 = 9, h = 3.01);
    }
    if (pad) for (y = [butt[1] + 14 : 9 : butt[0] - 10]) translate([-t - 1, y, -TS]) cube([1.8, 2.5, 2 * TS]); // grip lines
  }
}

// ---- previews
module ghosts() {
  %translate([sw_pos[0], sw_pos[1], -sw[2] / 2]) cube(sw);
  %translate([fcav[0] + 8, fcav[1] + 1, -batt[2] / 2]) cube([batt[1], batt[0], batt[2]]);
  %along_x(muzzle_x - 14) cylinder(d = 6, h = 14);
}
module assembled(spacer = true) {
  color("sienna") action_half(true);
  color("peru") mirror([0, 0, 1]) action_half(false);
  color("dimgray") { barrel_half(true); barrel_half(false); muzzle(); translate([sight_x_rear, 0, 0]) sight_rear(); }
  color("dimgray") translate([0, 0, -trig_t / 2]) trigger();
  color("saddlebrown") stock();
  bx = -stock_len - (spacer ? spacer_t : 0);
  if (spacer) color("black") translate([-stock_len, 0, 0]) slab(spacer_t, false);
  color("black") translate([bx, 0, 0]) slab(pad_t, true);
}

// ---- print orientations
if (part == "action_left") translate([0, 0, TF]) rotate([180, 0, 0]) action_half(true);
else if (part == "action_right") translate([0, 0, TF]) mirror([0, 0, 1]) action_half(false);
else if (part == "barrel_left") barrel_half(true);
else if (part == "barrel_right") rotate([180, 0, 0]) barrel_half(false);
else if (part == "muzzle") translate([0, 0, muzzle_x]) rotate([0, 90, 0]) muzzle();  // front face down
else if (part == "stock") translate([0, 0, TS]) stock();
else if (part == "butt_pad") rotate([0, 90, 0]) slab(pad_t, true);
else if (part == "spacer") rotate([0, 90, 0]) slab(spacer_t, false);
else if (part == "trigger") trigger();
else if (part == "sight_rear") translate([0, 0, dove[2] - dove_fit - top_y]) rotate([90, 0, 0]) sight_rear();
else if (part == "open") { action_half(true); translate([0, 0, -trig_t / 2]) color("orange") trigger(); barrel_half(true); ghosts(); }
else assembled();
