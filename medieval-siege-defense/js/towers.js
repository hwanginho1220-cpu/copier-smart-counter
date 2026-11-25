/**
 * [2단계: 타워 시너지·적군 AI·전장 이벤트] - 중세 타워 4종, 3단계 업그레이드, 2종 특화 진화 및 기름-화염 시너지 (towers.js)
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  let nextTowerUid = 1;

  class DefenseTower {
    constructor(slotEntry, typeId, world3d) {
      this.uid = nextTowerUid++;
      this.slot = slotEntry;
      this.slotId = slotEntry.id;
      this.typeId = typeId;
      this.def = SIEGE.TOWER_TYPES[typeId];
      this.world = world3d;

      this.level = 1;            // 1, 2, 3
      this.evolution = null;     // 'A' or 'B' (Lv.3 이후 진화)
      this.evolutionData = null;
      this.totalInvestedGold = this.def.cost;

      // 전투 통계 (게임 종료 시 MVP 타워 선정용)
      this.totalDamage = 0;
      this.kills = 0;
      this.synergyTriggers = 0;

      // 상태 타이머
      this.cooldown = 0.2;
      this.stunTimer = 0;        // 적 투석기 포격 이벤트 피격 시 일시 기절
      this.turretHead = null;
      this.swingArm = null;
      this.stunEffectGroup = null;
      this.buffHaloMesh = null;

      this.position = new THREE.Vector3(
        slotEntry.def.x,
        slotEntry.def.y,
        slotEntry.def.z
      );

      this.mesh = new THREE.Group();
      this.mesh.position.copy(this.position);
      this.mesh.userData = { isTowerSlot: true, slotId: this.slotId };
      this.rebuildMesh();
      this.world.scene.add(this.mesh);
      this.world.slotMeshes.push(this.mesh);
    }

    isElevatedSlot() {
      return this.slot.def.type === 'ELEVATED';
    }

    // 현재 레벨 또는 특화 진화 기준 스탯 반환 (성루 고지대 사거리 보너스 반영)
    getStats() {
      const base = this.evolutionData
        ? this.evolutionData
        : this.def.levels[this.level - 1];

      const isHighGround = this.isElevatedSlot();
      const rangeMult = isHighGround ? (this.def.highGroundRangeBonus || 1.0) : 1.0;

      return {
        title: this.evolutionData ? this.evolutionData.name : base.title,
        damage: base.damage,
        range: +(base.range * rangeMult).toFixed(1),
        baseRange: base.range,
        fireRate: base.fireRate,
        splashRadius: base.splashRadius || 0,
        puddleRadius: base.puddleRadius || 0,
        slowPct: base.slowPct || 0,
        upgradeCost: this.evolutionData ? null : base.upgradeCost,
        isHighGround,
        highGroundBonusPct: isHighGround ? Math.round((rangeMult - 1) * 100) : 0
      };
    }

    getDisplayName() {
      if (this.evolutionData) {
        return `${this.evolutionData.name}`;
      }
      return `${this.def.name} (Lv.${this.level})`;
    }

    // 업그레이드 및 진화 단계에 따라 3D 타워 외형을 입체적으로 재구성
    rebuildMesh() {
      while (this.mesh.children.length > 0) {
        this.mesh.remove(this.mesh.children[0]);
      }

      const timberMat = new THREE.MeshStandardMaterial({
        color: this.level === 3 ? 0x3b2313 : 0x543820,
        roughness: 0.82
      });
      const stoneMat = new THREE.MeshStandardMaterial({
        color: this.evolution === 'A' ? 0x4a2525 : this.evolution === 'B' ? 0x26394d : 0x475569,
        roughness: 0.72,
        metalness: 0.25
      });
      const goldTrimMat = new THREE.MeshStandardMaterial({
        color: this.evolution ? 0xf59e0b : 0x94a3b8,
        metalness: 0.85,
        roughness: 0.25
      });

      const scaleBoost = 1 + (this.level - 1) * 0.1 + (this.evolution ? 0.14 : 0);

      if (this.typeId === 'archer') {
        // 궁수 망루: 목재/석조 감시탑 + 지붕 + 회전 궁수대
        const towerBase = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 1.9 * scaleBoost, 1.5),
          this.level >= 2 ? stoneMat : timberMat
        );
        towerBase.position.y = 0.95 * scaleBoost;
        towerBase.castShadow = true;
        this.mesh.add(towerBase);

        const platform = new THREE.Mesh(
          new THREE.BoxGeometry(1.85, 0.25, 1.85),
          timberMat
        );
        platform.position.y = 1.95 * scaleBoost;
        this.mesh.add(platform);

        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(1.45, 1.15, 4),
          new THREE.MeshStandardMaterial({
            color: this.evolution === 'A' ? 0x991b1b : this.evolution === 'B' ? 0x1e3a8a : 0x312e81,
            roughness: 0.65
          })
        );
        roof.position.y = 2.95 * scaleBoost;
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        this.mesh.add(roof);

        // 회전 사격 헤드
        this.turretHead = new THREE.Group();
        this.turretHead.position.y = 2.25 * scaleBoost;
        const bowMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 0.22, 0.95),
          goldTrimMat
        );
        this.turretHead.add(bowMesh);
        if (this.evolution === 'A') {
          // 화염궁수 화로
          const brazier = new THREE.Mesh(
            new THREE.SphereGeometry(0.24, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xff5500 })
          );
          brazier.position.set(0, 0.25, 0.45);
          this.turretHead.add(brazier);
        }
        this.mesh.add(this.turretHead);

      } else if (this.typeId === 'ballista') {
        // 발리스타 / 대포 포대: 중장갑 회전 포탑 + 거대 활날 또는 화포 포신
        const pedestal = new THREE.Mesh(
          new THREE.CylinderGeometry(1.1, 1.35, 1.0 * scaleBoost, 10),
          stoneMat
        );
        pedestal.position.y = 0.5 * scaleBoost;
        pedestal.castShadow = true;
        this.mesh.add(pedestal);

        this.turretHead = new THREE.Group();
        this.turretHead.position.y = 1.15 * scaleBoost;

        if (this.evolution === 'B') {
          // 제국 중장갑 화포 포신
          const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.32, 0.44, 2.1, 12),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.3 })
          );
          barrel.rotation.x = Math.PI / 2;
          barrel.position.z = 0.45;
          this.turretHead.add(barrel);
        } else {
          // 거대 강철 발리스타
          const stock = new THREE.Mesh(
            new THREE.BoxGeometry(0.35, 0.32, 2.15 * scaleBoost),
            timberMat
          );
          stock.position.z = 0.2;
          this.turretHead.add(stock);

          const bowArms = new THREE.Mesh(
            new THREE.BoxGeometry(2.15 * scaleBoost, 0.16, 0.22),
            goldTrimMat
          );
          bowArms.position.set(0, 0.08, 0.85);
          bowArms.castShadow = true;
          this.turretHead.add(bowArms);
        }
        this.mesh.add(this.turretHead);

      } else if (this.typeId === 'cauldron') {
        // 끓는 기름 가마솥: 화덕 석조 기단 + 불타는 장작 + 거대 무쇠 가마솥
        const hearth = new THREE.Mesh(
          new THREE.CylinderGeometry(1.2, 1.4, 0.85, 12),
          stoneMat
        );
        hearth.position.y = 0.42;
        hearth.castShadow = true;
        this.mesh.add(hearth);

        // 가마솥 밑 화염 코어
        const fireCore = new THREE.Mesh(
          new THREE.CylinderGeometry(0.95, 1.0, 0.35, 10),
          new THREE.MeshBasicMaterial({
            color: this.evolution === 'B' ? 0x22c55e : 0xff5500
          })
        );
        fireCore.position.y = 0.92;
        this.mesh.add(fireCore);

        this.turretHead = new THREE.Group();
        this.turretHead.position.y = 1.45;

        const pot = new THREE.Mesh(
          new THREE.SphereGeometry(0.92 * scaleBoost, 14, 12),
          new THREE.MeshStandardMaterial({ color: 0x1f242d, metalness: 0.8, roughness: 0.38 })
        );
        pot.scale.y = 0.78;
        pot.castShadow = true;
        this.turretHead.add(pot);

        // 끓고 있는 기름 표면
        const liquid = new THREE.Mesh(
          new THREE.CircleGeometry(0.75 * scaleBoost, 14),
          new THREE.MeshBasicMaterial({
            color: this.evolution === 'A' ? 0xff4500 : this.evolution === 'B' ? 0x16a34a : 0x111827
          })
        );
        liquid.rotation.x = -Math.PI / 2;
        liquid.position.y = 0.45 * scaleBoost;
        this.turretHead.add(liquid);
        this.mesh.add(this.turretHead);

      } else if (this.typeId === 'trebuchet') {
        // 트레뷰셋 투석기: 대형 목재 A프레임 지지대 + 회전 및 스윙 투석 암
        const baseFrame = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 0.45, 2.3),
          timberMat
        );
        baseFrame.position.y = 0.22;
        baseFrame.castShadow = true;
        this.mesh.add(baseFrame);

        this.turretHead = new THREE.Group();
        this.turretHead.position.y = 0.45;

        // 좌우 지지 기둥
        [-0.65, 0.65].forEach((px) => {
          const pillar = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 2.15 * scaleBoost, 0.32),
            timberMat
          );
          pillar.position.set(px, 1.05 * scaleBoost, 0);
          pillar.castShadow = true;
          this.turretHead.add(pillar);
        });

        // 스윙 투석 암 (발사 시 회전 애니메이션)
        this.swingArm = new THREE.Group();
        this.swingArm.position.set(0, 1.95 * scaleBoost, 0);

        const armBeam = new THREE.Mesh(
          new THREE.BoxGeometry(0.2, 0.22, 3.1 * scaleBoost),
          timberMat
        );
        armBeam.position.z = -0.45;
        armBeam.castShadow = true;
        this.swingArm.add(armBeam);

        // 평형추 (Counterweight)
        const weight = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 0.85, 0.65),
          goldTrimMat
        );
        weight.position.set(0, -0.35, 0.85);
        this.swingArm.add(weight);

        // 투석 화염 탄환 장전부
        const slingLoad = new THREE.Mesh(
          new THREE.SphereGeometry(0.32, 8, 8),
          new THREE.MeshBasicMaterial({
            color: this.evolution === 'B' ? 0x38bdf8 : 0xff6b00
          })
        );
        slingLoad.position.set(0, 0.15, -1.8 * scaleBoost);
        this.swingArm.add(slingLoad);

        this.swingArm.rotation.x = -0.35;
        this.turretHead.add(this.swingArm);
        this.mesh.add(this.turretHead);
      }

      // 기절(Stun) 표시 이펙트 그룹 (적 투석기 포격 피격 시 활성화)
      this.stunEffectGroup = new THREE.Group();
      this.stunEffectGroup.position.y = 3.6;
      this.stunEffectGroup.visible = false;
      const stunTorus = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.09, 8, 18),
        new THREE.MeshBasicMaterial({ color: 0xef4444 })
      );
      stunTorus.rotation.x = Math.PI / 2;
      this.stunEffectGroup.add(stunTorus);
      this.mesh.add(this.stunEffectGroup);

      // 지휘관 사기 진작 버프 오라 링
      this.buffHaloMesh = new THREE.Mesh(
        new THREE.RingGeometry(1.25, 1.52, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.75
        })
      );
      this.buffHaloMesh.rotation.x = -Math.PI / 2;
      this.buffHaloMesh.position.y = 0.08;
      this.buffHaloMesh.visible = false;
      this.mesh.add(this.buffHaloMesh);

      // 자식 메시에 slotId 태그 전파 (레이캐스팅 클릭용)
      this.mesh.traverse((child) => {
        child.userData = { isTowerSlot: true, slotId: this.slotId };
      });
    }

    upgrade() {
      if (this.level >= 3 || this.evolution) return false;
      const cost = this.def.levels[this.level - 1].upgradeCost;
      this.level += 1;
      this.totalInvestedGold += cost;
      this.rebuildMesh();
      return true;
    }

    evolve(branchKey) {
      if (this.level < 3 || this.evolution) return false;
      const evo = this.def.evolutions[branchKey];
      if (!evo) return false;
      this.evolution = branchKey;
      this.evolutionData = evo;
      this.totalInvestedGold += evo.cost;
      this.rebuildMesh();
      return true;
    }

    applyStun(duration) {
      this.stunTimer = Math.max(this.stunTimer, duration);
    }

    cleanseStun() {
      this.stunTimer = 0;
      if (this.stunEffectGroup) this.stunEffectGroup.visible = false;
    }
  }

  class TowerManager {
    constructor(world3d, game) {
      this.world = world3d;
      this.game = game;
      this.towers = [];
      this.projectiles = [];
      this.oilPuddles = [];
      this.fireZones = [];
      this.moraleBuffTimer = 0; // 지휘관 사기 진작 스킬 버프 잔여 시간
    }

    clearAll() {
      this.towers.forEach((t) => {
        if (t.mesh && t.mesh.parent) t.mesh.parent.remove(t.mesh);
      });
      this.projectiles.forEach((p) => {
        if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
      });
      this.oilPuddles.forEach((o) => {
        if (o.mesh && o.mesh.parent) o.mesh.parent.remove(o.mesh);
      });
      this.fireZones.forEach((f) => {
        if (f.mesh && f.mesh.parent) f.mesh.parent.remove(f.mesh);
      });

      this.towers = [];
      this.projectiles = [];
      this.oilPuddles = [];
      this.fireZones = [];
      this.moraleBuffTimer = 0;

      Object.values(this.world.slotMap).forEach((slot) => {
        slot.tower = null;
        if (slot.beacon) slot.beacon.visible = true;
      });
    }

    buildTower(slotId, typeId) {
      const slot = this.world.slotMap[slotId];
      if (!slot || slot.tower) return null;
      const def = SIEGE.TOWER_TYPES[typeId];
      if (!def) return null;

      const tower = new DefenseTower(slot, typeId, this.world);
      slot.tower = tower;
      if (slot.beacon) slot.beacon.visible = false;
      this.towers.push(tower);
      return tower;
    }

    sellTower(slotId) {
      const slot = this.world.slotMap[slotId];
      if (!slot || !slot.tower) return 0;
      const tower = slot.tower;
      const refund = Math.round(tower.totalInvestedGold * 0.7);

      if (tower.mesh && tower.mesh.parent) {
        tower.mesh.parent.remove(tower.mesh);
      }
      this.towers = this.towers.filter((t) => t !== tower);
      slot.tower = null;
      if (slot.beacon) slot.beacon.visible = true;
      return refund;
    }

    // 타겟 탐색: 트레뷰셋은 기름에 젖은 적을 최우선 조준하여 화염 시너지 폭발을 유도!
    findBestTarget(tower, stats, enemies) {
      let best = null;
      let bestScore = -Infinity;
      const rangeSq = stats.range * stats.range;

      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e.alive) continue;
        const dx = e.position.x - tower.position.x;
        const dz = e.position.z - tower.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > rangeSq) continue;

        // 기본 점수: 성문에 가까울수록(waypointIdx 높을수록) 우선
        let score = e.waypointIdx * 10 - e.position.z * 0.5;

        if (tower.typeId === 'trebuchet' && e.isOilSoaked()) {
          score += 500; // 기름에 젖은 적 최우선 폭격 (화염 폭발 시너지!)
        } else if (tower.typeId === 'ballista' && (e.def.category === 'HEAVY' || e.def.category === 'SIEGE' || e.def.category === 'BOSS')) {
          score += 350; // 발리스타는 방패병/공성병기/보스 최우선 조준
        } else if (tower.typeId === 'cauldron' && !e.isOilSoaked()) {
          score += 200; // 기름 가마솥은 아직 기름이 안 묻은 적 우선
        } else if (tower.typeId === 'archer' && e.def.category === 'LIGHT') {
          score += 140; // 궁수는 경보병 우선
        }

        if (score > bestScore) {
          bestScore = score;
          best = e;
        }
      }
      return best;
    }

    update(dt, elapsedTime) {
      const enemies = this.game.enemyManager.enemies;
      if (this.moraleBuffTimer > 0) {
        this.moraleBuffTimer = Math.max(0, this.moraleBuffTimer - dt);
      }
      const speedBuffMult = this.moraleBuffTimer > 0 ? SIEGE.SKILLS.gateRepair.attackSpeedMult : 1.0;

      // 1. 각 타워 조준 및 발사 업데이트
      for (let i = 0; i < this.towers.length; i++) {
        const t = this.towers[i];

        if (t.buffHaloMesh) {
          t.buffHaloMesh.visible = this.moraleBuffTimer > 0;
          if (t.buffHaloMesh.visible) {
            t.buffHaloMesh.rotation.z = elapsedTime * 2.5;
          }
        }

        // 투석기 스윙 암 복귀 애니메이션
        if (t.swingArm && t.swingArm.rotation.x > -0.35) {
          t.swingArm.rotation.x = Math.max(-0.35, t.swingArm.rotation.x - dt * 2.8);
        }

        // 적 투석기 포격에 의한 기절 상태 체크
        if (t.stunTimer > 0) {
          t.stunTimer = Math.max(0, t.stunTimer - dt);
          if (t.stunEffectGroup) {
            t.stunEffectGroup.visible = true;
            t.stunEffectGroup.rotation.y = elapsedTime * 6;
          }
          continue;
        } else if (t.stunEffectGroup) {
          t.stunEffectGroup.visible = false;
        }

        t.cooldown -= dt * speedBuffMult;
        if (t.cooldown > 0) continue;

        const stats = t.getStats();
        const target = this.findBestTarget(t, stats, enemies);
        if (!target) continue;

        // 포탑 회전
        if (t.turretHead) {
          const angle = Math.atan2(
            target.position.x - t.position.x,
            target.position.z - t.position.z
          );
          t.turretHead.rotation.y = angle;
        }

        this.fireTower(t, stats, target);
        t.cooldown = stats.fireRate;
      }

      // 2. 투사체 이동 및 착탄 판정
      this.updateProjectiles(dt);

      // 3. 끓는 기름 웅덩이 및 용암 화염 지대 업데이트
      this.updateOilPuddles(dt, elapsedTime, enemies);
      this.updateFireZones(dt, enemies);
    }

    fireTower(tower, stats, target) {
      const startPos = tower.position.clone();
      startPos.y += tower.typeId === 'trebuchet' ? 2.6 : 1.9;

      if (tower.typeId === 'archer') {
        if (this.game.audio) this.game.audio.playBowShoot();
        const burstCount = tower.evolutionData && tower.evolutionData.burstCount ? tower.evolutionData.burstCount : 1;
        for (let b = 0; b < burstCount; b++) {
          this.spawnProjectile({
            type: 'ARROW',
            tower,
            stats,
            startPos: startPos.clone().add(new THREE.Vector3((b - 1) * 0.18, 0, 0)),
            target,
            targetPos: target.position.clone(),
            speed: 28,
            arcHeight: 1.4,
            color: tower.evolution === 'A' ? 0xff5500 : 0xe2e8f0
          });
        }
      } else if (tower.typeId === 'ballista') {
        if (this.game.audio) this.game.audio.playBallistaShoot();
        this.spawnProjectile({
          type: 'BALLISTA',
          tower,
          stats,
          startPos,
          target,
          targetPos: target.position.clone(),
          speed: 32,
          arcHeight: 0.35,
          color: tower.evolution === 'B' ? 0xf97316 : 0x38bdf8
        });
      } else if (tower.typeId === 'cauldron') {
        if (this.game.audio) this.game.audio.playOilPour();
        this.spawnProjectile({
          type: 'OIL_BLOB',
          tower,
          stats,
          startPos,
          target,
          targetPos: target.position.clone(),
          speed: 15,
          arcHeight: 2.8,
          color: tower.evolution === 'B' ? 0x22c55e : 0x111827
        });
      } else if (tower.typeId === 'trebuchet') {
        if (this.game.audio) this.game.audio.playTrebuchetLaunch();
        if (tower.swingArm) {
          tower.swingArm.rotation.x = 1.15; // 투석 암 강하게 스윙
        }
        this.spawnProjectile({
          type: 'BOULDER',
          tower,
          stats,
          startPos,
          target,
          targetPos: target.position.clone(),
          speed: 16.5,
          arcHeight: 7.5,
          color: tower.evolution === 'B' ? 0x38bdf8 : 0xff5500
        });
      }
    }

    spawnProjectile(cfg) {
      let geo;
      if (cfg.type === 'ARROW') {
        geo = new THREE.ConeGeometry(0.11, 0.65, 6);
        geo.rotateX(Math.PI / 2);
      } else if (cfg.type === 'BALLISTA') {
        geo =
          cfg.tower && cfg.tower.evolution === 'B'
            ? new THREE.SphereGeometry(0.28, 8, 8)
            : new THREE.CylinderGeometry(0.09, 0.12, 1.35, 6);
        if (!cfg.tower || cfg.tower.evolution !== 'B') geo.rotateX(Math.PI / 2);
      } else if (cfg.type === 'OIL_BLOB') {
        geo = new THREE.SphereGeometry(0.36, 8, 8);
      } else {
        geo = new THREE.DodecahedronGeometry(0.46, 1);
      }

      const mat = new THREE.MeshBasicMaterial({ color: cfg.color });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(cfg.startPos);
      this.world.scene.add(mesh);

      const dist = cfg.startPos.distanceTo(cfg.targetPos);
      const flightDuration = Math.max(0.15, dist / cfg.speed);

      this.projectiles.push({
        ...cfg,
        mesh,
        elapsed: 0,
        duration: flightDuration
      });
    }

    updateProjectiles(dt) {
      const enemies = this.game.enemyManager.enemies;

      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.elapsed += dt;

        // 유도 보정 (화살 및 발리스타는 이동 중인 타겟 위치 추적)
        if ((p.type === 'ARROW' || p.type === 'BALLISTA') && p.target && p.target.alive) {
          p.targetPos.copy(p.target.position);
          p.targetPos.y += 0.7;
        }

        const t = Math.min(1, p.elapsed / p.duration);
        const curPos = new THREE.Vector3().lerpVectors(p.startPos, p.targetPos, t);
        curPos.y += Math.sin(t * Math.PI) * p.arcHeight;

        p.mesh.lookAt(curPos);
        p.mesh.position.copy(curPos);

        if (t >= 1) {
          this.onProjectileImpact(p, enemies);
          if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      }
    }

    onProjectileImpact(p, enemies) {
      const tower = p.tower;
      const stats = p.stats;
      const evo = tower ? tower.evolutionData : null;

      if (p.type === 'ARROW') {
        const hitTarget = p.target && p.target.alive ? p.target : this.findClosestEnemy(p.targetPos, 1.8, enemies);
        if (!hitTarget) return;

        const res = hitTarget.takeDamage(stats.damage, 'ARROW', tower);
        this.showHitFeedback(hitTarget, res, 'ARROW');

        if (evo && evo.shredArmor) {
          hitTarget.armorShredStacks = Math.min(5, hitTarget.armorShredStacks + 1);
        }
        if (evo && evo.burnDps) {
          hitTarget.applyBurn(3.5, evo.burnDps, tower);
          // 화염궁수가 기름에 젖은 적을 타격하면 소형 화염 시너지 폭발!
          if (evo.triggersMiniOilBlast && hitTarget.isOilSoaked()) {
            this.triggerOilFireSynergy(hitTarget.position, stats.damage * 1.45, 3.2, tower, true);
          }
        }
        if (res.killed) this.game.onEnemyKilled(hitTarget);

      } else if (p.type === 'BALLISTA') {
        if (evo && evo.splashRadius) {
          // 제국 중장갑 화포: 방패 파괴 + 광역 포격 + 기절
          if (this.game.audio) this.game.audio.playExplosion(false);
          if (this.game.vfx) this.game.vfx.spawnShockwave(p.targetPos, evo.splashRadius, 0xf97316);
          enemies.forEach((e) => {
            if (!e.alive) return;
            if (e.position.distanceTo(p.targetPos) <= evo.splashRadius) {
              e.breakShield();
              e.applyStun(evo.stunDuration || 1.0);
              const res = e.takeDamage(stats.damage, 'PIERCE', tower);
              this.showHitFeedback(e, res, 'PIERCE');
              if (res.killed) this.game.onEnemyKilled(e);
            }
          });
        } else {
          // 기본 발리스타 및 용살자 거대 발리스타: 직선 관통 치명타
          const maxTargets = evo && evo.pierceCount ? evo.pierceCount : 2;
          const hitList = enemies
            .filter((e) => e.alive && e.position.distanceTo(p.targetPos) <= 2.7)
            .slice(0, maxTargets);

          if (hitList.length === 0 && p.target && p.target.alive) {
            hitList.push(p.target);
          }

          hitList.forEach((e) => {
            const res = e.takeDamage(stats.damage, 'PIERCE', tower);
            this.showHitFeedback(e, res, 'PIERCE');
            if (res.killed) this.game.onEnemyKilled(e);
          });
        }

      } else if (p.type === 'OIL_BLOB') {
        // 끓는 기름 가마솥 착탄 -> 기름 웅덩이 생성 및 즉시 화상/기름 도포
        const radius = stats.puddleRadius || 3.5;
        this.spawnOilPuddle(p.targetPos, radius, stats, tower);
        enemies.forEach((e) => {
          if (!e.alive) return;
          if (e.position.distanceTo(p.targetPos) <= radius) {
            e.applyOil(
              5.2,
              stats.slowPct || 0.55,
              evo && evo.synergyAmp ? evo.synergyAmp : 1.0,
              Boolean(evo && evo.spreadOnDeath),
              tower
            );
            const res = e.takeDamage(stats.damage, 'FIRE_DOT', tower);
            if (this.game.vfx) {
              this.game.vfx.spawnFloatingText(e.position, '기름 둔화!', 'oil');
            }
            if (res.killed) this.game.onEnemyKilled(e);
          }
        });

      } else if (p.type === 'BOULDER') {
        // 트레뷰셋 투석기 착탄 -> 기름에 젖은 적 또는 기름 웅덩이가 있으면 [거대 화염 폭발 시너지] 발동!
        const baseRadius = stats.splashRadius || 4.0;
        let hasOilSynergy = false;

        // 1) 반경 내 기름에 젖은 적이 있는지 확인
        enemies.forEach((e) => {
          if (e.alive && e.isOilSoaked() && e.position.distanceTo(p.targetPos) <= baseRadius * 1.15) {
            hasOilSynergy = true;
          }
        });

        // 2) 또는 지면의 기름 웅덩이 위에 떨어졌는지 확인
        if (!hasOilSynergy) {
          for (let k = 0; k < this.oilPuddles.length; k++) {
            const puddle = this.oilPuddles[k];
            if (puddle.position.distanceTo(p.targetPos) <= puddle.radius + 1.5) {
              hasOilSynergy = true;
              break;
            }
          }
        }

        if (hasOilSynergy) {
          this.triggerOilFireSynergy(p.targetPos, stats.damage * 2.5, baseRadius * 1.8, tower, false);
        } else {
          // 일반 투석기 광역 타격
          if (this.game.audio) this.game.audio.playExplosion(false);
          if (this.game.vfx) {
            this.game.vfx.spawnExplosion(p.targetPos, baseRadius, false);
          }
          this.world.triggerShake(0.32, 0.25);

          enemies.forEach((e) => {
            if (!e.alive) return;
            if (e.position.distanceTo(p.targetPos) <= baseRadius) {
              if (evo && evo.stunDuration) {
                e.applyStun(evo.stunDuration);
              }
              const res = e.takeDamage(stats.damage, 'SIEGE_BLAST', tower);
              this.showHitFeedback(e, res, 'SIEGE_BLAST');
              if (res.killed) this.game.onEnemyKilled(e);
            }
          });
        }

        // 메테오 화염 투석기 진화(A): 3개의 추가 화염 파편 폭발 및 화염 지대 생성
        if (evo && evo.clusterBombs) {
          this.spawnFireZone(p.targetPos, baseRadius * 0.85, 4.0, 55, tower);
        }
      }
    }

    // [핵심 상성 시너지] 기름에 젖은 적 + 트레뷰셋(또는 불화살) = 거대 화염 대폭발 시너지!
    triggerOilFireSynergy(centerPos, synergyDamage, blastRadius, sourceTower, isMini = false) {
      if (this.game.audio) this.game.audio.playExplosion(true);
      if (this.game.vfx) {
        this.game.vfx.spawnExplosion(centerPos, blastRadius, true);
        this.game.vfx.spawnFloatingText(
          centerPos,
          isMini ? '🔥 화염-기름 연쇄 폭발!' : '🔥 거대 화염 대폭발 시너지! (2.5x)',
          'synergy'
        );
      }
      this.world.triggerShake(isMini ? 0.4 : 0.78, isMini ? 0.28 : 0.48);

      if (this.game.stats) {
        this.game.stats.synergyCount += 1;
      }
      if (sourceTower) {
        sourceTower.synergyTriggers += 1;
      }

      const enemies = this.game.enemyManager.enemies;
      enemies.forEach((e) => {
        if (!e.alive) return;
        if (e.position.distanceTo(centerPos) <= blastRadius) {
          e.applyBurn(4.5, 36, sourceTower);
          const res = e.takeDamage(synergyDamage, 'SYNERGY_FIRE', sourceTower);
          this.showHitFeedback(e, res, 'SYNERGY_FIRE');
          if (res.killed) {
            this.game.onEnemyKilled(e);
          }
        }
      });
    }

    spawnOilPuddle(pos, radius, stats, tower) {
      const evo = tower ? tower.evolutionData : null;
      const puddleMat = new THREE.MeshBasicMaterial({
        color: evo && evo.id === 'cauldron_acid' ? 0x15803d : 0x111827,
        transparent: true,
        opacity: 0.84,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), puddleMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(pos.x, 0.09, pos.z);
      this.world.scene.add(mesh);

      this.oilPuddles.push({
        position: new THREE.Vector3(pos.x, 0.1, pos.z),
        radius,
        duration: 6.2,
        tickTimer: 0.4,
        slowPct: stats.slowPct || 0.55,
        synergyAmp: evo && evo.synergyAmp ? evo.synergyAmp : 1.0,
        maxHpBurnPct: evo && evo.maxHpBurnPct ? evo.maxHpBurnPct : 0,
        spreadOnDeath: Boolean(evo && evo.spreadOnDeath),
        tower,
        mesh
      });
    }

    spawnFireZone(pos, radius, duration, dps, tower) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff4500,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 20), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(pos.x, 0.12, pos.z);
      this.world.scene.add(mesh);

      this.fireZones.push({
        position: new THREE.Vector3(pos.x, 0.1, pos.z),
        radius,
        duration,
        dps,
        tower,
        mesh
      });
    }

    updateOilPuddles(dt, elapsedTime, enemies) {
      for (let i = this.oilPuddles.length - 1; i >= 0; i--) {
        const puddle = this.oilPuddles[i];
        puddle.duration -= dt;
        puddle.tickTimer -= dt;

        if (puddle.mesh) {
          puddle.mesh.scale.setScalar(0.96 + Math.sin(elapsedTime * 5 + i) * 0.04);
          if (puddle.duration < 1.2) {
            puddle.mesh.material.opacity = Math.max(0, puddle.duration * 0.7);
          }
        }

        if (puddle.tickTimer <= 0) {
          puddle.tickTimer = 0.45;
          enemies.forEach((e) => {
            if (!e.alive) return;
            if (e.position.distanceTo(puddle.position) <= puddle.radius) {
              e.applyOil(
                4.2,
                puddle.slowPct,
                puddle.synergyAmp,
                puddle.spreadOnDeath,
                puddle.tower
              );
              const burnDmg =
                12 + (puddle.maxHpBurnPct ? e.maxHp * puddle.maxHpBurnPct * 0.45 : 0);
              const res = e.takeDamage(burnDmg, 'FIRE_DOT', puddle.tower);
              if (res.killed) this.game.onEnemyKilled(e);
            }
          });
        }

        if (puddle.duration <= 0) {
          if (puddle.mesh && puddle.mesh.parent) puddle.mesh.parent.remove(puddle.mesh);
          this.oilPuddles.splice(i, 1);
        }
      }
    }

    updateFireZones(dt, enemies) {
      for (let i = this.fireZones.length - 1; i >= 0; i--) {
        const fz = this.fireZones[i];
        fz.duration -= dt;
        enemies.forEach((e) => {
          if (!e.alive) return;
          if (e.position.distanceTo(fz.position) <= fz.radius) {
            const res = e.takeDamage(fz.dps * dt, 'SYNERGY_FIRE', fz.tower);
            if (res.killed) this.game.onEnemyKilled(e);
          }
        });
        if (fz.duration <= 0) {
          if (fz.mesh && fz.mesh.parent) fz.mesh.parent.remove(fz.mesh);
          this.fireZones.splice(i, 1);
        }
      }
    }

    findClosestEnemy(pos, maxRadius, enemies) {
      let best = null;
      let bestDist = maxRadius;
      enemies.forEach((e) => {
        if (!e.alive) return;
        const d = e.position.distanceTo(pos);
        if (d <= bestDist) {
          bestDist = d;
          best = e;
        }
      });
      return best;
    }

    showHitFeedback(enemy, damageResult, type) {
      if (!this.game.vfx || damageResult.dealt <= 0) return;
      if (damageResult.isBlocked) {
        this.game.vfx.spawnFloatingText(
          enemy.position,
          `🛡️ -${damageResult.dealt} (방패 반감)`,
          'blocked'
        );
      } else if (damageResult.isCrit) {
        this.game.vfx.spawnFloatingText(
          enemy.position,
          `💥 -${damageResult.dealt}!`,
          type === 'SYNERGY_FIRE' ? 'synergy' : 'crit'
        );
      } else {
        this.game.vfx.spawnFloatingText(
          enemy.position,
          `-${damageResult.dealt}`,
          'normal'
        );
      }
    }
  }

  SIEGE.DefenseTower = DefenseTower;
  SIEGE.TowerManager = TowerManager;
})(window);
