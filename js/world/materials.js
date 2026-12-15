// Shared materials & shader helpers for the city.
import * as THREE from 'three';
import * as TX from './textures.js';

export const COLORS = {
  cyan: 0x3ee0ff, magenta: 0xff2fb4, amber: 0xffa23a, red: 0xff3b4e, blue: 0x4a6bff,
  green: 0x3dffa8, purple: 0xa35bff, white: 0xdde8ff, pink: 0xff6fd8, teal: 0x22d3c5,
};

export const TEAM_COLORS = [new THREE.Color(0x35d6ff), new THREE.Color(0xff3d5a)];

export function neonMat(color, intensity = 3) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), fog: true });
}

export function holoMaterial(map, tint = 0xffffff, intensity = 1.6, opacity = 0.9) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map }, time: { value: 0 }, opacity: { value: opacity },
      tint: { value: new THREE.Color(tint).multiplyScalar(intensity) },
      ...THREE.UniformsLib.fog,
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform float time; uniform vec3 tint; uniform float opacity;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main(){
        vec2 uv = vUv;
        float glitch = step(0.985, fract(sin(floor(time*7.0))*43758.5)) * sin(uv.y*90.0+time*40.0)*0.02;
        uv.x += glitch + sin(uv.y*60.0+time*2.0)*0.0015;
        vec4 c = texture2D(map, uv);
        float scan = 0.8 + 0.2*sin(uv.y*500.0 - time*6.0);
        float band = 1.0 + 0.6*smoothstep(0.03,0.0,abs(fract(uv.y*0.7 - time*0.2)-0.5));
        float flick = 0.93 + 0.07*sin(time*31.0)*sin(time*11.0);
        vec3 col = c.rgb * tint * scan * band * flick;
        float edge = smoothstep(0.0,0.02,uv.x)*smoothstep(1.0,0.98,uv.x)*smoothstep(0.0,0.03,uv.y)*smoothstep(1.0,0.97,uv.y);
        gl_FragColor = vec4(col, opacity*edge);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, blending: THREE.AdditiveBlending,
  });
}

export function makeCityMaterials() {
  const asph = TX.asphalt();
  const conc = TX.concrete(1);
  const concDark = TX.concrete(5, [58, 60, 70]);
  const til = TX.tiles();
  const metal = TX.metalPanels(11);
  const metalWarm = TX.metalPanels(21, [96, 70, 52]);
  const metalTeal = TX.metalPanels(31, [40, 82, 90]);
  const M = {};
  M.asphalt = new THREE.MeshStandardMaterial({ map: asph.map, roughnessMap: asph.rough, roughness: 1, metalness: 0.0, envMapIntensity: 1.4, color: 0xb8bcc8 });
  M.tiles = new THREE.MeshStandardMaterial({ map: til.map, roughnessMap: til.rough, roughness: 0.85, metalness: 0.0, envMapIntensity: 1.2 });
  M.concrete = new THREE.MeshStandardMaterial({ map: conc.map, roughnessMap: conc.rough, roughness: 1, metalness: 0, envMapIntensity: 0.6 });
  M.base = new THREE.MeshStandardMaterial({ map: concDark.map, roughnessMap: concDark.rough, roughness: 0.9, metalness: 0.1, envMapIntensity: 0.6 });
  M.metal = new THREE.MeshStandardMaterial({ map: metal.map, roughnessMap: metal.rough, roughness: 0.75, metalness: 0.55, envMapIntensity: 1 });
  M.crateOrange = new THREE.MeshStandardMaterial({ map: metalWarm.map, roughnessMap: metalWarm.rough, roughness: 0.8, metalness: 0.4, color: 0xffb07a });
  M.crateTeal = new THREE.MeshStandardMaterial({ map: metalTeal.map, roughnessMap: metalTeal.rough, roughness: 0.8, metalness: 0.4 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.38, metalness: 0.85, envMapIntensity: 1.1 });
  M.trim = new THREE.MeshStandardMaterial({ color: 0x30343e, roughness: 0.55, metalness: 0.6 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x0a0e16, roughness: 0.05, metalness: 0.95, envMapIntensity: 1.6 });
  M.glassClear = new THREE.MeshStandardMaterial({ color: 0x5a7a99, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.28, envMapIntensity: 2, depthWrite: false });
  M.hazard = new THREE.MeshStandardMaterial({ map: TX.stripes(), roughness: 0.7, metalness: 0.2 });
  M.fabricRed = new THREE.MeshStandardMaterial({ color: 0x8a1a2a, roughness: 0.9, side: THREE.DoubleSide });
  M.fabricBlue = new THREE.MeshStandardMaterial({ color: 0x1b3a7a, roughness: 0.9, side: THREE.DoubleSide });
  M.plant = new THREE.MeshStandardMaterial({ color: 0x1d3a26, roughness: 0.85, flatShading: true });
  M.paint = new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.3, metalness: 0.6, envMapIntensity: 1.5 });
  M.carWhite = new THREE.MeshStandardMaterial({ color: 0xb9bec8, roughness: 0.22, metalness: 0.7, envMapIntensity: 1.6 });
  M.carRed = new THREE.MeshStandardMaterial({ color: 0x6e0e1c, roughness: 0.2, metalness: 0.75, envMapIntensity: 1.6 });
  for (let i = 0; i < 4; i++) {
    const f = TX.facade(i);
    M['facade' + i] = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 2.2, roughnessMap: f.rough, roughness: 1, metalness: 0.35, envMapIntensity: 1.0 });
  }
  for (const [k, c] of Object.entries(COLORS)) M['neon_' + k] = neonMat(c, 4);
  M.lampWhite = neonMat(0xcfe6ff, 6);
  M.warm = neonMat(0xffb35a, 4);
  M.redLight = neonMat(0xff1a2a, 5);
  return M;
}

// Applies planar reflections to the wet ground (high quality only).
export function addPlanarReflection(material, reflection) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tReflect = { value: reflection.texture };
    shader.uniforms.reflMatrix = { value: reflection.textureMatrix };
    shader.uniforms.reflStrength = { value: 0.9 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 reflMatrix;\nvarying vec4 vReflCoord;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvReflCoord = reflMatrix * modelMatrix * vec4(transformed,1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tReflect;\nuniform float reflStrength;\nvarying vec4 vReflCoord;')
      .replace('#include <opaque_fragment>', `
        {
          float wet = clamp(1.0 - roughnessFactor*1.25, 0.0, 1.0);
          vec2 ruv = vReflCoord.xy / vReflCoord.w;
          vec2 jitter = (vec2(sin(vReflCoord.x*37.0), cos(vReflCoord.y*41.0))) * 0.004 * (1.0-wet);
          float blur = 0.006 * (1.0 - wet) + 0.0015;
          vec3 r = texture2D(tReflect, ruv + jitter).rgb * 0.4;
          r += texture2D(tReflect, ruv + jitter + vec2(blur, 0.0)).rgb * 0.15;
          r += texture2D(tReflect, ruv + jitter - vec2(blur, 0.0)).rgb * 0.15;
          r += texture2D(tReflect, ruv + jitter + vec2(0.0, blur*2.0)).rgb * 0.15;
          r += texture2D(tReflect, ruv + jitter - vec2(0.0, blur*2.0)).rgb * 0.15;
          float fres = 0.35 + 0.65 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          outgoingLight += r * (0.15 + wet * 0.85) * reflStrength * fres;
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'planarRefl';
  material.needsUpdate = true;
}
