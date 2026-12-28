// Кадр: мир (MSAA) → объёмный свет → смаз движения → блики ламп и дождь → салон со стёклами → свечение и тональная кривая.
import * as THREE from 'three';
import { Post } from '../post.js';
import { LIGHT, NC, NL, NOISE, U } from './glsl.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
const fs = (body, uniforms, o) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + body, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
const RAY = `uniform mat4 uIVP; uniform vec3 uEye; uniform sampler2D tZ; uniform vec2 uNF;
vec3 rayAt( vec2 u ){ vec4 a = uIVP * vec4( u * 2. - 1., 1., 1. ); return normalize( a.xyz / a.w - uEye ); }
float distAt( vec2 u, vec3 rd ){ float z = texture2D( tZ, u ).r; if ( z >= .999999 ) return 2000.; vec4 a = uIVP * vec4( u * 2. - 1., z * 2. - 1., 1. ); return distance( a.xyz / a.w, uEye ); }`;

export class Pipeline extends Post {
  constructor(renderer, samples = 4) {
    super(renderer); this.scene.samples = samples;
    const H = THREE.HalfFloatType; this.q = { fog: 0.5, blur: 1 };
    this.world = new THREE.WebGLRenderTarget(4, 4, { type: H, samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.fogT = new THREE.WebGLRenderTarget(4, 4, { type: H, depthBuffer: false }); this.lit = new THREE.WebGLRenderTarget(4, 4, { type: H, depthBuffer: false });
    this.comp = new THREE.WebGLRenderTarget(4, 4, { type: H, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const ray = { uIVP: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, tZ: { value: this.world.depthTexture }, uNF: { value: new THREE.Vector2() } }; this.ray = ray;
    this.out.fragmentShader = this.out.fragmentShader.replace('vec3( 1.28 ) ) * 1.1', 'vec3( 1.36 ) ) * 1.12').replace('g, 1.15 )', 'g, 1.5 )');
    // --- объёмный свет: равноугольная выборка вокруг каждой лампы даёт гладкие конусы без шума
    this.fogM = fs(`${NOISE}${LIGHT}${RAY} uniform float uDens;
      float hg( float c, float g ){ float k = 1. + g * g - 2. * g * c; return ( 1. - g * g ) / ( 12.566 * k * sqrt( k ) ); }
      float mist( vec3 p ){ vec2 q = vec2( p.x, p.z - uFlow ) ; return .62 + .75 * vn( q * .05 + uTime * .06 ) * vn( q * .13 + p.y * .2 - uTime * .05 ) * 1.7; }
      void main(){ vec3 rd = rayAt( vUv ), ro = uEye; float T = distAt( vUv, rd ), Tm = min( T, 700. ), tr = exp( -uSig * T );
        float up = dot( rd, uUp ); vec3 acc = uHaze * ( 1. + .9 * exp( -abs( up ) * 9. ) ) * ( 1. - tr ); float ss = uSig * uDens;
        for ( int i = 0; i < NL; i++ ) { float w = uLamp[ i ].w; if ( w <= 0. ) continue; vec3 L = uLamp[ i ].xyz, d = L - ro; float t0 = dot( d, rd ), D = max( length( d - rd * t0 ), .12 ), a = atan( -t0 / D ), b = atan( ( Tm - t0 ) / D ); if ( b <= a ) continue; vec3 s = vec3( 0. );
          for ( int k = 0; k < 6; k++ ) { float th = mix( a, b, ( float( k ) + .5 ) / 6. ), t = clamp( t0 + D * tan( th ), 0., Tm ); vec3 p = ro + rd * t, l = normalize( p - L ); s += lampI( -dot( l, uUp ) ) * ( hg( dot( l, -rd ), .55 ) + .05 ) * exp( -uSig * t ) * mist( p ); }
          acc += uLampC[ i ] * w * ss * s * ( b - a ) / ( 6. * D ); }
        for ( int i = 0; i < NC; i++ ) { float w = uCar[ i ].w; if ( w == 0. ) continue; vec3 L = uCar[ i ].xyz, d = L - ro; float t0 = dot( d, rd ), D = max( length( d - rd * t0 ), .25 ), a = atan( -t0 / D ), b = atan( ( Tm - t0 ) / D ); if ( b <= a ) continue; vec3 s = vec3( 0. );
          for ( int k = 0; k < 3; k++ ) { float th = mix( a, b, ( float( k ) + .5 ) / 3. ), t = clamp( t0 + D * tan( th ), 0., Tm ); vec3 l = normalize( ro + rd * t - L ); s += carI( i, l ) * ( hg( dot( l, -rd ), .6 ) + .03 ) * exp( -uSig * t ); }
          acc += s * ss * ( b - a ) / ( 3. * D ); }
        if ( uHead.w > 0. ) { float j = h12( gl_FragCoord.xy + fract( uTime ) * 60. ), e = 0., pt = 2.; for ( int k = 0; k < 9; k++ ) { float t = 2.5 * pow( 34., ( float( k ) + j ) / 9. ); if ( t > Tm ) break; vec3 q = headQ( ro + rd * t ); e += beam( q ) / ( dot( q, q ) + 1. ) * exp( -uSig * t * 2. ) * ( t - pt ); pt = t; } acc += HEADC * e * 13000. * uHead.w * ss * .055; }
        gl_FragColor = vec4( acc, tr ); }`, { ...U, ...ray, uDens: { value: 0.9 } });
    this.litM = fs(`${RAY} uniform sampler2D tW, tF; uniform vec2 uPx; void main(){ vec4 w = texture2D( tW, vUv ); vec3 rd = rayAt( vUv ); float T = distAt( vUv, rd ); vec4 f = vec4( 0. ); float ws = 0.; vec2 b = floor( vUv / uPx - .5 ) + .5, r = vUv / uPx - b;
      for ( int i = 0; i < 4; i++ ) { vec2 o = vec2( i & 1, i >> 1 ), u = ( b + o ) * uPx; float g = ( o.x > .5 ? r.x : 1. - r.x ) * ( o.y > .5 ? r.y : 1. - r.y ) + .002, t = distAt( u, rd ); g /= 1. + 12. * abs( t - T ) / ( T + .5 ); f += texture2D( tF, u ) * g; ws += g; } f /= ws;
      gl_FragColor = vec4( w.rgb * exp( -uP.x * T ) + f.rgb, T > 1500. ? 0. : w.a ); }`.replace('void main', 'uniform vec2 uP; void main'), { ...ray, tW: { value: this.world.texture }, tF: { value: this.fogT.texture }, uPx: { value: new THREE.Vector2() }, uP: { value: new THREE.Vector2(0.0045, 0) } });
    // --- смаз движения: скорость пикселя восстанавливается по глубине и движению автомобиля
    this.blurM = fs(`${RAY} uniform sampler2D tL; uniform mat4 uVP; uniform vec3 uVel; uniform float uYaw, uTau; uniform vec2 uRes; void main(){ vec4 c0 = texture2D( tL, vUv ); vec3 rd = rayAt( vUv ); float T = distAt( vUv, rd ); vec3 p = uEye + rd * min( T, 1200. ), v = vec3( uVel.x - uYaw * p.z, uVel.y, uVel.z + uYaw * p.x ) * c0.a; if ( T > 1500. ) v = vec3( -uYaw * p.z, 0., uYaw * p.x );
      vec3 q = p - v * uTau; vec4 h = uVP * vec4( q, 1. ); vec2 d = h.w > .02 ? h.xy / h.w * .5 + .5 - vUv : vec2( 0. ); float l = length( d * vec2( uRes.x / uRes.y, 1. ) ); if ( l > .09 ) d *= .09 / l; if ( l < 8e-4 ) { gl_FragColor = vec4( c0.rgb, 1. ); return; }
      float j = fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( .06711, .00584 ) ) ) ) - .5; vec3 s = vec3( 0. ); float w = 0.; for ( int i = 0; i < 11; i++ ) { vec4 c = texture2D( tL, clamp( vUv + d * ( ( float( i ) + .5 + j ) / 11. - .5 ), .001, .999 ) ); float g = i == 5 ? 1. : .15 + .85 * step( .01, c.a ); s += c.rgb * g; w += g; } gl_FragColor = vec4( s / w, 1. ); }`, { ...ray, tL: { value: this.lit.texture }, uVP: { value: new THREE.Matrix4() }, uVel: { value: new THREE.Vector3() }, uYaw: { value: 0 }, uTau: { value: 0.012 }, uRes: { value: new THREE.Vector2() } });
    this.bg = fs('uniform sampler2D t; void main(){ gl_FragColor = vec4( textureLod( t, vUv, lod ).rgb, 1. ); }'.replace('void', 'uniform float lod; void'), { t: { value: this.comp.texture }, lod: { value: 0 } });

    // --- звёздчатые блики ламп и фар
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.maxG = 220; this.gP = new THREE.InstancedBufferAttribute(new Float32Array(this.maxG * 4), 4); this.gC = new THREE.InstancedBufferAttribute(new Float32Array(this.maxG * 4), 4); g.setAttribute('iP', this.gP); g.setAttribute('iC', this.gC); g.instanceCount = 0;
    this.glare = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { tZ: ray.tZ, uAsp: { value: 1 }, uNF: ray.uNF, uSig: U.uSig, uFwd: U.uFwd }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec4 iP, iC; varying vec2 vQ; varying vec3 vC; varying float vK, vS; uniform sampler2D tZ; uniform vec2 uNF; uniform float uAsp, uSig, uFwd; float lin( float z ){ return uNF.x * uNF.y / ( uNF.y - z * ( uNF.y - uNF.x ) ); }
        void main(){ vec4 c = projectionMatrix * viewMatrix * vec4( iP.xyz, 1. ); float d = c.w; vec2 n = c.xy / d; float vis = 0.;
          if ( d > .4 && abs( n.x ) < 1.3 && abs( n.y ) < 1.3 ) { if ( uFwd > .5 ) vis = 1.; else for ( int i = 0; i < 5; i++ ) { vec2 o = i == 0 ? vec2( 0. ) : i == 1 ? vec2( .0022, 0. ) : i == 2 ? vec2( -.0022, 0. ) : i == 3 ? vec2( 0., .003 ) : vec2( 0., -.003 ); vis += lin( textureLod( tZ, clamp( n * .5 + .5 + o, .001, .999 ), 0. ).r ) > d - 1.2 ? .2 : 0.; } }
          float E = iC.a / ( d * d + 6. ) * exp( -uSig * d * .8 ), k = pow( E, .55 ) * vis; vK = clamp( k, 0., 2.2 ); vC = iC.rgb; vS = iP.w; float s = ( .055 + .2 * min( vK, 1.4 ) ) * ( vS > .5 ? 1. : .6 ); vQ = position.xy; vec2 z = vec2( s * 2.4, s ); if ( uFwd > .5 ) z = vec2( s * .5 ); if ( k < .004 ) { gl_Position = vec4( 2., 2., 2., 1. ); return; } gl_Position = vec4( n + position.xy * z * vec2( 1. / uAsp, 1. ), 0., 1. ); }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC; varying float vK, vS; uniform float uFwd; void main(){ vec2 q = vQ * vec2( uFwd > .5 ? 1. : 2.4, 1. ); float r = length( q ), e = max( 0., 1. - max( abs( vQ.x ), abs( vQ.y ) ) ), a = atan( q.y, q.x ); float core = exp( -r * r * 260. ) * 9., halo = .045 / ( .02 + r * r * 9. ) * smoothstep( 1., .1, r ) * .32;
        float star = pow( abs( cos( a * 3. + .5 ) ), 90. ) * exp( -r * 4.6 ) * .85 + pow( abs( cos( a * 2. + 1.2 ) ), 140. ) * exp( -r * 6.5 ) * .5, line = exp( -abs( q.y ) * 95. ) * exp( -abs( vQ.x ) * 3.4 ) * .85; if ( uFwd > .5 ) star = line = 0.;
        gl_FragColor = vec4( ( mix( vC, vec3( 1. ), .35 ) * core + vC * ( halo + star + line * vS ) ) * vK * e * e * .62, 1. ); }` }));
    this.glare.frustumCulled = false; this.glare.layers.enableAll();

    // --- дождь в воздухе
    const N = 9000, r = new THREE.InstancedBufferGeometry(); r.setAttribute('position', g.attributes.position); r.setIndex([0, 1, 2, 0, 2, 3]); const S = new Float32Array(N * 4); for (let i = 0; i < N * 4; i++) S[i] = Math.random(); r.setAttribute('iS', new THREE.InstancedBufferAttribute(S, 4)); r.instanceCount = N; this.nRain = N;
    this.rain = new THREE.Mesh(r, new THREE.ShaderMaterial({ uniforms: { ...U, ...ray, uOff: { value: new THREE.Vector3() }, uRel: { value: new THREE.Vector3(0, -9, 0) }, uRes: { value: new THREE.Vector2() } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
      vertexShader: `${LIGHT} attribute vec4 iS; uniform vec3 uOff, uRel; uniform vec2 uRes; varying vec2 vQ; varying vec3 vC; varying float vD; varying vec2 vS;
        void main(){ vec3 B = vec3( 34., 15., 62. ), p = mod( iS.xyz * B + uOff, B ) - vec3( 17., 3.2, 56. ); vec3 v = uRel * ( .85 + .3 * iS.w ), t = v * .0115; vec4 a = projectionMatrix * viewMatrix * vec4( p, 1. ), b = projectionMatrix * viewMatrix * vec4( p + t, 1. ); vQ = position.xy; vC = vec3( 0. ); vD = distance( p, cameraPosition );
          bool in_ = abs( p.x ) < 1.15 && p.z > -2.8 && p.z < 2.8 && p.y < 1.45; if ( a.w < .3 || b.w < .3 || in_ ) { gl_Position = vec4( 2., 2., 2., 1. ); return; }
          vec2 A = a.xy / a.w, C = b.xy / b.w, d = ( C - A ) * vec2( uRes.x / uRes.y, 1. ); float l = length( d ); d = l > 1e-5 ? d / l : vec2( 0., 1. ); float wd = max( .0021 / a.w, 1.1 / uRes.y ); vec2 n = vec2( -d.y, d.x ) * wd * vec2( uRes.y / uRes.x, 1. ); vec2 q = mix( A, C, position.y * .5 + .5 ) + n * position.x; vS = q * .5 + .5; gl_Position = vec4( q, 0., 1. );
          vec3 V = normalize( cameraPosition - p ), s = uHaze * 1.6; for ( int i = 0; i < NL; i++ ) { if ( uLamp[ i ].w <= 0. ) continue; vec3 L = p - uLamp[ i ].xyz; float r2 = dot( L, L ); L /= sqrt( r2 ); s += uLampC[ i ] * uLamp[ i ].w * lampI( -dot( L, uUp ) ) / r2 * ( .05 + .5 * pow( max( dot( L, V ), 0. ), 5. ) ); }
          for ( int i = 0; i < NC; i++ ) { if ( uCar[ i ].w == 0. ) continue; vec3 L = p - uCar[ i ].xyz; float r2 = dot( L, L ) + .5; L /= sqrt( r2 ); s += carI( i, L ) / r2 * ( .02 + .4 * pow( max( dot( L, V ), 0. ), 8. ) ); }
          vec3 h = headQ( p ); s += HEADC * 13000. * uHead.w * beam( h ) / ( dot( h, h ) + 2. ) * .05;
          float cover = clamp( .0021 / a.w / wd, .12, 1. ), len = clamp( .012 / max( l, .012 ) + .12, 0., 1. ); vC = s * cover * len * .85 * smoothstep( .9, 2.4, vD ) * smoothstep( 56., 34., vD ); }`,
      fragmentShader: `${RAY} varying vec2 vQ; varying vec3 vC; varying float vD; varying vec2 vS; void main(){ vec3 rd = rayAt( vS ); if ( distAt( vS, rd ) < vD ) discard; gl_FragColor = vec4( vC * ( 1. - vQ.x * vQ.x ) * smoothstep( 1., .5, abs( vQ.y ) ), 1. ); }` }));
    this.rain.frustumCulled = false; this.rain.layers.enableAll(); this.vp = new THREE.Matrix4(); this.gn = 0;
  }

  setSize(w, h) {
    this.comp.texture.generateMipmaps = true; super.setSize(w, h);
    // буфер глубины нельзя растянуть: при новом размере нужен новый, иначе кадр мира перестаёт рисоваться
    if (this.world.width !== w || this.world.height !== h) { this.world.dispose(); this.world.depthTexture.dispose(); this.world.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); this.ray.tZ.value = this.world.depthTexture; }
    this.world.setSize(w, h); this.lit.setSize(w, h); this.comp.setSize(w, h); const f = this.q.fog, a = Math.ceil(w * f), b = Math.ceil(h * f); this.fogT.setSize(a, b); this.litM.uniforms.uPx.value.set(1 / a, 1 / b);
    this.blurM.uniforms.uRes.value.set(w, h); this.rain.material.uniforms.uRes.value.set(w, h); this.glare.material.uniforms.uAsp.value = w / h;
  }

  addGlare(p, c, I, big = 1) { if (this.gn >= this.maxG) return; const i = this.gn++; this.gP.setXYZW(i, p.x, p.y, p.z, big); this.gC.setXYZW(i, c.x, c.y, c.z, I); }

  /** draw(scene, слой) выполняет вызывающий: мир и салон лежат в одной сцене на разных слоях. */
  frame({ scene, camera, wcam, vel, yaw, tau }) {
    const r = this.r; r.autoClear = false; r.setClearColor(0, 1);
    this.glare.geometry.instanceCount = this.gn; this.gP.needsUpdate = this.gC.needsUpdate = true;
    r.setRenderTarget(this.world); r.clear(); r.render(scene, wcam);
    this.vp.multiplyMatrices(wcam.projectionMatrix, wcam.matrixWorldInverse); this.ray.uIVP.value.copy(this.vp).invert(); this.ray.uEye.value.setFromMatrixPosition(wcam.matrixWorld); this.ray.uNF.value.set(wcam.near, wcam.far);
    this.pass(this.fogM, this.fogT); this.litM.uniforms.uP.value.x = U.uSig.value; this.pass(this.litM, this.lit);
    const B = this.blurM.uniforms; B.uVP.value.copy(this.vp); B.uVel.value.copy(vel); B.uYaw.value = yaw; B.uTau.value = tau * this.q.blur; this.pass(this.blurM, this.comp);
    r.setRenderTarget(this.comp); if (this.rain.geometry.instanceCount) r.render(this.rain, wcam); this.comp.texture.generateMipmaps = true; r.render(this.glare, wcam); this.comp.texture.generateMipmaps = false;
    // салон
    r.setRenderTarget(this.scene); r.clear(); this.quad.material = this.bg; r.render(this.quad, this.cam); r.clearDepth(); this.beforeCabin?.(); r.render(scene, camera);
    // свечение и вывод
    let src = this.scene; this.mips.forEach((m, i) => { const u = this.down.uniforms; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); u.first.value = i ? 0 : 1; this.pass(this.down, m); src = m; });
    for (let i = this.mips.length - 1; i > 0; i--) { const u = this.up.uniforms, s = this.mips[i]; u.t.value = s.texture; u.px.value.set(1 / s.width, 1 / s.height); u.k.value = 0.86; this.pass(this.up, this.mips[i - 1]); }
    this.out.uniforms.t.value = this.scene.texture; this.out.uniforms.b.value = this.mips[0].texture; this.out.uniforms.bloom.value = 0.085; this.pass(this.out, null); if (this.dbg) { this.bg.uniforms.t.value = this[this.dbg].texture; this.pass(this.bg, null); this.bg.uniforms.t.value = this.comp.texture; } r.autoClear = true; this.gn = 0;
  }
}
