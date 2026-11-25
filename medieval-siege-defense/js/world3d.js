/**
 * [1단계: 3D 전장 및 코어 엔진] - 헬름 협곡 3D 전장, 성벽, 조명, 카메라 및 레이캐스팅 (world3d.js)
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  class World3D {
    constructor(containerEl) {
      this.container = containerEl;
      this.scene = null;
      this.camera = null;
      this.renderer = null;
      this.raycaster = new THREE.Raycaster();
      this.mouse = new THREE.Vector2();

      // 조명 및 환경 상태
      this.moonLight = null;
      this.ambientLight = null;
      this.hemiLight = null;
      this.torches = [];
      this.nightRaidMode = false;
      this.nightTransition = 0; // 0: 기본 야간 공성, 1: 칠흑의 야간 기습 횃불 모드

      // 성문 및 슬롯 오브젝트
      this.gateMeshGroup = null;
      this.gateLeftDoor = null;
      this.gateRightDoor = null;
      this.gateFireGroup = null;
      this.slotMeshes = [];
      this.slotMap = {};
      this.selectedSlotId = null;
      this.selectionRing = null;
      this.rangeCircle = null;

      // 카메라 오빗/팬/줌 상태
      this.camTarget = new THREE.Vector3(0, 1.0, 1.5);
      this.camSpherical = {
        radius: 36,
        theta: 0.0,       // 수평 회전각
        phi: 0.88         // 수직 각도 (라디안)
      };
      this.camVelocity = { theta: 0, phi: 0, panX: 0, panZ: 0 };
      this.isDragging = false;
      this.dragButton = 0;
      this.dragStart = { x: 0, y: 0 };
      this.pointerMoved = false;
      this.keysPressed = {};

      // 화면 흔들림 (타격감 연출)
      this.shakeTime = 0;
      this.shakeIntensity = 0;

      // 프로시저럴 텍스처 캐시
      this.textures = {};
      this.materials = {};

      // 클릭 콜백
      this.onSlotClick = null;
      this.onWagonClick = null;
      this.onEmptyClick = null;
      this.interactiveWagonMesh = null;

      this.init();
    }

    init() {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x0b1017);
      this.scene.fog = new THREE.FogExp2(0x0b1017, 0.0145);

      this.camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 180);
      this.updateCameraTransform(0);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(width, height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;

      this.container.innerHTML = '';
      this.container.appendChild(this.renderer.domElement);

      this.generateProceduralTextures();
      this.setupLights();
      this.buildTerrainAndCanyons();
      this.buildHelmsDeepFortress();
      this.buildEnemySiegeCamps();
      this.buildTowerSlots();
      this.buildSelectionHelpers();
      this.bindInputEvents();
    }

    // 외부 이미지 없이 사실적인 석재/진흙/목재 질감을 생성하는 캔버스 프로시저럴 텍스처
    generateProceduralTextures() {
      // 1. 중세 석조 성벽 텍스처
      const stoneCanvas = document.createElement('canvas');
      stoneCanvas.width = 256;
      stoneCanvas.height = 256;
      const sCtx = stoneCanvas.getContext('2d');
      sCtx.fillStyle = '#3a414a';
      sCtx.fillRect(0, 0, 256, 256);

      const rows = 8;
      const rowH = 256 / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rowH;
        const offset = (r % 2) * 32;
        for (let x = -32; x < 256; x += 64) {
          const shade = 48 + Math.floor(Math.random() * 24);
          sCtx.fillStyle = `rgb(${shade}, ${shade + 5}, ${shade + 12})`;
          sCtx.fillRect(x + offset + 2, y + 2, 60, rowH - 4);
          sCtx.strokeStyle = '#1d2228';
          sCtx.lineWidth = 2;
          sCtx.strokeRect(x + offset + 2, y + 2, 60, rowH - 4);
        }
      }
      // 노이즈 웨더링
      for (let i = 0; i < 900; i++) {
        sCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
        sCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
      }
      const stoneTex = new THREE.CanvasTexture(stoneCanvas);
      stoneTex.wrapS = THREE.RepeatWrapping;
      stoneTex.wrapT = THREE.RepeatWrapping;
      stoneTex.repeat.set(3, 2);
      this.textures.stone = stoneTex;

      // 2. 진흙 협곡 텍스처
      const mudCanvas = document.createElement('canvas');
      mudCanvas.width = 256;
      mudCanvas.height = 256;
      const mCtx = mudCanvas.getContext('2d');
      mCtx.fillStyle = '#261e18';
      mCtx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 650; i++) {
        const c = 26 + Math.floor(Math.random() * 22);
        mCtx.fillStyle = `rgb(${c + 10}, ${c + 3}, ${c - 3})`;
        mCtx.beginPath();
        mCtx.arc(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 8, 0, Math.PI * 2);
        mCtx.fill();
      }
      const mudTex = new THREE.CanvasTexture(mudCanvas);
      mudTex.wrapS = THREE.RepeatWrapping;
      mudTex.wrapT = THREE.RepeatWrapping;
      mudTex.repeat.set(4, 8);
      this.textures.mud = mudTex;

      // 공용 머티리얼
      this.materials.stoneWall = new THREE.MeshStandardMaterial({
        map: this.textures.stone,
        roughness: 0.85,
        metalness: 0.12
      });
      this.materials.darkStone = new THREE.MeshStandardMaterial({
        color: 0x2b313a,
        roughness: 0.9,
        metalness: 0.15
      });
      this.materials.mudRoad = new THREE.MeshStandardMaterial({
        map: this.textures.mud,
        roughness: 0.55, // 젖은 진흙 반사감
        metalness: 0.08
      });
      this.materials.timber = new THREE.MeshStandardMaterial({
        color: 0x4b321c,
        roughness: 0.85,
        metalness: 0.05
      });
      this.materials.iron = new THREE.MeshStandardMaterial({
        color: 0x525a65,
        roughness: 0.42,
        metalness: 0.78
      });
    }

    setupLights() {
      // 차가운 달빛과 협곡 지면 반사광
      this.hemiLight = new THREE.HemisphereLight(0x52729c, 0x231d18, 0.55);
      this.scene.add(this.hemiLight);

      this.ambientLight = new THREE.AmbientLight(0x283446, 0.45);
      this.scene.add(this.ambientLight);

      // 메인 달빛 (실시간 그림자)
      this.moonLight = new THREE.DirectionalLight(0x9bb8e8, 1.15);
      this.moonLight.position.set(-22, 34, 18);
      this.moonLight.castShadow = true;
      this.moonLight.shadow.mapSize.width = 2048;
      this.moonLight.shadow.mapSize.height = 2048;
      this.moonLight.shadow.camera.near = 2;
      this.moonLight.shadow.camera.far = 95;
      const d = 34;
      this.moonLight.shadow.camera.left = -d;
      this.moonLight.shadow.camera.right = d;
      this.moonLight.shadow.camera.top = d;
      this.moonLight.shadow.camera.bottom = -d;
      this.moonLight.shadow.bias = -0.0008;
      this.scene.add(this.moonLight);
    }

    // 횃불 오브젝트 및 동적 조명 추가
    addTorch(x, y, z, intensity = 1.45, distance = 15, isRed = false) {
      const group = new THREE.Group();
      group.position.set(x, y, z);

      // 철제 브라켓
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.06, 0.9, 6),
        this.materials.iron
      );
      pole.position.y = -0.35;
      group.add(pole);

      // 불꽃 코어
      const flameColor = isRed ? 0xff3b1f : 0xff9a2e;
      const flameMat = new THREE.MeshBasicMaterial({ color: flameColor });
      const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 7), flameMat);
      flameMesh.position.y = 0.22;
      group.add(flameMesh);

      // 포인트 라이트
      const light = new THREE.PointLight(flameColor, intensity, distance, 1.8);
      light.position.y = 0.35;
      group.add(light);

      this.scene.add(group);
      this.torches.push({
        group,
        flameMesh,
        light,
        baseIntensity: intensity,
        baseDistance: distance,
        seed: Math.random() * 100
      });
    }

    // 지형 및 2갈래 진흙 협곡 길목 생성
    buildTerrainAndCanyons() {
      // 기본 암석 협곡 바닥
      const groundGeo = new THREE.PlaneGeometry(90, 90, 32, 32);
      // 가장자리 절벽 느낌을 위해 버텍스 고저차 부여
      const posAttr = groundGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i); // Plane 회전 전 Z에 해당
        let h = 0;
        if (Math.abs(vx) > 22) {
          h += (Math.abs(vx) - 22) * 0.45 + Math.sin(vy * 0.3) * 0.4;
        }
        posAttr.setZ(i, h);
      }
      groundGeo.computeVertexNormals();

      const groundMat = new THREE.MeshStandardMaterial({
        color: 0x1c2226,
        roughness: 0.92,
        metalness: 0.06
      });
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      this.scene.add(ground);

      // 2갈래 진흙 협곡 길목 리본 메시 생성 (서쪽 협곡길, 동쪽 협곡길)
      this.buildMudRoadPath(SIEGE.PATHS.west, 3.1);
      this.buildMudRoadPath(SIEGE.PATHS.east, 3.1);

      // 성문 앞 합류 광장 진흙 패드
      const plazaGeo = new THREE.CylinderGeometry(5.6, 6.2, 0.14, 24);
      const plaza = new THREE.Mesh(plazaGeo, this.materials.mudRoad);
      plaza.position.set(0, 0.03, -12.6);
      plaza.receiveShadow = true;
      this.scene.add(plaza);

      // 보급 마차가 지나가는 성벽 앞 보급로 (동-서 횡단 도로)
      const supplyRoadGeo = new THREE.BoxGeometry(44, 0.1, 1.8);
      const supplyRoad = new THREE.Mesh(supplyRoadGeo, this.materials.darkStone);
      supplyRoad.position.set(0, 0.04, -11.5);
      supplyRoad.receiveShadow = true;
      this.scene.add(supplyRoad);

      // 협곡 중앙 분리 암석 능선 및 측면 바위 절벽들
      const rockConfigs = [
        { x: 0, y: 1.5, z: 3.5, sx: 3.8, sy: 3.2, sz: 4.5 },
        { x: 0, y: 1.8, z: 14.5, sx: 4.8, sy: 3.8, sz: 5.5 },
        { x: -21.5, y: 3.2, z: -2.0, sx: 5.5, sy: 6.5, sz: 14.0 },
        { x: 21.5, y: 3.2, z: -2.0, sx: 5.5, sy: 6.5, sz: 14.0 },
        { x: -22.0, y: 2.8, z: 16.0, sx: 6.0, sy: 5.5, sz: 12.0 },
        { x: 22.0, y: 2.8, z: 16.0, sx: 6.0, sy: 5.5, sz: 12.0 }
      ];
      rockConfigs.forEach((rc) => {
        const rock = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.0, 1),
          this.materials.darkStone
        );
        rock.position.set(rc.x, rc.y, rc.z);
        rock.scale.set(rc.sx, rc.sy, rc.sz);
        rock.castShadow = true;
        rock.receiveShadow = true;
        this.scene.add(rock);
      });
    }

    // 웨이포인트를 따라 입체적인 진흙 길목과 물웅덩이를 생성
    buildMudRoadPath(points, width) {
      for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const len = Math.hypot(dx, dz);
        const angle = Math.atan2(dx, dz);

        const segGeo = new THREE.BoxGeometry(width, 0.12, len + 1.2);
        const seg = new THREE.Mesh(segGeo, this.materials.mudRoad);
        seg.position.set((p1.x + p2.x) / 2, 0.03, (p1.z + p2.z) / 2);
        seg.rotation.y = angle;
        seg.receiveShadow = true;
        this.scene.add(seg);

        // 진격 방향 표시용 은은한 횃불/경계석
        if (i % 2 === 0) {
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.35, 0.9, 0.35),
            this.materials.timber
          );
          post.position.set(p1.x + (p1.x < 0 ? 2.1 : -2.1), 0.45, p1.z);
          post.castShadow = true;
          this.scene.add(post);
        }
      }
    }

    // 반지의 제왕 '헬름 협곡' 스타일의 석조 성벽, 성루, 성문(기지) 및 전초 보루 생성
    buildHelmsDeepFortress() {
      const fortress = new THREE.Group();

      // 1. 좌우 거대 석조 성벽 (성루 높이 y = 4.2)
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.3, 3.8), this.materials.stoneWall);
      leftWall.position.set(-10.5, 2.15, -15.0);
      leftWall.castShadow = true;
      leftWall.receiveShadow = true;
      fortress.add(leftWall);

      const rightWall = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.3, 3.8), this.materials.stoneWall);
      rightWall.position.set(10.5, 2.15, -15.0);
      rightWall.castShadow = true;
      rightWall.receiveShadow = true;
      fortress.add(rightWall);

      // 성벽 위 성가퀴 (Crenellations / Merlons)
      for (let x = -16.5; x <= 16.5; x += 1.8) {
        if (Math.abs(x) < 3.6) continue; // 성문 구역 제외
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.85, 0.65), this.materials.stoneWall);
        merlon.position.set(x, 4.65, -13.3);
        merlon.castShadow = true;
        fortress.add(merlon);
      }

      // 2. 좌우 측면 원형 방어 거탑 (Bastion Towers)
      [-18.2, 18.2].forEach((tx) => {
        const tower = new THREE.Mesh(
          new THREE.CylinderGeometry(2.8, 3.2, 7.2, 12),
          this.materials.stoneWall
        );
        tower.position.set(tx, 3.6, -15.0);
        tower.castShadow = true;
        tower.receiveShadow = true;
        fortress.add(tower);

        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(3.2, 2.6, 12),
          new THREE.MeshStandardMaterial({ color: 0x1d2530, roughness: 0.7 })
        );
        roof.position.set(tx, 8.5, -15.0);
        roof.castShadow = true;
        fortress.add(roof);
      });

      // 3. 서부/동부 전초 고지대 보루 (ELEVATED 슬롯이 올라가는 성루 플랫폼)
      [-16.8, 16.8].forEach((bx) => {
        const bastion = new THREE.Mesh(
          new THREE.CylinderGeometry(2.5, 2.9, 3.7, 10),
          this.materials.stoneWall
        );
        bastion.position.set(bx, 1.85, 6.0);
        bastion.castShadow = true;
        bastion.receiveShadow = true;
        fortress.add(bastion);
      });

      // 4. 중앙 메인 성문채 (Great Gatehouse)
      this.gateMeshGroup = new THREE.Group();
      this.gateMeshGroup.position.set(0, 0, -15.8);

      // 성문 양측 기둥 탑
      [-3.5, 3.5].forEach((gx) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 6.6, 4.4), this.materials.stoneWall);
        pillar.position.set(gx, 3.3, 0);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        this.gateMeshGroup.add(pillar);

        // 붉은 왕국 성벽 깃발
        const banner = new THREE.Mesh(
          new THREE.PlaneGeometry(0.95, 2.4),
          new THREE.MeshStandardMaterial({
            color: 0x8f1d1d,
            emissive: 0x2a0606,
            side: THREE.DoubleSide,
            roughness: 0.6
          })
        );
        banner.position.set(gx, 4.2, 2.26);
        this.gateMeshGroup.add(banner);
      });

      // 성문 상단 아치 상인방
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.2, 4.2), this.materials.stoneWall);
      lintel.position.set(0, 5.5, 0);
      lintel.castShadow = true;
      this.gateMeshGroup.add(lintel);

      // 철제 보강 참나무 이중 성문 (내구도에 따라 흔들림/화재 연출)
      const doorMat = new THREE.MeshStandardMaterial({
        color: 0x3b2412,
        roughness: 0.78,
        metalness: 0.25
      });
      this.gateLeftDoor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, 0.55), doorMat);
      this.gateLeftDoor.position.set(-1.15, 2.2, 1.1);
      this.gateMeshGroup.add(this.gateLeftDoor);

      this.gateRightDoor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, 0.55), doorMat);
      this.gateRightDoor.position.set(1.15, 2.2, 1.1);
      this.gateMeshGroup.add(this.gateRightDoor);

      // 철제 창살 (Portcullis)
      for (let px = -1.8; px <= 1.8; px += 0.6) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.3, 6), this.materials.iron);
        bar.position.set(px, 2.2, 1.45);
        this.gateMeshGroup.add(bar);
      }

      // 성문 위기 화재 그룹 (성문 내구도 30% 이하 시 활성화)
      this.gateFireGroup = new THREE.Group();
      this.gateFireGroup.position.set(0, 1.8, 1.8);
      this.gateFireGroup.visible = false;
      for (let i = 0; i < 5; i++) {
        const fireCone = new THREE.Mesh(
          new THREE.ConeGeometry(0.45 + Math.random() * 0.25, 1.4, 7),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff4500 : 0xffa500 })
        );
        fireCone.position.set((i - 2) * 0.85, Math.random() * 0.6, 0);
        this.gateFireGroup.add(fireCone);
      }
      this.gateDangerLight = new THREE.PointLight(0xff3300, 0, 14);
      this.gateDangerLight.position.set(0, 1.5, 1.5);
      this.gateFireGroup.add(this.gateDangerLight);
      this.gateMeshGroup.add(this.gateFireGroup);

      fortress.add(this.gateMeshGroup);
      this.scene.add(fortress);

      // 성벽 및 협곡 횃불 배치
      this.addTorch(-3.5, 4.8, -13.2, 1.6, 16);
      this.addTorch(3.5, 4.8, -13.2, 1.6, 16);
      this.addTorch(-9.0, 4.7, -13.0, 1.35, 15);
      this.addTorch(9.0, 4.7, -13.0, 1.35, 15);
      this.addTorch(-15.0, 4.7, -13.0, 1.25, 14);
      this.addTorch(15.0, 4.7, -13.0, 1.25, 14);
      this.addTorch(-16.8, 4.2, 7.6, 1.3, 14);
      this.addTorch(16.8, 4.2, 7.6, 1.3, 14);
    }

    // 남단 적군 공성 진지 2곳 (서쪽/동쪽 출구)
    buildEnemySiegeCamps() {
      [-15.5, 15.5].forEach((cx) => {
        const camp = new THREE.Group();
        camp.position.set(cx, 0, 26.2);

        // 암흑 군단 막사 텐트
        const tent = new THREE.Mesh(
          new THREE.ConeGeometry(2.6, 3.4, 6),
          new THREE.MeshStandardMaterial({ color: 0x2a1818, roughness: 0.9 })
        );
        tent.position.set(cx < 0 ? -2.2 : 2.2, 1.7, 0.8);
        tent.castShadow = true;
        camp.add(tent);

        // 가시 목책
        for (let i = -1; i <= 1; i += 2) {
          const spike = new THREE.Mesh(
            new THREE.ConeGeometry(0.28, 1.8, 5),
            this.materials.timber
          );
          spike.position.set(i * 2.2, 0.8, -1.2);
          spike.rotation.x = -0.35;
          camp.add(spike);
        }

        this.scene.add(camp);
        // 붉은 악마 화로 조명
        this.addTorch(cx + (cx < 0 ? -1.8 : 1.8), 1.3, 24.5, 1.5, 14, true);
      });
    }

    // 입체적 방어 타워 배치 슬롯 (성벽 위 성루 6개 + 지상 요충지 8개)
    buildTowerSlots() {
      SIEGE.TOWER_SLOTS.forEach((slotDef) => {
        const group = new THREE.Group();
        group.position.set(slotDef.x, slotDef.y, slotDef.z);
        group.userData = { isTowerSlot: true, slotId: slotDef.id, slotDef };

        const isElevated = slotDef.type === 'ELEVATED';

        // 지상 슬롯은 석조 받침대 추가
        const baseHeight = isElevated ? 0.28 : 0.55;
        const baseMat = new THREE.MeshStandardMaterial({
          color: isElevated ? 0x3b4859 : 0x383d42,
          roughness: 0.75,
          metalness: 0.2
        });
        const padMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(1.55, 1.75, baseHeight, 16),
          baseMat
        );
        padMesh.position.y = -baseHeight / 2;
        padMesh.receiveShadow = true;
        padMesh.castShadow = true;
        padMesh.userData = { isTowerSlot: true, slotId: slotDef.id };
        group.add(padMesh);

        // 슬롯 테두리 룬 링 (성벽 위 고지대는 푸른 금빛, 지상은 황동빛)
        const ringColor = isElevated ? 0x38bdf8 : 0xf59e0b;
        const ringMat = new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide
        });
        const ringMesh = new THREE.Mesh(new THREE.RingGeometry(1.18, 1.45, 24), ringMat);
        ringMesh.rotation.x = -Math.PI / 2;
        ringMesh.position.y = 0.03;
        ringMesh.userData = { isTowerSlot: true, slotId: slotDef.id };
        group.add(ringMesh);

        // 빈 슬롯 중앙 아이콘 기둥
        const beaconMat = new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.45
        });
        const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), beaconMat);
        beacon.position.y = 0.55;
        beacon.userData = { isTowerSlot: true, slotId: slotDef.id };
        group.add(beacon);

        this.scene.add(group);
        const slotEntry = {
          id: slotDef.id,
          def: slotDef,
          group,
          padMesh,
          ringMesh,
          beacon,
          tower: null
        };
        this.slotMeshes.push(padMesh, ringMesh, beacon);
        this.slotMap[slotDef.id] = slotEntry;
      });
    }

    // 선택된 슬롯 강조 링 및 사거리 반경 표시 원
    buildSelectionHelpers() {
      const selGeo = new THREE.RingGeometry(1.55, 1.9, 32);
      const selMat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9
      });
      this.selectionRing = new THREE.Mesh(selGeo, selMat);
      this.selectionRing.rotation.x = -Math.PI / 2;
      this.selectionRing.visible = false;
      this.scene.add(this.selectionRing);

      // 사거리 미리보기 원
      const rangeGeo = new THREE.RingGeometry(0.96, 1.0, 64);
      const rangeMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45
      });
      this.rangeCircle = new THREE.Mesh(rangeGeo, rangeMat);
      this.rangeCircle.rotation.x = -Math.PI / 2;
      this.rangeCircle.visible = false;
      this.scene.add(this.rangeCircle);
    }

    selectSlot(slotId, rangeRadius = 0, isHighGroundBonus = false) {
      this.selectedSlotId = slotId;
      const slot = slotId ? this.slotMap[slotId] : null;
      if (!slot) {
        this.selectionRing.visible = false;
        this.rangeCircle.visible = false;
        return;
      }

      this.selectionRing.position.set(slot.def.x, slot.def.y + 0.06, slot.def.z);
      this.selectionRing.visible = true;

      if (rangeRadius > 0) {
        this.rangeCircle.position.set(slot.def.x, 0.25, slot.def.z);
        this.rangeCircle.scale.set(rangeRadius, rangeRadius, 1);
        this.rangeCircle.material.color.setHex(isHighGroundBonus ? 0x38bdf8 : 0xfacc15);
        this.rangeCircle.visible = true;
      } else {
        this.rangeCircle.visible = false;
      }
    }

    showRangePreview(slotId, rangeRadius, isHighGroundBonus) {
      const slot = this.slotMap[slotId];
      if (!slot || rangeRadius <= 0) {
        this.rangeCircle.visible = false;
        return;
      }
      this.rangeCircle.position.set(slot.def.x, 0.25, slot.def.z);
      this.rangeCircle.scale.set(rangeRadius, rangeRadius, 1);
      this.rangeCircle.material.color.setHex(isHighGroundBonus ? 0x38bdf8 : 0xfacc15);
      this.rangeCircle.visible = true;
    }

    // 마우스 드래그 회전/이동, 휠 줌인/줌아웃 및 3D 클릭 레이캐스팅
    bindInputEvents() {
      const dom = this.renderer.domElement;

      dom.addEventListener('contextmenu', (e) => e.preventDefault());

      dom.addEventListener('pointerdown', (e) => {
        this.isDragging = true;
        this.dragButton = e.button;
        this.dragStart.x = e.clientX;
        this.dragStart.y = e.clientY;
        this.pointerMoved = false;
      });

      window.addEventListener('pointermove', (e) => {
        if (!this.isDragging) return;
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.hypot(dx, dy) > 5) {
          this.pointerMoved = true;
        }
        this.dragStart.x = e.clientX;
        this.dragStart.y = e.clientY;

        if (this.dragButton === 0 && !e.shiftKey) {
          // 좌클릭 드래그: 부드러운 카메라 회전
          this.camVelocity.theta -= dx * 0.0045;
          this.camVelocity.phi = Math.max(
            -0.2,
            Math.min(0.2, this.camVelocity.phi - dy * 0.0035)
          );
        } else {
          // 우클릭 / 휠클릭 / Shift+드래그: 전장 카메라 수평 이동(Pan)
          const panSpeed = 0.035 * (this.camSpherical.radius / 32);
          const cosT = Math.cos(this.camSpherical.theta);
          const sinT = Math.sin(this.camSpherical.theta);
          this.camTarget.x -= (dx * cosT + dy * sinT) * panSpeed;
          this.camTarget.z -= (-dx * sinT + dy * cosT) * panSpeed;
          this.clampCameraTarget();
        }
      });

      window.addEventListener('pointerup', (e) => {
        if (!this.isDragging) return;
        const wasClick = !this.pointerMoved && e.button === 0;
        this.isDragging = false;
        if (wasClick && e.target === dom) {
          this.handleCanvasClick(e);
        }
      });

      dom.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          const zoomDelta = e.deltaY * 0.024;
          this.camSpherical.radius = Math.max(
            15,
            Math.min(58, this.camSpherical.radius + zoomDelta)
          );
        },
        { passive: false }
      );

      window.addEventListener('keydown', (e) => {
        this.keysPressed[e.code] = true;
      });
      window.addEventListener('keyup', (e) => {
        this.keysPressed[e.code] = false;
      });

      window.addEventListener('resize', () => this.onResize());
    }

    clampCameraTarget() {
      this.camTarget.x = Math.max(-18, Math.min(18, this.camTarget.x));
      this.camTarget.z = Math.max(-16, Math.min(20, this.camTarget.z));
    }

    resetCamera(preset = 'overview') {
      if (preset === 'gate') {
        this.camTarget.set(0, 1.8, -10.5);
        this.camSpherical.radius = 23;
        this.camSpherical.theta = 0;
        this.camSpherical.phi = 0.96;
      } else {
        this.camTarget.set(0, 1.0, 1.5);
        this.camSpherical.radius = 36;
        this.camSpherical.theta = 0;
        this.camSpherical.phi = 0.88;
      }
      this.camVelocity.theta = 0;
      this.camVelocity.phi = 0;
    }

    handleCanvasClick(e) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.mouse, this.camera);

      // 1. 보급 마차 클릭 여부 우선 체크
      if (this.interactiveWagonMesh && this.interactiveWagonMesh.visible) {
        const wagonHits = this.raycaster.intersectObject(this.interactiveWagonMesh, true);
        if (wagonHits.length > 0 && typeof this.onWagonClick === 'function') {
          this.onWagonClick();
          return;
        }
      }

      // 2. 타워 배치 슬롯 또는 이미 건설된 타워 클릭 체크
      const hits = this.raycaster.intersectObjects(this.slotMeshes, true);
      if (hits.length > 0) {
        let obj = hits[0].object;
        while (obj && (!obj.userData || !obj.userData.slotId)) {
          obj = obj.parent;
        }
        if (obj && obj.userData && obj.userData.slotId) {
          if (typeof this.onSlotClick === 'function') {
            this.onSlotClick(obj.userData.slotId);
          }
          return;
        }
      }

      if (typeof this.onEmptyClick === 'function') {
        this.onEmptyClick();
      }
    }

    triggerShake(intensity = 0.45, duration = 0.35) {
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
      this.shakeTime = Math.max(this.shakeTime, duration);
    }

    // 성문 피격 및 위기(30% 이하) 시각 연출 업데이트
    updateGateVisuals(hpRatio, elapsedTime) {
      const isCritical = hpRatio <= 0.3;
      if (this.gateFireGroup) {
        this.gateFireGroup.visible = isCritical;
        if (isCritical) {
          this.gateDangerLight.intensity = 2.2 + Math.sin(elapsedTime * 14) * 0.8;
          this.gateFireGroup.children.forEach((child, idx) => {
            if (child.isMesh) {
              child.scale.y = 0.85 + Math.sin(elapsedTime * 12 + idx) * 0.3;
            }
          });
        }
      }
    }

    setNightRaidMode(active) {
      this.nightRaidMode = Boolean(active);
    }

    updateCameraTransform(dt) {
      // WASD 또는 방향키 카메라 이동 지원
      const moveSpeed = 16 * dt;
      if (this.keysPressed['KeyW'] || this.keysPressed['ArrowUp']) this.camTarget.z -= moveSpeed;
      if (this.keysPressed['KeyS'] || this.keysPressed['ArrowDown']) this.camTarget.z += moveSpeed;
      if (this.keysPressed['KeyA'] || this.keysPressed['ArrowLeft']) this.camTarget.x -= moveSpeed;
      if (this.keysPressed['KeyD'] || this.keysPressed['ArrowRight']) this.camTarget.x += moveSpeed;
      this.clampCameraTarget();

      // 감쇠 관성 회전
      this.camSpherical.theta += this.camVelocity.theta;
      this.camSpherical.phi = Math.max(
        0.38,
        Math.min(1.28, this.camSpherical.phi + this.camVelocity.phi)
      );
      this.camVelocity.theta *= 0.84;
      this.camVelocity.phi *= 0.84;

      const r = this.camSpherical.radius;
      const phi = this.camSpherical.phi;
      const theta = this.camSpherical.theta;

      let cx = this.camTarget.x + r * Math.sin(phi) * Math.sin(theta);
      let cy = this.camTarget.y + r * Math.cos(phi);
      let cz = this.camTarget.z + r * Math.sin(phi) * Math.cos(theta);

      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
        const s = this.shakeIntensity * (this.shakeTime / 0.35);
        cx += (Math.random() - 0.5) * s;
        cy += (Math.random() - 0.5) * s;
        cz += (Math.random() - 0.5) * s;
      }

      this.camera.position.set(cx, Math.max(3.0, cy), cz);
      this.camera.lookAt(this.camTarget);
    }

    update(dt, elapsedTime) {
      this.updateCameraTransform(dt);

      // 야간 기습 횃불 모드 조명/안개 보간
      const targetNight = this.nightRaidMode ? 1 : 0;
      this.nightTransition += (targetNight - this.nightTransition) * Math.min(1, dt * 2.5);

      if (this.moonLight) {
        this.moonLight.intensity = 1.15 * (1 - this.nightTransition * 0.72);
      }
      if (this.hemiLight) {
        this.hemiLight.intensity = 0.55 * (1 - this.nightTransition * 0.55);
      }
      if (this.scene && this.scene.fog) {
        this.scene.fog.density = 0.0145 + this.nightTransition * 0.011;
      }

      // 횃불 불꽃 일렁임 애니메이션
      for (let i = 0; i < this.torches.length; i++) {
        const t = this.torches[i];
        const flicker = Math.sin(elapsedTime * 11 + t.seed) * 0.18 + Math.cos(elapsedTime * 17 + t.seed) * 0.1;
        const nightBoost = 1 + this.nightTransition * 0.65;
        t.light.intensity = (t.baseIntensity + flicker) * nightBoost;
        t.light.distance = t.baseDistance * (1 + this.nightTransition * 0.35);
        t.flameMesh.scale.set(
          1 + flicker * 0.4,
          1 + Math.sin(elapsedTime * 15 + t.seed) * 0.25,
          1 + flicker * 0.4
        );
      }

      // 빈 슬롯 비콘 회전 및 부유
      Object.values(this.slotMap).forEach((slot) => {
        if (slot.beacon && slot.beacon.visible) {
          slot.beacon.rotation.y = elapsedTime * 1.8;
          slot.beacon.position.y = 0.52 + Math.sin(elapsedTime * 3.0) * 0.1;
        }
      });

      if (this.selectionRing && this.selectionRing.visible) {
        this.selectionRing.rotation.z = elapsedTime * 1.2;
      }
    }

    render() {
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    }

    // 3D 월드 좌표를 2D 화면 좌표(px)로 변환 (피격 데미지 팝업 및 체력바 표시용)
    projectToScreen(worldVec3) {
      const vec = worldVec3.clone();
      vec.project(this.camera);
      const rect = this.renderer.domElement.getBoundingClientRect();
      return {
        x: (vec.x * 0.5 + 0.5) * rect.width,
        y: (-(vec.y * 0.5) + 0.5) * rect.height,
        visible: vec.z < 1.0
      };
    }

    onResize() {
      if (!this.container || !this.renderer || !this.camera) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }
  }

  SIEGE.World3D = World3D;
})(window);
