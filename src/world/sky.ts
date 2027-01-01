// The sky: a photographed panorama by day; at other hours the same clouds in the light of that hour, with stars and moon.
// Also makes the reflections and ambient light that belong to it.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { buffer, LOW_MEMORY, texture } from './assets';
import { mood, sky, SUN_DIR } from './mood';

export async function buildSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const [map, hdr] = await Promise.all([
    texture('textures/sky.webp', { maxSize: LOW_MEMORY ? 4096 : 0 }),
    buffer('textures/sky_env.hdr').then(async (b) => {
      const u = URL.createObjectURL(new Blob([b]));
      const t = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(u);
      URL.revokeObjectURL(u);
      return t;
    }),
  ]);
  map.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { map: { value: map }, ...sky },
    vertexShader: `varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `uniform sampler2D map; uniform vec3 horizon, mid, top, glowCol, lit, shade, sun, photoSun, sunCol;
      uniform float photo, night, inside, murk; varying vec3 d;
      void main() { vec3 n = normalize(d); float e = max(n.y, 0.0);
        vec2 uv = vec2(atan(n.z, n.x) * 0.15915494 + 0.5, 0.5 - asin(e) * 0.31830989);
        vec3 c = textureGrad(map, uv, dFdx(uv) * step(abs(dFdx(uv.x)), 0.3), dFdy(uv) * step(abs(dFdy(uv.x)), 0.3)).rgb;
        if (photo < 0.5) {
          // clouds are the grey parts of the photo; its own sun and the white glow around it are left out
          float cloud = smoothstep(0.42, 0.85, c.r / max(c.b, 0.001)) * (1.0 - smoothstep(0.93, 0.985, dot(n, photoSun)));
          float l = clamp(dot(c, vec3(0.3, 0.5, 0.2)) * 1.25, 0.0, 1.0), s = max(dot(n, sun), 0.0);
          vec3 a = mix(horizon, mid, smoothstep(0.0, 0.22, e)); a = mix(a, top, smoothstep(0.12, 0.75, e));
          a += glowCol * (0.55 * pow(s, 5.0) * exp(-5.0 * e) + 0.8 * pow(s, 60.0));
          vec3 k = mix(shade, lit, l * (0.45 + 0.55 * smoothstep(-0.4, 0.9, dot(n, sun))));
          c = mix(a, k, cloud * 0.8);
          float disc = night > 0.9 ? smoothstep(0.99994, 0.99996, s) : smoothstep(0.99988, 0.99993, s);
          c += sunCol * disc * (night > 0.9 ? 1.1 : 9.0) * (1.0 - cloud * 0.8);
          if (night > 0.9) c += sunCol * 0.05 * pow(s, 900.0);
        }
        c = mix(horizon, c, smoothstep(-0.005, 0.075, n.y));
        // a grey day: the blue goes first, then the clouds dissolve into mist from the horizon up
        vec3 grey = mix(horizon, vec3(dot(horizon, vec3(0.3, 0.5, 0.2))) * 1.06, 0.75);
        c = mix(c, grey * (1.0 - 0.18 * e), clamp(murk * 1.5 - 0.5 * e * (1.0 - murk), 0.0, 1.0));
        c = mix(c, mix(shade, lit, 0.6), inside);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  dome.name = 'sky';
  dome.frustumCulled = false;
  dome.renderOrder = 10; // last of the solid things: only where nothing else is
  const stars = buildStars();
  scene.add(dome, stars);

  // Lighting environment from the HDR version. The sun itself is the directional light, so it is clipped here, and
  // the mirrored lower half of the panorama is replaced by sunlit ground.
  const d = hdr.image.data as Float32Array,
    w = hdr.image.width,
    h = hdr.image.height;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (y > h / 2) d.set([0.24, 0.22, 0.17], k);
      else for (let c = 0; c < 3; c++) d[k + c] = Math.min(d[k + c], 4);
    }
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  hdr.needsUpdate = true;
  const outdoors = new THREE.PMREMGenerator(renderer),
    indoors = new THREE.PMREMGenerator(renderer),
    env = outdoors.fromEquirectangular(hdr);
  scene.environment = env.texture;
  const day = Float32Array.from(d);
  // The cabin sees mostly its own lining, with daylight entering through the windows around eye level. A separate
  // small environment gives it that light instead of the open sky.
  const cw = 64,
    ch = 32,
    cd = new Float32Array(cw * ch * 4),
    ct = new THREE.DataTexture(cd, cw, ch, THREE.RGBAFormat, THREE.FloatType);
  ct.mapping = THREE.EquirectangularReflectionMapping;
  ct.magFilter = ct.minFilter = THREE.LinearFilter;
  ct.flipY = true;
  const paintCabin = (dimmer: number) => {
    const [roof, window, floor] = mood.cabin,
      flood = 1 + (dimmer - 1) * mood.night,
      sunAz = mood.night > 0.9 ? 0 : (Math.atan2(SUN_DIR.z, SUN_DIR.x) * 180) / Math.PI;
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        const el = 90 - ((y + 0.5) / ch) * 180, // elevation, deg
          az = ((x + 0.5) / cw) * 360, // 180 = +x, 270 = behind the seats, which is what lights the panel
          ahead = Math.max(0, Math.cos(((az - 270) * Math.PI) / 180)),
          sunny = Math.max(0, Math.cos(((az - (sky.photo.value ? 0 : sunAz + 180)) * Math.PI) / 180));
        const band = el > -12 && el <= 38,
          // after dark the front panel is lit from behind the seats
          lamp = band && mood.night > 0.9 && Math.sin((az * Math.PI) / 180) < -0.15,
          c = el > 38 || lamp ? roof : band ? window : floor,
          k = band && !lamp ? 0.75 + 0.7 * ahead + 0.6 * sunny : flood;
        cd.set([c[0] * k, c[1] * k, c[2] * k, 1], (y * cw + x) * 4);
      }
    ct.needsUpdate = true;
  };
  paintCabin(1);
  const cabin = indoors.fromEquirectangular(ct, null);
  let painted = 'day';
  return {
    cabinEnv: cabin.texture,
    /** the sky as a light source, for the first reflections */
    hdr,
    /** Light the scene for the present mood. Materials keep their textures: only what is in them changes. */
    relight(name: string, dimmer: number) {
      if (name !== painted) {
        painted = name;
        if (name === 'day') d.set(day);
        else {
          const n = new THREE.Vector3(),
            { horizon: H, mid: M, top: T, glow: G, ground: E, lit: L } = mood;
          for (let y = 0; y < h; y++) {
            const el = (0.5 - (y + 0.5) / h) * Math.PI,
              up = Math.sin(el),
              a = THREE.MathUtils.smoothstep(up, 0, 0.22),
              b = THREE.MathUtils.smoothstep(up, 0.12, 0.75);
            for (let x = 0; x < w; x++) {
              const k = (y * w + x) * 4;
              if (up < 0) {
                d.set(E, k);
                continue;
              }
              const az = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
              n.set(Math.cos(az) * Math.cos(el), up, Math.sin(az) * Math.cos(el));
              const s = Math.max(0, n.dot(SUN_DIR)),
                g = 0.55 * Math.pow(s, 5) * Math.exp(-5 * up) + 0.8 * Math.pow(s, 60);
              // a third of the sky is cloud, evenly spread: this is only for soft light
              for (let c = 0; c < 3; c++)
                d[k + c] = ((H[c] * (1 - a) + M[c] * a) * (1 - b) + T[c] * b + G[c] * g) * 0.75 + L[c] * 0.1;
            }
          }
        }
        hdr.needsUpdate = true;
        outdoors.fromEquirectangular(hdr, env);
      }
      paintCabin(dimmer);
      indoors.fromEquirectangular(ct, cabin);
      stars.visible = mood.night > 0.9;
    },
  };
}

/** A few thousand stars as points: no texture, no flicker. */
function buildStars() {
  const n = 2600,
    P = new Float32Array(n * 3),
    A = new Float32Array(n);
  let a = 77;
  const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const y = r(),
      t = r() * Math.PI * 2,
      q = Math.sqrt(1 - y * y);
    P.set([Math.cos(t) * q, y, Math.sin(t) * q], i * 3);
    A[i] = Math.min(1, 0.08 / Math.pow(r() + 0.02, 0.75)); // many faint ones, few bright
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('mag', new THREE.BufferAttribute(A, 1));
  const p = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { inside: sky.inside },
      vertexShader: /* glsl */ `attribute float mag; varying float m;
        void main() { m = mag * smoothstep(0.01, 0.25, position.y);
          vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; gl_PointSize = 2.0 + 2.2 * mag; }`,
      fragmentShader: /* glsl */ `varying float m; uniform float inside;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.86, 0.92, 1.0) * m * (1.0 - r * r) * (1.0 - inside), 1.0); }`,
    }),
  );
  p.frustumCulled = false;
  p.renderOrder = -9;
  p.visible = false;
  p.name = 'sky';
  return p;
}
