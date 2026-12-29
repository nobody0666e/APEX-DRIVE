// Load Three.js with CDN fallback so a blocked primary host cannot leave the loading screen spinning forever.
const THREE = await (async () => {
  const sources = [
    'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
    'https://unpkg.com/three@0.160.0/build/three.module.js',
    'https://esm.sh/three@0.160.0'
  ];
  let lastError;
  for (const source of sources) {
    try {
      return await Promise.race([
        import(source),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out loading ' + source)), 12000))
      ]);
    } catch (error) {
      lastError = error;
      console.warn('Three.js source failed:', source, error);
    }
  }
  const loading = document.querySelector('#loading');
  const errorBox = document.querySelector('#error');
  if (loading) loading.classList.add('done');
  if (errorBox) {
    errorBox.textContent = '3D engine could not load. Check your connection and reload. (Tried 3 sources.)';
    errorBox.classList.remove('hidden');
  }
  throw lastError || new Error('Unable to load Three.js');
})();

const root = document.querySelector('#scene');
const loading = document.querySelector('#loading');
const errorBox = document.querySelector('#error');
const speedText = document.querySelector('#speed');
const speedFill = document.querySelector('#speed-fill');
const pauseScreen = document.querySelector('#pause-screen');
const qualityName = document.querySelector('#quality-name');

let renderer, scene, camera, car, wheels = [], road;
let onFoot=false, playerRig=null, playerHead=null, playerLeftArm=null, playerRightArm=null, playerLeftLeg=null, playerRightLeg=null, playerHeading=0, playerWalkTime=0;
const playerState={x:0,z:0,speed:0};
let vehicleParkedX=0, vehicleParkedZ=0;
let garagePreviewRenderer, garagePreviewScene, garagePreviewCamera, garagePreviewCar;
let garagePreviewAngle = -0.55;
let cameraMode='chase', steeringWheel, speedNeedle, rpmNeedle, cockpitScreenMaterial, bodyPaintMaterial;
let maxSpeed = 58;
let brakePower = 38;
let carTune = { acceleration:19, grip:8.6 };
const tuneLevels = { engine:0, tires:0, brakes:0 };
let selectedSetup = 'street';
const vehicleVariants = {};
const visualTune = { paint:0xd83c2e, rim:0xc5cbd1, spoiler:true, kit:'street', frontHeight:0, rearHeight:0 };
let spoilerGroup, alloyWheelMaterial, chassisVisualGroup;
const visualKitGroups = {};
let paused = false, quality = 2;
const keys = { gas:false, brake:false, left:false, right:false, handbrake:false };
const state = { speed:0, steer:0, heading:0, x:0, z:0, lateralSpeed:0, bodyRoll:0, bodyPitch:0, bodyY:0, verticalVelocity:0, previousSpeed:0 };
const clock = new THREE.Clock();
const suspensionRaycaster = new THREE.Raycaster();
const suspensionDown = new THREE.Vector3(0,-1,0);
const suspensionOrigin = new THREE.Vector3();
const suspensionGrounds = [];
const collisionObjects = [];
const trafficCars = [];
const trafficLanes = [-4.8, 0, 4.8];
let trafficClock = 0;
let hemiLight, sunLight, headlampMaterial, tailLampMaterial, roadMaterial, rainLines, puddleMaterial;
const rainDrops = 260;
let rainPositions, rainVelocities;
let weatherPhase = 0;
let weatherAccumulator = 0;
let rainIntensity = 0;
const weatherCycleSeconds = 180;
const headlightSpots = [];
let dayPhase = 0.23;
let dayUpdateAccumulator = 0;
const dayCycleSeconds = 240;
const skyDay = new THREE.Color(0x9eb7c8);
const skyTwilight = new THREE.Color(0xc77f63);
const skyNight = new THREE.Color(0x07111f);
const skyCurrent = new THREE.Color();
let cityWindowMaterial, streetLampMaterial, neonSignMaterial, cyanReflectionMaterial, pinkReflectionMaterial;
let nightFactor = 0;

let sprayPoints, sprayPositions, sprayVelocities, sprayLife;
const sprayCount = 72;

function makeTrafficCar(color){
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({color,metalness:.48,roughness:.34});
  const glass = mat(0x172b38,.2,.35);
  const dark = mat(0x101419,.45,.2);
  box(group,1.82,.58,3.8,paint,0,.68,0);
  box(group,1.48,.62,1.72,glass,0,1.22,-.22);
  box(group,1.72,.1,.32,dark,0,.48,1.92);
  const brakes=[], signals=[];
  for(const x of [-.91,.91]){
    for(const z of [-1.22,1.22]){
      const tire=new THREE.Mesh(new THREE.CylinderGeometry(.34,.34,.22,12),dark);
      tire.rotation.z=Math.PI/2;tire.position.set(x,.36,z);group.add(tire);
    }
    const brake=new THREE.Mesh(new THREE.BoxGeometry(.32,.16,.045),new THREE.MeshStandardMaterial({color:0x5b0808,emissive:0x260000}));
    brake.position.set(x*.72,.72,1.925);group.add(brake);brakes.push(brake);
    const signal=new THREE.Mesh(new THREE.BoxGeometry(.18,.13,.05),new THREE.MeshStandardMaterial({color:0xff9a22,emissive:0x331600}));
    signal.position.set(x*.78,.72,-1.925);group.add(signal);signals.push(signal);
  }
  group.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
  scene.add(group);
  return {group,brakes,signals,lane:0,speed:14,z:-60,changing:false,changeTimer:0,hitCooldown:0};
}

function initTraffic(){
  const colors=[0x2879a8,0xe5e5e5,0x353b46,0xd5a33d,0x4c8b62,0x8e4242,0x777b83];
  for(let i=0;i<6;i++){
    const npc=makeTrafficCar(colors[i%colors.length]);
    npc.lane=i%trafficLanes.length;
    npc.speed=12+Math.random()*11;
    npc.z=-48-i*31;
    npc.group.position.set(trafficLanes[npc.lane],0,npc.z);
    trafficCars.push(npc);
  }
}

function updateTraffic(dt){
  trafficClock+=dt;
  for(const npc of trafficCars){
    npc.hitCooldown=Math.max(0,npc.hitCooldown-dt);
    let targetSpeed=npc.speed;
    let blocked=false;
    for(const other of trafficCars){
      if(other===npc)continue;
      const dz=other.z-npc.z;
      if(Math.abs(other.group.position.x-npc.group.position.x)<2.8 && dz<0 && dz>-18){
        targetSpeed=Math.min(targetSpeed,Math.max(5,other.speed-2));
        blocked=true;
      }
    }
    for(const obstacle of collisionObjects){
      const dz=obstacle.z-npc.z;
      if(Math.abs(obstacle.x-npc.group.position.x)<2.2 && dz<0 && dz>-15){
        targetSpeed=Math.min(targetSpeed,5);
        blocked=true;
      }
    }
    const playerDz=state.z-npc.z;
    if(Math.abs(state.x-npc.group.position.x)<2.4 && playerDz<0 && playerDz>-13){
      targetSpeed=Math.min(targetSpeed,Math.max(4,state.speed-3));
      blocked=true;
    }
    if(blocked && !npc.changing && npc.changeTimer<=0){
      const candidates=trafficLanes.map((x,index)=>({x,index})).filter(lane=>{
        if(lane.index===npc.lane)return false;
        return !trafficCars.some(other=>other!==npc&&Math.abs(other.group.position.x-lane.x)<2.4&&Math.abs(other.z-npc.z)<17)
          && !collisionObjects.some(o=>Math.abs(o.x-lane.x)<2&&Math.abs(o.z-npc.z)<16)
          && !(Math.abs(state.x-lane.x)<2.2&&Math.abs(state.z-npc.z)<12);
      });
      if(candidates.length){
        const next=candidates.sort((a,b)=>Math.abs(a.x-npc.group.position.x)-Math.abs(b.x-npc.group.position.x))[0];
        npc.lane=next.index;npc.changing=true;npc.changeTimer=2.2;
      }
    }
    if(npc.changeTimer>0){
      npc.changeTimer-=dt;
      if(npc.changeTimer<=0)npc.changing=false;
    }
    const desiredX=npc.changing?trafficLanes[npc.lane]:trafficLanes[npc.lane];
    npc.group.position.x=THREE.MathUtils.lerp(npc.group.position.x,desiredX,Math.min(1,dt*1.8));
    const isBraking=targetSpeed<npc.speed-.5;
    npc.speed=THREE.MathUtils.lerp(npc.speed,targetSpeed,Math.min(1,dt*2.4));
    npc.z-=npc.speed*dt;
    npc.group.position.z=npc.z;
    for(const light of npc.brakes){
      const material=light.material;
      material.emissive.setHex(isBraking?0xff1600:0x260000);
      material.color.setHex(isBraking?0xff3a24:0x5b0808);
    }
    for(let i=0;i<npc.signals.length;i++){
      const light=npc.signals[i];
      const active=npc.changing && Math.sin(trafficClock*9)>0;
      light.material.emissive.setHex(active?0xff8a00:0x331600);
      light.material.color.setHex(active?0xffb02e:0xff9a22);
    }

    const dx=state.x-npc.group.position.x;
    const dz=state.z-npc.z;
    if(npc.hitCooldown<=0 && Math.abs(dx)<2.15 && Math.abs(dz)<3.7 && state.speed>2){
      npc.hitCooldown=1.5;
      state.speed*=.32;
      state.lateralSpeed+=Math.sign(dx||1)*3.2;
      state.steer*=.25;
    }
    if(npc.z>state.z+38){
      npc.z=state.z-(125+Math.random()*105);
      npc.lane=Math.floor(Math.random()*trafficLanes.length);
      npc.speed=12+Math.random()*11;
      npc.changing=false;npc.changeTimer=0;
      npc.group.position.set(trafficLanes[npc.lane],0,npc.z);
    }
  }
}

