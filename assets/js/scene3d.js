// Welcome page 3D world: a giant glossy vinyl, candy-gloss blobs, chrome balls
// and chrome springs. Follows the mouse, reacts to scroll, admin-configurable.
import { loadThree, buildVinyl } from './vinyl3d.js';

export async function mountBlobScene(canvas, opts = {}) {
  let THREE, RoomEnvironment;
  try { ({ THREE, RoomEnvironment } = await loadThree()); } catch (e) {
    console.warn('3D scene unavailable', e); canvas.classList.add('scene-off'); return { update() {}, destroy() {} };
  }
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch { canvas.classList.add('scene-off'); return { update() {}, destroy() {} }; }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = (THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping);
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 15);
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(5, 7, 9); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffd6e6, 1.6); rim.position.set(-7, -3, -4); scene.add(rim);
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));

  const world = new THREE.Group(); scene.add(world);
  let settings = { colorA: '#FF9A62', colorB: '#FF2E7E', blobCount: 7, rings: true, ...opts };

  // centrepiece record
  let vinyl, labelKey = '';
  async function buildRecord() {
    const key = `${settings.labelText || settings.title}|${settings.labelImage || ''}|${settings.colorA}|${settings.colorB}`;
    if (key === labelKey) return;
    labelKey = key;
    const v = await buildVinyl(THREE, { labelText: String(settings.labelText || settings.title || 'TRACKLIST').slice(0, 12), cover: settings.labelImage || null, sleeve: false });
    v.group.scale.setScalar(2.7);
    if (vinyl) world.remove(vinyl.group);
    vinyl = v; world.add(v.group);
  }
  await buildRecord();

  const slots = [
    [-7.6, 3.9, -2, 1.5], [6.6, 3.6, -3, 1.9], [-5.2, -3.3, 1, 1.25], [5.4, -3.4, 0.5, 1.05],
    [-2.6, 4.6, -5, 0.8], [2.9, -4.8, -2, 0.75], [8.6, -0.4, -6, 1.4], [-9.0, 0.3, -5, 1.2],
    [0.6, 5.6, -8, 1.1], [-3.4, -5.4, -6, 0.9],
  ];
  const ringSlots = [[-7.0, -1.2, 1.4, 0.6, 1.1], [7.5, 1.0, 0.5, -0.5, 1.0], [3.4, 4.3, -2.2, 0.9, 0.65]];
  const sphere = new THREE.SphereGeometry(1, 96, 64);
  class Helix extends THREE.Curve {
    getPoint(t, v = new THREE.Vector3()) { const a = t * Math.PI * 2 * 3.4; return v.set(Math.cos(a) * 0.85, (t - 0.5) * 3.4 * 0.32, Math.sin(a) * 0.85); }
  }
  const springGeo = new THREE.TubeGeometry(new Helix(), 460, 0.09, 20, false);
  const chrome = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05, envMapIntensity: 1.5 });

  let blobs = [], rings = [];
  function build() {
    [...blobs, ...rings].forEach((b) => { world.remove(b.mesh); if (b.mesh.material !== chrome) b.mesh.material.dispose(); });
    blobs = []; rings = [];
    const n = Math.max(0, Math.min(10, Number(settings.blobCount) || 0));
    for (let i = 0; i < n; i++) {
      const [x, y, z, s] = slots[i];
      const isChrome = i % 4 === 3;
      const mat = isChrome ? chrome : new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(i % 3 === 1 ? settings.colorA : settings.colorB),
        roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0.5, sheenColor: new THREE.Color('#ffffff'),
      });
      const mesh = new THREE.Mesh(sphere, mat);
      mesh.position.set(x, y, z); mesh.scale.setScalar(s); world.add(mesh);
      blobs.push({ mesh, base: new THREE.Vector3(x, y, z), s, ph: i * 1.37, sp: 0.35 + (i % 4) * 0.08 });
    }
    if (settings.rings) ringSlots.forEach(([x, y, z, tz, sc], i) => {
      const mesh = new THREE.Mesh(springGeo, chrome);
      mesh.position.set(x, y, z); mesh.rotation.set(1.1 + i * 0.3, 0.2, tz); mesh.scale.setScalar(sc);
      world.add(mesh); rings.push({ mesh, base: new THREE.Vector3(x, y, z), ph: i * 2.1 });
    });
  }
  build();

  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  const onMove = (e) => { mouse.tx = (e.clientX / innerWidth) * 2 - 1; mouse.ty = (e.clientY / innerHeight) * 2 - 1; };
  addEventListener('pointermove', onMove, { passive: true });
  let narrow = false;
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    narrow = w < 800; camera.position.z = narrow ? 22 : 15; camera.updateProjectionMatrix();
  }
  resize(); const ro = new ResizeObserver(resize); ro.observe(canvas);
  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(canvas);

  const clock = new THREE.Clock(); let raf;
  function frame() {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime, k = reduced ? 0 : 1;
    mouse.x += (mouse.tx - mouse.x) * 0.05; mouse.y += (mouse.ty - mouse.y) * 0.05;
    const sc = Math.min(scrollY / innerHeight, 2.5);

    // record: sits right of the copy, turns towards you as you scroll
    const vx = narrow ? 0 : 3.7, vy = narrow ? 2.8 : 0.3;
    vinyl.group.position.set(vx - sc * 1.4, vy + sc * 2.4 + Math.sin(t * 0.9) * 0.14 * k, 0);
    vinyl.group.rotation.set(-0.95 + mouse.y * 0.3 + sc * 0.7, -0.35 + mouse.x * 0.5 + sc * 0.6, 0.12);
    vinyl.tick(dt, true);
    if (reduced) vinyl.disc.rotation.y -= dt * 3.4;

    blobs.forEach((b, i) => {
      const d = 1 + (b.base.z + 8) * 0.08;
      b.mesh.position.x = b.base.x + Math.sin(t * b.sp + b.ph) * 0.3 * k + mouse.x * 0.5 * d;
      b.mesh.position.y = b.base.y + Math.cos(t * b.sp * 0.9 + b.ph) * 0.35 * k - mouse.y * 0.4 * d + sc * (1.4 + (i % 3) * 0.7);
      const q = 1 + Math.sin(t * 1.3 + b.ph) * 0.04 * k; b.mesh.scale.set(b.s * q, b.s / q, b.s * q);
    });
    rings.forEach((r, i) => {
      r.mesh.rotation.y = t * 0.4 * k + i;
      r.mesh.position.x = r.base.x + mouse.x * 0.8;
      r.mesh.position.y = r.base.y + Math.sin(t * 0.6 + r.ph) * 0.3 * k - mouse.y * 0.5 + sc * 1.8;
    });
    world.rotation.y = mouse.x * 0.06; world.rotation.x = mouse.y * 0.04;
    renderer.render(scene, camera);
  }
  frame();

  return {
    update(next) { settings = { ...settings, ...next }; build(); buildRecord(); },
    destroy() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', onMove); renderer.dispose(); },
  };
}
