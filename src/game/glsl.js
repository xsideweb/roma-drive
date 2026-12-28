// Общий свет ночной трассы. Все координаты — в системе автомобиля (кабина неподвижна, мир едет).
import * as THREE from 'three';
import { TOUCH } from './device.js';

export const NL = TOUCH ? 6 : 12, NC = TOUCH ? 5 : 12;
const vec = (n, V) => Array.from({ length: n }, () => new V());

/** Единый набор uniform-ов: лампы, фары машин, свои фары, погода. */
export const U = {
  uLamp: { value: vec(NL, THREE.Vector4) }, uLampC: { value: vec(NL, THREE.Vector3) },
  uCar: { value: vec(NC, THREE.Vector4) }, uCarD: { value: vec(NC, THREE.Vector4) },
  uHead: { value: new THREE.Vector4(0, 0.42, -2.45, 1) }, uHeadD: { value: new THREE.Vector3(0, 0, -1) }, uHigh: { value: 0 },
  uUp: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uWet: { value: 0.8 }, uRain: { value: 1 }, uSig: { value: 0.0045 }, uFwd: { value: 0 },
  uHaze: { value: new THREE.Color(0.02, 0.022, 0.028) }, uAmb: { value: new THREE.Color(0.03, 0.034, 0.042) }, uFlow: { value: 0 },
};

export const NOISE = `
float h11( float p ){ p = fract( p * .1031 ); p *= p + 33.33; return fract( p * ( p + p ) ); }
float h12( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
vec2 h22( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * vec3( .1031, .1030, .0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }
float vn( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( h12( i ), h12( i + vec2( 1, 0 ) ), f.x ), mix( h12( i + vec2( 0, 1 ) ), h12( i + 1. ), f.x ), f.y ); }`;

