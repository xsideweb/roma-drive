// Загрузка модели и шейдерная часть реального времени:
// запечённая освещённость в вершинах + локальный зонд отражений с коррекцией параллакса.
import * as THREE from 'three';
import { ROOF_T } from '../model/matinfo.js';
import { createMirrors } from './mirrors.js';
import { createMaterials } from './materials.js';
import { drawScreen, averageColor, labelTexture } from './screen.js';

export const uniforms = {
  uLed: { value: new THREE.Color(0, 0, 0) },
  uScr: { value: new THREE.Color(0, 0, 0) },
  uProbe: { value: new THREE.Vector3(0, 0.86, -0.1) },
  uBoxMin: { value: new THREE.Vector3(-0.8, 0.0, -1.3) },
  uBoxMax: { value: new THREE.Vector3(0.8, 1.24, 2.0) },
  uOuter: { value: null }, uOutLod: { value: 5 }, uOutK: { value: 1 },
  uSat: { value: 1 },
  uGI: { value: new THREE.Vector3(1, 1, 1) }, // баланс рассеянного света
};

const ROOF = `vec3( ${ROOF_T.map((x) => x.toFixed(3)).join(', ')} )`;

/** Подмешивает запечённый свет в стандартный PBR-шейдер three.js. */
function patch(mat, { probe = true, outer = false } = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aIrr; attribute vec2 aFx; varying vec3 vIrr; varying vec3 vWP; uniform vec3 uLed; uniform vec3 uScr; uniform vec3 uGI; uniform float uSat;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vIrr = mix( vec3( dot( aIrr, vec3( 0.2126, 0.7152, 0.0722 ) ) ), aIrr, uSat ) * uGI + uLed * aFx.x + uScr * aFx.y; vWP = ( modelMatrix * vec4( position, 1.0 ) ).xyz;`);
    const envPars = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
      'vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );',
      `vec3 bInv = 1.0 / ( reflectVec + step( abs( reflectVec ), vec3( 1e-5 ) ) * 1e-5 );
       vec3 bA = ( uBoxMax - vWP ) * bInv, bB = ( uBoxMin - vWP ) * bInv, bM = max( bA, bB );
       float bD = all( greaterThan( vWP, uBoxMin ) ) && all( lessThan( vWP, uBoxMax ) ) ? max( min( min( bM.x, bM.y ), bM.z ), 0.0 ) : 1e3;
       vec3 bR = normalize( vWP + reflectVec * bD - uProbe );
       vec4 envMapColor = textureLod( envMap, envMapRotation * bR, roughnessToMip( roughness ) );
       ${outer ? 'if ( bD > 9e2 ) envMapColor = textureLod( uOuter, envMapRotation * reflectVec, roughness * ( 2.0 - roughness ) * uOutLod ) * uOutK;' : ''}`);
    const dir = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',
      `getDirectionalLightInfo( directionalLight, directLight );
       { vec3 sD = inverseTransformDirection( directLight.direction, viewMatrix ); float sT = ( 1.215 - vWP.y ) / max( sD.y, 1e-3 ); vec3 sP = vWP + sD * sT;
         if ( sD.y > 0.02 && sT > 0.0 && abs( sP.x ) < 0.47 && sP.z > -0.1 && sP.z < 1.25 ) directLight.color *= ${ROOF}; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vIrr; varying vec3 vWP; ${outer ? 'uniform samplerCube uOuter; uniform float uOutLod; uniform float uOutK;' : ''} uniform vec3 uProbe; uniform vec3 uBoxMin; uniform vec3 uBoxMax; uniform vec3 uGI;`)
      .replace('#include <lights_fragment_begin>', dir)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( RE_IndirectDiffuse )
        {
          vec3 pG = getIBLIrradiance( nonPerturbedNormal );
          float lG = max( luminance( pG ), 1e-5 ), lN = luminance( iblIrradiance ), lB = luminance( vIrr );
          iblIrradiance = vIrr * clamp( lN / lG, 0.45, 1.7 );
          float so = clamp( lB / lG * 1.15, 0.0, 1.0 );
          so = mix( so, sqrt( so ), 0.5 );
          radiance *= so * mix( vec3( 1.0 ), uGI / luminance( uGI ), 0.6 );
          #ifdef USE_CLEARCOAT
            clearcoatRadiance *= mix( so, 1.0, 0.25 );
          #endif
        }
        #endif`);
    if (probe) s.fragmentShader = s.fragmentShader.replace('#include <envmap_physical_pars_fragment>', envPars);
  };
  mat.customProgramCacheKey = () => 'bake' + probe + outer;
}

