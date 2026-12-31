// Yet to Come: one night, five places, one way of travelling (the clock).
// room -> road (Past) -> street (Present) -> works (Yet to Come) -> stone -> the same room, by day.
import * as T from 'three';
import gsap from 'gsap';
T.ColorManagement.enabled = false;
const $ = id => document.getElementById(id), TAU = Math.PI * 2;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 600;
const mix = (a, b, k) => a + (b - a) * k;

// One set of numbers drives everything. GSAP is the only thing that changes it.
const START = { zoom: 0, spin: 0, iris: 0, travel: 0, lamp: 0, ghost: 0, veil: 1, race: 0, place: 0, road: 0, street: 0, still: 0, day: 0, into: 0, burst: 0, pull: 1, snuff: 0, wake: 0, hood: 0, crackd: 0, hands: 0 };
const s = { ...START };
let W = 1, H = 1, tall = false; const stage = $('stage');

const gl = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
gl.outputColorSpace = T.LinearSRGBColorSpace;
gl.autoClear = true; gl.setClearColor(0, 1);
const target = samples => new T.WebGLRenderTarget(2, 2, { samples });
const rtA = target(4), rtB = target(4), rtP = target(0);   // the road, street and stone have no hard model edges, so they skip the extra samples

/* ---------- materials ---------- */
// Unpacked away from the page's own thread, so scrolling never waits for a drawing. Older browsers use the plain loader.
const picture = async (url, flipY) => {
  try {
    const t = new T.Texture(await createImageBitmap(await (await fetch(url)).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none', ...(flipY && { imageOrientation: 'flipY' }) }));
    t.needsUpdate = true; return t;
  } catch { return new T.TextureLoader().loadAsync(url); }
};
const load = async (n, aniso = 4) => {
  const t = await picture(`/art/${n}.webp`, n !== 'dial');
  t.colorSpace = T.NoColorSpace; t.anisotropy = aniso; t.premultiplyAlpha = true; if (n === 'dial') { t.flipY = false; t.needsUpdate = true; } return t;
};
// The drawings are shown exactly as drawn. Light only decides how much of them can be seen.
const lampA = { value: new T.Vector4(0, 0, 0, 1) }, lampB = { value: new T.Vector4(0, 0, 0, 1) };
const art = (map, lamp, dim = 1, extra = {}) => new T.ShaderMaterial({
  uniforms: { map: { value: map }, lamp, dim: { value: dim }, seen: { value: 1 }, flip: { value: 0 }, close: { value: 0 }, ...extra },
  transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
  vertexShader: `varying vec2 v;varying vec3 w;varying float d;void main(){v=uv;vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;vec4 e=viewMatrix*p;d=-e.z;gl_Position=projectionMatrix*e;}`,
  fragmentShader: `varying vec2 v;varying vec3 w;varying float d;uniform sampler2D map;uniform vec4 lamp;uniform float dim,seen,flip,close;
  void main(){vec2 u=v;if(flip>.5)u.x=1.-u.x;vec4 c=texture2D(map,u);
  float l=lamp.w>=1e3?1.:1.-smoothstep(lamp.w*.45,lamp.w,distance(w.xy,lamp.xy));
  float near=close>.5?1.:smoothstep(1.2,4.5,d);gl_FragColor=vec4(c.rgb*l*dim*seen,c.a*seen)*near;}`
});
// The clock model, drawn as white ink. Line spacing follows the screen, so it stays engraved at any size.
const ringsA = { value: 0 }, ringsB = { value: 1 };
const ink = (map, kind, glow, rings) => new T.ShaderMaterial({
  uniforms: { map: { value: map }, kind: { value: kind }, glow, rings }, side: T.DoubleSide,
  vertexShader: `varying vec2 v;varying vec3 p,n,e;void main(){v=uv;p=position;n=normalize(mat3(modelMatrix)*normal);vec4 q=modelMatrix*vec4(position,1.);e=normalize(cameraPosition-q.xyz);gl_Position=projectionMatrix*viewMatrix*q;}`,
  fragmentShader: `varying vec2 v;varying vec3 p,n,e;uniform sampler2D map;uniform float kind,glow,rings;
  float ln(float u,float t){float k=abs(fract(u)-.5)*2.,a=fwidth(u)*1.6;return smoothstep(1.-t-a,1.-t+a,k);}
  float lines(float q,float px,float t){float o=log2(max(fwidth(q),1e-5)*px),b=exp2(floor(o));return mix(ln(q/b,t),ln(q/(b*2.),t),fract(o));}
  void main(){vec3 N=normalize(n);if(!gl_FrontFacing)N=-N;vec3 L=normalize(vec3(.55,.75,.6));
  float dif=max(dot(N,L),0.),sp=pow(max(dot(reflect(-L,N),normalize(e)),0.),9.);
  float r=length(p.xy),a=atan(p.y,p.x),b=texture2D(map,v).r;float o;
  if(kind>.5){o=lines(p.x*.8+p.y*.6,5.,.04+sp*.5+dif*.08)*.8;float rim=1.-abs(dot(N,normalize(e)));o=max(o,smoothstep(.55,.9,rim)*.8);}
  else{float dial=smoothstep(.45,.8,b)*step(.6,abs(N.z));
    float shade=mix(.74,.5,smoothstep(40.,140.,r))+.1*dot(normalize(p.xy+.001),vec2(-.6,.75))*smoothstep(20.,120.,r);
    float face=max(lines(r+sin(a*7.)*.5,4.2,shade),mix(.72,.34,smoothstep(.06,.45,fwidth(r)))*shade);
    float metal=lines(r*1.0+p.z*1.4,4.6,clamp(.03+dif*.62+sp*.7,0.,.92));
    // at rest: a pale face, minute marks and a dark turned frame
    float w=fwidth(r)+1e-4,ang=a/6.2831853*60.,near=abs(fract(ang+.5)-.5)*6.2831853/60.*r,five=step(abs(fract(ang/5.+.5)-.5)*5.,.5);
    float mark=(1.-smoothstep(mix(.35,1.,five)-w*.5,mix(.35,1.,five)+w*.5,near))*smoothstep(122.-w,122.+w,r)*(1.-smoothstep(128.-w,128.+w,r));
    float plain=(.9-.2*smoothstep(70.,150.,r))*(1.-.92*mark);
    face=mix(plain,face,rings);metal=mix(clamp(.03+dif*.2+sp*.95,0.,.95),metal,rings);
    metal*=1.-step(r,138.)*step(.6,abs(N.z))*.94;o=mix(metal,face*glow,dial);}
  gl_FragColor=vec4(vec3(.93,.96,1.)*o,1.);}`
});

/* ---------- the clock ---------- */
const glowA = { value: 1 }, glowB = { value: 1 };
function clock(data, map, glow, rings) {
  const g = new T.Group(), inner = new T.Group(); inner.rotation.y = Math.PI; g.add(inner);
  const part = (d, k) => { const b = new T.BufferGeometry();
    b.setAttribute('position', new T.Float32BufferAttribute(d.p, 3)); b.setAttribute('normal', new T.Float32BufferAttribute(d.n, 3));
    b.setAttribute('uv', new T.Float32BufferAttribute(d.u, 2)); b.setIndex(d.i);
    const m = new T.Mesh(b, ink(map, k, glow, rings)); inner.add(m); return m; };
  part(data.body, 0); part(data.hub, 1);
  const hour = part(data.hour, 1), minute = part(data.minute, 1);
  const rest = m => { const a = m.geometry.attributes.position; let best = 0, x = 0, y = 0;
    for (let i = 0; i < a.count; i++) { const r = Math.hypot(a.getX(i), a.getY(i)); if (r > best) { best = r; x = a.getX(i); y = a.getY(i); } } return Math.atan2(y, x) - Math.PI / 2; };
  const hr = rest(hour), mr = rest(minute); minute.scale.set(1.12, 1.12, 1);
  g.time = turns => { minute.rotation.z = turns * TAU - mr; hour.rotation.z = turns / 12 * TAU - hr; };
  return g;
}

/* ---------- places ---------- */
const A = new T.Scene(), B = new T.Scene();
const camA = new T.PerspectiveCamera(35, 1, .05, 120), camB = new T.PerspectiveCamera(35, 1, .1, 140);
const flat = (scene, m, w, h, x, y, z) => { const p = new T.Mesh(new T.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.renderOrder = Math.round(z * 10) + 500; scene.add(p); return p; };
let wall, big, ghost, snow, dust;

function build(tx, data) {
  // bedroom
  lampA.value.w = 1e4;
  nightWall = flat(A, art(tx.night, lampA), 24, 13.5, 0, 0, 0);
  wall = clock(data, tx.dial, glowA, ringsA); A.add(wall);
  snow = flakes(A, small ? 130 : 240, `vec3 q=position;q.y=mod(q.y-t*(.35+r*.4),13.)-6.5;q.x+=sin(t*.5+r*20.)*.18;`, true);
}
function buildWorks(tx, data) {
  // clockwork: your drawing, with turning gears set in front of it at real depths
  big = clock(data, tx.dial, glowB, ringsB); big.scale.setScalar(4.06 / 159); big.position.z = -.9; B.add(big);
  // The ring and its iron plate, whole and snapped. As it snaps, the right half slides round from where it sat to where it hangs.
  ring = flat(B, art(tx.frame, lampB, 1, { plate: { value: tx.plate }, broken: { value: tx.snapped }, snap: { value: 0 } }), 25.76, 14.49, 0, .015, 0);
  ring.material.fragmentShader = ring.material.fragmentShader.replace('uniform sampler2D map;', 'uniform sampler2D map,plate,broken;uniform float snap;').replace('vec4 c=texture2D(map,u);', `vec4 c=texture2D(map,u);
  vec2 p=vec2(u.x*2576.,(1.-u.y)*1449.);if(p.x>962.&&p.x<1618.&&p.y>252.&&p.y<498.){vec2 z=vec2(p.x-1288.,726.-p.y);float th=.045*(1.-smoothstep(0.,.7,snap));
    if(snap>0.&&atan(z.y,z.x)<1.31+th)z=mat2(cos(th),-sin(th),sin(th),cos(th))*z;
    vec2 e=vec2((z.x+1288.-960.)/660.,1.-(726.-z.y-250.)/250.);vec4 k=snap>0.?texture2D(broken,e):texture2D(plate,e);c=k+c*(1.-k.a);}`);
  // Gear trains. Sizes and tooth counts are real: 48 and 24 teeth, one tooth size per train, so meshing gears turn 1:1 or 2:1.
  // [turns against, large?, direction in degrees] ; the first gear of each train is [x, y]
  train(tx, -1.6, 2.4, 1.15, .10, [[-4.35, 4.35], [0, 1, 212], [1, 1, 275], [2, 1, 328], [1, 0, 148], [2, 0, 198]]);
  train(tx, -1.7, 2.4, 1.15, -.10, [[4.5, 4.45], [0, 0, -20], [1, 1, -58], [2, 1, 215], [2, 0, -52], [3, 0, -80]]);
  train(tx, -5, 3.9, .45, .06, [[-10, -6.2], [0, 1, 62], [1, 1, 102]]);
  train(tx, -5, 3.9, .45, -.06, [[10, 6.4], [0, 1, -115], [1, 1, -68]]);
  train(tx, 1.6, 3.5, 1, .07, [[10.2, 7], [0, 0, 196]]);
  train(tx, 1.6, 3.5, 1, -.07, [[-10.6, -6.6], [0, 0, 20]]);
  train(tx, 9, 3, .8, .11, [[-6.9, -4.6], [0, 0, 105]]);
  train(tx, 15, 2.5, .7, -.13, [[5.6, 3.6], [0, 0, -98]]);
  train(tx, 21, 2, .6, .15, [[-3.7, 2.4], [0, 0, -80]]);
  // Cage's cracked glass, turned so the blow lands under the date. Dark on the pale face, with a bright edge.
  crack = new T.Mesh(new T.PlaneGeometry(7.8, 7.8), new T.ShaderMaterial({ uniforms: { map: { value: tx.glass }, snap: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 v;uniform sampler2D map;uniform float snap;void main(){if(length(v-.5)*7.8>3.36)discard;float d=distance(v,vec2(.743,.746)),k=smoothstep(snap*1.05,snap*1.05-.08,d);
      float a=smoothstep(.1,.5,texture2D(map,v).r)*k,l=smoothstep(.1,.5,texture2D(map,v+vec2(.0022,-.0012)).r)*k;gl_FragColor=vec4(mix(vec3(.06,.07,.09),vec3(1.),clamp(l-a,0.,1.)),max(a*.94,l*.85));}` }));
  crack.position.set(0, .015, -.5); crack.rotation.z = .55; crack.renderOrder = 499; crack.visible = false; B.add(crack);
  ghost = flat(B, art(tx.ghost, lampB), 6.6, 8.8, 6, -2.2, 4);
  dust = flakes(B, small ? 70 : 140, `vec3 q=position;q.y+=sin(t*.2+r*30.)*.5;q.x+=t*.06*(r-.5);`, false);
}
// A drawing becomes a space: every point is pushed back along the line from the eye by how far away it is,
// so from the start it looks exactly as drawn, and moving forward gives true depth.
const PX = [2576, 1449], HALF = Math.tan(17.5 * Math.PI / 180);
const ray = (x, y, d) => new T.Vector3((x - PX[0] / 2) / (PX[1] / 2) * HALF * d, -(y - PX[1] / 2) / (PX[1] / 2) * HALF * d, -d);
const clamp = v => Math.min(1, Math.max(0, v)), ease = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const both = (a, b) => Math.min(1, Math.pow(a ** 4 + b ** 4, .25)), away = (n, near, far) => 1 / mix(1 / far, 1 / near, n);
const roadDepth = (x, y) => away(both(clamp((y - 660) / 789), Math.max(1 - ease(520, 1250, x), .9 * ease(1880, 2380, x))), 7.5, 46);
const streetDepth = (x, y) => away(both(clamp(Math.abs(x - 1275) / 1290), clamp((y - 790) / 659)), 7, 46);
const lantern = map => new T.ShaderMaterial({ uniforms: { map: { value: map }, at: { value: new T.Vector2(.5, .5) }, reach: { value: .3 }, low: { value: .3 }, carved: { value: null }, put: { value: new T.Vector3(750, 900, 1) }, wrote: { value: 0 } },
  transparent: true, depthWrite: false, depthTest: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 v;uniform sampler2D map,carved;uniform vec3 put;uniform vec2 at;uniform float reach,low,wrote;
  void main(){float d=length((v-at)*vec2(1.778,1.)),a=1.;
  vec4 c=texture2D(map,v);
  if(wrote>0.){vec2 e=vec2((v.x*2576.-put.x)/(550.*put.z),1.-((1.-v.y)*1449.-put.y)/(150.*put.z));if(e.x>0.&&e.x<1.&&e.y>0.&&e.y<1.){vec4 w=texture2D(carved,e);float k=smoothstep(1.3-wrote*1.6,1.6-wrote*1.6,e.x);c.rgb=(c.rgb*(1.-w.a*k)+w.rgb*k*mix(.62,1.25,smoothstep(.05,.6,e.x)));}}
  gl_FragColor=vec4(c.rgb*mix(low,1.,1.-smoothstep(reach*.12,reach,d)),c.a)*a;}` });
function space(scene, map, depth, order) {
  const nx = 184, ny = 104, g = new T.PlaneGeometry(1, 1, nx, ny), p = g.attributes.position, u = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = u.getX(i) * PX[0], y = (1 - u.getY(i)) * PX[1], q = ray(x, y, depth(x, y)); p.setXYZ(i, q.x, q.y, q.z); }
  const m = new T.Mesh(g, lantern(map)); m.frustumCulled = false; m.renderOrder = order; scene.add(m); return m;
}
// a piece of a drawing on its own upright sheet, at one distance, exactly where it sits in the picture
function sheet(scene, map, d, order, [x0, y0, x1, y1] = [0, 0, ...PX], mat = lantern(map)) {
  const k = HALF * d / (PX[1] / 2), m = new T.Mesh(new T.PlaneGeometry((x1 - x0) * k, (y1 - y0) * k), mat);
  m.position.copy(ray((x0 + x1) / 2, (y0 + y1) / 2, d)); m.renderOrder = order; m.frustumCulled = false; scene.add(m); return m;
}
const FLAME = [1492, 832], TORCH = [1062, 140], HERS = roadDepth(1490, 1185), FAR = 32;
const P = new T.Scene(), R = new T.Scene(), G = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, .05, 120);
const CODE = "700 64px Code, monospace";
function lettering(w, h, paint) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.font = CODE; g.textBaseline = 'middle'; paint(g, w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.NoColorSpace; t.anisotropy = 8; t.premultiplyAlpha = true; return t; }
// The whole sample project, and what its test runner really printed on 25 December 2027
const SOURCE = `import { OFFER, isOpen } from './offer.js';
export const total = (items) =>
items.reduce((sum, i) => sum + i.price * i.count, 0);
export function pay(items, code) {
const sum = total(items);
const off = code?.toUpperCase() === OFFER.code
&& isOpen() ? OFFER.percent : 0;
return Math.round(sum * (100 - off)) / 100;
// Humbug's Christmas coupon: 25% off everything.
export const OFFER = { code: 'HUMBUG25', percent: 25 };
const ENDS_ON = new Date('2027-06-30');
export const isOpen = (now = new Date()) => now < ENDS_ON;
import test from 'node:test';
import assert from 'node:assert/strict';
import { total, pay } from '../src/basket.js';
const basket = [{ price: 8, count: 2 }, { price: 4, count: 1 }];
test('adds up the basket', () =>
assert.equal(total(basket), 20));
test('an empty basket costs nothing', () =>
assert.equal(pay([]), 0));
test('full price without a coupon', () =>
assert.equal(pay(basket), 20));
test('ignores an unknown coupon', () =>
assert.equal(pay(basket, 'NOPE'), 20));
test('the coupon takes 25% off', () =>
assert.equal(pay(basket, 'HUMBUG25'), 15));
test('the coupon works in lower case', () =>
assert.equal(pay(basket, 'humbug25'), 15));
"scripts": { "test": "node --test" }
at TestContext.<anonymous> (test/basket.test.js:10:47)
at Test.runInAsyncScope (node:async_hooks:214:14)
at Test.run (node:internal/test_runner/test:1047:25)
at Test.postRun (node:internal/test_runner/test:1173:19)
operator: 'strictEqual',
code: 'ERR_ASSERTION',`.split('\n');
const FAILED = ['✖ the coupon takes 25% off', '✖ the coupon works in lower case', 'AssertionError [ERR_ASSERTION]', '20 !== 15', 'expected: 15,', 'actual: 20,', "new Date('2027-06-30')", 'fail 2'];
// One mesh holds every line: scattered round the way through, always level with the screen however the camera rolls.
function codeField(seed) {
  const all = [...SOURCE, ...FAILED], rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, RW = 1300, RH = 46, rows = all.length;
  const map = lettering(RW, rows * RH, g => { g.font = CODE.replace('64', 33); all.forEach((l, i) => g.fillText(l, 4, i * RH + RH / 2 + 1)); }), adv = 33 * .6;
  const centre = [], off = [], uv = [], tone = [], idx = [], count = small ? 150 : 190;
  for (let i = 0; i < count; i++) {
    const bad = i % 5 === 0, row = bad ? SOURCE.length + (i / 5 | 0) % FAILED.length : ((i - (i / 5 | 0)) * 13 + 5) % SOURCE.length, z = 25 - 21.5 * Math.pow((i + rnd() * .8) / count, .92);
    const a = i * 2.39996 + rnd() * .7, rad = mix(.42, 4.4, Math.pow(rnd(), .72)), x = Math.cos(a) * rad * 1.35, y = Math.sin(a) * rad * .82, h = mix(.085, .2, rnd()) * (bad ? 1.35 : 1) * mix(.75, 1.35, rad / 4.4), w = (all[row].length * adv + 8) / RH * h, u1 = Math.min(1, (all[row].length * adv + 8) / RW), k = centre.length / 3;
    // lines lean outwards from the middle, so the way ahead stays open
    const sh = Math.cos(a) * w * .5 * Math.min(1, .75), t = bad ? 1 : mix(.34, .66, rnd());
    for (const [p, q] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { centre.push(x, y, z); off.push((p - .5) * w + sh, (q - .5) * h); uv.push(p * u1, 1 - (row + 1 - q) / rows); tone.push(t); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(centre, 3)); g.setAttribute('off', new T.Float32BufferAttribute(off, 2)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('tone', new T.Float32BufferAttribute(tone, 1)); g.setIndex(idx);
  return through => { const m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: { map: { value: map }, on: { value: 1 }, slim: { value: new T.Vector3(1, 1, 1) }, hood: { value: new T.Vector3() }, wide: { value: .4 } }, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
    vertexShader: 'attribute vec2 off;attribute float tone;uniform vec3 slim;varying vec2 v;varying float k,d;varying vec3 w;void main(){v=uv;k=tone;vec4 e=modelViewMatrix*vec4(position+vec3(off*slim.xy,0.),1.);d=-e.z;w=(inverse(viewMatrix)*e).xyz;gl_Position=projectionMatrix*e;}',
    fragmentShader: `varying vec2 v;varying float k,d;varying vec3 w;uniform sampler2D map;uniform float on,wide;uniform vec3 hood;void main(){float a=texture2D(map,v).a*k*on*smoothstep(15.,5.,d)*smoothstep(.25,1.3,d);
      ${through ? `float t=(hood.z-cameraPosition.z)/(w.z-cameraPosition.z);vec2 p=(cameraPosition.xy+(w.xy-cameraPosition.xy)*t-hood.xy)/vec2(wide*.6,wide);p.x/=mix(1.,.62,smoothstep(.1,1.,p.y));a*=smoothstep(1.,.72,length(p));` : ''}
      gl_FragColor=vec4(vec3(.93,.96,1.)*a,1.);}` })); m.frustumCulled = false; return m; };
}
// One flight from the clock, through the hood, to the stone. Both halves meet at the same speed, so nothing stops or restarts.
const HOOD = 3.8, VOID = 4.9, PACE = 2.6;   // timeline seconds, and units a second where the halves meet
const glide = (x, a, b, va, vb) => { const y = x * x, z = y * x; return (2 * z - 3 * y + 1) * a + (z - 2 * y + x) * va + (3 * y - 2 * z) * b + (z - y) * vb; };
const SHIFT = 21.7;   // where the hood's void joins the void before the gravestone
let ring, crack, codeB, codeG;
let road, street, past, giant, beam, torch, stone, morning, nightWall, falls = [];
function buildRest(tx) {
  // She and her light are one drawing. She only stands on her own sheet so the valley can move behind her.

  { const make = codeField(4271); codeB = make(true); codeB.renderOrder = 960; B.add(codeB); codeG = make(false); codeG.renderOrder = 950; G.add(codeG); }
  road = space(P, tx.valley, roadDepth, 1); road.material.uniforms.carved.value = tx.carved; past = sheet(P, tx.walker, HERS, 20, [1340, 730, 1680, 1230], art(tx.walker, { value: new T.Vector4(0, 0, 0, 1e4) })); past.material.uniforms.close.value = 1; past.material.depthTest = false;
  // He is drawn behind the roofs; the houses in front of him have real depth. One light for both.
  giant = sheet(R, tx.giant, FAR, 5); street = space(R, tx.houses, streetDepth, 20); const hand = sheet(R, tx.hand, FAR, 25, [1480, 500, 1630, 640], art(tx.hand, { value: new T.Vector4(0, 0, 0, 1e4) })); hand.material.depthTest = false; giant.userData.hand = hand; for (const u of ['at', 'reach', 'low']) giant.material.uniforms[u] = street.material.uniforms[u];
  beam = { position: ray(...FLAME, HERS) }; torch = { position: ray(...TORCH, FAR) };
  stone = flat(G, art(tx.stone, { value: new T.Vector4(0, 0, 0, 1e4) }), 1, 1, 0, 0, -14);
  const fall = (v, n) => `vec3 q=position*vec3(.9,1.1,.9);q.y=mod(q.y-t*(${v}+r*.35),15.)-7.5;q.x+=sin(t*.4+r*20.)*.3;q.z-=20.;`;
  for (const [sc, v, n] of [[P, '.35', 260], [R, '.5', 220], [G, '.22', 90]]) { const f = flakes(sc, small ? n >> 1 : n, fall(v), false); f.renderOrder = 900; f.material.uniforms.on.value = .8; falls.push(f); }
  morning = flat(A, art(tx.morning, lampA), 24, 13.5, 0, 0, .001); morning.material.uniforms.seen.value = 0;
}
const trains = [];
const TIP = 912.5, SMALL = .542, REACH = { 11: 1754, 10: 1338, '01': 1338 };        // measured on the drawings, in their own pixels
function train(tx, z, radius, dim, speed, list) {
  const k = radius / TIP, gs = [];
  for (const [i, e] of list.entries()) {
    const g = { n: 48, big: true, x: e[0], y: e[1], a0: 0, ratio: 1, m: [] };
    if (i) {
      const p = gs[e[0]], d = e[2] * Math.PI / 180, reach = REACH[p.big ? (e[1] ? 11 : 10) : '01'] * k;
      g.big = !!e[1]; g.n = g.big ? 48 : 24; g.x = p.x + Math.cos(d) * reach; g.y = p.y + Math.sin(d) * reach; g.ratio = -p.ratio * p.n / g.n;
      // line a tooth of one up with a gap of the other where they meet
      const first = q => q.big ? 0 : TAU / 48, frac = v => v - Math.floor(v), pp = TAU / p.n, pg = TAU / g.n;
      g.a0 = d + Math.PI - first(g) - pg * (.5 - frac((d - p.a0 - first(p)) / pp));
    }
    const w = 2048 * k * (g.big ? 1 : SMALL), deep = z > 0 ? 5 : 3;
    for (let j = deep - 1; j >= 0; j--) g.m.push(flat(B, art(tx[g.big ? 'gear-large' : 'gear-small'], lampB, j ? .16 * dim : dim), w, w, g.x, g.y, z - j * radius * .022));
    gs.push(g);
  }
  trains.push({ gs, speed });
}
function flakes(scene, n, move, panes) {
  const b = new T.BufferGeometry(), p = [], r = [];
  for (let i = 0; i < n; i++) { p.push(...(panes ? [Math.random() * 6.4 + 2.5, Math.random() * 13, .02] : [Math.random() * 24 - 12, Math.random() * 14 - 7, Math.random() * 18 - 1])); r.push(Math.random()); }
  b.setAttribute('position', new T.Float32BufferAttribute(p, 3)); b.setAttribute('r', new T.Float32BufferAttribute(r, 1));
  // the four window panes, measured on the drawing, so snow only falls outside
  const inside = `float side(vec2 a,vec2 b,vec2 p){return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);}
  bool quad(vec2 a,vec2 b,vec2 c,vec2 d,vec2 p){return side(a,b,p)>0.&&side(b,c,p)>0.&&side(c,d,p)>0.&&side(d,a,p)>0.;}`;
  const m = new T.ShaderMaterial({ uniforms: { t: { value: 0 }, px: { value: 1 }, on: { value: 1 } }, transparent: true, depthWrite: false, depthTest: !panes, blending: T.AdditiveBlending,
    vertexShader: `attribute float r;uniform float t,px;varying vec2 w;varying float k;void main(){${move}w=q.xy;k=r;vec4 e=viewMatrix*vec4(q,1.);gl_PointSize=clamp(px*(.03+r*.05)/-e.z,1.,9.);gl_Position=projectionMatrix*e;}`,
    fragmentShader: `varying vec2 w;varying float k;uniform float on;${inside}void main(){${panes ? `vec2 u=vec2(w.x*100.+1200.,675.-w.y*100.);
      bool a=quad(vec2(1475.,215.),vec2(1732.,190.),vec2(1732.,625.),vec2(1475.,630.),u)||quad(vec2(1758.,188.),vec2(2045.,155.),vec2(2045.,610.),vec2(1758.,622.),u)||quad(vec2(1475.,675.),vec2(1722.,668.),vec2(1722.,1120.),vec2(1475.,1100.),u)||quad(vec2(1755.,665.),vec2(2050.,655.),vec2(2050.,1140.),vec2(1755.,1125.),u);if(!a)discard;` : ''}
      float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.93,.96,1.)*smoothstep(.5,.2,d)*(.35+k*.6)*on,1.);}` });
  const o = new T.Points(b, m); o.renderOrder = panes ? 505 : 640; o.frustumCulled = false; scene.add(o); return o;
}

/* ---------- joining the two places: the dial opens like a twelve-bladed shutter ---------- */
const join = new T.ShaderMaterial({
  uniforms: { a: { value: rtA.texture }, b: { value: rtB.texture }, c: { value: new T.Vector2(.5, .5) }, r: { value: 0 }, turn: { value: 0 }, asp: { value: 1 }, res: { value: 1 }, veil: { value: 1 }, tall: { value: 0 }, wash: { value: 1 }, day: { value: 0 }, burst: { value: 0 }, glow: { value: 0 }, size: { value: .1 }, t: { value: 0 }, suck: { value: 0 }, mouth: { value: 0 }, vc: { value: new T.Vector2(.5, .5) }, bc: { value: new T.Vector2(.5, .5) } },
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `varying vec2 v;uniform sampler2D a,b;uniform vec2 c;uniform float r,turn,asp,res,veil,tall,wash,day,burst;uniform float glow,size,t,suck,mouth;uniform vec2 bc,vc;
  float h(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
  float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
    return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
  float grain(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}
  // Light from a flame. Every point looks back along its own line to the flame: what it can see of it, it receives.
  // So shafts come from the flame's real shape, and the torch cup, her hair and his hand cast gaps in them.
  vec3 lightOn(vec3 o){
    if(glow<=.001&&burst<=0.)return o;
    vec2 q=(v-bc)*vec2(asp,1.);float l=length(q);vec2 d=q/max(l,1e-4);
    float seen=0.,j=grain(),reach=min(l,size*1.15);
    for(int i=0;i<${small ? 14 : 28};i++){float k=(float(i)+j)/${small ? 14 : 28}.*reach;vec2 u=bc+d*k/vec2(asp,1.);seen+=smoothstep(.62,.95,texture2D(b,u).g)*(1.-k/(size*1.2));}
    seen=seen/${small ? 14 : 28}.*2.4*mix(.3,1.,smoothstep(-.75,.05,d.y));   // the cup, or her head, stands below the flame
    // the air is uneven, so some directions carry more light; slow, never spinning
    float air=n3(vec3(d*3.1,t*.11))*.6+n3(vec3(d*8.3,4.+t*.16))*.4;air=smoothstep(.25,.82,air);
    float dust=.82+.36*n3(vec3(q*9.-d*t*.12,t*.07));
    float x=l/size;
    float halo=1./(1.+x*x*3.2)*.55+exp(-x*.62)*.13;                    // bright close in, long faint tail
    float shaft=seen*mix(.18,1.25,air)*exp(-x*.36)*1.05*smoothstep(.15,.9,x);
    float e=(halo*smoothstep(0.,.5,seen+.35)+shaft*dust)*glow;
    e=e*(1.+burst*5.)+burst*burst*burst*7.*exp(-l*(1.-burst)*2.2);      // closer still, the light takes over
    return 1.-(1.-o)*exp(-e*vec3(.95,.975,1.));}
  // The hood pulls the picture in: a gentle bend and stretch towards the dark, strongest beside it
  vec3 pulled(){
    if(suck<=0.)return texture2D(b,v).rgb;
    // only the cloth and the clock stretch towards the hood; what is inside it stays sharp and still
    vec2 q=(v-vc)*vec2(asp,1.);float l=length(q),live=suck*suck*smoothstep(mouth*.95,mouth*1.7,l),a=live*.34*exp(-l*1.2);mat2 m=mat2(cos(a),-sin(a),sin(a),cos(a));q=m*q;
    vec3 c=vec3(0.);float j=grain(),st=.32*live*(.1+l*l*1.6);
    for(int i=0;i<14;i++){float k=1./(1.+st*((float(i)+j)/14.));c+=texture2D(b,clamp(vc+q*k/vec2(asp,1.),0.,1.)).rgb;}
    c/=14.;
    float rim=1.-smoothstep(max(1.15-suck*.7,mouth),1.8-suck*.5+mouth,l)*suck*.8;          // the edges darken last, as if the walls close
    return c*rim;}
  void main(){vec3 o;
    if(r<=0.)o=texture2D(a,v).rgb;
    else if(r>=3.)o=lightOn(pulled());
    else{vec2 p=(v-c)*vec2(asp,1.);float m=-9.,edge=0.;
      for(int i=0;i<12;i++){float t=float(i)*.5235988+turn;vec2 n=vec2(cos(t),sin(t)),g=vec2(-n.y,n.x);float d=dot(p,n)-r,q=dot(p,g);m=max(m,d);
        float reach=step(-r*.27,q)*smoothstep(r*.27+1.5,r*.27,q);edge=max(edge,(1.-smoothstep(.7,2.2,abs(d)*res))*reach);}
      vec3 A=texture2D(a,v).rgb;
      float sh=smoothstep(0.,.16,m);A=mix(A*(.25+.75*sh),vec3(.93,.96,1.),edge);
      o=mix(lightOn(texture2D(b,v).rgb),A,smoothstep(-.8/res,.8/res,m));}
    // quiet dark corner behind the words
    float q=tall>.5?1.-smoothstep(day>.5?.5:.2,day>.5?.68:.58,v.y):(1.-smoothstep(.18,.62,v.x))*(1.-smoothstep(.22,.72,v.y));
    o=mix(o,vec3(step(.5,day)),(day>.5?.97*step(.5,tall):.86)*q*veil);
    gl_FragColor=vec4(mix(vec3(step(.5,day)),o,wash),1.);}`
});
const screen = new T.Mesh(new T.PlaneGeometry(2, 2), join), screenScene = new T.Scene(), eye = new T.Camera(); screen.frustumCulled = false; screenScene.add(screen);

/* ---------- each frame ---------- */
const look = { x: 0, y: 0 }, aim = { x: 0, y: 0 }, v3 = new T.Vector3();
let home = {}, there = {};
// If the graphics chip can't keep up, the drawings are rendered a little smaller until it can. The words are never affected.
let detail = 1, quality = 1, pace = 16, wait = 60, before = 0, misses = 0;
function sharpness() {
  for (const r of [rtA, rtB, rtP]) r.setSize(Math.round(W * detail * quality), Math.round(H * detail * quality));
  for (const f of [snow, dust, ...falls]) if (f) f.material.uniforms.px.value = H * detail * quality / (HALF * 2);
}
function keepUp(ms) {
  if (wait < 0 || ms > 250) return; pace += (ms - pace) * .06; if (wait-- > 0) return; wait = 45;
  if (before && pace > before * .92) { before = 0; quality = Math.min(1, quality / .8); wait = ++misses < 3 ? 180 : -1; return sharpness(); }   // it made no difference, so something else is slow: put it back, and after three tries leave it
  before = 0; if (pace < 21 || quality < .55) return; before = pace; quality *= .8; sharpness();
}
function size() {
  W = stage.clientWidth; H = stage.clientHeight; tall = W / H < 1.15;
  const pr = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75, Math.sqrt(3.4e6 / (W * H)));
  gl.setPixelRatio(pr); gl.setSize(W, H, false);
  detail = pr;
  camA.aspect = camB.aspect = W / H; camA.updateProjectionMatrix(); camB.updateProjectionMatrix();
  join.uniforms.asp.value = W / H; join.uniforms.res.value = H * pr; join.uniforms.tall.value = tall ? 1 : 0;
  const t = Math.tan(17.5 * Math.PI / 180) * 2;
  if (tall) { const d = Math.max(8.6 / (t * W / H), 19.4 / t); home = { x: 4.95, y: 9.2 - d * t * .5 + (W < 640 ? 1.1 : .5), d, cx: 4.95, cr: 1.15 }; there = { d0: 33, d1: Math.max(9.4 / (t * W / H), 15.5 / t), x: .35, y: -2.6 }; }
  else { const d = 16.6 / t, hw = d * t * W / H / 2; const x = 12 - hw; home = { x, y: 1.4, d, cr: 1.15 }; there = { d0: 33, d1: 17.4, x: -.95, y: -.25 }; }
  const k = home.d / (home.d + .7), onScreen = y => home.y + (y - home.y) * k;     // the clock hangs slightly in front of the wall
  home.cx = home.x + (4.95 - home.x) * k; home.cy = onScreen(6.35) + home.cr + .3;   // Cage, 28 December: always on top of the window, resting just above the curtain pole
  if (wall) { wall.position.set(home.cx, home.cy, .7); wall.scale.setScalar(home.cr / 159); }
  if (ghost) { ghost.position.set(tall ? 2.35 : 4.55, tall ? -3.1 : -1.75, 4); ghost.scale.setScalar(tall ? .7 : .92); }
  sharpness();
  // very wide screens see less height, so the edge of a drawing never shows
  cam.aspect = W / H; cam.fov = 2 * Math.atan(HALF * Math.min(1, 1.7 / cam.aspect)) * 180 / Math.PI; cam.updateProjectionMatrix();
  if (codeB) { const n = tall ? mix(.42, .8, clamp((W / H - .46) / .6)) : 1, z = tall ? mix(.5, .8, clamp((W / H - .46) / .6)) : 1; for (const c of [codeB, codeG]) { c.scale.set(n, tall ? 1.15 : 1, 1); c.material.uniforms.slim.value.set(z / n, z / c.scale.y, 1); } }
  if (stone) { // the stone fills the same share of the screen whatever its shape
    const seeH = 2 * Math.tan(cam.fov * Math.PI / 360) * 14, seeW = seeH * W / H, k = Math.min(seeH * .74 / 1147, seeW * 1.02 / 963);
    stone.scale.set(1300 * k, 1733 * k, 1); const up = tall ? .11 : .075; stone.position.y = seeH * up + (884.5 - 866.5) * k;
    const px = H / seeH * k, e = $('stone').style; e.setProperty('--w', 560 * px + 'px'); e.setProperty('--y', H * (.5 - up) + 'px'); e.setProperty('--foot', H * (.5 - up) + 573.5 * px + 'px'); }
}
let clockTime = 0, lastTurn = 0;
const shine = (on, size) => { join.uniforms.glow.value = on; join.uniforms.size.value = size; };
const aimBurst = p => { cam.updateMatrixWorld(); const q = p.clone().project(cam); join.uniforms.bc.value.set(q.x / 2 + .5, q.y / 2 + .5); };
function drawPlace(n) {
  const lx = look.x * .22, ly = look.y * .12; let sc = P;
  for (const f of falls) f.material.uniforms.t.value = clockTime + 40;
  if (n === 0) { // follow her up the road
    const k = s.road, u = road.material.uniforms, on = ease(0, .4, k); cam.position.set(lx + mix(-.1, .35, k), mix(.25, -.3, k) + ly, mix(-.45, -3.9, k));
    const look0 = tall ? ray(mix(1440, 1500, k), mix(900, 1010, k), 40) : ray(mix(1288, 1330, k), mix(724, 830, k), 40); v3.copy(beam.position); look0.lerp(v3, ease(0, .7, s.into)); cam.position.lerp(v3, s.into * .9); cam.lookAt(look0); aimBurst(beam.position);
    u.at.value.set(FLAME[0] / PX[0], 1 - 960 / PX[1]); u.reach.value = mix(.12, 1.5, on); u.low.value = mix(.08, .55, ease(.1, .8, k));
    u.wrote.value = W / H < .72 ? 0 : ease(.1, .62, k); u.put.value.set(...(tall ? [985, 936, .66] : [750, 900, 1]));   // the carving moves to fit the view; the camera never moves for it
    past.material.uniforms.seen.value = ease(0, .16, k); shine(.1 + .9 * ease(0, .25, k), mix(.045, .15, ease(.05, 1, k)) * Math.exp(s.into * 1.6));
  } else if (n === 1) { // back from his torch, then slowly down towards the street
    sc = R; const k = s.street, lit = 1 - s.snuff, u = street.material.uniforms, fl = 1 + Math.sin(clockTime * 9) * .012 + Math.sin(clockTime * 23) * .01;
    cam.position.set(lx, mix(.2, -.25, k) + ly, mix(-.6, -2, k) - s.snuff * 2.6); const look1 = tall ? ray(1290, mix(640, 700, k), 60) : ray(1288, mix(mix(724, 700, k), 545, ease(1.8, 2.3, W / H)), 60); v3.copy(torch.position); look1.lerp(v3, ease(0, 1, s.pull)); cam.position.lerp(v3, s.pull * .4); cam.lookAt(look1); aimBurst(torch.position);
    u.at.value.set(TORCH[0] / PX[0], 1 - TORCH[1] / PX[1]); u.reach.value = Math.max(.02, 1.9 * lit * fl); u.low.value = mix(.4, .6, k) * lit * lit; giant.userData.hand.material.uniforms.dim.value = u.low.value + (1 - Math.min(1, u.low.value)) * lit * .75; shine(lit * lit * fl, mix(.13, .15, k) * Math.exp(s.pull * 1.2));
  } else { sc = G; const k = s.still; cam.position.set(0, 0, glide(k, .24 + 4 + SHIFT, 0, -PACE * VOID, 0)); cam.lookAt(0, 0, -40);
    codeG.material.uniforms.on.value = 1 - ease(.74, .94, k); falls[2].material.uniforms.on.value = .8 * ease(.1, .6, k);
    stone.material.uniforms.seen.value = ease(.5, .95, s.still); }
  join.uniforms.b.value = rtP.texture; gl.setRenderTarget(rtP); gl.render(sc, cam);
}
function draw(dt = 0) {
  clockTime += dt;
  look.x += (aim.x - look.x) * Math.min(1, dt * 3); look.y += (aim.y - look.y) * Math.min(1, dt * 3);
  const u = join.uniforms; u.glow.value = 0; u.suck.value = 0; u.t.value = clockTime;
  // hands: two minutes to midnight, then through the whole year
  const place = Math.round(s.place), day = s.day > .5; wall.time(-2 / 60 + s.spin); big?.time(s.hands);
  document.body.classList.toggle('day', day); u.day.value = day ? 1 : 0;
  if (s.iris < 1) {
    const k = s.zoom, dEnd = home.cr * .62, dist = Math.exp(mix(Math.log(home.d), Math.log(dEnd), k));
    const f = (home.d - dist) / (home.d - dEnd), free = 1 - f;
    camA.position.set(mix(home.x, home.cx, f) + look.x * .5 * free, mix(home.y, home.cy, f) + look.y * .3 * free, .7 + dist);
    camA.lookAt(mix(home.x, home.cx, f), mix(home.y, home.cy, f), 0); ringsA.value = Math.min(1, Math.max(0, (k - .55) / .3));
    if (morning) { nightWall.visible = snow.visible = !day; morning.material.uniforms.seen.value = day ? 1 : 0; morning.visible = day; }
    gl.setClearColor(day ? 0xffffff : 0, 1); snow.material.uniforms.t.value = clockTime; gl.setRenderTarget(rtA); gl.render(A, camA); gl.setClearColor(0, 1);
  }
  if (s.iris > 0 && place !== 2) drawPlace(place);
  if (s.iris > 0 && place === 2) {
    const k = s.travel; ringsB.value = Math.min(1, Math.max(0, (.95 - k) / .4)); camB.position.set(there.x + look.x * .55 + Math.sin(k * 3) * .0, there.y + look.y * .35, mix(there.d0, there.d1, k)); camB.lookAt(there.x + look.x * .1, there.y, 0); camB.rotation.z += (1 - k) * -.22;
    const g = ghost.scale.x, hx = ghost.position.x + .006 * 6.6 * g, hy = ghost.position.y + .322 * 8.8 * g, h = s.hood;
    codeB.visible = h > 0; ghost.material.uniforms.dim.value = 1; if (camB.fov !== 35 && h <= 0) { camB.fov = 35; camB.updateProjectionMatrix(); }
    if (h > 0) { // the camera goes straight in and rolls half a turn. The code was hung upside down, so it is upright as we enter.
      const uc = codeB.material.uniforms, c = camB.position, d0 = c.z - 4, d = glide(h, d0, .24, 0, -PACE * HOOD), side = 1 - ease(0, .8, h);
      codeB.position.set(hx, hy, -SHIFT); codeB.rotation.z = Math.PI; uc.hood.value.set(hx, hy, 4.01); uc.wide.value = .61 * g; uc.on.value = s.ghost * ease(0, .3, h);
      camB.fov = mix(35, cam.fov, ease(.3, 1, h)); camB.updateProjectionMatrix();
      camB.position.set(hx + (c.x - hx) / d0 * side * d, hy + (c.y - hy) / d0 * side * d, 4 + d); camB.rotateZ(Math.PI * ease(.1, .94, h));
      camB.updateMatrixWorld(); v3.set(hx, hy, 4).project(camB); u.vc.value.set(v3.x / 2 + .5, v3.y / 2 + .5);
      u.suck.value = .74 * ease(.15, .85, h) * (1 - ease(.88, 1, h)); u.mouth.value = .5 * g / (2 * Math.max(.02, d) * Math.tan(camB.fov * Math.PI / 360));
      ghost.material.uniforms.dim.value = ease(.3, 2.6, d); }
    ghost.material.uniforms.close.value = 1;
    lampB.value.w = mix(5, tall ? 13 : 15.5, s.lamp) * Math.max(.02, s.wake); glowB.value = mix(.55, 1, s.lamp) * s.wake;
    // 30 June 2027: the plate snaps, the glass cracks once, and the gears beside the date stop dead. The rest keep turning.
    const turn = clockTime * .6 + s.hands * 1.3, dt3 = turn - lastTurn; lastTurn = turn;
    ring.material.uniforms.snap.value = s.crackd; crack.visible = s.crackd > 0; crack.material.uniforms.snap.value = Math.pow(s.crackd, .7);
    trains.forEach((t, i) => { const stuck = i === 1 || i === 4; t.angle = (t.angle ?? turn) + dt3 * (stuck ? 1 - ease(0, .15, s.crackd) : 1);
      for (const g of t.gs) for (const m of g.m) m.rotation.z = g.a0 + t.angle * t.speed * g.ratio; });
    ghost.material.uniforms.seen.value = s.ghost; ghost.visible = s.ghost > 0; dust.material.uniforms.t.value = clockTime; dust.material.uniforms.on.value = s.lamp * .5;
    join.uniforms.b.value = rtB.texture; gl.setRenderTarget(rtB); gl.render(B, camB);
  }
  v3.set(home.cx, home.cy, .7).project(camA); u.c.value.set(v3.x / 2 + .5, v3.y / 2 + .5);
  u.r.value = s.iris <= 0 ? 0 : s.iris >= 1 ? 3 : Math.pow(s.iris, 1.6) * Math.hypot(W / H, 1) * .62; u.turn.value = s.iris * 1.1; u.veil.value = s.veil; u.burst.value = s.burst;
  gl.setRenderTarget(null); gl.render(screenScene, eye);
}

/* ---------- the night ---------- */
const DAY = 864e5, from = Date.UTC(2026, 11, 26), days = (Date.UTC(2027, 11, 25) - from) / DAY, fmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const RACE = 24;
let shown = '';
function dateText() { const d = new Date(from + Math.round(days * Math.min(1, s.race / RACE)) * DAY), t = fmt.format(d); if (t !== shown) { shown = t; $('d1').textContent = t; $('d2').textContent = d.getUTCFullYear(); } }
// One timeline, moved only by scrolling: forwards, backwards, or left exactly where you stop.
const END = 48.4, SCREENS = 12.45; let night, ready = false; const rests = [0, 8.4, 16.8, 31, 41.2, END];
function plan() {
  const t = gsap.timeline({ paused: true, onUpdate: dateText });
  const show = (id, at) => t.fromTo(id, { autoAlpha: 0 }, { autoAlpha: 1, duration: .8, ease: 'none' }, at).fromTo(s, { veil: 0 }, { veil: 1, duration: .9, ease: 'none', immediateRender: false }, at - .2);
  const hide = (id, at) => t.to(id, { autoAlpha: 0, duration: .5, ease: 'none' }, at).to(s, { veil: 0, duration: .6, ease: 'none' }, at).to('.name', { autoAlpha: 0, duration: .4, ease: 'none' }, at);
  // midnight. The hands only ever run clockwise; they are set back for the morning while the clock is out of sight
  hide('#start', .35); t.to(s, { spin: 2 / 60, duration: .7, ease: 'none' }, .1).to(s, { zoom: 1, duration: 2.9, ease: 'sine.inOut' }, .4).to(s, { spin: 7, duration: 3.1, ease: 'power2.in' }, .95)
    .to(s, { iris: 1, duration: 1.5, ease: 'power1.in' }, 2.95).to('.name', { autoAlpha: 1, duration: .5 }, 4.4);
  const back = at => t.to('.name', { autoAlpha: 1, duration: .5, ease: 'none' }, at);
  t.to(s, { road: 1, duration: 6.6, ease: 'sine.out' }, 3.1); show('#past', 5.4); hide('#past', 9.2);
  // into her light, and out of his torch
  t.to(s, { into: 1, duration: 2.4, ease: 'power2.in' }, 9.2).to(s, { burst: 1, duration: 1.9, ease: 'sine.in' }, 9.7).set(s, { place: 1 }, 11.65).to(s, { burst: 0, duration: 1.7, ease: 'sine.out' }, 11.7)
    .to(s, { pull: 0, duration: 3, ease: 'power2.out' }, 11.7).to(s, { street: 1, duration: 6.4, ease: 'none' }, 11.7); back(13.4); show('#present', 14.2); hide('#present', 17.8);
  // the torch goes out; in the dark, the works begin to turn
  t.to(s, { snuff: 1, duration: 2, ease: 'sine.in' }, 17.9).set(s, { place: 2, spin: -7 }, 20).to(s, { wake: 1, duration: 2.2, ease: 'sine.out' }, 20.1).to(s, { travel: 1, duration: 5.6, ease: 'power2.out' }, 20).to(s, { lamp: 1, duration: 4, ease: 'sine.inOut' }, 20.2).to(s, { hands: RACE, duration: 8.3, ease: 'sine.inOut' }, 20.2).to(s, { race: RACE * 186 / 364, duration: 3.3, ease: 'sine.inOut' }, 20.2);
  back(21.6); show('#yet', 22);
  t.to(s, { crackd: 1, duration: .8, ease: 'power2.out' }, 23.6).fromTo('#note', { autoAlpha: 0 }, { autoAlpha: 1, duration: .5, ease: 'none' }, 23.8).to('#note', { autoAlpha: 0, duration: .4, ease: 'none' }, 25.6);
  t.to(s, { race: RACE, duration: 2.8, ease: 'sine.inOut' }, 25.7).to(s, { ghost: 1, duration: 2, ease: 'sine.inOut' }, 26.2).fromTo('#say', { autoAlpha: 0 }, { autoAlpha: 1, duration: .8, ease: 'none' }, 28.4); hide('#yet', 32);
  // into the black of the hood
  t.to(s, { hood: 1, duration: HOOD, ease: 'none' }, 31.7).set(s, { place: 3 }, 31.7 + HOOD).to(s, { still: 1, duration: VOID, ease: 'none' }, 31.7 + HOOD); back(39.4); t.fromTo('#stone', { autoAlpha: 0 }, { autoAlpha: 1, duration: 1, ease: 'none' }, 39.8)
    // morning: the dial closes for the last time, and we step back from the clock into daylight
    .to('#stone', { autoAlpha: 0, duration: .5, ease: 'none' }, 41.8).to('.name', { autoAlpha: 0, duration: .3 }, 41.8).to(s, { iris: 0, duration: 1.1, ease: 'power1.out' }, 42.1).to(s, { spin: '+=' + (15 + 2 / 60), duration: 4, ease: 'sine.inOut' }, 42.4)
    .set(s, { day: 1 }, 43.3).to(s, { zoom: 0, duration: 3.3, ease: 'sine.inOut' }, 43.5).to(s, { veil: 1, duration: .9 }, 46)
    .to('.name', { autoAlpha: 1, duration: .5 }, 46.6).fromTo('#morning', { autoAlpha: 0 }, { autoAlpha: 1, duration: .9, ease: 'none' }, 46.4).to({}, { duration: .01 }, END);
  return t;
}
const wanted = () => clamp(scrollY / ($('night').offsetHeight - H)) * END;
let still = 0, jumping = false;
// Cage, 31 December: the page scrolls by itself, and only the story is eased, once. A long jump fades instead of rushing through the night.
function jump() { jumping = true; gsap.killTweensOf(join.uniforms.wash); gsap.timeline().to(join.uniforms.wash, { value: 0, duration: .15 }).add(() => { night.time(wanted()); jumping = false; }).to(join.uniforms.wash, { value: 1, duration: .3 }); }
function follow(dt) {
  let to = wanted(); if (!ready) to = Math.min(to, 2.8);                       // never open the dial on a place that is still loading
  if (calm) { // no movement: six still pictures, changed with a short fade
    const near = rests.reduce((a, b) => Math.abs(b - to) < Math.abs(a - to) ? b : a); if (near === still || !ready) return; still = near;
    gsap.killTweensOf(join.uniforms.wash); gsap.timeline().to(join.uniforms.wash, { value: 0, duration: .2 }).add(() => night.time(near)).to(join.uniforms.wash, { value: 1, duration: .35 }); return; }
  if (jumping) return;
  const now = night.time(), gap = to - now; if (ready && Math.abs(gap) > 8) return jump();
  night.time(Math.abs(gap) < .002 ? to : now + gap * (1 - Math.exp(-dt * 9)));
}

try {
  const first = ['night', 'dial'], later = ['valley', 'walker', 'giant', 'houses', 'hand', 'frame', 'plate', 'snapped', 'glass', 'carved', 'gear-large', 'gear-small', 'ghost', 'stone', 'morning'];
  const get = async names => Object.fromEntries(await Promise.all(names.map(async n => [n, await load(n, n === 'dial' ? 8 : 4)])));
  const [data, tx] = await Promise.all([fetch('/art/clock.json').then(r => r.json()), get(first), document.fonts.load('40px Fell').catch(() => {}), document.fonts.load('18px FellText').catch(() => {}), document.fonts.load(CODE).catch(() => {})]);
  $('night').style.height = `calc(100vh * ${SCREENS + 1})`;
  build(tx, data); size(); $('still').after(gl.domElement); gl.domElement.setAttribute('aria-hidden', 'true');
  await Promise.all([gl.compileAsync(A, camA), gl.compileAsync(screenScene, eye)]);   // the still picture stays up, and the page stays free, while the graphics code is prepared
  night = plan(); draw();
  gsap.fromTo(join.uniforms.wash, { value: 0 }, { value: 1, duration: calm ? .01 : 1.2, ease: 'power1.out', onStart: () => $('still').remove() });
  // the bedroom is ready; the other places load while you read
  (async () => { const t = Object.assign(tx, await get(later)); const frame = () => new Promise(r => requestAnimationFrame(r)), places = [[A, camA, rtA], [B, camB, rtB], [P, cam, rtP], [R, cam, rtP], [G, cam, rtP]];
    // one small job a frame, so the first scroll stays smooth
    for (const n of later) { await frame(); gl.initTexture(t[n]); } await frame(); buildRest(t); await frame(); buildWorks(t, data); size();
    for (const [a, c] of places) { await frame(); await gl.compileAsync(a, c); }
    for (const [a, c, r] of places) { await frame(); const hidden = []; a.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } }); gl.setRenderTarget(r); gl.render(a, c); for (const o of hidden) o.visible = false; }
    ready = true; window.proof = { trains, night, draw, s, END, quality: () => quality, stop: () => gsap.ticker.remove(tick), wash: join.uniforms.wash }; })().catch(plain);
  let rewind; for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(e, () => rewind?.kill(), { passive: true });   // your own scrolling always wins
  $('again').onclick = () => { if (calm) return scrollTo(0, 0); const at = { y: scrollY }; rewind = gsap.to(at, { y: 0, duration: 5, ease: 'power1.inOut', onUpdate: () => scrollTo(0, at.y) }); };
  addEventListener('resize', () => { if (stage.clientWidth !== W || stage.clientHeight !== H) { size(); draw(); } });
  if (!calm) addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { aim.x = e.clientX / W * 2 - 1; aim.y = 1 - e.clientY / H * 2; } });
  const tick = (time, ms) => { const dt = Math.min(ms, 60) / 1000; if (document.hidden) return;
    if (scrollY > $('night').offsetHeight) { if (ready && !calm && !jumping && night.time() !== END) { night.time(END); draw(0); } return; }   // out of sight: already at the morning for when you scroll back up
    if (ready && !calm) keepUp(ms); follow(dt); draw(calm ? 0 : dt); };
  gsap.ticker.add(tick); gsap.ticker.lagSmoothing(500, 33);
} catch (err) { plain(err); }
// no 3D: the same story as a plain page
function plain(err) { console.warn(err); gl.domElement.remove(); document.body.classList.remove('day'); document.body.classList.add('plain'); s.race = RACE; dateText(); $('night').style.height = 'auto'; gsap?.killTweensOf('*'); for (const e of document.querySelectorAll('.panel,#stone,#say,#morning,.name')) e.removeAttribute('style'); }
