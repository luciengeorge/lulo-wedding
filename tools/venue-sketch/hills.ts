import { blobs, curve, curves, draw, ellipse } from "./hand.ts";

const olive = "#78823f";
const sage = "#8b967b";
const earth = "#bd8754";
const ink = "#5b523b";

// A couple of broken passes with a wet brush. Leave the paper showing through.
function wash(colour: string, opacity: number, d: string) {
  return `<path fill="${colour}" opacity="${opacity}" stroke="none" d="${d}"/>`;
}

function crown(seed: number) {
  const boughs = [
    [-3, -96, 17],
    [-14, -84, 16],
    [13, -81, 19],
    [-23, -69, 21],
    [5, -65, 17],
    [29, -59, 18],
    [-11, -48, 23],
    [-34, -53, 18],
    [16, -41, 18],
  ];
  const trunk = curve([1, 0, -1, -24, 1, -44, -3, -91], "near", 1.4);
  const limbs = curves(
    boughs.map(([u, v]) => [0, v + 18, u * 0.6, v + 11, u, v]),
    "mid",
    1,
  );
  const marks = boughs.map(([u, v, r]) => blobs([ellipse(u, v, r, 6)], "mid", 5));
  const needles = boughs.map(([u, v, r]) => {
    const row = [];
    for (let i = 0; i < 15; i++) row.push(u + (i / 7 - 1) * r, v + (i % 2 ? 2 : -4));
    return row;
  });
  const [shade] = draw([blobs(needles, "mid", 6)], seed + 2);
  const [stem, branches, ...leaves] = draw([trunk, limbs, ...marks], seed);
  const paint = leaves.map((d, i) => wash(i % 3 ? olive : sage, 0.59, d)).join("");
  return `<g id="cedar-${seed}" stroke="${ink}">
    <path d="${stem}${branches}" stroke-width="1.8"/>${paint}
    <path d="${shade}" stroke-width="1.25" opacity=".53"/>
    <path d="${leaves.join("")}" stroke-width=".85" opacity=".6"/></g>`;
}

function verge(x: number, y: number, seed: number) {
  const stems = [];
  const petals = [];
  for (let i = 0; i < 13; i++) {
    const t = i * 2.4 + seed;
    const base = x + i * 6;
    const tip = base + 9 * Math.sin(t);
    const top = y - 14 - 11 * Math.cos(t * 0.6);
    stems.push([base, y, base + 1, (top + y) / 2, tip, top]);
    if (i % 3 === 1) petals.push(ellipse(tip, top, 3.2, 2.3));
  }
  const [grass, flowers] = draw([curves(stems, "far", 2), blobs(petals, "near", 2)], seed);
  return `<path stroke="${olive}" d="${grass}"/>${wash("#b3312e", 0.75, flowers)}`;
}

export function foothills(left: boolean, wide: boolean) {
  const seed = left ? 63 : 27;
  const foot = left ? 330 : 310;
  const skyline = left ? 394 : 333;
  const edge = wide ? 575 : 411;
  const ridge = wide
    ? [365, skyline - 46, edge, skyline - (left ? 118 : 97), 340, skyline + 9]
    : [290, skyline - 18, 256, skyline + 12];
  const paint = draw(
    [
      curve([0, skyline, 152, skyline + 2, 245, skyline - 5, ...ridge, 175, skyline + 46, 0, skyline + 90], "far", 7),
      curve([0, 533, 170, 576, 232, 630, 290, 693, edge, 766, 274, 716, 155, 689, 0, 642], "mid", 12),
      curve([0, 740, 128, 754, 218, 807, 296, 844, edge, 897, 336, 897, 110, 881, 0, 918], "mid", 11),
      curve([0, 879, 220, 897, 332, 919, edge, 928, 313, 933, 0, 930], "near", 6),
    ],
    seed,
  );
  const cedar = (x: number, y: number, size: number, reverse = false) =>
    `<use href="#cedar-${reverse ? 2 : 1}" opacity=".82" transform="translate(${x} ${y}) scale(${reverse ? -size : size} ${size})"/>`;
  const trees = left
    ? cedar(124, 800, 1.48) + cedar(182, 817, 0.88, true) + cedar(229, 832, 1.16)
    : cedar(136, 789, 0.99, true) + cedar(197, 821, 1.69) + cedar(254, 842, 0.74, true);
  const grove = wide ? cedar(465, 904, left ? 1.24 : 0.87, true) + cedar(533, 903, left ? 0.76 : 1.52) : "";
  const [bank, traces] = draw(
    [
      curve([0, 770, 160, 803, 218, 835, 288, 839], "far", 3),
      curves(
        [
          [112, 897, 147, 893, 181, 895],
          [224, 898, 245, 900, 256, 899],
          [389, 905, 480, 904, edge, 908],
        ],
        "mid",
        1.8,
      ),
    ],
    seed,
  );
  const transform = left ? "" : "translate(640 0) scale(-1 1)";
  return `<g transform="${transform}">
    <defs>${crown(1)}${crown(2)}</defs>
    ${wash(earth, 0.11, paint[0])}${wash(sage, 0.13, paint[1])}
    ${wash(olive, 0.11, paint[2])}${wash(earth, 0.14, paint[3])}
    <path d="${bank}${traces}" stroke="${ink}" opacity=".64"/>
    ${trees}${grove}
    ${verge(wide ? 145 : 217, wide ? 892 : 855, seed)}${wide ? verge(417, 922, seed + 2) : ""}
    ${wash(ink, 0.15, `M${foot - 76} 931q61 -8 136 -1q-56 5 -136 1`)}
  </g>`;
}