export async function loadCabin(onProgress) {
  const res = await fetch('assets/cabin.bin.gz');
  if (!res.ok) throw new Error('Нет файла модели: выполните npm run model');
  const total = +res.headers.get('content-length') || 0;
  let got = 0;
  const counted = res.body.pipeThrough(new TransformStream({ transform(ch, c) { got += ch.byteLength; onProgress?.(total ? Math.min(1, got / total) : 0); c.enqueue(ch); } }));
  // сервер может сам распаковать .gz — определяем по сигнатуре
  let buf = new Uint8Array(await new Response(counted).arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const hl = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl))), base = buf.byteOffset + 4 + hl;
  const view = (T, [o, n]) => new T(buf.buffer, base + o, n);

  const materials = createMaterials(), group = new THREE.Group(), nc = head.channels.reduce((s, c) => s + c[1], 0);
  const screens = { day: drawScreen(false), night: drawScreen(true) };
  screens.day.avg = averageColor(screens.day); screens.night.avg = averageColor(screens.night);
  const meshes = {};
  for (const m of head.meshes) {
    const g = new THREE.BufferGeometry(), n = m.pos[1] / 3, bake = view(Uint16Array, m.bake);
    g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, m.pos), 3));
    const nq = view(Int16Array, m.nor), nf = new Float32Array(nq.length); for (let i = 0; i < nq.length; i++) nf[i] = nq[i] / 32767;
    g.setAttribute('normal', new THREE.BufferAttribute(nf, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, m.uv), 2));
    g.setIndex(new THREE.BufferAttribute(view(Uint32Array, m.idx), 1));
    const sets = {}; let c0 = 0;
    for (const [name, c] of head.channels.slice(0, 3)) { const a = new Uint16Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a[i * 3 + k] = bake[i * nc + c0 + k]; sets[name] = new THREE.Float16BufferAttribute(a, 3); c0 += c; }
    const fx = new Uint16Array(n * 2); for (let i = 0; i < n; i++) { fx[i * 2] = bake[i * nc + 9]; fx[i * 2 + 1] = bake[i * nc + 10]; }
    g.setAttribute('aFx', new THREE.Float16BufferAttribute(fx, 2)); g.setAttribute('aIrr', sets.day);
    const mat = materials[m.mat], mesh = new THREE.Mesh(g, mat);
    mesh.name = m.mat; mesh.userData.sets = sets;
    const clear = ['glass', 'glassRoof', 'crystal'].includes(m.mat);
    mesh.castShadow = !clear; mesh.receiveShadow = !clear;
    if (clear) mesh.renderOrder = m.mat === 'crystal' ? 2 : 1;
    if (!clear) patch(mat, { probe: true, outer: ['mirror', 'chrome', 'paint', 'gloss'].includes(m.mat) });
    mat.shadowSide = THREE.DoubleSide;
    meshes[m.mat] = mesh; group.add(mesh);
  }
  materials.screen.emissiveMap = screens.day;

  // подписи клавиш у кристалла (та же матрица, что у консоли в model/cabin.js)
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.1935, 0.0151), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: labelTexture('keys'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, roughness: 1, envMapIntensity: 0 }));
  keys.name = 'keys';
  keys.rotation.x = -Math.PI / 2; keys.position.set(0, 0.0039, -0.068);
  const con = new THREE.Group(); con.position.set(0, 0.468, -0.42); con.rotation.x = 0.083; con.add(keys); group.add(con);
  materials.keys = keys.material; group.userData.keys = keys;
  // зеркала: каждое стекло — отдельная плоскость с собственным отражением
  const mirrors = createMirrors(meshes.mirror); group.add(...mirrors.list); meshes.mirror.visible = false;
  return { group, meshes, materials, screens, mirrors };
}