const suspensionConfig = { mountHeight:.82, tireRadius:.43, springRate:54, damping:8.5, minLength:.22, maxLength:.52, mass:1 };


try { init(); animate(); } catch (error) { console.error(error); errorBox.classList.remove('hidden'); loading.classList.add('done'); }

function init(){
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9eb7c8);
  scene.fog = new THREE.Fog(0x9eb7c8, 75, 310);
  camera = new THREE.PerspectiveCamera(62, innerWidth/innerHeight, .1, 650);
  camera.position.set(0,5,10);
  renderer = new THREE.WebGLRenderer({antialias:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  root.appendChild(renderer.domElement);

  hemiLight = new THREE.HemisphereLight(0xdcecff,0x59604d,2.1); scene.add(hemiLight);
  sunLight = new THREE.DirectionalLight(0xffedcf,2.6); sunLight.position.set(-35,65,-20); sunLight.castShadow=true;
  sunLight.shadow.mapSize.set(1024,1024); sunLight.shadow.camera.left=-55; sunLight.shadow.camera.right=55; sunLight.shadow.camera.top=55; sunLight.shadow.camera.bottom=-55; scene.add(sunLight);

  makeWorld(); car = makeCar(); scene.add(car); createPlayerCharacter(); initTraffic();
  camera.position.set(0,5.5,10);
  addEventListener('resize', onResize);
  updateVehicleAction();
  loading.classList.add('done');
  setTimeout(()=>loading.remove(),650);
}

function mat(color, roughness=.8, metalness=0){ return new THREE.MeshStandardMaterial({color,roughness,metalness}); }
function box(parent,w,h,d,material,x=0,y=0,z=0){ const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material); m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; parent.add(m); return m; }

function makeWorld(){
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900,900),mat(0x68765f)); ground.rotation.x=-Math.PI/2; ground.position.y=-.12; ground.receiveShadow=true; scene.add(ground);
  suspensionGrounds.push(ground);
  const lineMat = mat(0xe9e5d6,.82,0);
  const roadMat = new THREE.MeshStandardMaterial({color:0xffffff,roughness:.96,metalness:.02});
  const asphaltCanvas=document.createElement('canvas');
  asphaltCanvas.width=256;asphaltCanvas.height=256;
  const asphaltCtx=asphaltCanvas.getContext('2d');
  const asphaltPixels=asphaltCtx.createImageData(256,256);
  for(let i=0;i<asphaltPixels.data.length;i+=4){
    const grain=30+Math.random()*34;
    asphaltPixels.data[i]=grain;
    asphaltPixels.data[i+1]=grain+1;
    asphaltPixels.data[i+2]=grain+3;
    asphaltPixels.data[i+3]=255;
  }
  asphaltCtx.putImageData(asphaltPixels,0,0);
  const asphaltTexture=new THREE.CanvasTexture(asphaltCanvas);
  asphaltTexture.wrapS=THREE.RepeatWrapping;asphaltTexture.wrapT=THREE.RepeatWrapping;
  asphaltTexture.repeat.set(3,105);asphaltTexture.colorSpace=THREE.SRGBColorSpace;
  roadMat.map=asphaltTexture;roadMat.needsUpdate=true;
  roadMaterial=roadMat;
  road = new THREE.Group(); scene.add(road);
  const roadSurface=new THREE.Mesh(new THREE.PlaneGeometry(18,900),roadMat);
  roadSurface.rotation.x=-Math.PI/2;roadSurface.position.y=.04;
  roadSurface.receiveShadow=true;road.add(roadSurface);
  suspensionGrounds.push(roadSurface);
  initWeatherVisuals();
  // Build all dashed lane dividers into one geometry to keep draw calls low on phones.
  const markPositions=[],markIndices=[];
  let vertex=0;
  for(const x of [-3,0,3]){
    for(let z=-440;z<440;z+=12){
      const half=.065, length=5;
      markPositions.push(x-half,.052,z, x+half,.052,z, x+half,.052,z+length, x-half,.052,z+length);
      markIndices.push(vertex,vertex+2,vertex+1,vertex,vertex+3,vertex+2);
      vertex+=4;
    }
  }
  const markingGeometry=new THREE.BufferGeometry();
  markingGeometry.setAttribute('position',new THREE.Float32BufferAttribute(markPositions,3));
  markingGeometry.setIndex(markIndices);markingGeometry.computeVertexNormals();
  const markings=new THREE.Mesh(markingGeometry,new THREE.MeshBasicMaterial({color:0xe9e5d6}));
  markings.frustumCulled=false;road.add(markings);
  // Low-profile raised strips provide repeatable suspension test surfaces.
  const bumpMat = mat(0x34383b,.94);
  for (const z of [-32,-78,-124,-170,-216,-262,-308,-354,-400]) {
    const bump = box(road,17.8,.22,1.15,bumpMat,0,.13,z);
    bump.receiveShadow = true;
    suspensionGrounds.push(bump);
  }
  for(let z=-440;z<450;z+=12) box(road,.18,.025,5,lineMat,0,.06,z);
  for(const x of [-8.7,8.7]) box(road,.22,.05,900,mat(0xd5d0bd),x,.07,0);
  const shoulderMat=mat(0x8c927d);
  for(const x of [-11,11]) box(scene,4,.08,900,shoulderMat,x,-.06,0);
  // Lightweight road hazards: visual cones backed by simple distance-based collision.
  const coneMat = new THREE.MeshStandardMaterial({color:0xff7a24,roughness:.72});
  const coneBandMat = new THREE.MeshStandardMaterial({color:0xf4eee0,roughness:.65});
  for (const [x,z] of [[-4.2,-52],[3.6,-103],[-2.8,-154],[4.4,-205],[-4.5,-256],[2.7,-307]]) {
    const cone = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(.34,.38,.12,8),mat(0x25282b));
    base.position.y=.06; cone.add(base);
    const body = new THREE.Mesh(new THREE.ConeGeometry(.27,.78,8),coneMat);
    body.position.y=.48; cone.add(body);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(.18,.22,.11,8),coneBandMat);
    band.position.y=.48; cone.add(band);
    cone.position.set(x,0,z); cone.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
    scene.add(cone);
    collisionObjects.push({x,z,radius:1.45,hit:false});
  }
  const buildingMats=[0x697783,0x8b8177,0x596b70,0x9b9788,0x59616a].map(c=>mat(c));
  const treeMat=mat(0x344c3e), trunkMat=mat(0x514333);
  const windowInstances=[];
  for(let i=0;i<105;i++){
    const side=i%2?1:-1, z=-420+i*8.2, x=side*(17+Math.random()*42);
    if(Math.random()>.43){
      const w=5+Math.random()*10,h=8+Math.random()*34,d=6+Math.random()*10;
      const b=box(scene,w,h,d,buildingMats[i%buildingMats.length],x,h/2-.1,z); b.rotation.y=(Math.random()-.5)*.12;
      const cols=Math.max(2,Math.floor(w/1.65)), rows=Math.max(2,Math.floor(h/2.5));
      for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
        if(Math.random()<.28)continue;
        const wx=x-w*.32+col*(w*.64/Math.max(1,cols-1));
        const wy=1.1+row*(h*.68/Math.max(1,rows-1));
        windowInstances.push({x:wx,y:wy,z:z-d/2-.065});
      }
    }else{
      const trunk= new THREE.Mesh(new THREE.CylinderGeometry(.18,.28,2.4,6),trunkMat); trunk.position.set(x,1.1,z); scene.add(trunk);
      const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(2+Math.random()*1.5,1),treeMat); crown.position.set(x,3,z); crown.castShadow=true; scene.add(crown);
    }
  }
  // All building windows share one instanced mesh to keep draw calls low.
  cityWindowMaterial=new THREE.MeshStandardMaterial({color:0x8b9aa5,emissive:0xffc66b,emissiveIntensity:0,roughness:.5});
  const windowMesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(.72,1.05),cityWindowMaterial,Math.max(1,windowInstances.length));
  const windowDummy=new THREE.Object3D();
  windowInstances.forEach((p,i)=>{
    windowDummy.position.set(p.x,p.y,p.z);
    windowDummy.rotation.set(0,0,0);
    windowDummy.updateMatrix();
    windowMesh.setMatrixAt(i,windowDummy.matrix);
  });
  windowMesh.count=windowInstances.length;
  windowMesh.instanceMatrix.needsUpdate=true;
  scene.add(windowMesh);

  // Instanced street lamps: visual fixtures brighten at night without dozens of real-time lights.
  const lampPositions=[];
  for(let z=-390;z<=390;z+=52)for(const side of [-1,1])lampPositions.push({x:side*12.2,z});
  const poleGeometry=new THREE.CylinderGeometry(.075,.11,5.4,6);
  const poleMaterial=mat(0x343b43,.72,.55);
  const poles=new THREE.InstancedMesh(poleGeometry,poleMaterial,lampPositions.length);
  const poleDummy=new THREE.Object3D();
  lampPositions.forEach((p,i)=>{
    poleDummy.position.set(p.x,2.7,p.z);
    poleDummy.updateMatrix();
    poles.setMatrixAt(i,poleDummy.matrix);
  });
  poles.instanceMatrix.needsUpdate=true;
  scene.add(poles);

  const armGeometry=new THREE.BoxGeometry(.95,.09,.12);
  const armMaterial=mat(0x343b43,.7,.5);
  const arms=new THREE.InstancedMesh(armGeometry,armMaterial,lampPositions.length);
  const bulbGeometry=new THREE.SphereGeometry(.19,8,6);
  streetLampMaterial=new THREE.MeshStandardMaterial({color:0xffdca0,emissive:0xffb95c,emissiveIntensity:0,roughness:.3});
  const bulbs=new THREE.InstancedMesh(bulbGeometry,streetLampMaterial,lampPositions.length);
  lampPositions.forEach((p,i)=>{
    poleDummy.position.set(p.x-Math.sign(p.x)*.42,5.25,p.z);
    poleDummy.rotation.z=Math.sign(p.x)*-.12;
    poleDummy.updateMatrix();
    arms.setMatrixAt(i,poleDummy.matrix);
    poleDummy.position.set(p.x-Math.sign(p.x)*.82,5.16,p.z);
    poleDummy.rotation.set(0,0,0);
    poleDummy.updateMatrix();
    bulbs.setMatrixAt(i,poleDummy.matrix);
  });
  arms.instanceMatrix.needsUpdate=true;bulbs.instanceMatrix.needsUpdate=true;
  scene.add(arms,bulbs);

  // Instanced neon facade signs keep the night-city accent lighting inexpensive.
  const neonGeometry=new THREE.PlaneGeometry(1,1);
  neonSignMaterial=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,side:THREE.DoubleSide});
  const neonCyan=new THREE.InstancedMesh(neonGeometry,neonSignMaterial,12);
  const neonMagentaMaterial=new THREE.MeshBasicMaterial({color:0xff4fd8,transparent:true,opacity:0,side:THREE.DoubleSide});
  const neonMagenta=new THREE.InstancedMesh(neonGeometry,neonMagentaMaterial,12);
  const neonDummy=new THREE.Object3D();
  for(let i=0;i<12;i++){
    const side=i%2?1:-1;
    const z=-365+Math.floor(i/2)*62;
    neonDummy.position.set(side*16.65,4.2+(i%3)*1.25,z);
    neonDummy.rotation.set(0,side>0?-Math.PI/2:Math.PI/2,0);
    neonDummy.scale.set(1.7,.62,1);
    neonDummy.updateMatrix();
    (i%2?neonMagenta:neonCyan).setMatrixAt(i,neonDummy.matrix);
  }
  neonCyan.instanceMatrix.needsUpdate=true;
  neonMagenta.instanceMatrix.needsUpdate=true;
  // A second pass fills the unused instances of each color with visible placements.
  for(let i=0;i<12;i++){
    const side=i%2?1:-1;
    const z=-340+Math.floor(i/2)*62;
    neonDummy.position.set(side*16.65,5.1+(i%3)*1.05,z);
    neonDummy.rotation.set(0,side>0?-Math.PI/2:Math.PI/2,0);
    neonDummy.scale.set(1.35,.48,1);
    neonDummy.updateMatrix();
    (i%2?neonMagenta:neonCyan).setMatrixAt(i,neonDummy.matrix);
  }
  neonCyan.instanceMatrix.needsUpdate=true;
  neonMagenta.instanceMatrix.needsUpdate=true;
  scene.add(neonCyan,neonMagenta);
  neonSignMaterial=neonCyan.material;

  // Stylized color streaks imitate neon on wet asphalt; these are not ray-traced reflections.
  cyanReflectionMaterial=new THREE.MeshBasicMaterial({color:0x36dfff,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide});
  pinkReflectionMaterial=new THREE.MeshBasicMaterial({color:0xff4fd8,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide});
  const reflectionGeometry=new THREE.PlaneGeometry(1,1);
  const cyanReflections=new THREE.InstancedMesh(reflectionGeometry,cyanReflectionMaterial,14);
  const pinkReflections=new THREE.InstancedMesh(reflectionGeometry,pinkReflectionMaterial,14);
  for(let i=0;i<14;i++){
    const x=-5.8+(i%7)*1.85;
    const z=-390+Math.floor(i/7)*330+(i%3)*22;
    neonDummy.position.set(x,.058,z);
    neonDummy.rotation.set(-Math.PI/2,0,(i%2?-.08:.08));
    neonDummy.scale.set(.12+Math.random()*.16,3+Math.random()*5,1);
    neonDummy.updateMatrix();
    (i%2?pinkReflections:cyanReflections).setMatrixAt(i,neonDummy.matrix);
  }
  cyanReflections.instanceMatrix.needsUpdate=true;
  pinkReflections.instanceMatrix.needsUpdate=true;
  road.add(cyanReflections,pinkReflections);

  // Distant low-poly hills give the horizon depth without expensive geometry.
  for(let i=0;i<22;i++){
    const hill=new THREE.Mesh(new THREE.ConeGeometry(18+Math.random()*28,20+Math.random()*38,5),mat(0x718476));
    hill.position.set((i%2?1:-1)*(100+Math.random()*120),8,-240+i*24); hill.rotation.z=Math.PI; scene.add(hill);
  }
}

