import * as THREE from 'three';

// --- SCENE & RENDERER ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1321);
scene.fog = new THREE.FogExp2(0x0d1321, 0.0022);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

// --- LIGHTING ---
const hemiLight = new THREE.HemisphereLight(0x8ecae6, 0x1d2d44, 1.1);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.8);
dirLight.position.set(120, 200, 100);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
scene.add(dirLight);

// --- GROUND & TRACK ---
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1400, 1400),
  new THREE.MeshStandardMaterial({ color: 0x1b263b, roughness: 0.9 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const trackPoints = [
  new THREE.Vector3(0, 0, -180),
  new THREE.Vector3(160, 0, -160),
  new THREE.Vector3(240, 0, -40),
  new THREE.Vector3(180, 0, 120),
  new THREE.Vector3(40, 0, 180),
  new THREE.Vector3(-140, 0, 150),
  new THREE.Vector3(-230, 0, 20),
  new THREE.Vector3(-160, 0, -130),
];
const trackCurve = new THREE.CatmullRomCurve3(trackPoints, true);
const TRACK_WIDTH = 26;

function buildTrackMesh() {
  const divisions = 300;
  const points = trackCurve.getSpacedPoints(divisions);
  const geometry = new THREE.BufferGeometry();
  const vertices = [];
  const uvs = [];

  for (let i = 0; i <= divisions; i++) {
    const t = i / divisions;
    const pt = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);

    const left = pt.clone().addScaledVector(normal, TRACK_WIDTH / 2);
    const right = pt.clone().addScaledVector(normal, -TRACK_WIDTH / 2);

    vertices.push(left.x, 0.05, left.z, right.x, 0.05, right.z);
    uvs.push(0, t * 40, 1, t * 40);
  }

  const indices = [];
  for (let i = 0; i < divisions; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const roadMat = new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.6, metalness: 0.1 });
  const road = new THREE.Mesh(geometry, roadMat);
  road.receiveShadow = true;
  scene.add(road);

  // Start/Finish Line
  const startPt = trackCurve.getPointAt(0);
  const startTan = trackCurve.getTangentAt(0);
  const finishLine = new THREE.Mesh(
    new THREE.PlaneGeometry(TRACK_WIDTH, 4),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  finishLine.rotation.x = -Math.PI / 2;
  finishLine.rotation.z = Math.atan2(startTan.x, startTan.z);
  finishLine.position.set(startPt.x, 0.08, startPt.z);
  scene.add(finishLine);

  // Pit Stop Zone (located along the back straight)
  const pitPt = trackCurve.getPointAt(0.5);
  const pitTan = trackCurve.getTangentAt(0.5);
  const pitNormal = new THREE.Vector3(-pitTan.z, 0, pitTan.x);
  const pitPos = pitPt.clone().addScaledVector(pitNormal, TRACK_WIDTH * 0.75);

  const pitPad = new THREE.Mesh(
    new THREE.BoxGeometry(10, 0.15, 36),
    new THREE.MeshStandardMaterial({ color: 0xf1c40f, emissive: 0x554400 })
  );
  pitPad.position.set(pitPos.x, 0.08, pitPos.z);
  pitPad.rotation.y = Math.atan2(pitTan.x, pitTan.z);
  scene.add(pitPad);

  return pitPos;
}

const pitZonePosition = buildTrackMesh();

// --- CAR BUILDER ---
function createCarMesh(colorHex) {
  const car = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.8, 4.6),
    new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.6, roughness: 0.25 })
  );
  body.position.y = 0.65;
  body.castShadow = true;
  car.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.65, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.1 })
  );
  cabin.position.set(0, 1.3, -0.2);
  car.add(cabin);

  const spoiler = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 0.15, 0.5),
    new THREE.MeshStandardMaterial({ color: colorHex })
  );
  spoiler.position.set(0, 1.25, -2.1);
  car.add(spoiler);

  return car;
}

// --- PLAYER STATE ---
const playerMesh = createCarMesh(0x00f0ff);
const startPos = trackCurve.getPointAt(0);
const startDir = trackCurve.getTangentAt(0);
playerMesh.position.copy(startPos);
playerMesh.rotation.y = Math.atan2(startDir.x, startDir.z);
scene.add(playerMesh);

