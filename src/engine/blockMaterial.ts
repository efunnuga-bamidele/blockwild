import * as THREE from 'three';
import { paintAtlas } from '../assets/textures';
import { TILE_COUNT, TILE_SIZE } from '../assets/tiles';

/** All block textures in one texture array: crisp pixels up close, smooth mipmaps far away. */
export function createBlockTextures(): THREE.DataArrayTexture {
  const tex = new THREE.DataArrayTexture(paintAtlas(), TILE_SIZE, TILE_SIZE, TILE_COUNT);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export interface FogSettings {
  color: THREE.Color;
  near: number;
  far: number;
}

const vertexShader = /* glsl */ `
  attribute float layer;
  attribute float light;
  attribute vec2 levels;
  uniform float time;
  varying vec2 vLevels;
  uniform float flow;
  varying vec2 vUv;
  varying float vLayer;
  varying float vLight;
  varying float vDist;
  void main() {
    vUv = uv + flow * vec2(time * 0.035, time * 0.021);
    vLayer = layer;
    vLight = light;
    vLevels = levels;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDist = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2DArray atlas;
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  uniform float alphaCut;
  uniform float brightness;
  uniform float daylight;
  uniform float flicker;
  uniform vec3 skyTint;
  varying vec2 vLevels;
  varying vec2 vUv;
  varying float vLayer;
  varying float vLight;
  varying float vDist;
  void main() {
    vec4 tex = texture(atlas, vec3(vUv, vLayer));
    if (tex.a < alphaCut) discard;
    // Light level (0–1) to brightness: each level down is a bit darker, with a little left at 0.
    float skyB = pow(0.8, 15.0 * (1.0 - vLevels.x));
    float blockB = pow(0.8, 15.0 * (1.0 - vLevels.y)) * flicker;
    vec3 lightCol = max(skyB * daylight * skyTint, blockB * vec3(1.0, 0.82, 0.6));
    lightCol = max(lightCol, vec3(0.03));
    // Light levels are meant as on-screen brightness; convert to linear before the sRGB output.
    lightCol = pow(lightCol, vec3(2.2));
    vec3 color = tex.rgb * vLight * brightness * lightCol;
    float fog = smoothstep(fogNear, fogFar, vDist);
    gl_FragColor = vec4(mix(color, fogColor, fog), tex.a);
    #include <colorspace_fragment>
  }
`;

/** Shared uniforms so fog and time update every block material at once. */
export function createBlockMaterials(atlas: THREE.DataArrayTexture, fog: FogSettings) {
  const shared = {
    atlas: { value: atlas },
    fogColor: { value: fog.color },
    fogNear: { value: fog.near },
    fogFar: { value: fog.far },
    time: { value: 0 },
    brightness: { value: 1 },
    daylight: { value: 1 },
    flicker: { value: 1 },
    skyTint: { value: new THREE.Color(1, 1, 1) },
  };
  const opaque = new THREE.ShaderMaterial({
    uniforms: { ...shared, alphaCut: { value: 0.5 }, flow: { value: 0 } },
    vertexShader,
    fragmentShader,
  });
  const liquid = new THREE.ShaderMaterial({
    uniforms: { ...shared, alphaCut: { value: 0.01 }, flow: { value: 1 } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return { opaque, liquid, uniforms: shared };
}