function makeCar(){
  const group=new THREE.Group();
  const bodyMat=new THREE.MeshStandardMaterial({color:0xd83c2e,metalness:.72,roughness:.27});
  bodyPaintMaterial=bodyMat;
  const dark=mat(0x111820,.35,.3), glass=new THREE.MeshStandardMaterial({color:0x182b39,metalness:.5,roughness:.18,transparent:true,opacity:.22,depthWrite:false});
  const originalBody=box(group,2.05,.62,4.25,bodyMat,0,.72,0);
  const originalGlass=box(group,1.62,.68,1.95,glass,0,1.28,-.35);
  const originalHood=box(group,1.86,.13,1.1,bodyMat,0,1.03,-1.38);
  originalBody.visible=false;originalGlass.visible=false;originalHood.visible=false;
  const variantGlass=new THREE.MeshStandardMaterial({color:0x142633,metalness:.48,roughness:.2,transparent:true,opacity:.76,depthWrite:false});
  const variantDark=mat(0x111820,.35,.3);
  const addVariant=(key,build)=>{
    const variant=new THREE.Group();
    variant.name='vehicle-variant-'+key;
    group.add(variant);
    build(variant);
    vehicleVariants[key]=variant;
  };
  // Three distinct silhouettes share the same cockpit, suspension and wheel rig.
  addVariant('gt',variant=>{
    box(variant,2.05,.62,4.25,bodyMat,0,.72,0);
    box(variant,1.86,.13,1.1,bodyMat,0,1.03,-1.38);
    box(variant,1.62,.68,1.95,variantGlass,0,1.28,-.35);
    box(variant,1.64,.1,.68,bodyMat,0,1.64,-.42);
    box(variant,2.05,.12,.28,variantDark,0,1.18,1.78);
    for(const x of [-.82,.82])box(variant,.09,.34,.1,variantDark,x,1.02,1.72);
  });
  addVariant('rs',variant=>{
    box(variant,2.12,.56,4.42,bodyMat,0,.68,0);
    box(variant,1.96,.17,1.55,bodyMat,0,.99,-1.28);
    box(variant,1.5,.57,1.72,variantGlass,0,1.19,-.28);
    box(variant,1.55,.1,.68,bodyMat,0,1.51,-.34);
    box(variant,2.18,.1,.34,variantDark,0,.43,2.12);
    box(variant,2.02,.1,.22,bodyMat,0,1.43,1.72);
    for(const x of [-.88,.88])box(variant,.08,.28,.1,variantDark,x,1.27,1.68);
    for(const x of [-.78,.78])box(variant,.12,.18,.42,variantDark,x,.66,-1.82);
  });
  addVariant('xr',variant=>{
    box(variant,2.14,.86,4.42,bodyMat,0,.84,0);
    box(variant,1.98,.17,1.12,bodyMat,0,1.31,-1.48);
    box(variant,1.78,.88,2.14,variantGlass,0,1.69,-.18);
    box(variant,1.88,.13,1.72,bodyMat,0,2.17,-.18);
    box(variant,2.18,.18,.36,variantDark,0,.48,2.17);
    box(variant,2.18,.14,.3,variantDark,0,.5,-2.16);
    for(const x of [-.78,.78]){
      box(variant,.1,.12,1.8,variantDark,x,2.24,-.18);
      box(variant,.1,.1,.12,variantDark,x,2.18,-1.02);
      box(variant,.1,.1,.12,variantDark,x,2.18,.68);
    }
  });
  vehicleVariants.gt.visible=true;
  vehicleVariants.rs.visible=false;
  vehicleVariants.xr.visible=false;
  box(group,1.9,.12,.32,dark,0,.5,2.12);
  box(group,1.9,.12,.3,mat(0xffd5a0,.25),0,.65,-2.14);

  // Lightweight cockpit: dashboard, steering wheel, seats and illuminated instruments.
  const cabinDark=mat(0x10151b,.72,.12);
  const softLeather=mat(0x202832,.88,.02);
  const trim=mat(0x87939d,.35,.72);
  box(group,1.72,.22,.62,cabinDark,0,1.02,-.88);
  box(group,1.48,.13,.22,softLeather,0,.91,-.48);
  box(group,.72,.08,.72,cabinDark,-.48,1.12,-.83);
  const dashScreen=new THREE.Mesh(new THREE.PlaneGeometry(.42,.2),new THREE.MeshBasicMaterial({color:0x22bddd}));
  dashScreen.position.set(.48,1.145,-1.01);dashScreen.rotation.x=-.12;group.add(dashScreen);
  cockpitScreenMaterial=dashScreen.material;
  // Driver and passenger seats.
  for(const x of [-.53,.53]){
    box(group,.66,.72,.2,softLeather,x,.88,.72);
    box(group,.62,.48,.2,softLeather,x,.58,.35);
    box(group,.68,.08,.56,cabinDark,x,.39,.45);
  }
  // Steering column and a torus steering wheel facing the windscreen.
  const column=new THREE.Mesh(new THREE.CylinderGeometry(.055,.075,.42,10),cabinDark);
  column.position.set(-.53,1.28,-.43);column.rotation.x=Math.PI/2;group.add(column);
  steeringWheel=new THREE.Group();
  steeringWheel.position.set(-.53,1.43,-.62);
  const wheelRing=new THREE.Mesh(new THREE.TorusGeometry(.29,.035,8,24),trim);
  steeringWheel.add(wheelRing);
  const hub=new THREE.Mesh(new THREE.CylinderGeometry(.075,.075,.07,12),cabinDark);
  hub.rotation.x=Math.PI/2;steeringWheel.add(hub);
  for(let i=0;i<3;i++){
    const spoke=box(steeringWheel,.035,.25,.045,trim,0,-.12,0);
    spoke.rotation.z=i===0?0:i===1?2.1:-2.1;
  }
  group.add(steeringWheel);
  // Two simple analog dials with animated needles.
  for(const x of [-.12,.18]){
    const dial=new THREE.Mesh(new THREE.CircleGeometry(.105,20),new THREE.MeshBasicMaterial({color:0x0a1119}));
    dial.position.set(x,1.27,-1.012);group.add(dial);
    const rim=new THREE.Mesh(new THREE.TorusGeometry(.108,.012,6,20),trim);
    rim.position.copy(dial.position);group.add(rim);
  }
  speedNeedle=new THREE.Group();speedNeedle.position.set(-.12,1.27,-.985);group.add(speedNeedle);
  box(speedNeedle,.012,.09,.012,mat(0xff6548),0,.045,0);
  rpmNeedle=new THREE.Group();rpmNeedle.position.set(.18,1.27,-.985);group.add(rpmNeedle);
  box(rpmNeedle,.012,.09,.012,mat(0xff6548),0,.045,0);
  // Rear-view mirror and center-console details.
  box(group,.42,.07,.09,cabinDark,0,1.73,-1.05);
  box(group,.3,.2,.48,cabinDark,.12,.76,-.28);

  for(const x of [-.68,.68]){
    const mirror=box(group,.28,.16,.34,bodyMat,x,1.08,.15);
    mirror.rotation.z=x>0?-.12:.12;
  }
  for(const x of [-1.04,1.04]) for(const z of [-1.35,1.35]){
    const pivot=new THREE.Group(); pivot.position.set(x,.42,z); group.add(pivot);
    const tire=new THREE.Mesh(new THREE.CylinderGeometry(.43,.43,.28,16),dark); tire.rotation.z=Math.PI/2; tire.castShadow=true; pivot.add(tire);
    const rim=new THREE.Mesh(new THREE.CylinderGeometry(.23,.23,.292,12),mat(0xaab3bc,.25,.8)); rim.rotation.z=Math.PI/2; pivot.add(rim);
    wheels.push({pivot,front:z<0,localX:x,localZ:z,restLength:.38,length:.38,previousLength:.38,compression:0});
  }
  // Exterior details: front aero, grille, side skirts and lighting.
  const carbon=mat(0x171c22,.42,.48);
  const grille=mat(0x080c10,.72,.18);
  box(group,1.18,.22,.07,grille,0,.57,-2.16);
  box(group,1.96,.09,.38,carbon,0,.39,-2.04);
  box(group,.12,.16,3.15,carbon,-1.01,.43,0);
  box(group,.12,.16,3.15,carbon,1.01,.43,0);
  box(group,1.55,.09,.22,carbon,0,.42,2.08);
  headlampMaterial=new THREE.MeshStandardMaterial({color:0xe9f5ff,emissive:0x9dbbd1,emissiveIntensity:1.25,roughness:.2});
  tailLampMaterial=new THREE.MeshStandardMaterial({color:0xff3025,emissive:0x8e0904,emissiveIntensity:1.1,roughness:.25});
  for(const x of [-.72,.72]){
    const beam=new THREE.SpotLight(0xddeeff,0,82,Math.PI/7,.48,1.35);
    beam.position.set(x,.82,-2.02);
    beam.target.position.set(x,.35,-38);
    beam.castShadow=false;
    group.add(beam);group.add(beam.target);headlightSpots.push(beam);
  }
  for(const x of [-.72,.72]){
    const head=box(group,.42,.16,.055,headlampMaterial,x,.79,-2.145);
    head.rotation.z=x<0?.08:-.08;
    box(group,.48,.17,.06,tailLampMaterial,x,.79,2.145);
    // Small lower front air intakes add depth without expensive geometry.
    box(group,.24,.13,.045,grille,x*.72,.51,-2.19);
  }
  // Adjustable visual spoiler, shared by all body presets.
  spoilerGroup=new THREE.Group();
  spoilerGroup.name='visual-spoiler';
  box(spoilerGroup,2.18,.13,.42,bodyMat,0,1.42,1.92);
  for(const x of [-.78,.78]){
    const support=box(spoilerGroup,.09,.43,.12,carbon,x,1.22,1.82);
    support.rotation.x=-.18;
  }
  spoilerGroup.visible=visualTune.spoiler;
  group.add(spoilerGroup);

  // Procedural aero packages: compact add-on meshes, no extra renderer or textures.
  const trackKit=new THREE.Group();
  trackKit.name='visual-kit-track';
  box(trackKit,2.28,.09,.52,carbon,0,.32,-2.08);
  box(trackKit,1.92,.13,.42,grille,0,.31,2.08);
  for(const x of [-.84,-.42,0,.42,.84])box(trackKit,.055,.16,.34,carbon,x,.24,2.08);
  for(const x of [-1.04,1.04]){
    const canard=box(trackKit,.34,.075,.4,carbon,x,.48,-1.92);
    canard.rotation.y=x<0?-.18:.18;
  }
  group.add(trackKit);visualKitGroups.track=trackKit;

  const wideKit=new THREE.Group();
  wideKit.name='visual-kit-wide';
  for(const x of [-1,1])for(const z of [-1.35,1.35]){
    const flare=box(wideKit,.2,.48,.92,carbon,x*1.04,.73,z);
    flare.rotation.y=z<0?-.06:.06;
  }
  for(const x of [-1,1])box(wideKit,.18,.2,3.35,carbon,x*1.08,.46,0);
  box(wideKit,2.25,.1,.48,carbon,0,.34,-2.1);
  group.add(wideKit);visualKitGroups.wide=wideKit;
  visualKitGroups.track.visible=false;
  visualKitGroups.wide.visible=false;
  // Rear wings and roof accessories are part of each selectable body variant.
  // Five-spoke alloy wheels and center caps.
  const alloy=mat(visualTune.rim,.24,.88);
  alloyWheelMaterial=alloy;
  for(const wheel of wheels){
    const pivot=wheel.pivot;
    for(let i=0;i<5;i++){
      const spoke=box(pivot,.045,.055,.29,alloy,0,0,0);
      spoke.position.y=Math.cos(i*Math.PI*2/5)*.105;
      spoke.position.z=Math.sin(i*Math.PI*2/5)*.105;
      spoke.rotation.x=i*Math.PI*2/5;
    }
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(.065,.065,.31,12),alloy);
    hub.rotation.z=Math.PI/2;
    pivot.add(hub);
  }
  // Keep the four wheel pivots outside the visual chassis so ride-height changes move the body, not the tires.
  chassisVisualGroup=new THREE.Group();
  chassisVisualGroup.name='chassis-visual';
  const wheelPivots=new Set(wheels.map(wheel=>wheel.pivot));
  for(const child of [...group.children]){
    if(wheelPivots.has(child))continue;
    group.remove(child);
    chassisVisualGroup.add(child);
  }
  group.add(chassisVisualGroup);
  group.position.set(0,0,0); return group;
}




