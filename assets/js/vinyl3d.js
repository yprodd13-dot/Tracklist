// Real WebGL vinyl: glossy grooved disc sliding out of a sleeve with your cover art.
// Used big on project/share pages and as the centrepiece of the welcome scene.

let THREEp;
export const loadThree = () => (THREEp ||= Promise.all([
  import('three'),
  import('three/addons/environments/RoomEnvironment.js'),
]).then(([THREE, env]) => ({ THREE, RoomEnvironment: env.RoomEnvironment })));

const css = (n, fb) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || fb;

function grooveTexture(THREE, labelImg, labelText) {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = S / 2;
  g.fillStyle = '#121016'; g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.fill();
  for (let r = R * 0.36; r < R * 0.985; r += 2.2) {           // grooves
    g.strokeStyle = `rgba(255,255,255,${0.025 + Math.random() * 0.035})`;
    g.lineWidth = 1; g.beginPath(); g.arc(R, R, r, 0, Math.PI * 2); g.stroke();
  }
  [0.55, 0.72, 0.86].forEach((f) => { g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 5; g.beginPath(); g.arc(R, R, R * f, 0, Math.PI * 2); g.stroke(); });
  // label
  g.save(); g.beginPath(); g.arc(R, R, R * 0.34, 0, Math.PI * 2); g.clip();
  if (labelImg) {
    const s = Math.max((R * 0.68) / labelImg.width, (R * 0.68) / labelImg.height);
    g.drawImage(labelImg, R - (labelImg.width * s) / 2, R - (labelImg.height * s) / 2, labelImg.width * s, labelImg.height * s);
  } else {
    const gr = g.createLinearGradient(R * 0.6, R * 0.6, R * 1.4, R * 1.4);
    gr.addColorStop(0, css('--b', '#FF2E7E')); gr.addColorStop(1, css('--a', '#FF9A62'));
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    if (labelText) {
      g.fillStyle = 'rgba(255,255,255,.92)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 52px Unbounded, Manrope, sans-serif'; g.fillText(labelText, R, R - 70);
      g.font = '600 26px Manrope, sans-serif'; g.fillText('SIDE A', R, R + 76);
    }
  }
  g.restore();
  g.fillStyle = '#e9e7ee'; g.beginPath(); g.arc(R, R, R * 0.025, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function loadImage(url) {
  return new Promise((res) => {
    if (!url) return res(null);
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => res(im); im.onerror = () => res(null); im.src = url;
  });
}

function sleeveTexture(THREE, img) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  if (img) {
    const s = Math.max(S / img.width, S / img.height);
    g.drawImage(img, (S - img.width * s) / 2, (S - img.height * s) / 2, img.width * s, img.height * s);
  } else {
    const gr = g.createRadialGradient(S * 0.3, S * 0.25, 10, S * 0.5, S * 0.5, S * 0.8);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, css('--a', '#FF9A62')); gr.addColorStop(1, css('--b', '#FF2E7E'));
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Builds the record (+ optional sleeve). Returns { group, disc, setOut(f) }
export async function buildVinyl(THREE, { cover = null, labelText = '', sleeve = true } = {}) {
  const img = await loadImage(cover);
  const group = new THREE.Group();
  const top = new THREE.MeshPhysicalMaterial({ map: grooveTexture(THREE, img, labelText), roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.12 });
  const edge = new THREE.MeshPhysicalMaterial({ color: 0x0d0b10, roughness: 0.3, clearcoat: 1 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.035, 160, 1), [edge, top, top]);
  disc.rotation.x = Math.PI / 2;
  const discPivot = new THREE.Group(); discPivot.add(disc); group.add(discPivot);
  let sleeveMesh = null;
  if (sleeve) {
    const face = new THREE.MeshPhysicalMaterial({ map: sleeveTexture(THREE, img), roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    const paper = new THREE.MeshStandardMaterial({ color: 0xf1eef3, roughness: 0.7 });
    sleeveMesh = new THREE.Mesh(new THREE.BoxGeometry(2.12, 2.12, 0.06), [paper, paper, paper, paper, face, paper]);
    sleeveMesh.position.z = 0.06;
    group.add(sleeveMesh);
    discPivot.position.z = -0.01;
  }
  const api = {
    group, disc, discPivot, sleeve: sleeveMesh, out: sleeve ? 0.45 : 0, target: sleeve ? 0.45 : 0,
    setOut(f) { api.target = f; },
    tick(dt, spinning) {
      api.out += (api.target - api.out) * Math.min(1, dt * 4);
      discPivot.position.x = api.out * 1.05;
      disc.rotation.y += dt * (spinning ? 3.4 : 0.25);
    },
  };
  return api;
}

// Mounts a self-contained vinyl stage into a container (big project/share hero).
export async function mountVinyl3D(container, { cover = null, labelText = '' } = {}) {
  let THREE, RoomEnvironment;
  try { ({ THREE, RoomEnvironment } = await loadThree()); } catch { return null; }
  const canvas = document.createElement('canvas');
  canvas.className = 'vinyl3d-canvas';
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = (THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); cam.position.set(0, 0, 6.4);
  scene.add(new THREE.DirectionalLight(0xffffff, 1.6).translateX(3).translateY(4).translateZ(5));
  const v = await buildVinyl(THREE, { cover, labelText });
  v.group.position.x = -0.45;
  scene.add(v.group);

  // soft contact shadow
  const sh = document.createElement('canvas'); sh.width = sh.height = 128;
  const sg = sh.getContext('2d'); const rg = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
  rg.addColorStop(0, 'rgba(24,19,28,.35)'); rg.addColorStop(1, 'rgba(24,19,28,0)'); sg.fillStyle = rg; sg.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }));
  shadow.position.set(0, -1.55, -0.4); scene.add(shadow);

  container.appendChild(canvas);
  container.classList.add('has-3d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const onMove = (e) => { const r = container.getBoundingClientRect(); ptr.tx = ((e.clientX - r.left) / r.width - 0.5) * 2; ptr.ty = ((e.clientY - r.top) / r.height - 0.5) * 2; };
  container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerleave', () => { ptr.tx = 0; ptr.ty = 0; });
  const state = { spinning: false, alive: true };
  container.addEventListener('pointerenter', () => v.setOut(0.85));
  container.addEventListener('pointerleave', () => v.setOut(state.spinning ? 1 : 0.45));
  const resize = () => { const w = container.clientWidth, h = container.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  resize(); const ro = new ResizeObserver(resize); ro.observe(container);
  const clock = new THREE.Clock();
  const api = {
    setSpinning(on) { state.spinning = on; v.setOut(on ? 1 : 0.45); },
    destroy() { state.alive = false; ro.disconnect(); renderer.dispose(); },
  };
  const loop = () => {
    if (!state.alive) return;
    requestAnimationFrame(loop);
    if (!container.isConnected) { api.destroy(); return; }
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    ptr.x += (ptr.tx - ptr.x) * 0.08; ptr.y += (ptr.ty - ptr.y) * 0.08;
    v.group.rotation.y = -0.35 + ptr.x * 0.45 + (reduced ? 0 : Math.sin(t * 0.6) * 0.06);
    v.group.rotation.x = 0.12 + ptr.y * 0.3;
    v.group.position.y = reduced ? 0 : Math.sin(t * 1.1) * 0.06;
    v.tick(dt, state.spinning && !reduced);
    renderer.render(scene, cam);
  };
  loop();
  return api;
}
