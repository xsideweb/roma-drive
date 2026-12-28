// Плоские зеркала: сцена рендерится из отражённой камеры, кадр обрезан точно по стеклу.
import * as THREE from 'three';

const VS = 'uniform mat4 uTex; varying vec4 vT; void main(){ vec4 w = modelMatrix * vec4( position, 1.0 ); vT = uTex * w; gl_Position = projectionMatrix * viewMatrix * w; }';
const FS = 'uniform sampler2D t; uniform vec3 tint; varying vec4 vT; void main(){ gl_FragColor = vec4( texture2DProj( t, vT ).rgb * tint, 0.0 ); }' /* альфа 0: в игре зеркало не смазывается движением */;
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

function split(src) {
  const p = src.geometry.attributes.position, idx = src.geometry.index.array, by = [[], [], []];
  for (let i = 0; i < idx.length; i += 3) { const x = p.getX(idx[i]); by[x < -0.5 ? 0 : x > 0.5 ? 2 : 1].push(idx[i], idx[i + 1], idx[i + 2]); }
  return by.map((list) => {
    const g = new THREE.BufferGeometry(), P = [], N = [], U = [];
    // нормаль — по сумме площадей всех треугольников: одиночный узкий треугольник даёт заметную ошибку
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3(), o = new THREE.Vector3();
    for (let k = 0; k < list.length; k += 3) { a.fromBufferAttribute(p, list[k]); b.fromBufferAttribute(p, list[k + 1]).sub(a); c.fromBufferAttribute(p, list[k + 2]).sub(a); n.add(b.cross(c)); }
    n.normalize(); for (const k of list) o.add(v.fromBufferAttribute(p, k)); o.divideScalar(list.length);
    for (const i of list) { v.fromBufferAttribute(p, i); v.addScaledVector(n, -v.clone().sub(o).dot(n)); P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); U.push(v.x, v.y); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex([...Array(list.length).keys()]);
    return { g, n, o };
  });
}

export function createMirrors(src) {
  // для зонда отражений, пока собственной картинки у стекла нет
  const still = new THREE.MeshBasicMaterial({ color: 0x20242a });
  const list = split(src).map(({ g, n, o }, i) => {
    const rt = new THREE.WebGLRenderTarget(i === 1 ? 1280 : 1024, i === 1 ? 400 : 720, { type: THREE.HalfFloatType, samples: 4 });
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, toneMapped: false, uniforms: { uTex: { value: new THREE.Matrix4() }, t: { value: rt.texture }, tint: { value: i === 1 ? new THREE.Vector3(0.74, 0.76, 0.77) : new THREE.Vector3(0.8, 0.84, 0.87) } } });
    const m = new THREE.Mesh(g, mat); m.name = 'mirror' + i; m.userData = { n, o, rt, mat, outside: i !== 1 };
    return m;
  });
  const cam = new THREE.PerspectiveCamera();
  const eye = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(), v = new THREE.Vector4(), pl = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), crop = new THREE.Matrix4(), VP = new THREE.Matrix4();

  function render(m, renderer, scene, main, i, opt) {
    const { n, o, rt, mat } = m.userData;
    eye.setFromMatrixPosition(main.matrixWorld);
    const d = eye.clone().sub(o).dot(n); if (d <= 0.001) return;
    main.getWorldDirection(dir); up.set(0, 1, 0).transformDirection(main.matrixWorld);
    // отражённая камера
    cam.position.copy(eye).addScaledVector(n, -2 * d); dir.reflect(n); up.reflect(n); cam.up.copy(up); cam.lookAt(cam.position.clone().add(dir));
    cam.near = opt.near ?? main.near; cam.far = opt.far ?? main.far; cam.layers.mask = opt.layers ? opt.layers[i] : main.layers.mask; cam.updateMatrix(); cam.updateMatrixWorld(true);
    cam.projectionMatrix.copy(main.projectionMatrix); if (opt.far) { const e = cam.projectionMatrix.elements; e[10] = -(cam.far + cam.near) / (cam.far - cam.near); e[14] = (-2 * cam.far * cam.near) / (cam.far - cam.near); }
    // рамка стекла в кадре
    VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const p = m.geometry.attributes.position; let x0 = 1, x1 = -1, y0 = 1, y1 = -1, behind = false;
    for (let i = 0; i < p.count; i++) { v.set(p.getX(i), p.getY(i), p.getZ(i), 1).applyMatrix4(VP); if (v.w <= 0.01) { behind = true; continue; } x0 = Math.min(x0, v.x / v.w); x1 = Math.max(x1, v.x / v.w); y0 = Math.min(y0, v.y / v.w); y1 = Math.max(y1, v.y / v.w); }
    if (behind) { if (x1 < x0) return; x0 = y0 = -1; x1 = y1 = 1; }
    x0 = Math.max(-1, x0 - 0.01); y0 = Math.max(-1, y0 - 0.01); x1 = Math.min(1, x1 + 0.01); y1 = Math.min(1, y1 + 0.01);
    if (x1 - x0 < 0.004 || y1 - y0 < 0.004) return;
    const sx = 2 / (x1 - x0), sy = 2 / (y1 - y0);
    crop.set(sx, 0, 0, -(x0 + x1) / (x1 - x0), 0, sy, 0, -(y0 + y1) / (y1 - y0), 0, 0, 1, 0, 0, 0, 0, 1);
    cam.projectionMatrix.premultiply(crop);
    mat.uniforms.uTex.value.copy(BIAS).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // ближняя плоскость отсечения — само стекло: корпус зеркала не попадает в отражение
    pl.setFromNormalAndCoplanarPoint(n, o).applyMatrix4(cam.matrixWorldInverse); clip.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const e = cam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); opt.after?.(cam);
  }

  return {
    list,
    live(on) { for (const m of list) m.material = on ? m.userData.mat : still; },
    update(renderer, scene, main, opt = {}) {
      main.updateMatrixWorld();
      for (const m of list) m.visible = false;
      list.forEach((m, i) => { if (!opt.only || opt.only.includes(i)) render(m, renderer, scene, main, i, opt); });
      for (const m of list) m.visible = true;
      renderer.setRenderTarget(null);
    },
  };
}