function initWeatherVisuals(){
  rainPositions=new Float32Array(rainDrops*2*3);
  rainVelocities=new Float32Array(rainDrops*3);
  for(let i=0;i<rainDrops;i++){
    const p=i*6;
    const x=state.x+(Math.random()-.5)*26;
    const y=2+Math.random()*18;
    const z=state.z-8-Math.random()*42;
    rainPositions[p]=x;rainPositions[p+1]=y;rainPositions[p+2]=z;
    rainPositions[p+3]=x-.08;rainPositions[p+4]=y-.55;rainPositions[p+5]=z-.04;
    rainVelocities[i*3]=1.2+Math.random()*1.8;
    rainVelocities[i*3+1]=18+Math.random()*10;
    rainVelocities[i*3+2]=1+Math.random()*1.5;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(rainPositions,3));
  geometry.setDrawRange(0,rainDrops*2);
  const material=new THREE.LineBasicMaterial({color:0xb8d9ef,transparent:true,opacity:0,depthWrite:false});
  rainLines=new THREE.LineSegments(geometry,material);
  rainLines.frustumCulled=false;
  scene.add(rainLines);

  // Compact wheel spray particles: one Points draw call for both rear tires.
  sprayPositions=new Float32Array(sprayCount*3);
  sprayVelocities=new Float32Array(sprayCount*3);
  sprayLife=new Float32Array(sprayCount);
  const sprayGeometry=new THREE.BufferGeometry();
  sprayGeometry.setAttribute('position',new THREE.BufferAttribute(sprayPositions,3));
  const sprayMaterial=new THREE.PointsMaterial({
    color:0xb8d9ef,size:.14,transparent:true,opacity:0,
    depthWrite:false,sizeAttenuation:true
  });
  sprayPoints=new THREE.Points(sprayGeometry,sprayMaterial);
  sprayPoints.frustumCulled=false;
  scene.add(sprayPoints);

  puddleMaterial=new THREE.MeshStandardMaterial({
    color:0x263b4a,metalness:.22,roughness:.22,
    transparent:true,opacity:0,depthWrite:false
  });
  for(let i=0;i<26;i++){
    const width=.5+Math.random()*2.2;
    const length=1.2+Math.random()*5.5;
    const patch=new THREE.Mesh(new THREE.PlaneGeometry(width,length),puddleMaterial);
    patch.rotation.x=-Math.PI/2;
    patch.position.set((Math.random()-.5)*13,.050,-420+i*32+(Math.random()-.5)*18);
    patch.renderOrder=1;
    road.add(patch);
  }
}

