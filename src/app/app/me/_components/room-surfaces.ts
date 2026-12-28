// What Mini Josh's world is made of. The models come out of Blender as flat
// colours; this gives each named material a surface: wood grain, woven rug and
// bedding, knit, plaster, grass, fur. It is drawn in the shader (no picture
// files to download) and fades out before it gets finer than the screen can
// show, so it never shimmers from far away.

import * as THREE from "three";

type Kind = "wood" | "weave" | "rug" | "cord" | "denim" | "plaster" | "grass" | "fur" | "leaf" | "paper" | "ground" | "skin" | "hair" | "wool" | "water";

const KIND_ID: Record<Kind, number> = {
  wood: 1, weave: 2, rug: 3, cord: 4, denim: 5, plaster: 6, grass: 7, fur: 8, leaf: 9, paper: 10, ground: 11, skin: 12, hair: 13, wool: 14, water: 15,
};

/** Material name (set in Blender) to surface. Anything not named stays smooth. */
const SURFACES: Record<string, Kind> = {
  wood: "wood", wood_d: "wood", plank: "wood", plank2: "wood", base: "wood", pine: "wood", peg: "wood", trunk: "wood", hammer_wood: "wood", boxc: "paper",
  sheet: "weave", sheet2: "weave", pillow: "weave", throw: "weave", bed_cushion: "weave", cushion: "wool", bean: "wool", bean_seam: "wool", headboard_pad: "weave",
  curtain: "weave", cloth: "wool", cloth2: "wool", felt: "weave", blue: "wool", lampshade: "weave", carpet: "weave", carpet2: "weave", hoodie: "wool", ana_top: "wool", ana_top_d: "wool",
  rug: "rug", rug2: "rug",
  card: "paper", card_dark: "paper", gift_paper: "paper", blanket: "wool", blanket_edge: "wool",
  jacket: "wool", cord: "cord", knit: "cord", knit_d: "cord", jeans: "denim", cuff: "denim", ana_pants: "denim", ana_pants_d: "denim",
  wall: "plaster", wall2: "plaster", owall: "plaster", owall2: "plaster", house2: "plaster", house3: "plaster", brick: "plaster",
  grass: "grass", grass2: "grass", soil: "ground", path: "ground", road: "ground", curb: "ground", stone: "ground", stone_d: "ground", sand: "ground", water: "water",
  sofa: "wool", sofa_d: "wool", felt_d: "weave", office_rug: "rug", office_rug2: "rug", office_rug3: "weave", office_rug4: "weave", tennis: "wool",
  fur: "fur", fur_l: "fur", fur_tan: "fur", fur_d: "fur", fur_muzzle: "fur",
  leaf: "leaf", leaf_d: "leaf", wilt: "leaf",
  skin: "skin", skin_d: "skin", ana_skin: "skin", ana_skin_d: "skin",
  hair: "hair", ana_hair: "hair",
  // The apartment.
  wallw: "plaster", wallw2: "plaster", lvp: "wood", lvp2: "wood", oak: "wood", oak2: "wood", cab: "wood", cab_d: "wood",
  bcarpet: "wool", stair_carpet: "wool", bd_rug: "rug", bd_rug2: "rug", kt_runner: "weave", canvas: "weave", sofa_pillow: "weave",
  towel: "wool", towel2: "wool", area_rug: "weave", area_rug_edge: "weave", door_mat: "wool", door_mat_l: "wool", front_door: "wood", front_door_l: "wood",
};

const NOISE = /* glsl */ `
float sHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sHash(i), sHash(i + vec3(1, 0, 0)), f.x), mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), f.x), mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// How much of a pattern repeating every 1/freq units is still wide enough to see (1 near, 0 far).
float sSeen(float freq) { return 1.0 - smoothstep(0.25, 0.6, vDetailWidth * freq); }
// The two axes that lie in the surface, so a weave runs along it and not through it.
vec2 sFace(vec3 p, vec3 n) { vec3 a = abs(n); return a.x > a.y && a.x > a.z ? p.yz : a.y > a.z ? p.xz : p.xy; }
`;

