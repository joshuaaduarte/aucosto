// The camera and film for Mini Josh's world. Draws the scene once into an
// off-screen picture that also keeps depth, then finishes it: soft contact
// shadows where things meet (from the depth), a little glow round lamps and
// screens, and a colour finish that keeps the paint colours true instead of
// bleaching them. The background stays see-through, as before.
//
// Everything runs at the size of the room on the page (a phone draws about
// 700 x 700), with the shadow and glow steps at half and quarter size. If a
// device can't draw it (no float targets, or the depth comes back empty) it
// quietly falls back to the plain render.

import * as THREE from "three";

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const AO = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 invProj;
uniform vec2 texel;
uniform float scale; // pixels per room unit at distance 1
uniform float radius;
const int TAPS = 14;
vec3 at(vec2 uv) {
  vec4 p = invProj * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  float d = texture2D(tDepth, vUv).x;
  if (d >= 1.0) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }
  vec3 p = at(vUv);
  // Facing, from whichever neighbour is on the same surface.
  vec3 r = at(vUv + vec2(texel.x, 0.0)) - p, l = p - at(vUv - vec2(texel.x, 0.0));
  vec3 u = at(vUv + vec2(0.0, texel.y)) - p, b = p - at(vUv - vec2(0.0, texel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float reach = radius * scale / -p.z;
  float sum = 0.0;
  float r2 = radius * radius;
  for (int i = 0; i < TAPS; i++) {
    float k = (float(i) + 0.5) / float(TAPS);
    float a = k * 6.2831853 * 5.0 + spin;
    vec3 v = at(vUv + vec2(cos(a), sin(a)) * k * reach * texel) - p;
    float vv = dot(v, v);
    float vn = dot(v, n) - 0.025;
    float f = max(r2 - vv, 0.0) / r2;
    sum += f * f * max(vn / (sqrt(vv) + 0.04), 0.0);
  }
  float ao = clamp(1.0 - 2.6 * sum / float(TAPS), 0.0, 1.0);
  // Distance goes along for the blur, so shadows don't smear across edges.
  gl_FragColor = vec4(ao, clamp(-p.z / 200.0, 0.0, 1.0), 0.0, 1.0);
}`;

const AO_BLUR = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tAo;
uniform vec2 dir;
void main() {
  vec2 c = texture2D(tAo, vUv).xy;
  float sum = c.x * 0.2, w = 0.2;
  for (int i = -4; i <= 4; i++) {
    if (i == 0) continue;
    vec2 s = texture2D(tAo, vUv + dir * float(i)).xy;
    float k = exp(-float(i * i) * 0.09) * 0.2 * max(0.0, 1.0 - abs(s.y - c.y) * 200.0 / 0.35);
    sum += s.x * k; w += k;
  }
  gl_FragColor = vec4(sum / w, c.y, 0.0, 1.0);
}`;

const BRIGHT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene;
uniform vec2 texel;
void main() {
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) c += min(texture2D(tScene, vUv + vec2(float(x), float(y)) * texel * 1.5).rgb, vec3(6.0));
  c /= 9.0;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(0.95, 2.2, l), 1.0);
}`;

const BLUR = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tIn;
uniform vec2 dir;
void main() {
  vec3 c = texture2D(tIn, vUv).rgb * 0.16;
  for (int i = 1; i <= 6; i++) {
    float k = 0.16 * exp(-float(i * i) * 0.07);
    c += (texture2D(tIn, vUv + dir * float(i)).rgb + texture2D(tIn, vUv - dir * float(i)).rgb) * k;
  }
  gl_FragColor = vec4(c / 1.75, 1.0);
}`;