function updateWeather(dt){
  weatherAccumulator+=dt;
  if(weatherAccumulator<.05)return;
  const step=weatherAccumulator;
  weatherAccumulator=0;
  weatherPhase=(weatherPhase+step/weatherCycleSeconds)%1;
  const rainWave=Math.sin(weatherPhase*Math.PI*2);
  const targetRain=smoothStep(.22,.92,rainWave);
  rainIntensity=THREE.MathUtils.lerp(rainIntensity,targetRain,Math.min(1,step*.42));

  if(rainLines){
    const positions=rainLines.geometry.attributes.position.array;
    for(let i=0;i<rainDrops;i++){
      const p=i*6,v=i*3;
      positions[p]-=rainVelocities[v]*step;
      positions[p+1]-=rainVelocities[v+1]*step;
      positions[p+2]+=rainVelocities[v+2]*step;
      if(positions[p+1]<-.5 || Math.abs(positions[p]-state.x)>19 || positions[p+2]>state.z+2){
        const x=state.x+(Math.random()-.5)*26;
        const y=9+Math.random()*13;
        const z=state.z-8-Math.random()*45;
        positions[p]=x;positions[p+1]=y;positions[p+2]=z;
      }
      positions[p+3]=positions[p]-.08;
      positions[p+4]=positions[p+1]-.55;
      positions[p+5]=positions[p+2]-.04;
    }
    rainLines.geometry.attributes.position.needsUpdate=true;
    rainLines.material.opacity=rainIntensity*.62;
    rainLines.visible=rainIntensity>.025;
  }

  if(roadMaterial){
    roadMaterial.roughness=.96-rainIntensity*.67;
    roadMaterial.metalness=.02+rainIntensity*.2;
  }
  if(puddleMaterial)puddleMaterial.opacity=rainIntensity*.34;
  if(scene.fog)scene.fog.far=310-rainIntensity*125;

  if(sprayPoints){
    const positions=sprayPoints.geometry.attributes.position.array;
    const wet=rainIntensity>.12 && state.speed>5;
    for(let i=0;i<sprayCount;i++){
      const p=i*3;
      sprayLife[i]-=step;
      if(sprayLife[i]<=0 && wet && Math.random()<rainIntensity*.7){
        positions[p]=state.x+(Math.random()-.5)*2.1;
        positions[p+1]=.22+Math.random()*.22;
        positions[p+2]=state.z+1.25+Math.random()*.35;
        sprayVelocities[p]=(Math.random()-.5)*2.8-state.lateralSpeed*.12;
        sprayVelocities[p+1]=1.1+Math.random()*2.2;
        sprayVelocities[p+2]=1.5+Math.random()*2.8;
        sprayLife[i]=.25+Math.random()*.45;
      }
      if(sprayLife[i]>0){
        positions[p]+=sprayVelocities[p]*step;
        positions[p+1]+=sprayVelocities[p+1]*step;
        positions[p+2]+=sprayVelocities[p+2]*step;
        sprayVelocities[p+1]-=5.5*step;
      }else{
        positions[p+1]=-100;
      }
    }
    sprayPoints.geometry.attributes.position.needsUpdate=true;
    sprayPoints.material.opacity=rainIntensity*.62;
    sprayPoints.visible=rainIntensity>.12;
  }
}

function smoothStep(edge0,edge1,value){
  const t=THREE.MathUtils.clamp((value-edge0)/(edge1-edge0),0,1);
  return t*t*(3-2*t);
}

function updateDayNight(dt){
  dayUpdateAccumulator+=dt;
  if(dayUpdateAccumulator<.1)return;
  const step=dayUpdateAccumulator;
  dayUpdateAccumulator=0;
  dayPhase=(dayPhase+step/dayCycleSeconds)%1;
  const angle=dayPhase*Math.PI*2;
  const sunHeight=Math.sin(angle);
  const daylight=smoothStep(-.16,.22,sunHeight);
  const twilight=1-smoothStep(.08,.58,Math.abs(sunHeight));
  const night=1-daylight;

  skyCurrent.copy(skyNight).lerp(skyTwilight,twilight).lerp(skyDay,daylight);
  scene.background.copy(skyCurrent);
  scene.fog.color.copy(skyCurrent);
  hemiLight.intensity=.28+daylight*1.72+twilight*.12;
  hemiLight.color.set(0x7896c5).lerp(new THREE.Color(0xdcecff),daylight);
  hemiLight.groundColor.set(0x18202d).lerp(new THREE.Color(0x59604d),daylight);
  sunLight.position.set(Math.cos(angle)*70,Math.max(4,sunHeight*78),-24);
  sunLight.intensity=.045+daylight*2.45+twilight*.16;
  sunLight.color.set(0x7895d0).lerp(new THREE.Color(0xffedcf),daylight);
  if(twilight>.05)sunLight.color.lerp(new THREE.Color(0xff9a68),twilight*.52);
  renderer.toneMappingExposure=.72+daylight*.4;

  nightFactor=night;
  if(cityWindowMaterial)cityWindowMaterial.emissiveIntensity=night*.9;
  if(streetLampMaterial)streetLampMaterial.emissiveIntensity=night*2.2;
  if(neonSignMaterial)neonSignMaterial.opacity=night*.96;
  if(neonSignMaterial&&neonSignMaterial.color)neonSignMaterial.color.setHex(0x35dfff);
  if(cyanReflectionMaterial)cyanReflectionMaterial.opacity=nightFactor*rainIntensity*.34;
  if(pinkReflectionMaterial)pinkReflectionMaterial.opacity=nightFactor*rainIntensity*.28;
  const headlightPower=night*48;
  for(const beam of headlightSpots)beam.intensity=headlightPower;
  headlampMaterial.emissiveIntensity=1.15+night*1.35;
  tailLampMaterial.emissiveIntensity=1.05+night*.65;
}

function updateSuspension(dt){
  let totalSpringForce=0;
  for(const wheel of wheels){
    suspensionOrigin.set(wheel.localX,suspensionConfig.mountHeight,wheel.localZ);
    car.localToWorld(suspensionOrigin);
    suspensionRaycaster.set(suspensionOrigin,suspensionDown);
    suspensionRaycaster.far=1.6;
    const hits=suspensionRaycaster.intersectObjects([road,...suspensionGrounds],true);
    let nextLength=wheel.restLength;
    if(hits.length){
      nextLength=THREE.MathUtils.clamp(hits[0].distance-suspensionConfig.tireRadius,suspensionConfig.minLength,suspensionConfig.maxLength);
    }
    const lengthVelocity=dt>0?(nextLength-wheel.previousLength)/dt:0;
    wheel.length=nextLength;
    wheel.compression=wheel.restLength-nextLength;
    const springForce=Math.max(0,wheel.compression*suspensionConfig.springRate-lengthVelocity*suspensionConfig.damping);
    totalSpringForce+=springForce;
    wheel.pivot.position.y=suspensionConfig.mountHeight-wheel.length;
    wheel.previousLength=nextLength;
  }
  const verticalAcceleration=totalSpringForce/suspensionConfig.mass-9.81;
  state.verticalVelocity+=verticalAcceleration*dt;
  state.verticalVelocity=THREE.MathUtils.clamp(state.verticalVelocity,-5,5);
  state.bodyY+=state.verticalVelocity*dt;
  state.bodyY=THREE.MathUtils.clamp(state.bodyY,-.18,.16);
}