/** Tone (multiplies the colour) and height (tilts the light) for one surface. */
const PATTERN: Record<Kind, string> = {
  wood: `
    vec3 q = vec3(p.x * 0.55, p.y * 3.2, p.z * 3.2) + vDetail.w * 31.0;
    float warp = sNoise(q) * 1.7 + sNoise(q * 2.1) * 0.6;
    float ring = 0.5 + 0.5 * sin((p.y + p.z) * 9.0 + warp * 7.0 + vDetail.w * 20.0);
    float fine = sNoise(vec3(p.x * 4.0, p.y * 46.0, p.z * 46.0));
    tone = 1.0 + (0.5 - ring) * 0.17 + (fine - 0.5) * 0.16 * sSeen(23.0) + (vDetail.w - 0.5) * 0.16;
    warm = (ring - 0.5) * 0.05;
    high = (fine * 0.004) * sSeen(23.0);`,
  weave: `
    vec2 q = sFace(p, vDetailNormal) * 62.0;
    float over = sin(q.x) * sin(q.y);
    tone = 1.0 + over * 0.07 * sSeen(16.0) + (sNoise(p * 7.0) - 0.5) * 0.09;
    high = over * 0.0035 * sSeen(16.0) + sNoise(p * 3.0) * 0.018;`,
  rug: `
    float r = length(vec2(p.x, p.z * 1.25)) * 40.0;
    float braid = sin(r) ;
    float twist = sin(atan(p.z * 1.25, p.x) * floor(r / 6.2831 + 0.25) * 7.0 + floor(r / 6.2831 + 0.25) * 2.0);
    tone = 1.0 + (braid * 0.12 + twist * 0.05) * sSeen(8.0) + (sNoise(p * 5.0) - 0.5) * 0.12;
    high = (abs(braid) * 0.008 + twist * 0.003) * sSeen(8.0);`,
  cord: `
    float rib = sin((p.x + p.z * 0.35) * 95.0);
    tone = 1.0 + rib * 0.10 * sSeen(18.0);
    high = rib * 0.0035 * sSeen(18.0);`,
  denim: `
    vec2 q = sFace(p, vDetailNormal);
    float twill = sin((q.x + q.y) * 105.0);
    tone = 1.0 + twill * 0.035 * sSeen(20.0) + (sNoise(p * 5.0) - 0.5) * 0.10 + (sNoise(p * 60.0) - 0.5) * 0.10 * sSeen(30.0);
    high = twill * 0.0016 * sSeen(20.0) + sNoise(p * 4.0) * 0.012;`,
  plaster: `
    float big = sNoise(p * 0.7) * 0.6 + sNoise(p * 1.9) * 0.4;
    tone = 1.0 + (big - 0.5) * 0.07;
    high = sNoise(p * 9.0) * 0.006 * sSeen(9.0) + sNoise(p * 26.0) * 0.0018 * sSeen(26.0);`,
  grass: `
    float blade = sNoise(vec3(p.x * 34.0, p.y * 4.0, p.z * 34.0));
    float patchy = sNoise(p * 1.3);
    tone = 1.0 + (blade - 0.5) * 0.34 * sSeen(17.0) + (patchy - 0.5) * 0.26;
    warm = (patchy - 0.5) * 0.10;
    high = blade * 0.012 * sSeen(17.0);`,
  fur: `
    float hairs = sNoise(vec3(p.x * 60.0, p.y * 60.0, p.z * 11.0));
    tone = 1.0 + (hairs - 0.5) * 0.4 * sSeen(30.0);
    high = hairs * 0.006 * sSeen(30.0);`,
  leaf: `
    tone = 1.0 + (sNoise(p * 4.0) - 0.5) * 0.24 + (sNoise(p * 22.0) - 0.5) * 0.12 * sSeen(22.0);
    high = sNoise(p * 9.0) * 0.012 * sSeen(9.0);`,
  paper: `
    tone = 1.0 + (sNoise(p * vec3(3.0, 30.0, 3.0)) - 0.5) * 0.08 * sSeen(30.0);`,
  ground: `
    float grit = sNoise(p * 38.0);
    tone = 1.0 + (grit - 0.5) * 0.24 * sSeen(38.0) + (sNoise(p * 1.7) - 0.5) * 0.14;
    high = grit * 0.005 * sSeen(38.0);`,
  wool: `
    float fuzz = sNoise(p * 34.0) * 0.6 + sNoise(p * 71.0) * 0.4;
    tone = 1.0 + (fuzz - 0.5) * 0.16 * sSeen(34.0) + (sNoise(p * 4.0) - 0.5) * 0.10;
    high = fuzz * 0.0028 * sSeen(34.0) + sNoise(p * 3.5) * 0.012;`,
  water: `
    // Light lines like the ones on the bottom of a pool.
    vec2 q = p.xz * 2.6 + vec2(sNoise(p * 2.1), sNoise(p * 2.1 + 7.0)) * 1.6;
    float net = abs(sNoise(vec3(q.x, 0.0, q.y)) - 0.5) + abs(sNoise(vec3(q.x * 1.9 + 4.0, 3.0, q.y * 1.9)) - 0.5) * 0.5;
    tone = 0.94 + (1.0 - smoothstep(0.0, 0.16, net)) * 0.3;
    high = sNoise(p * 4.0) * 0.01;`,
  skin: `
    tone = 1.0 + (sNoise(p * 2.2) - 0.5) * 0.03;`,
  hair: `
    float strand = sNoise(vec3(p.x * 13.0, p.y * 1.6, p.z * 4.0));
    tone = 1.0 + (strand - 0.5) * 0.35;`,
};