const FINISH = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tAo;
uniform sampler2D tGlow;
uniform float exposure;
uniform float shade;
uniform float glow;
uniform float vibrance;
uniform float mirror;
// Khronos PBR Neutral: colours stay as painted until they get near white.
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= offset;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.72) return c;
  float d = 1.0 - 0.72;
  float newPeak = 1.0 - d * d / (peak + d - 0.72);
  c *= newPeak / peak;
  float g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
  return mix(c, vec3(newPeak), g);
}
void main() {
  vec2 at = vec2(mix(vUv.x, 1.0 - vUv.x, mirror), vUv.y);
  vec4 s = texture2D(tScene, at);
  vec3 c = s.a > 0.0 ? s.rgb / s.a : vec3(0.0);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float ao = mix(1.0, texture2D(tAo, at).x, shade * (1.0 - smoothstep(1.0, 2.0, lum)));
  // Corners go warm and deep, not grey.
  c *= pow(vec3(ao), vec3(0.92, 1.12, 1.22));
  vec3 g = texture2D(tGlow, at).rgb * glow;
  c = neutral((c + g) * exposure);
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(y), c, vibrance);
  c = clamp(c, 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // A gentle S: deeper darks, same whites.
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  // Breaks up banding on the walls.
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  gl_FragColor = vec4(c * s.a, s.a);
}`;

export type Finish = { exposure: number; shade: number; glow: number; vibrance: number };

export class RoomPicture {
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private stage = new THREE.Scene();
  private eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private shot: THREE.WebGLRenderTarget;
  private ao: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private glow: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private mats: Record<"ao" | "aoBlur" | "bright" | "blur" | "finish", THREE.ShaderMaterial>;
  private plain: boolean;
  private checked = false;
  private filmed = false;
  private mirror = false;
  private scale = 1;

  constructor(private renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    this.plain = !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.shot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture });
    this.ao = [new THREE.WebGLRenderTarget(1, 1, half), new THREE.WebGLRenderTarget(1, 1, half)];
    this.glow = [new THREE.WebGLRenderTarget(1, 1, half), new THREE.WebGLRenderTarget(1, 1, half)];
    const make = (fragmentShader: string, uniforms: Record<string, unknown>) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
        toneMapped: false,
      });
    this.mats = {
      ao: make(AO, { tDepth: depthTexture, invProj: new THREE.Matrix4(), texel: new THREE.Vector2(), scale: 1, radius: 0.95 }),
      aoBlur: make(AO_BLUR, { tAo: null, dir: new THREE.Vector2() }),
      bright: make(BRIGHT, { tScene: this.shot.texture, texel: new THREE.Vector2() }),
      blur: make(BLUR, { tIn: null, dir: new THREE.Vector2() }),
      finish: make(FINISH, { tScene: this.shot.texture, tAo: this.ao[0].texture, tGlow: this.glow[0].texture, exposure: 1, shade: 1, glow: 0.35, vibrance: 1, mirror: 0 }),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats.finish);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
    this.resize();
  }

  setFinish(finish: Finish) {
    for (const [name, value] of Object.entries(finish)) this.mats.finish.uniforms[name]!.value = value;
  }

  /** Show it left for right (his home; see HOME_PLAN). `render` with the same value until it changes. */
  setMirror(on: boolean) {
    this.mats.finish.uniforms.mirror!.value = on ? 1 : 0;
    this.mirror = on;
  }

  /** The plain picture is turned by the page instead of the film step. */
  get turnedByPage() {
    return this.plain && this.mirror;
  }

  /**
   * Make the shaders for what's about to be drawn without holding up the page
   * (`into` = the scene whose lights fall on it, when it isn't in it yet).
   */
  async prepare(what: THREE.Object3D, camera: THREE.Camera, into?: THREE.Scene) {
    const before = this.renderer.getRenderTarget();
    // A shader depends on where it draws to.
    this.renderer.setRenderTarget(this.plain ? null : this.shot);
    const made = this.renderer.compileAsync(what, camera, into ?? null);
    const film = this.filmed
      ? []
      : Object.values(this.mats).map((mat) => {
          this.quad.material = mat;
          return this.renderer.compileAsync(this.stage, this.eye);
        });
    this.filmed = true;
    this.renderer.setRenderTarget(before);
    await Promise.all([made, ...film]);
  }

  /** Draw smaller than the canvas and stretch it: keeps a slow graphics card quick while the view moves. */
  setScale(scale: number) {
    if (scale === this.scale || this.plain) return;
    this.scale = scale;
    this.resize();
  }

  /** Match the canvas (call after the renderer's size changes). */
  resize() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const at = (k: number): [number, number] => [size.x, size.y].map((v) => Math.max(1, Math.round((v * this.scale) / k))) as [number, number];
    this.shot.setSize(...at(1));
    for (const t of this.ao) t.setSize(...at(2));
    for (const t of this.glow) t.setSize(...at(4));
  }

  private pass(key: keyof RoomPicture["mats"], to: THREE.WebGLRenderTarget | null) {
    this.quad.material = this.mats[key];
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.eye);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const { renderer, mats, ao, glow } = this;
    renderer.domElement.style.transform = this.turnedByPage ? "scaleX(-1)" : "";
    if (this.plain) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.setRenderTarget(this.shot);
    renderer.render(scene, camera);

    const u = (key: keyof RoomPicture["mats"], name: string) => mats[key].uniforms[name] as THREE.IUniform;
    const [w, h] = [ao[0].width, ao[0].height];
    u("ao", "invProj").value.copy(camera.projectionMatrixInverse);
    u("ao", "texel").value.set(1 / w, 1 / h);
    u("ao", "scale").value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.pass("ao", ao[0]);
    if (!this.checked) this.check();
    u("aoBlur", "tAo").value = ao[0].texture;
    u("aoBlur", "dir").value.set(1 / w, 0);
    this.pass("aoBlur", ao[1]);
    u("aoBlur", "tAo").value = ao[1].texture;
    u("aoBlur", "dir").value.set(0, 1 / h);
    this.pass("aoBlur", ao[0]);

    u("bright", "texel").value.set(1 / this.shot.width, 1 / this.shot.height);
    this.pass("bright", glow[0]);
    u("blur", "tIn").value = glow[0].texture;
    u("blur", "dir").value.set(1.3 / glow[0].width, 0);
    this.pass("blur", glow[1]);
    u("blur", "tIn").value = glow[1].texture;
    u("blur", "dir").value.set(0, 1.3 / glow[0].height);
    this.pass("blur", glow[0]);

    this.pass("finish", null);
    if (this.plain) this.render(scene, camera);
  }

  /**
   * Once: a device that can't read depth back shows all-black shading, so go
   * plain there. Looked at through a tiny ordinary target, which every device
   * can read (reading float targets back is not guaranteed on phones).
   */
  private check() {
    this.checked = true;
    const probe = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: false });
    const px = new Uint8Array(8 * 8 * 4);
    this.pass("ao", probe);
    this.renderer.readRenderTargetPixels(probe, 0, 0, 8, 8, px);
    probe.dispose();
    if (!px.some((v, i) => i % 4 === 0 && v > 12)) this.plain = true;
  }

  dispose() {
    for (const t of [this.shot, ...this.ao, ...this.glow]) t.dispose();
    this.shot.depthTexture?.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
  }
}