function createPlayerCharacter(){
  playerRig=new THREE.Group();
  const skin=new THREE.MeshStandardMaterial({color:0xc98f6b,roughness:.88});
  const jacket=new THREE.MeshStandardMaterial({color:0x263b4a,roughness:.82});
  const pants=new THREE.MeshStandardMaterial({color:0x18212b,roughness:.9});
  const shoes=new THREE.MeshStandardMaterial({color:0x090d12,roughness:.95});
  const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.29,.55,4,8),jacket);
  torso.position.y=1.15;playerRig.add(torso);
  playerHead=new THREE.Mesh(new THREE.SphereGeometry(.19,12,10),skin);
  playerHead.position.y=1.72;playerRig.add(playerHead);
  const hair=new THREE.Mesh(new THREE.SphereGeometry(.195,10,8),new THREE.MeshStandardMaterial({color:0x202020,roughness:1}));
  hair.scale.set(1,.55,1);hair.position.set(0,1.83,-.015);playerRig.add(hair);
  function limb(radius,length,material,y){
    const mesh=new THREE.Mesh(new THREE.CapsuleGeometry(radius,length,3,7),material);
    mesh.position.set(0,y,0);playerRig.add(mesh);return mesh;
  }
  playerLeftArm=limb(.085,.43,jacket,1.17);playerLeftArm.position.x=-.37;
  playerRightArm=limb(.085,.43,jacket,1.17);playerRightArm.position.x=.37;
  playerLeftLeg=limb(.105,.48,pants,.48);playerLeftLeg.position.x=-.14;
  playerRightLeg=limb(.105,.48,pants,.48);playerRightLeg.position.x=.14;
  for(const x of [-.14,.14]){
    const shoe=new THREE.Mesh(new THREE.BoxGeometry(.19,.12,.32),shoes);
    shoe.position.set(x,.12,-.055);playerRig.add(shoe);
  }
  playerRig.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
  playerRig.visible=false;
  scene.add(playerRig);
}
function clearDriveInputs(){
  Object.keys(keys).forEach(key=>keys[key]=false);
}
function updateVehicleAction(){
  const button=document.querySelector('#vehicle-action');
  if(!button)return;
  button.classList.remove('hidden');
  if(onFoot){
    const distance=Math.hypot(playerState.x-vehicleParkedX,playerState.z-vehicleParkedZ);
    button.textContent=distance<4.2?'ENTER VEHICLE':'TOO FAR FROM CAR';
    button.disabled=distance>=4.2;
  }else{
    button.textContent='GET OUT';
    button.disabled=false;
  }
}
function exitVehicle(){
  if(onFoot)return;
  state.speed=0;state.lateralSpeed=0;state.steer=0;
  vehicleParkedX=car.position.x;vehicleParkedZ=car.position.z;
  const side=car.localToWorld(new THREE.Vector3(2.25,0,-.2));
  playerState.x=side.x;playerState.z=side.z;playerState.speed=0;
  state.x=playerState.x;state.z=playerState.z;
  playerHeading=state.heading;
  playerRig.position.set(playerState.x,0,playerState.z);
  playerRig.rotation.y=playerHeading;
  playerRig.visible=true;car.visible=true;onFoot=true;cameraMode='chase';
  clearDriveInputs();
  document.querySelector('#view-btn').textContent='VIEW: ON FOOT';
  document.querySelector('#view-btn').setAttribute('aria-pressed','false');
  document.querySelector('#hint').textContent='WASD / ARROWS TO WALK · SHIFT TO RUN · E TO ENTER VEHICLE';
  updateVehicleAction();
}
function enterVehicle(){
  if(!onFoot)return;
  if(Math.hypot(playerState.x-vehicleParkedX,playerState.z-vehicleParkedZ)>4.2)return;
  playerRig.visible=false;onFoot=false;
  playerState.speed=0;state.x=vehicleParkedX;state.z=vehicleParkedZ;state.speed=0;state.lateralSpeed=0;
  clearDriveInputs();
  document.querySelector('#view-btn').textContent='VIEW: CHASE';
  document.querySelector('#hint').textContent='WASD / ARROWS TO DRIVE · SPACE BRAKE · SHIFT DRIFT';
  updateVehicleAction();
}
function toggleVehicleMode(){if(onFoot)enterVehicle();else exitVehicle();}
function updateOnFoot(dt){
  updateTraffic(dt);updateDayNight(dt);updateWeather(dt);
  const turn=(keys.right?1:0)-(keys.left?1:0);
  playerHeading+=turn*dt*(keys.handbrake?2.8:2.1);
  const direction=(keys.gas?1:0)-(keys.brake?1:0);
  const targetSpeed=direction*(keys.handbrake?7.2:3.2);
  playerState.speed=THREE.MathUtils.lerp(playerState.speed,targetSpeed,Math.min(1,dt*7));
  playerState.x+=Math.sin(playerHeading)*playerState.speed*dt;
  playerState.z-=Math.cos(playerHeading)*playerState.speed*dt;
  playerState.x=THREE.MathUtils.clamp(playerState.x,-7.1,7.1);
  state.x=playerState.x;state.z=playerState.z;state.speed=0;
  playerRig.position.set(playerState.x,0,playerState.z);
  playerRig.rotation.y=playerHeading;
  playerWalkTime+=dt*Math.abs(playerState.speed)*2.2;
  const swing=Math.sin(playerWalkTime)*Math.min(1,Math.abs(playerState.speed)/2.4)*.55;
  playerLeftLeg.rotation.x=swing;playerRightLeg.rotation.x=-swing;
  playerLeftArm.rotation.x=-swing*.7;playerRightArm.rotation.x=swing*.7;
  const forward=new THREE.Vector3(Math.sin(playerHeading),0,-Math.cos(playerHeading));
  const target=playerRig.position.clone().add(new THREE.Vector3(0,2.9,0)).addScaledVector(forward,-5.2);
  camera.position.lerp(target,1-Math.pow(.001,dt));
  camera.lookAt(playerRig.position.clone().add(new THREE.Vector3(0,1.15,0)).addScaledVector(forward,1.2));
  speedText.textContent='WALK';
  speedFill.style.width=(Math.abs(playerState.speed)/7.2*100)+'%';
  const gear=document.querySelector('.gear');if(gear)gear.textContent='P';
  updateVehicleAction();
}

function update(dt){
  if(onFoot){updateOnFoot(dt);return;}
  const accelerating=keys.gas, braking=keys.brake;
  for (const obstacle of collisionObjects) {
    const dx=state.x-obstacle.x, dz=state.z-obstacle.z;
    const distanceSq=dx*dx+dz*dz;
    if(distanceSq>25) obstacle.hit=false;
    if(!obstacle.hit && distanceSq<obstacle.radius*obstacle.radius && state.speed>1.5){
      obstacle.hit=true;
      state.speed*=.42;
      state.lateralSpeed+=Math.sign(dx || (Math.random()-.5))*2.2;
      state.steer*=.35;
    }
  }

  // Longitudinal vehicle dynamics: engine force, service braking and road resistance.
  const engineAcceleration=accelerating?carTune.acceleration:0;
  const wetBraking=THREE.MathUtils.lerp(1,.82,rainIntensity);
  const brakeAcceleration=braking?brakePower*wetBraking:0;
  const aerodynamicDrag=.0048*state.speed*state.speed;
  const rollingResistance=state.speed>0.15?1.05:0;
  state.speed += (engineAcceleration-brakeAcceleration-aerodynamicDrag-rollingResistance)*dt;
  state.speed=THREE.MathUtils.clamp(state.speed,0,maxSpeed);

  // Steering becomes more responsive at low speed and more stable at high speed.
  const direction=(keys.left?1:0)-(keys.right?1:0);
  const speedRatio=state.speed/maxSpeed;
  const steerTarget=direction*(.12+speedRatio*.48);
  state.steer=THREE.MathUtils.lerp(state.steer,steerTarget,Math.min(1,dt*4.8));

  // Approximate tire grip and yaw response. At the grip limit the car starts to slide.
  const wheelbase=2.65;
  const wetGrip=THREE.MathUtils.lerp(1,.68,rainIntensity);
  const grip=(keys.handbrake?3.1:carTune.grip)*wetGrip;
  const requestedYaw=state.speed>0.1?(state.speed/wheelbase)*Math.tan(state.steer):0;
  const maxYaw=state.speed>1?(grip*9.81)/state.speed:requestedYaw;
  const yawRate=THREE.MathUtils.clamp(requestedYaw*(keys.handbrake?1.12:1),-maxYaw,maxYaw);
  state.heading += yawRate*dt;

  // Lateral inertia gives cornering a little weight and allows controlled arcade drifting.
  const lateralDamping=keys.handbrake?1.35:4.2;
  state.lateralSpeed += (-yawRate*state.speed-state.lateralSpeed*lateralDamping)*dt;
  const maxLateral=state.speed*(keys.handbrake?.72:.42);
  state.lateralSpeed=THREE.MathUtils.clamp(state.lateralSpeed,-maxLateral,maxLateral);
  if(keys.handbrake) state.speed=Math.max(0,state.speed-5.5*dt);

  const forward=new THREE.Vector3(Math.sin(state.heading),0,-Math.cos(state.heading));
  const right=new THREE.Vector3(Math.cos(state.heading),0,Math.sin(state.heading));
  const worldVelocity=forward.multiplyScalar(state.speed).addScaledVector(right,state.lateralSpeed);
  state.x += worldVelocity.x*dt;
  state.z += worldVelocity.z*dt;

  updateTraffic(dt);
  updateDayNight(dt);
  updateWeather(dt);

  // Road boundary response: soft correction instead of an abrupt position teleport.
  const edge=7.1;
  if(state.x>edge){state.x=edge;state.lateralSpeed*=.35;state.speed*=.985;}
  if(state.x< -edge){state.x=-edge;state.lateralSpeed*=.35;state.speed*=.985;}

  car.position.set(state.x,state.bodyY,state.z);
  car.rotation.y=state.heading;
  // Apply the four independent spring-damper probes after the chassis transform is current.
  updateSuspension(dt);
  car.position.y=state.bodyY;
  const longitudinalDelta=(state.speed-state.previousSpeed)/Math.max(dt,.001);
  const targetPitch=THREE.MathUtils.clamp(-longitudinalDelta*.004,-.075,.075);
  state.bodyPitch=THREE.MathUtils.lerp(state.bodyPitch,targetPitch,Math.min(1,dt*4.5));
  car.rotation.x=state.bodyPitch;
  state.previousSpeed=state.speed;
  const lateralRatio=Math.min(1,Math.abs(state.lateralSpeed)/Math.max(state.speed,1));
  const targetRoll=-state.steer*.13-lateralRatio*.08*Math.sign(state.lateralSpeed);
  state.bodyRoll=THREE.MathUtils.lerp(state.bodyRoll,targetRoll,Math.min(1,dt*5));
  car.rotation.z=state.bodyRoll;

  for(const w of wheels){
    if(w.front) w.pivot.rotation.y=-state.steer*.55;
    w.pivot.children[0].rotation.x-=state.speed*dt*.11;
    w.pivot.children[1].rotation.x-=state.speed*dt*.11;
  }

  if(cameraMode==='cockpit'){
    const driverPosition=car.localToWorld(new THREE.Vector3(-.53,1.62,.12));
    const driverLook=car.localToWorld(new THREE.Vector3(-.53,1.48,-18));
    camera.position.lerp(driverPosition,1-Math.pow(.0004,dt));
    camera.lookAt(driverLook);
  }else{
    const cameraTarget=car.position.clone().add(new THREE.Vector3(0,2.5,0)).addScaledVector(
      new THREE.Vector3(Math.sin(state.heading),0,-Math.cos(state.heading)),-8.5
    );
    camera.position.lerp(cameraTarget,1-Math.pow(.001,dt));
    const look=car.position.clone().addScaledVector(new THREE.Vector3(Math.sin(state.heading),0,-Math.cos(state.heading)),5).add(new THREE.Vector3(0,1.4,0));
    camera.lookAt(look);
  }
  if(steeringWheel)steeringWheel.rotation.z=-state.steer*1.8;
  const speedRatio=state.speed/maxSpeed;
  if(speedNeedle)speedNeedle.rotation.z=-speedRatio*4.5;
  if(rpmNeedle)rpmNeedle.rotation.z=-(.15+Math.min(1,keys.gas?speedRatio+.35:speedRatio)*.8)*4.5;
  if(cockpitScreenMaterial)cockpitScreenMaterial.color.setHSL(.52,.78,.28+speedRatio*.18);

  const kmh=Math.round(state.speed*3.6);
  speedText.textContent=String(kmh).padStart(3,'0');
  speedFill.style.width=(kmh/Math.round(maxSpeed*3.6)*100)+'%';
}
function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),.04);
  if(!paused){ update(dt); renderer.render(scene,camera); }
}
function requestLandscapeLock(){
  const lock=()=>{ if(screen.orientation && screen.orientation.lock){ screen.orientation.lock('landscape').catch(()=>{}); } };
  document.addEventListener('pointerdown',lock,{once:true});
}
function onResize(){ if(!renderer)return; camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth,innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio,quality===0?1:quality===1?1.25:1.6)); }
function setPause(value){ paused=value; pauseScreen.classList.toggle('hidden',!paused); document.querySelector('#pause-btn').textContent=paused?'▶':'Ⅱ'; }
function resetCar(){ state.speed=0;state.steer=0;state.heading=0;state.x=0;state.z=0;state.lateralSpeed=0;state.bodyRoll=0;state.bodyPitch=0;state.bodyY=0;state.verticalVelocity=0;state.previousSpeed=0;for(const obstacle of collisionObjects)obstacle.hit=false;for(const w of wheels){w.length=w.restLength;w.previousLength=w.restLength;w.pivot.position.y=suspensionConfig.mountHeight-w.restLength;}car.position.set(0,0,0);car.rotation.set(0,0,0);setPause(false); }
function toggleCamera(){cameraMode=cameraMode==='chase'?'cockpit':'chase';const button=document.querySelector('#view-btn');if(button){button.textContent=cameraMode==='chase'?'VIEW: CHASE':'VIEW: COCKPIT';button.setAttribute('aria-pressed',String(cameraMode==='cockpit'));}}
const garageSetups = {
  street: { label:'APEX GT', type:'GRAND TOURING COUPE', variant:'gt', color:0xd83c2e, topSpeed:58, acceleration:19, grip:8.6, detail:'Balanced grand touring performance' },
  sport: { label:'VORTEX RS', type:'TRACK-FOCUSED SPORTS COUPE', variant:'rs', color:0x168bd0, topSpeed:64, acceleration:22, grip:8.9, detail:'Fast response and higher top speed' },
  track: { label:'TITAN XR', type:'PERFORMANCE SUV', variant:'xr', color:0xe6e8ed, topSpeed:53, acceleration:18, grip:9.3, detail:'Stable handling and all-road character' }
};
function applyGarageSetup(name){
  const setup=garageSetups[name];
  if(!setup)return;
  const changedSetup=selectedSetup!==name;
  selectedSetup=name;
  if(changedSetup)visualTune.paint=setup.color;
  maxSpeed=setup.topSpeed + tuneLevels.engine*2.2;
  brakePower=38 + tuneLevels.brakes*5;
  carTune={acceleration:setup.acceleration+tuneLevels.engine*1.6,grip:setup.grip+tuneLevels.tires*.38};
  if(bodyPaintMaterial)bodyPaintMaterial.color.setHex(visualTune.paint);
  if(alloyWheelMaterial)alloyWheelMaterial.color.setHex(visualTune.rim);
  if(spoilerGroup)spoilerGroup.visible=visualTune.spoiler;
  Object.entries(vehicleVariants).forEach(([key,variant])=>{variant.visible=key===setup.variant;});
  const modelName=document.querySelector('#garage-model');
  const modelType=document.querySelector('#garage-model-type');
  if(modelName)modelName.textContent=setup.label;
  if(modelType)modelType.textContent=setup.type;
  document.querySelectorAll('[data-preset]').forEach(button=>{
    const active=button.dataset.preset===name;
    button.classList.toggle('selected',active);
    button.setAttribute('aria-pressed',String(active));
  });
  const detail=document.querySelector('#garage-detail');
  if(detail)detail.textContent=setup.detail;
  const speed=document.querySelector('#garage-speed');
  if(speed)speed.textContent=Math.round(maxSpeed*3.6)+' KM/H';
  renderTuneStats();
  renderVisualStats();
  renderGaragePreview();
}