export const LIGHT = `
#define NL ${NL}
#define NC ${NC}
uniform vec4 uLamp[ NL ]; uniform vec3 uLampC[ NL ]; uniform vec4 uCar[ NC ]; uniform vec4 uCarD[ NC ];
uniform vec4 uHead; uniform vec3 uHeadD; uniform float uHigh; uniform vec3 uUp; uniform float uTime, uWet, uRain, uSig, uFwd, uFlow; uniform vec3 uHaze, uAmb;
const vec3 HEADC = vec3( .86, .95, 1.12 );
// сила света фонаря: «крыло летучей мыши», отсечка у горизонта. c — косинус от вертикали вниз
float lampI( float c ){ return smoothstep( .1, .46, c ) * ( 1.25 - .45 * c ); }
// собственные матричные фары: ближний с резкой светотеневой границей и подъёмом вправо, дальний по запросу
float beam( vec3 q ){
  float z = -q.z; if ( z < .05 ) return 0.; float h = q.x / z, v = q.y / z;
  float cut = .5 - .5 * tanh( ( v + .006 - clamp( h * .16, 0., .016 ) ) * 260. );
  float lo = exp( -h * h * 14. - pow( ( v + .022 ) * 24., 2. ) ) + .3 * exp( -h * h * 2.4 - pow( ( v + .06 ) * 11., 2. ) ) + .05 * exp( -h * h * .8 - pow( ( v + .14 ) * 5., 2. ) );
  float hi = exp( -h * h * 42. - pow( v * 13., 2. ) ) * 1.5 + .16 * exp( -h * h * 5. - v * v * 26. );
  return lo * cut + .004 * exp( -h * h * 2. - v * v * 30. ) + hi * uHigh;
}
vec3 headQ( vec3 P ){ vec3 q = P - uHead.xyz; q.y -= q.z * -uHeadD.y; q.x += uHeadD.x * q.z; return q; }
// чужие машины: w > 0 — фары, w < 0 — красные фонари
vec3 carI( int i, vec3 out_ ){ float c = dot( out_, uCarD[ i ].xyz ), k = uCar[ i ].w;
  if ( uCarD[ i ].w > .5 ) return vec3( 1., .95, .88 ) * k * ( .012 * smoothstep( 0., .5, c ) + smoothstep( .955, .998, c ) * ( .5 - .5 * tanh( ( dot( out_, uUp ) + .012 ) * 130. ) ) );
  return vec3( 1., .035, .02 ) * k * smoothstep( -.1, .7, c ); }
float ggx( vec3 N, vec3 V, vec3 L, float a ){ vec3 H = normalize( V + L ); float nh = max( dot( N, H ), 0. ), nl = max( dot( N, L ), 0. ), nv = max( dot( N, V ), 1e-3 ), a2 = a * a;
  float d = nh * nh * ( a2 - 1. ) + 1., k = a * .5; float vh = max( dot( V, H ), 0. ), F = .025 + .975 * pow( 1. - vh, 5. );
  return min( a2 / ( 3.1416 * d * d ), 160. ) * F * nl / max( 4. * ( nl * ( 1. - k ) + k ) * ( nv * ( 1. - k ) + k ), 1e-3 ); }
/** alb — диффузный цвет, a — шероховатость², ks — сила блика, retro — световозвращение, wrap — просвечивание листвы. */
vec3 shade( vec3 P, vec3 N, vec3 alb, float a, float ks, float retro, float wrap ){
  vec3 V = normalize( cameraPosition - P ), D = vec3( 0. ), S = vec3( 0. );
  for ( int i = 0; i < NL; i++ ) { if ( uLamp[ i ].w <= 0. ) continue; vec3 l = uLamp[ i ].xyz - P; float r2 = dot( l, l ); if ( r2 > 14400. && ks < .4 ) continue; vec3 L = l / sqrt( r2 );
    float e = uLamp[ i ].w * lampI( dot( L, uUp ) ) / r2; D += uLampC[ i ] * e * max( ( dot( N, L ) + wrap ) / ( 1. + wrap ), 0. );
    if ( ks > 0. ) S += uLampC[ i ] * uLamp[ i ].w * max( lampI( dot( L, uUp ) ), .035 ) / r2 * ggx( N, V, L, a ); }
  for ( int i = 0; i < NC; i++ ) { if ( uCar[ i ].w == 0. ) continue; vec3 l = uCar[ i ].xyz - P; float r2 = dot( l, l ) + .15; vec3 L = l / sqrt( r2 ), I = carI( i, -L ) / r2;
    D += I * max( ( dot( N, L ) + wrap ) / ( 1. + wrap ), 0. ); if ( ks > 0. ) S += I * ggx( N, V, L, a ); }
  if ( uHead.w > 0. ) { vec3 q = headQ( P ); float r2 = dot( q, q ) + 1.; vec3 L = -q / sqrt( r2 ); float e = 13000. * uHead.w * beam( q ) / r2;
    D += HEADC * e * ( max( ( dot( N, L ) + wrap ) / ( 1. + wrap ), 0. ) + retro ); if ( ks > 0. ) S += HEADC * e * ggx( N, V, L, max( a, .05 ) ); }
  float nv = max( dot( N, V ), 0. ), F = .02 + .98 * pow( 1. - nv, 5. );
  return alb * ( D / 3.1416 + uAmb * ( .55 + .45 * dot( N, uUp ) ) ) + ks * ( S + F * uHaze * 1.1 * ( 1. - .5 * a ) );
}
vec4 finish( vec3 c, vec3 P, float vel ){ if ( uFwd > .5 ) c = mix( uHaze, c, exp( -uSig * 1.15 * distance( P, cameraPosition ) ) ); return vec4( max( c, 0. ), vel ); }`;

export const shader = (vertexShader, fragmentShader, uniforms = {}, o = {}) => new THREE.ShaderMaterial({ vertexShader, fragmentShader: NOISE + LIGHT + fragmentShader, uniforms: { ...U, ...uniforms }, toneMapped: false, ...o });