const player = {
  speed: 0,
  maxSpeed: 1.55,
  heading: playerMesh.rotation.y,
  nitro: 100,
  tireHealth: 100,
  hullHealth: 100,
  lap: 1,
  progress: 0,
  passedHalfway: false,
  firstPerson: false,
};

// --- AI OPPONENTS ---
const aiColors = [0xff0055, 0xffbe0b, 0x8338ec];
const aiCars = aiColors.map((color, idx) => {
  const mesh = createCarMesh(color);
  scene.add(mesh);
  return {
    mesh,
    t: (0.02 * (idx + 1)) % 1,
    speed: 0.00145 + idx * 0.00012,
    laneOffset: (idx - 1) * 5,
    lap: 1,
  };
});

// --- INPUT HANDLING ---
const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyC') {
    player.firstPerson = !player.firstPerson;
    document.getElementById('cam-label').textContent = player.firstPerson ? '1ST PERSON' : '3RD PERSON';
  }
  if (e.code === 'KeyR') {
    const resetPt = trackCurve.getPointAt(player.progress);
    const resetTan = trackCurve.getTangentAt(player.progress);
    playerMesh.position.copy(resetPt);
    player.heading = Math.atan2(resetTan.x, resetTan.z);
    player.speed = 0;
  }
});
window.addEventListener('keyup', (e) => (keys[e.code] = false));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- MINIMAP SETUP ---
const minimapCanvas = document.getElementById('minimap');
const mmCtx = minimapCanvas.getContext('2d');
const sampledTrack = trackCurve.getSpacedPoints(80);

function drawMinimap() {
  mmCtx.clearRect(0, 0, 160, 160);
  mmCtx.strokeStyle = '#5c6b73';
  mmCtx.lineWidth = 6;
  mmCtx.beginPath();
  sampledTrack.forEach((pt, i) => {
    const x = 80 + pt.x * 0.25;
    const y = 80 + pt.z * 0.25;
    if (i === 0) mmCtx.moveTo(x, y);
    else mmCtx.lineTo(x, y);
  });
  mmCtx.closePath();
  mmCtx.stroke();

  // AI Dots
  aiCars.forEach((ai) => {
    mmCtx.fillStyle = '#ff0055';
    mmCtx.beginPath();
    mmCtx.arc(80 + ai.mesh.position.x * 0.25, 80 + ai.mesh.position.z * 0.25, 3.5, 0, Math.PI * 2);
    mmCtx.fill();
  });

  // Player Dot
  mmCtx.fillStyle = '#00f0ff';
  mmCtx.beginPath();
  mmCtx.arc(80 + playerMesh.position.x * 0.25, 80 + playerMesh.position.z * 0.25, 4.5, 0, Math.PI * 2);
  mmCtx.fill();
}

// --- TRACK PROGRESS HELPER ---
function getClosestTrackT(pos) {
  let bestT = 0;
  let minDist = Infinity;
  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    const d = pos.distanceToSquared(trackCurve.getPointAt(t));
    if (d < minDist) {
      minDist = d;
      bestT = t;
    }
  }
  return { t: bestT, dist: Math.sqrt(minDist) };
}