function applyVisualSetup(){
  if(bodyPaintMaterial)bodyPaintMaterial.color.setHex(visualTune.paint);
  applyRideHeight();
  if(alloyWheelMaterial)alloyWheelMaterial.color.setHex(visualTune.rim);
  if(spoilerGroup)spoilerGroup.visible=visualTune.spoiler;
  Object.entries(visualKitGroups).forEach(([key,group])=>{group.visible=visualTune.kit===key;});
  if(garagePreviewCar){
    const previewChassis=garagePreviewCar.getObjectByName('chassis-visual');
    if(previewChassis){
      const front=visualTune.frontHeight*.001;
      const rear=visualTune.rearHeight*.001;
      previewChassis.position.y=(front+rear)*.5;
      previewChassis.rotation.x=(front-rear)/2.7;
    }
    const previewSpoiler=garagePreviewCar.getObjectByName('visual-spoiler');
    if(previewSpoiler)previewSpoiler.visible=visualTune.spoiler;
    Object.entries(visualKitGroups).forEach(([key,group])=>{
      const previewKit=garagePreviewCar.getObjectByName(group.name);
      if(previewKit)previewKit.visible=visualTune.kit===key;
    });
  }
  renderVisualStats();
  renderGaragePreview();
}
function applyRideHeight(){
  if(!chassisVisualGroup)return;
  const front=visualTune.frontHeight*.001;
  const rear=visualTune.rearHeight*.001;
  chassisVisualGroup.position.y=(front+rear)*.5;
  chassisVisualGroup.rotation.x=(front-rear)/2.7;
}
function renderVisualStats(){
  document.querySelectorAll('[data-paint]').forEach(button=>{
    const active=Number(button.dataset.paint)===visualTune.paint;
    button.classList.toggle('selected',active);
    button.setAttribute('aria-pressed',String(active));
  });
  document.querySelectorAll('[data-rim]').forEach(button=>{
    const active=Number(button.dataset.rim)===visualTune.rim;
    button.classList.toggle('selected',active);
    button.setAttribute('aria-pressed',String(active));
  });
  document.querySelectorAll('[data-kit]').forEach(button=>{
    const active=button.dataset.kit===visualTune.kit;
    button.classList.toggle('selected',active);
    button.setAttribute('aria-pressed',String(active));
  });
  const frontSlider=document.querySelector('#front-height');
  const rearSlider=document.querySelector('#rear-height');
  const frontValue=document.querySelector('#front-height-value');
  const rearValue=document.querySelector('#rear-height-value');
  if(frontSlider)frontSlider.value=String(visualTune.frontHeight);
  if(rearSlider)rearSlider.value=String(visualTune.rearHeight);
  if(frontValue)frontValue.textContent=(visualTune.frontHeight>0?'+':'')+visualTune.frontHeight+' MM';
  if(rearValue)rearValue.textContent=(visualTune.rearHeight>0?'+':'')+visualTune.rearHeight+' MM';
  const springSlider=document.querySelector('#spring-rate');
  const damperSlider=document.querySelector('#damper-rate');
  const springValue=document.querySelector('#spring-rate-value');
  const damperValue=document.querySelector('#damper-rate-value');
  if(springSlider)springSlider.value=String(suspensionConfig.springRate);
  if(damperSlider)damperSlider.value=String(suspensionConfig.damping);
  if(springValue)springValue.textContent=Math.round(suspensionConfig.springRate)+' N/M';
  if(damperValue)damperValue.textContent=suspensionConfig.damping.toFixed(1);
  const resetHeight=document.querySelector('#reset-height');
  if(resetHeight)resetHeight.disabled=visualTune.frontHeight===0&&visualTune.rearHeight===0&&suspensionConfig.springRate===54&&suspensionConfig.damping===8.5;
  const spoilerButton=document.querySelector('#spoiler-toggle');
  if(spoilerButton){
    spoilerButton.textContent=visualTune.spoiler?'SPOILER: ON':'SPOILER: OFF';
    spoilerButton.setAttribute('aria-pressed',String(visualTune.spoiler));
  }
}
function setVisualPaint(color){visualTune.paint=color;applyVisualSetup();}
function setRimFinish(color){visualTune.rim=color;applyVisualSetup();}
function setBodyKit(kit){if(!['street','track','wide'].includes(kit))return;visualTune.kit=kit;applyVisualSetup();}
function setRideHeight(axle,value){
  if(axle!=='front'&&axle!=='rear')return;
  visualTune[axle+'Height']=THREE.MathUtils.clamp(Math.round(Number(value)/5)*5,-80,80);
  applyVisualSetup();
}
function setSuspensionTune(key,value){
  if(key==='springRate')suspensionConfig.springRate=THREE.MathUtils.clamp(Math.round(Number(value)/5)*5,30,90);
  else if(key==='damping')suspensionConfig.damping=THREE.MathUtils.clamp(Math.round(Number(value)*2)/2,4,16);
  else return;
  renderVisualStats();
}
function resetRideHeight(){
  visualTune.frontHeight=0;visualTune.rearHeight=0;
  suspensionConfig.springRate=54;suspensionConfig.damping=8.5;
  applyVisualSetup();
}
function toggleSpoiler(){visualTune.spoiler=!visualTune.spoiler;applyVisualSetup();}

