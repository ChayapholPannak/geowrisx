/* GeoWrisX 3D — the smart 6-compartment pill organizer.
   Loads model/geowrisx.glb and exposes lid / compartment / LED / x-ray controls. */
import * as THREE from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";

const VIEWS = {
  hero: { pos: [0.205, 0.145, 0.235], target: [0, 0.014, 0] },
  top: { pos: [0.002, 0.44, 0.02], target: [0, 0.012, 0] },
  front: { pos: [0.02, 0.045, 0.34], target: [0, 0.012, 0] },
  side: { pos: [0.33, 0.06, 0.02], target: [0, 0.012, 0] },
  under: { pos: [0.19, -0.12, 0.21], target: [0, -0.008, 0] }
};

function shadowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(128, 128, 8, 128, 128, 126);
  r.addColorStop(0, "rgba(18,46,54,.34)");
  r.addColorStop(0.5, "rgba(18,46,54,.12)");
  r.addColorStop(1, "rgba(18,46,54,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function mount(host, opts = {}) {
  return new Promise((resolve, reject) => {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(0.5, 0.9, 0.7);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdff1ee, 0.9);
    fill.position.set(-0.7, 0.35, -0.4);
    scene.add(fill);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcfe3df, 0.55));

    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 10);
    camera.position.set(...VIEWS.hero.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 0.14;
    controls.maxDistance = 0.62;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotateSpeed = 0.9;
    controls.autoRotate = opts.autoRotate !== false;
    controls.target.set(...VIEWS.hero.target);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.0122;
    scene.add(ground);

    const state = {
      lidOpen: false,
      xray: false,
      led: true,
      highlight: null,
      openCell: null,
      view: "hero"
    };
    const api = {
      state,
      setLid(v) { state.lidOpen = !!v; },
      setLED(v) { state.led = !!v; },
      setXray(v) { state.xray = !!v; },
      highlight(n) { state.highlight = n || null; },
      openCompartment(n) { state.openCell = n || null; },
      view(name) {
        state.view = VIEWS[name] ? name : "hero";
        controls.autoRotate = state.view === "hero" && opts.autoRotate !== false;
      },
      spin(v) { controls.autoRotate = !!v; },
      get autoRotate() { return controls.autoRotate; }
    };

    let model = null;
    let cover = null;
    let lidBaseY = 0;
    const lids = {};
    const numbers = {};
    const innerParts = [];
    const bodyParts = [];

    const loader = new GLTFLoader();
    loader.load(
      "model/geowrisx.glb",
      (gltf) => {
        model = gltf.scene;

        model.traverse((o) => {
          if (o.name === "Lid_Cover") {
            cover = o;
            lidBaseY = o.position.y;
          }
          const m = o.name.match(/^Compartment_(\d)$/);
          if (m) {
            lids[m[1]] = o;
            o.material = o.material.clone();
            o.material.emissive = new THREE.Color(0x2ee6c8);
            o.material.emissiveIntensity = 0;
          }
          const t = o.name.match(/^Number_(\d)$/);
          if (t) {
            numbers[t[1]] = o;
            o.material = o.material.clone();
            o.material.emissive = new THREE.Color(0x2ee6c8);
            o.material.emissiveIntensity = 0;
          }
          if (/^(PCB|ESP32_Module|ESP32_Shield|Comp_\d|Battery_LiPo|Battery_Tape|Battery_AA_\d|Battery_AA_Tip_\d)$/.test(o.name)) {
            innerParts.push(o);
          }
          if (/^(Body|BaseShell|BatteryCover|Seam)$/.test(o.name)) {
            bodyParts.push(o);
            o.material = o.material.clone();
            o.userData.opacity = o.material.opacity;
            o.userData.transparent = o.material.transparent;
          }
          if (o.name === "LED_Bar" && o.material) {
            o.material = o.material.clone();
            o.material.emissive = new THREE.Color(0x2ee6c8);
            o.material.emissiveIntensity = 6;
          }
          if (o.isMesh) o.frustumCulled = false;
        });

        scene.add(model);
        if (opts.onReady) opts.onReady(api);
        resolve(api);
      },
      (ev) => { if (opts.onProgress && ev.total) opts.onProgress(ev.loaded / ev.total); },
      (err) => reject(err)
    );

    // ---------------------------------------------------------------- interaction
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down = null;
    renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (!down || !model) return;
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObject(model, true).filter((h) => h.object.visible)[0];
      if (!hit) return;
      let o = hit.object;
      while (o && o !== model) {
        const m = o.name.match(/^Compartment_(\d)$/);
        if (m) { api.openCompartment(+m[1]); api.highlight(+m[1]); if (opts.onSelect) opts.onSelect(+m[1]); return; }
        o = o.parent;
      }
    });

    const size = () => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(size).observe(host);
    host.appendChild(renderer.domElement);
    size();

    // ---------------------------------------------------------------- loop
    const clock = new THREE.Clock();
    const tmpTarget = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();
    let visible = true;
    new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(host);

    renderer.setAnimationLoop(() => {
      const dt = Math.min(0.05, clock.getDelta());
      const k = 1 - Math.pow(0.001, dt); // frame-rate independent ease

      if (cover) {
        const targetY = lidBaseY + (state.lidOpen ? 0.075 : 0);
        cover.position.y += (targetY - cover.position.y) * k;
        const tilt = state.lidOpen ? -0.55 : 0;
        cover.rotation.z += (tilt - cover.rotation.z) * k;
        cover.rotation.x += ((state.lidOpen ? 0.12 : 0) - cover.rotation.x) * k;
      }

      Object.keys(lids).forEach((n) => {
        const lid = lids[n];
        if (lid.userData.baseY === undefined) lid.userData.baseY = lid.position.y;
        const open = state.openCell === +n;
        lid.rotation.x += ((open ? -0.85 : 0) - lid.rotation.x) * k;
        lid.position.y += ((lid.userData.baseY + (open ? 0.004 : 0)) - lid.position.y) * k;
        const glow = state.highlight === +n ? 0.8 : (open ? 0.35 : 0);
        lid.material.emissiveIntensity += (glow - lid.material.emissiveIntensity) * k;
        const num = numbers[n];
        if (num) num.material.emissiveIntensity += ((state.highlight === +n ? 1.2 : 0) - num.material.emissiveIntensity) * k;
      });

      const xray = state.xray;
      bodyParts.forEach((o) => {
        const m = o.material;
        const want = xray ? 0.16 : (o.userData.opacity ?? 1);
        m.transparent = xray || o.userData.transparent;
        m.opacity += (want - m.opacity) * k;
        m.depthWrite = !xray;
        m.needsUpdate = true;
      });
      ground.visible = !xray;

      const v = VIEWS[state.view] || VIEWS.hero;
      tmpTarget.set(v.target[0], v.target[1], v.target[2]);
      tmpPos.set(v.pos[0], v.pos[1], v.pos[2]);
      if (state.view === "under") {
        controls.maxPolarAngle = Math.PI * 0.85;
      } else {
        controls.maxPolarAngle = Math.PI * 0.49;
      }
      controls.target.lerp(tmpTarget, k * 0.7);
      if (!controls.autoRotate) camera.position.lerp(tmpPos, k * 0.5);

      controls.update();
      if (visible) renderer.render(scene, camera);
    });

    api.dispose = () => {
      renderer.setAnimationLoop(null);
      renderer.dispose();
      pmrem.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    };
  });
}