// --- MAIN GAME LOOP ---
function animate() {
  requestAnimationFrame(animate);

  const forward = keys['KeyW'] || keys['ArrowUp'];
  const backward = keys['KeyS'] || keys['ArrowDown'];
  const left = keys['KeyA'] || keys['ArrowLeft'];
  const right = keys['KeyD'] || keys['ArrowRight'];
  const drifting = keys['ShiftLeft'] || keys['ShiftRight'];
  const boosting = keys['Space'] && player.nitro > 1;

  // Damage & Tire Wear Penalties
  const hullCap = 0.55 + 0.45 * (player.hullHealth / 100);
  const gripFactor = 0.5 + 0.5 * (player.tireHealth / 100);
  const currentMaxSpeed = player.maxSpeed * hullCap * (boosting ? 1.38 : 1);

  if (forward) player.speed += 0.025;
  else if (backward) player.speed -= 0.03;
  else player.speed *= 0.98;

  player.speed = THREE.MathUtils.clamp(player.speed, -0.5, currentMaxSpeed);

  // Nitro & Drift Mechanics
  if (boosting) {
    player.nitro = Math.max(0, player.nitro - 0.55);
  } else if (drifting && Math.abs(player.speed) > 0.5) {
    player.nitro = Math.min(100, player.nitro + 0.35);
    player.tireHealth = Math.max(10, player.tireHealth - 0.06);
  } else {
    player.nitro = Math.min(100, player.nitro + 0.08);
    player.tireHealth = Math.max(10, player.tireHealth - Math.abs(player.speed) * 0.008);
  }

  // Steering
  if (Math.abs(player.speed) > 0.05) {
    const turnRate = (drifting ? 0.048 : 0.032) * gripFactor * Math.sign(player.speed);
    if (left) player.heading += turnRate;
    if (right) player.heading -= turnRate;
  }

  playerMesh.rotation.y = player.heading;
  playerMesh.position.x += Math.sin(player.heading) * player.speed;
  playerMesh.position.z += Math.cos(player.heading) * player.speed;

  // Off-track friction & Lap tracking
  const { t, dist } = getClosestTrackT(playerMesh.position);
  if (dist > TRACK_WIDTH * 0.65) {
    player.speed *= 0.94;
  }

  if (t > 0.45 && t < 0.55) player.passedHalfway = true;
  if (player.passedHalfway && t < 0.08) {
    player.lap = Math.min(3, player.lap + 1);
    player.passedHalfway = false;
  }
  player.progress = t;

  // Pit Stop Detection
  const inPit = playerMesh.position.distanceTo(pitZonePosition) < 16;
  const pitBanner = document.getElementById('pit-banner');
  if (inPit && Math.abs(player.speed) < 0.6) {
    pitBanner.style.display = 'block';
    player.hullHealth = Math.min(100, player.hullHealth + 0.8);
    player.tireHealth = Math.min(100, player.tireHealth + 1.0);
  } else {
    pitBanner.style.display = 'none';
  }
// AI Update & Collision Damage
aiCars.forEach((ai) => {
ai.t = (ai.t + ai.speed) % 1;
if (ai.t < 0.002) ai.lap = Math.min(3, ai.lap + 1);
const pt = trackCurve.getPointAt(ai.t);
const tan = trackCurve.getTangentAt(ai.t);
const norm = new THREE.Vector3(-tan.z, 0, tan.x);
ai.mesh.position.copy(pt).addScaledVector(norm, ai.laneOffset);
ai.mesh.rotation.y = Math.atan2(tan.x, tan.z);
if (ai.mesh.position.distanceTo(playerMesh.position) < 3.4) {
player.speed *= -0.4;
player.hullHealth = Math.max(0, player.hullHealth - 8);
}
});
// Camera Follow (1st vs 3rd Person)
if (player.firstPerson) {
camera.position.set(
playerMesh.position.x + Math.sin(player.heading) * 0.5,
1.65,
playerMesh.position.z + Math.cos(player.heading) * 0.5
);
camera.lookAt(
playerMesh.position.x + Math.sin(player.heading) * 25,
1.4,
playerMesh.position.z + Math.cos(player.heading) * 25
);
} else {
const camDist = 11 + Math.abs(player.speed) * 2;
camera.position.lerp(
new THREE.Vector3(
playerMesh.position.x - Math.sin(player.heading) * camDist,
5.5,
playerMesh.position.z - Math.cos(player.heading) * camDist
),
0.15
);
camera.lookAt(playerMesh.position.x, 1.5, playerMesh.position.z);
}
// HUD Updates
document.getElementById('speed-display').textContent = Math.round(Math.abs(player.speed) * 165);
document.getElementById('lap-count').textContent = player.lap;
document.getElementById('nitro-bar').style.width = ${player.nitro}%;
document.getElementById('tire-bar').style.width = ${player.tireHealth}%;
document.getElementById('hull-bar').style.width = ${player.hullHealth}%;
const playerScore = player.lap + player.progress;
const rank = 1 + aiCars.filter((ai) => ai.lap + ai.t > playerScore).length;
const suffixes = ['st', 'nd', 'rd', 'th'];
document.getElementById('pos-display').textContent = ${rank}${suffixes[rank - 1]};
drawMinimap();
renderer.render(scene, camera);
}
animate();

