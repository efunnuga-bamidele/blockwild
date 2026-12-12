import * as THREE from 'three';
import { daylight, skyColours, sunDirection, sunsetAmount } from '../world/time';

/**
 * Sky dome that follows the camera: colour gradient that changes through the day, a glowing sun,
 * a moon, stars at night, orange sunsets, and drifting clouds lit by the time of day.
 * The horizon colour doubles as the fog colour, so distant land melts into the sky.
 */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    zenith: { value: new THREE.Color('#3f86e0') },
    horizon: { value: new THREE.Color('#b9daf5') },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color('#fff4d6') },
    sunset: { value: 0 },
    daylight: { value: 1 },
    time: { value: 0 },
  };

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww; // always at the far plane
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 zenith;
        uniform vec3 horizon;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        uniform float sunset;
        uniform float daylight;
        uniform float time;
        varying vec3 vDir;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float s = 0.0, a = 0.5;
          for (int i = 0; i < 5; i++) { s += noise(p) * a; p = p * 2.03 + 17.0; a *= 0.5; }
          return s;
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
          if (h < 0.0) col = horizon * (1.0 + h * 0.3);

          // Sunset glow, strongest on the sun's side of the sky, near the horizon.
          float towardSun = max(dot(normalize(dir.xz + 1e-4), normalize(sunDir.xz + 1e-4)), 0.0);
          col += vec3(1.0, 0.45, 0.15) * sunset * pow(towardSun, 3.0) * exp(-abs(h) * 6.0) * 0.6;

          // Stars: fixed points that fade in as the light goes.
          float night = 1.0 - smoothstep(0.25, 0.6, daylight);
          if (night > 0.0 && h > 0.0) {
            vec3 cell = floor(dir * 260.0);
            float star = step(0.9975, hash3(cell));
            float twinkle = 0.6 + 0.4 * sin(time * 2.0 + hash3(cell + 7.0) * 40.0);
            col += vec3(star * twinkle * night * smoothstep(0.0, 0.2, h));
          }

          // Sun disc and glow.
          float d = max(dot(dir, sunDir), 0.0);
          col += sunColor * (smoothstep(0.9985, 0.9992, d) * 2.5 + pow(d, 14.0) * 0.35 * daylight + pow(d, 3.0) * 0.05 * daylight);

          // Moon: opposite the sun, pale with soft dark patches.
          vec3 moonDir = -sunDir;
          float m = dot(dir, moonDir);
          if (m > 0.9985) {
            vec2 mp = (dir - moonDir * m).xy * 900.0;
            float patches = noise(mp * 0.6) * 0.35;
            col = mix(col, vec3(0.86, 0.88, 0.95) * (1.0 - patches), smoothstep(0.9985, 0.9989, m));
          }
          col += vec3(0.5, 0.55, 0.7) * pow(max(m, 0.0), 40.0) * 0.12 * night;

          // Clouds, lit by the time of day.
          if (h > 0.0) {
            vec2 p = dir.xz / (h + 0.08) * 1.6 + vec2(time * 0.006, time * 0.002);
            float n = fbm(p);
            float cloud = smoothstep(0.52, 0.72, n) * smoothstep(0.0, 0.18, h);
            vec3 lit = mix(vec3(0.78, 0.82, 0.88), vec3(1.0), smoothstep(0.55, 0.8, n));
            vec3 cloudCol = lit * (0.12 + 0.88 * daylight) + vec3(1.0, 0.5, 0.25) * sunset * 0.35;
            cloudCol += sunColor * pow(d, 8.0) * 0.25 * daylight;
            col = mix(col, cloudCol, cloud * 0.9);
          }
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  /** Move with the camera and set every colour for the time of day `t` (0..1). */
  update(camera: THREE.Camera, time: number, t: number) {
    this.mesh.position.copy(camera.position);
    this.uniforms.time.value = time;
    const { zenith, horizon } = skyColours(t);
    this.uniforms.zenith.value.setRGB(zenith[0], zenith[1], zenith[2], THREE.SRGBColorSpace);
    this.uniforms.horizon.value.setRGB(horizon[0], horizon[1], horizon[2], THREE.SRGBColorSpace);
    const s = sunDirection(t);
    this.uniforms.sunDir.value.set(s[0], s[1], s[2]);
    this.uniforms.sunset.value = sunsetAmount(t);
    this.uniforms.daylight.value = daylight(t);
  }
}