const textured = new WeakSet<THREE.Material>();

/** Teach one material its surface. */
function dress(material: THREE.MeshStandardMaterial, kind: Kind) {
  if (textured.has(material)) return;
  textured.add(material);
  const prior = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prior?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 detail;\nattribute vec3 detailNormal;\nvarying vec4 vDetail;\nvarying vec3 vDetailNormal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDetail = detail;\nvDetailNormal = detailNormal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vDetail;\nvarying vec3 vDetailNormal;\nfloat vDetailWidth;\n${NOISE}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float high = 0.0;
        {
          vec3 p = vDetail.xyz;
          vDetailWidth = length(fwidth(p));
          float tone = 1.0;
          float warm = 0.0;
          ${PATTERN[kind]}
          diffuseColor.rgb *= tone * vec3(1.0 + warm, 1.0, 1.0 - warm);
        }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          // Bump from the height's slope across the screen.
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          // Capped: where a weave turns a corner its height jumps, which would leave dark specks.
          float most = vDetailWidth * 0.35;
          vec3 slope = sign(det) * (clamp(dFdx(high), -most, most) * r1 + clamp(dFdy(high), -most, most) * r2);
          normal = normalize(abs(det) * normal - slope);
        }`,
      );
    if (kind === "skin")
      // Light glows through skin a little where it turns away.
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.30, 0.07, 0.03) * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.0);`,
      );
  };
  material.customProgramCacheKey = () => `surface-${KIND_ID[kind]}`;
  material.needsUpdate = true;
}

/**
 * Where each point of a mesh sits on its own piece, in room units: grain runs
 * along the piece's longest side, rugs are measured from their middle, and
 * every piece gets its own number (w) so no two planks match.
 */
function measure(mesh: THREE.Mesh, kind: Kind, seed: number) {
  const g = mesh.geometry;
  if (g.getAttribute("detail")) return;
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  if (!pos) return;
  const s = mesh.getWorldScale(new THREE.Vector3());
  g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new THREE.Vector3()).multiply(s);
  const mid = g.boundingBox!.getCenter(new THREE.Vector3());
  const order: Array<0 | 1 | 2> = [0, 1, 2];
  if (kind === "wood") order.sort((a, b) => size.getComponent(b) - size.getComponent(a));
  const out = new Float32Array(pos.count * 4);
  const outN = new Float32Array(pos.count * 3);
  const w = ((Math.sin(seed * 127.1) * 43758.5453) % 1 + 1) % 1;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).sub(mid).multiply(s);
    if (nor) n.fromBufferAttribute(nor, i);
    for (let k = 0; k < 3; k++) {
      out[i * 4 + k] = v.getComponent(order[k]!);
      outN[i * 3 + k] = n.getComponent(order[k]!);
    }
    out[i * 4 + 3] = w;
  }
  g.setAttribute("detail", new THREE.BufferAttribute(out, 4));
  g.setAttribute("detailNormal", new THREE.BufferAttribute(outN, 3));
}

/** Give every named material under `root` its surface. */
export function dressSurfaces(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  let seed = 1;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshPhysicalMaterial;
    // The exported cloth sheen reads as white dust on every edge.
    if (material.sheen) material.sheen *= 0.25;
    const kind = SURFACES[material.name];
    if (!kind) return;
    measure(mesh, kind, seed++);
    dress(material, kind);
  });
}