function renderTuneStats(){
  const stats={
    engine:{label:'ENGINE + TURBO',detail:'Raises acceleration and maximum speed.'},
    tires:{label:'PERFORMANCE TYRES',detail:'Improves cornering grip and stability.'},
    brakes:{label:'SPORT BRAKES',detail:'Increases braking force.'}
  };
  document.querySelectorAll('[data-upgrade]').forEach(button=>{
    const key=button.dataset.upgrade;
    const level=tuneLevels[key]||0;
    const value=button.querySelector('[data-level]');
    const action=button.querySelector('[data-action]');
    if(value)value.textContent='LEVEL '+level+'/3';
    if(action)action.textContent=level===3?'MAXED':'UPGRADE';
    button.classList.toggle('maxed',level===3);
    button.setAttribute('aria-label',stats[key].label+', level '+level+' of 3');
  });
  const engine=document.querySelector('#tune-engine-stat');
  const grip=document.querySelector('#tune-grip-stat');
  const brakes=document.querySelector('#tune-brake-stat');
  if(engine)engine.textContent=Math.round(maxSpeed*3.6)+' KM/H';
  if(grip)grip.textContent=carTune.grip.toFixed(1);
  if(brakes)brakes.textContent=Math.round(brakePower);
}
function upgradePart(key){
  if(!(key in tuneLevels))return;
  tuneLevels[key]=(tuneLevels[key]+1)%4;
  applyGarageSetup(selectedSetup);
}

function initGaragePreview(){
  const stage=document.querySelector('#garage-preview-stage');
  if(!stage || !car || garagePreviewRenderer)return;
  garagePreviewScene=new THREE.Scene();
  garagePreviewScene.background=new THREE.Color(0x151f2a);
  garagePreviewScene.fog=new THREE.Fog(0x151f2a,15,32);
  garagePreviewCamera=new THREE.PerspectiveCamera(34,1,.1,80);
  garagePreviewCamera.position.set(6.6,3.2,7.2);
  garagePreviewCamera.lookAt(0,.8,0);
  garagePreviewScene.add(new THREE.HemisphereLight(0xdcecff,0x27313b,2.4));
  const keyLight=new THREE.DirectionalLight(0xffffff,3.1);
  keyLight.position.set(-4,8,6);
  garagePreviewScene.add(keyLight);
  const rimLight=new THREE.DirectionalLight(0x69bfff,2.2);
  rimLight.position.set(5,4,-5);
  garagePreviewScene.add(rimLight);
  const floor=new THREE.Mesh(new THREE.CircleGeometry(5.5,48),new THREE.MeshStandardMaterial({color:0x202c38,roughness:.82,metalness:.18}));
  floor.rotation.x=-Math.PI/2;
  floor.position.y=-.035;
  garagePreviewScene.add(floor);
  garagePreviewCar=car.clone(true);
  garagePreviewCar.position.set(0,0,0);
  garagePreviewCar.rotation.set(0,garagePreviewAngle,0);
  garagePreviewCar.scale.setScalar(.94);
  garagePreviewScene.add(garagePreviewCar);
  garagePreviewRenderer=new THREE.WebGLRenderer({alpha:false,antialias:false,powerPreference:'low-power'});
  garagePreviewRenderer.setPixelRatio(1);
  garagePreviewRenderer.setSize(Math.max(1,stage.clientWidth),Math.max(1,stage.clientHeight));
  garagePreviewRenderer.shadowMap.enabled=false;
  garagePreviewRenderer.toneMapping=THREE.ACESFilmicToneMapping;
  garagePreviewRenderer.toneMappingExposure=1.15;
  stage.appendChild(garagePreviewRenderer.domElement);
  const canvas=garagePreviewRenderer.domElement;
  canvas.setAttribute('aria-label','Drag to rotate the selected vehicle');
  canvas.addEventListener('pointerdown',e=>{
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    canvas.dataset.dragX=String(e.clientX);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!canvas.hasPointerCapture(e.pointerId))return;
    const previous=Number(canvas.dataset.dragX||e.clientX);
    garagePreviewAngle+=(e.clientX-previous)*.012;
    canvas.dataset.dragX=String(e.clientX);
    if(garagePreviewCar)garagePreviewCar.rotation.y=garagePreviewAngle;
    renderGaragePreview();
  });
  canvas.addEventListener('pointerup',e=>{if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);});
  canvas.addEventListener('pointercancel',()=>{canvas.dataset.dragX='';});
  addEventListener('resize',resizeGaragePreview);
  renderGaragePreview();
}
function resizeGaragePreview(){
  if(!garagePreviewRenderer)return;
  const stage=document.querySelector('#garage-preview-stage');
  const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
  garagePreviewCamera.aspect=w/h;
  garagePreviewCamera.updateProjectionMatrix();
  garagePreviewRenderer.setSize(w,h,false);
  renderGaragePreview();
}
function renderGaragePreview(){
  if(!garagePreviewRenderer || !garagePreviewScene)return;
  if(garagePreviewCar){
    garagePreviewCar.rotation.y=garagePreviewAngle;
    Object.values(vehicleVariants).forEach(variant=>{
      const previewVariant=garagePreviewCar.getObjectByName(variant.name);
      if(previewVariant)previewVariant.visible=variant.visible;
    });
  }
  garagePreviewRenderer.render(garagePreviewScene,garagePreviewCamera);
}

function openGarage(){
  setPause(true);
  document.querySelector('#garage-screen').classList.remove('hidden');
  renderGaragePreview();
  document.querySelector('#garage-btn').setAttribute('aria-expanded','true');
}
function closeGarage(){
  document.querySelector('#garage-screen').classList.add('hidden');
  document.querySelector('#garage-btn').setAttribute('aria-expanded','false');
  setPause(false);
}
function setKey(code,down){ if(code==='KeyW'||code==='ArrowUp')keys.gas=down;if(code==='KeyS'||code==='ArrowDown'||code==='Space')keys.brake=down;if(code==='KeyA'||code==='ArrowLeft')keys.left=down;if(code==='KeyD'||code==='ArrowRight')keys.right=down;if(code==='ShiftLeft'||code==='ShiftRight')keys.handbrake=down; }
addEventListener('keydown',e=>{ if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault(); if(e.code==='Escape')setPause(!paused);if(e.code==='KeyV'&&!onFoot)toggleCamera();if(e.code==='KeyE'&&!e.repeat)toggleVehicleMode();setKey(e.code,true); });
addEventListener('keyup',e=>setKey(e.code,false));
document.querySelector('#pause-btn').addEventListener('click',()=>setPause(!paused));
document.querySelector('#resume-btn').addEventListener('click',()=>setPause(false));
document.querySelector('#reset-btn').addEventListener('click',resetCar);
document.querySelector('#view-btn').addEventListener('click',()=>{if(onFoot)return;toggleCamera();});
document.querySelector('#vehicle-action').addEventListener('click',toggleVehicleMode);
document.querySelector('#garage-btn').addEventListener('click',openGarage);
document.querySelector('#garage-close').addEventListener('click',closeGarage);
document.querySelectorAll('[data-preset]').forEach(button=>{
  button.addEventListener('click',()=>applyGarageSetup(button.dataset.preset));
});
document.querySelectorAll('[data-upgrade]').forEach(button=>{
  button.addEventListener('click',()=>upgradePart(button.dataset.upgrade));
});
document.querySelectorAll('[data-paint]').forEach(button=>{
  button.addEventListener('click',()=>setVisualPaint(Number(button.dataset.paint)));
});
document.querySelectorAll('[data-rim]').forEach(button=>{
  button.addEventListener('click',()=>setRimFinish(Number(button.dataset.rim)));
});
document.querySelectorAll('[data-kit]').forEach(button=>{
  button.addEventListener('click',()=>setBodyKit(button.dataset.kit));
});
document.querySelector('#spoiler-toggle').addEventListener('click',toggleSpoiler);
document.querySelector('#front-height').addEventListener('input',event=>setRideHeight('front',event.target.value));
document.querySelector('#rear-height').addEventListener('input',event=>setRideHeight('rear',event.target.value));
document.querySelector('#reset-height').addEventListener('click',resetRideHeight);
document.querySelector('#spring-rate').addEventListener('input',event=>setSuspensionTune('springRate',event.target.value));
document.querySelector('#damper-rate').addEventListener('input',event=>setSuspensionTune('damping',event.target.value));
applyGarageSetup('street');
initGaragePreview();
document.querySelector('#quality-btn').addEventListener('click',()=>{quality=(quality+1)%3;qualityName.textContent=['LOW','MEDIUM','HIGH'][quality];renderer.shadowMap.enabled=quality===2;onResize();});
document.querySelectorAll('[data-control]').forEach(btn=>{
  const control=btn.dataset.control;
  const set=(v)=>{keys[control]=v;};
  btn.addEventListener('pointerdown',e=>{e.preventDefault();btn.setPointerCapture(e.pointerId);set(true);});
  ['pointerup','pointercancel','lostpointercapture'].forEach(ev=>btn.addEventListener(ev,()=>set(false)));
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)setPause(true);});
