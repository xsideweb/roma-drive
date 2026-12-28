// HDR-конвейер: MSAA → накопление с субпиксельным сдвигом → свечение → тональная кривая.
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const mat = (fragmentShader, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
const LEVELS = 6;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(tri); this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.acc = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, depthBuffer: false });
    this.mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, o));
    this.copy = mat('uniform sampler2D t; uniform float a; void main(){ vec4 c = texture2D( t, vUv ); gl_FragColor = vec4( min( max( c.rgb, 0.0 ), vec3( 400.0 ) ), a ); }', { t: { value: null }, a: { value: 1 } }, { transparent: true });
    this.down = mat(`uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 s( vec2 o ){ vec3 c = texture2D( t, vUv + o * px ).rgb; if ( first > 0.5 ) c /= 1.0 + 0.12 * max( c.r, max( c.g, c.b ) ); return c; }
      void main(){ vec3 c = s( vec2( 0 ) ) * 0.125;
        c += ( s( vec2( -1, -1 ) ) + s( vec2( 1, -1 ) ) + s( vec2( -1, 1 ) ) + s( vec2( 1, 1 ) ) ) * 0.125;
        c += ( s( vec2( -2, 0 ) ) + s( vec2( 2, 0 ) ) + s( vec2( 0, -2 ) ) + s( vec2( 0, 2 ) ) ) * 0.0625;
        c += ( s( vec2( -2, -2 ) ) + s( vec2( 2, -2 ) ) + s( vec2( -2, 2 ) ) + s( vec2( 2, 2 ) ) ) * 0.03125;
        gl_FragColor = vec4( c, 1.0 ); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.up = mat(`uniform sampler2D t; uniform vec2 px; uniform float k;
      vec3 s( float x, float y ){ return texture2D( t, vUv + vec2( x, y ) * px ).rgb; }
      void main(){ vec3 c = s( 0., 0. ) * 4. + ( s( -1., 0. ) + s( 1., 0. ) + s( 0., -1. ) + s( 0., 1. ) ) * 2. + s( -1., -1. ) + s( 1., -1. ) + s( -1., 1. ) + s( 1., 1. );
        gl_FragColor = vec4( c / 16.0 * k, 1.0 ); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true });
    this.out = mat(`uniform sampler2D t; uniform sampler2D b; uniform float bloom; uniform float asp; uniform vec3 wb;
      void main(){ vec3 c = mix( texture2D( t, vUv ).rgb, texture2D( b, vUv ).rgb / 3.69, bloom ) * wb;
        vec2 q = ( vUv - 0.5 ) * vec2( asp, 1.0 ) / max( asp, 1.0 ); float v = 1.0 - 0.75 * dot( q, q ); c *= v * v;
        gl_FragColor = vec4( c, 1.0 );
        #include <tonemapping_fragment>
        vec3 g = pow( max( gl_FragColor.rgb, 0.0 ), vec3( 1.28 ) ) * 1.1; float l = dot( g, vec3( 0.2126, 0.7152, 0.0722 ) );
        gl_FragColor.rgb = max( mix( vec3( l ), g, 1.15 ), 0.0 );
        #include <colorspace_fragment>
        float n = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5;
        gl_FragColor.rgb += n * 0.008; }`,
    { t: { value: null }, b: { value: null }, bloom: { value: 0.05 }, asp: { value: 1 }, wb: { value: new THREE.Vector3(1, 1, 1) } }, { toneMapped: true });
  }

  setSize(w, h) {
    this.w = w; this.h = h;
    this.scene.setSize(w, h); this.acc.setSize(w, h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.out.uniforms.asp.value = w / h;
  }

  pass(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.quad, this.cam); }

  render(scene, camera, n) {
    const r = this.r;
    r.setRenderTarget(this.scene); r.clear(); r.render(scene, camera);
    r.autoClear = false;
    this.copy.uniforms.t.value = this.scene.texture; this.copy.uniforms.a.value = 1 / (n + 1);
    this.pass(this.copy, this.acc);
    let src = this.acc;
    this.mips.forEach((m, i) => { const u = this.down.uniforms; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); u.first.value = i ? 0 : 1; this.pass(this.down, m); src = m; });
    for (let i = LEVELS - 1; i > 0; i--) { const u = this.up.uniforms, s = this.mips[i]; u.t.value = s.texture; u.px.value.set(1 / s.width, 1 / s.height); u.k.value = 0.8; this.pass(this.up, this.mips[i - 1]); }
    this.out.uniforms.t.value = this.acc.texture; this.out.uniforms.b.value = this.mips[0].texture;
    // сумма весов уровней: 1 + .8 + .64 + …
    this.out.uniforms.bloom.value = this.bloom ?? 0.05;
    this.pass(this.out, null);
    r.autoClear = true;
  }
}
