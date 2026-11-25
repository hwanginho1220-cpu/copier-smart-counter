/**
 * [2단계: 타워 시너지·적군 AI·전장 이벤트] - 적군 5종 3D 모델링, 상성 방어, 보스 AI (enemies.js)
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  let nextEnemyUid = 1;

  class EnemyUnit {
    constructor(typeId, laneKey, waveNum, diffConfig, spawnOverride = null) {
      this.uid = nextEnemyUid++;
      this.typeId = typeId;
      this.def = SIEGE.ENEMY_TYPES[typeId] || SIEGE.ENEMY_TYPES.infantry;
      this.laneKey = laneKey;
      this.path = SIEGE.PATHS[laneKey] || SIEGE.PATHS.west;
      this.waypointIdx = spawnOverride ? spawnOverride.waypointIdx : 0;

      // 웨이브 및 난이도 스케일링
      const waveHpScale = 1 + (waveNum - 1) * 0.22;
      this.maxHp = Math.round(this.def.hp * waveHpScale * diffConfig.hpMult);
      this.hp = this.maxHp;
      this.baseSpeed = this.def.speed * diffConfig.speedMult;
      this.goldReward = Math.round(this.def.goldReward * diffConfig.rewardMult);
      this.supplyReward = this.def.supplyReward;
      this.gateDamage = this.def.gateDamage;

      // 상태 이상 및 상성 플래그
      this.alive = true;
      this.reachedGate = false;
      this.oilTimer = 0;          // 끓는 기름에 젖은 시간 (트레뷰셋 화염 폭발 시너지 조건)
      this.oilSlowPct = 0;        // 이동속도 감소율
      this.oilSynergyAmp = 1.0;   // 지옥불 타르 도가니 진화 시 시너지 증폭
      this.spreadOilOnDeath = false;
      this.oilSourceTower = null;

      this.burnTimer = 0;
      this.burnDps = 0;
      this.burnSourceTower = null;

      this.stunTimer = 0;
      this.rallySpeedTimer = 0;   // 트롤 보스 포효 가속 버프
      this.armorShredStacks = 0;  // 연발 석궁대 방어력 파쇄
      this.shieldBroken = false;  // 제국 화포에 의해 방패 파괴 여부

      // 특수 유닛 타이머 (공성탑 보병 투하 / 트롤 보스 전쟁 포효)
      this.specialTimer = this.def.spawnsInfantryInterval || (this.def.isBoss ? 6.5 : 999);
      this.animPhase = Math.random() * Math.PI * 2;

      // 위치 초기화
      const startPt = spawnOverride
        ? spawnOverride.position
        : this.path[0];
      this.laneOffset = (Math.random() - 0.5) * 1.15;
      this.position = new THREE.Vector3(
        startPt.x + this.laneOffset,
        startPt.y || 0.1,
        startPt.z
      );

      this.mesh = this.buildMesh();
      this.mesh.position.copy(this.position);
    }

    buildMesh() {
      const group = new THREE.Group();
      const s = this.def.scale || 1.0;

      if (this.typeId === 'infantry') {
        // 오크 경보병: 가죽 갑옷 + 녹슨 도검
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.34, 0.95, 8),
          new THREE.MeshStandardMaterial({ color: 0x4b5338, roughness: 0.85 })
        );
        body.position.y = 0.55;
        body.castShadow = true;
        group.add(body);

        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0x627347, roughness: 0.7 })
        );
        head.position.y = 1.18;
        group.add(head);

        const sword = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.75, 0.14),
          new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.75, roughness: 0.35 })
        );
        sword.position.set(0.36, 0.78, 0.22);
        sword.rotation.x = 0.45;
        group.add(sword);
        this.weaponMesh = sword;

      } else if (this.typeId === 'shield') {
        // 우루크 방패병: 중장갑 + 전면 거대 철제 방패
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.36, 0.4, 1.1, 8),
          new THREE.MeshStandardMaterial({ color: 0x333942, metalness: 0.65, roughness: 0.45 })
        );
        body.position.y = 0.6;
        body.castShadow = true;
        group.add(body);

        const helm = new THREE.Mesh(
          new THREE.ConeGeometry(0.26, 0.45, 7),
          new THREE.MeshStandardMaterial({ color: 0x22262c, metalness: 0.8, roughness: 0.3 })
        );
        helm.position.y = 1.32;
        group.add(helm);

        // 전면 대형 타워 방패
        const shield = new THREE.Mesh(
          new THREE.BoxGeometry(0.82, 1.15, 0.14),
          new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.8, roughness: 0.35 })
        );
        shield.position.set(0, 0.68, 0.44);
        shield.castShadow = true;
        group.add(shield);
        this.shieldMesh = shield;

      } else if (this.typeId === 'ram') {
        // 강철 공성추: 바퀴 달린 목재 지붕 장갑차 + 흔들리는 강철 공성 통나무
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(1.15, 1.35, 4),
          new THREE.MeshStandardMaterial({ color: 0x452c18, roughness: 0.85 })
        );
        roof.position.y = 1.25;
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1.0, 0.85, 1.65);
        roof.castShadow = true;
        group.add(roof);

        const log = new THREE.Mesh(
          new THREE.CylinderGeometry(0.26, 0.26, 2.7, 10),
          new THREE.MeshStandardMaterial({ color: 0x5c3a1e, roughness: 0.8 })
        );
        log.rotation.x = Math.PI / 2;
        log.position.set(0, 0.72, 0.25);
        group.add(log);

        const ramHead = new THREE.Mesh(
          new THREE.ConeGeometry(0.36, 0.7, 8),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 })
        );
        ramHead.rotation.x = Math.PI / 2;
        ramHead.position.set(0, 0.72, 1.65);
        group.add(ramHead);
        this.ramLogMesh = log;
        this.ramHeadMesh = ramHead;

      } else if (this.typeId === 'siegetower') {
        // 중장갑 공성탑: 3층 구조 이동식 거대 공성탑
        const towerBody = new THREE.Mesh(
          new THREE.BoxGeometry(1.65, 3.2, 1.75),
          new THREE.MeshStandardMaterial({ color: 0x3e2a19, roughness: 0.88 })
        );
        towerBody.position.y = 1.75;
        towerBody.castShadow = true;
        group.add(towerBody);

        // 전면 철판 장갑
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(1.72, 2.6, 0.12),
          new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.45 })
        );
        plate.position.set(0, 1.7, 0.9);
        group.add(plate);

        // 상단 성루 난간
        const topPlatform = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 0.35, 1.95),
          new THREE.MeshStandardMaterial({ color: 0x291b0f })
        );
        topPlatform.position.y = 3.45;
        group.add(topPlatform);

      } else if (this.typeId === 'troll') {
        // 거대 공성 트롤 보스: 육중한 근육질 동체 + 붉은 안광 + 거대 강철 철퇴
        const torso = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.95, 1),
          new THREE.MeshStandardMaterial({ color: 0x3b4238, roughness: 0.85 })
        );
        torso.position.y = 1.35;
        torso.scale.set(1.1, 1.35, 0.95);
        torso.castShadow = true;
        group.add(torso);

        const head = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 0.65, 0.65),
          new THREE.MeshStandardMaterial({ color: 0x495244, roughness: 0.8 })
        );
        head.position.set(0, 2.55, 0.2);
        group.add(head);

        // 붉은 안광
        [-0.16, 0.16].forEach((ex) => {
          const eye = new THREE.Mesh(
            new THREE.SphereGeometry(0.07, 6, 6),
            new THREE.MeshBasicMaterial({ color: 0xff2a00 })
          );
          eye.position.set(ex, 2.6, 0.54);
          group.add(eye);
        });

        // 거대 공성 철퇴 (War Club)
        const clubGroup = new THREE.Group();
        clubGroup.position.set(0.95, 1.6, 0.3);
        const handle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.16, 2.2, 8),
          new THREE.MeshStandardMaterial({ color: 0x3e2723 })
        );
        handle.position.y = 0.5;
        clubGroup.add(handle);

        const maceHead = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.48, 0),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.3 })
        );
        maceHead.position.y = 1.5;
        clubGroup.add(maceHead);
        group.add(clubGroup);
        this.weaponMesh = clubGroup;
      }

      // 기름 범벅 상태 표시용 발밑 검은 역청 링
      const oilRing = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 0.72, 16),
        new THREE.MeshBasicMaterial({
          color: 0x111827,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.88
        })
      );
      oilRing.rotation.x = -Math.PI / 2;
      oilRing.position.y = 0.04;
      oilRing.visible = false;
      group.add(oilRing);
      this.oilRingMesh = oilRing;

      // 화상 상태 표시용 불꽃 링
      const burnCone = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.9, 7),
        new THREE.MeshBasicMaterial({
          color: 0xff5500,
          transparent: true,
          opacity: 0.75
        })
      );
      burnCone.position.y = 0.8;
      burnCone.visible = false;
      group.add(burnCone);
      this.burnMesh = burnCone;

      // 기절 상태 표시용 머리 위 회전 별 링
      const stunRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.06, 6, 12),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      stunRing.rotation.x = Math.PI / 2;
      stunRing.position.y = this.typeId === 'troll' ? 3.2 : this.typeId === 'siegetower' ? 3.8 : 1.7;
      stunRing.visible = false;
      group.add(stunRing);
      this.stunRingMesh = stunRing;

      group.scale.set(s, s, s);
      return group;
    }

    isOilSoaked() {
      return this.oilTimer > 0;
    }

    applyOil(duration, slowPct, synergyAmp = 1.0, spreadOnDeath = false, sourceTower = null) {
      this.oilTimer = Math.max(this.oilTimer, duration);
      this.oilSlowPct = Math.max(this.oilSlowPct, slowPct);
      this.oilSynergyAmp = Math.max(this.oilSynergyAmp, synergyAmp);
      if (spreadOnDeath) this.spreadOilOnDeath = true;
      if (sourceTower) this.oilSourceTower = sourceTower;
    }

    applyBurn(duration, dps, sourceTower = null) {
      this.burnTimer = Math.max(this.burnTimer, duration);
      this.burnDps = Math.max(this.burnDps, dps);
      if (sourceTower) this.burnSourceTower = sourceTower;
    }

    applyStun(duration) {
      const resist = this.def.isBoss ? 0.65 : 1.0;
      this.stunTimer = Math.max(this.stunTimer, duration * resist);
    }

    breakShield() {
      if (!this.shieldBroken && this.shieldMesh) {
        this.shieldBroken = true;
        this.shieldMesh.visible = false;
      }
    }

    // 상성 및 방어력이 반영된 피격 처리
    takeDamage(rawDamage, damageType, sourceTower = null) {
      if (!this.alive) return { dealt: 0, killed: false, isCrit: false, isBlocked: false };

      let mult = 1.0;
      let isCrit = false;
      let isBlocked = false;

      // 1. 궁수 망루(ARROW): 경장갑(LIGHT)에게 +45% 추가 피해, 방패병(HEAVY)에게는 방패 방어로 50% 반감
      if (damageType === 'ARROW') {
        if (this.def.category === 'LIGHT') {
          mult *= 1.45;
          isCrit = true;
        } else if (this.def.rangedReduction && !this.shieldBroken) {
          mult *= 1 - this.def.rangedReduction;
          isBlocked = true;
        }
      }

      // 2. 발리스타/대포(PIERCE): 방패병(HEAVY), 공성병기(SIEGE), 보스(BOSS)에게 2.2배(진화 시 2.7배) 치명타!
      if (damageType === 'PIERCE') {
        if (
          this.def.category === 'HEAVY' ||
          this.def.category === 'SIEGE' ||
          this.def.category === 'BOSS'
        ) {
          const heavyMult =
            sourceTower && sourceTower.evolutionData && sourceTower.evolutionData.heavyMult
              ? sourceTower.evolutionData.heavyMult
              : 2.2;
          mult *= heavyMult;
          isCrit = true;
        }
      }

      // 3. 화염 시너지 폭발(SYNERGY_FIRE): 모든 장갑 무시 + 기름 도가니 증폭 적용
      if (damageType === 'SYNERGY_FIRE') {
        mult *= this.oilSynergyAmp || 1.0;
        isCrit = true;
      }

      // 4. 방어력 파쇄 디버프 반영
      if (this.armorShredStacks > 0) {
        mult *= 1 + Math.min(0.45, this.armorShredStacks * 0.09);
      }

      const finalDamage = Math.max(1, Math.round(rawDamage * mult));
      this.hp = Math.max(0, this.hp - finalDamage);

      if (sourceTower) {
        sourceTower.totalDamage += finalDamage;
      }

      let killed = false;
      if (this.hp <= 0 && this.alive) {
        this.alive = false;
        killed = true;
        if (sourceTower) {
          sourceTower.kills += 1;
        }
      }

      return { dealt: finalDamage, killed, isCrit, isBlocked };
    }
  }

  class EnemyManager {
    constructor(world3d, game) {
      this.world = world3d;
      this.game = game;
      this.enemies = [];
    }

    clearAll() {
      this.enemies.forEach((e) => {
        if (e.mesh && e.mesh.parent) {
          e.mesh.parent.remove(e.mesh);
        }
      });
      this.enemies = [];
    }

    spawnEnemy(typeId, laneKey, waveNum, spawnOverride = null) {
      const unit = new EnemyUnit(
        typeId,
        laneKey,
        waveNum,
        this.game.difficulty,
        spawnOverride
      );
      this.world.scene.add(unit.mesh);
      this.enemies.push(unit);
      return unit;
    }

    update(dt, elapsedTime) {
      const nightSpeedMult = this.world.nightRaidMode ? 1.18 : 1.0;

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (!e.alive) {
          this.removeEnemyAt(i);
          continue;
        }

        // 1. 화상 및 기름 도트 피해 처리
        if (e.oilTimer > 0) {
          e.oilTimer = Math.max(0, e.oilTimer - dt);
          if (e.oilTimer <= 0) {
            e.oilSlowPct = 0;
            e.oilSynergyAmp = 1.0;
          }
        }
        if (e.oilRingMesh) {
          e.oilRingMesh.visible = e.oilTimer > 0;
        }

        if (e.burnTimer > 0) {
          e.burnTimer = Math.max(0, e.burnTimer - dt);
          const burnTick = e.burnDps * dt;
          const res = e.takeDamage(burnTick, 'FIRE_DOT', e.burnSourceTower);
          if (res.killed) {
            this.game.onEnemyKilled(e);
            this.removeEnemyAt(i);
            continue;
          }
        }
        if (e.burnMesh) {
          e.burnMesh.visible = e.burnTimer > 0;
          if (e.burnMesh.visible) {
            e.burnMesh.scale.y = 0.8 + Math.sin(elapsedTime * 16 + e.uid) * 0.25;
          }
        }

        // 2. 기절 상태 체크
        if (e.stunTimer > 0) {
          e.stunTimer = Math.max(0, e.stunTimer - dt);
          if (e.stunRingMesh) {
            e.stunRingMesh.visible = true;
            e.stunRingMesh.rotation.z = elapsedTime * 5;
          }
          continue;
        } else if (e.stunRingMesh) {
          e.stunRingMesh.visible = false;
        }

        if (e.rallySpeedTimer > 0) {
          e.rallySpeedTimer = Math.max(0, e.rallySpeedTimer - dt);
        }

        // 3. 공성탑 보병 투하 및 트롤 보스 포효 스킬
        if (e.specialTimer < 900) {
          e.specialTimer -= dt;
          if (e.specialTimer <= 0) {
            if (e.typeId === 'siegetower') {
              e.specialTimer = e.def.spawnsInfantryInterval;
              this.spawnTroopsFromSiegeTower(e);
            } else if (e.typeId === 'troll') {
              e.specialTimer = 7.0;
              this.triggerTrollWarRoar(e);
            }
          }
        }

        // 4. 이동 속도 계산 (기름 둔화 / 야간 기습 / 트롤 포효 버프 반영)
        let speed = e.baseSpeed * nightSpeedMult;
        if (e.oilTimer > 0) {
          speed *= 1 - e.oilSlowPct;
        }
        if (e.rallySpeedTimer > 0) {
          speed *= 1.28;
        }

        // 5. 다음 웨이포인트로 전진
        const targetIndex = Math.min(e.path.length - 1, e.waypointIdx + 1);
        const wp = e.path[targetIndex];
        const targetX = wp.x + e.laneOffset * 0.5;
        const targetZ = wp.z;

        const dx = targetX - e.position.x;
        const dz = targetZ - e.position.z;
        const dist = Math.hypot(dx, dz);

        if (dist <= speed * dt || dist < 0.25) {
          e.waypointIdx = targetIndex;
          if (e.waypointIdx >= e.path.length - 1) {
            // 성문 도달 -> 성문 직격 타격!
            this.game.onEnemyHitGate(e);
            e.alive = false;
            this.removeEnemyAt(i);
            continue;
          }
        } else {
          const ux = dx / dist;
          const uz = dz / dist;
          e.position.x += ux * speed * dt;
          e.position.z += uz * speed * dt;
          e.mesh.rotation.y = Math.atan2(ux, uz);
        }

        // 보행 바운스 및 무기 스윙 애니메이션
        const walkBounce = Math.abs(Math.sin(elapsedTime * speed * 2.8 + e.animPhase)) * 0.14;
        e.mesh.position.set(e.position.x, e.position.y + walkBounce, e.position.z);

        if (e.weaponMesh) {
          e.weaponMesh.rotation.x = 0.35 + Math.sin(elapsedTime * 6 + e.animPhase) * 0.35;
        }
        if (e.ramLogMesh) {
          const swing = Math.sin(elapsedTime * 5) * 0.22;
          e.ramLogMesh.position.z = 0.25 + swing;
          if (e.ramHeadMesh) e.ramHeadMesh.position.z = 1.65 + swing;
        }
      }
    }

    spawnTroopsFromSiegeTower(towerEnemy) {
      if (!this.game || this.enemies.length > 55) return;
      for (let k = 0; k < 2; k++) {
        const offsetPos = {
          x: towerEnemy.position.x + (k === 0 ? -0.9 : 0.9),
          y: 0.1,
          z: towerEnemy.position.z - 0.8
        };
        this.spawnEnemy('infantry', towerEnemy.laneKey, this.game.wave, {
          waypointIdx: towerEnemy.waypointIdx,
          position: offsetPos
        });
      }
      if (this.game.vfx) {
        this.game.vfx.spawnFloatingText(
          towerEnemy.position,
          '공성탑 보병 강습!',
          'warning'
        );
      }
    }

    triggerTrollWarRoar(trollEnemy) {
      if (!this.game) return;
      if (this.game.audio) this.game.audio.playWarDrum();
      if (this.game.vfx) {
        this.game.vfx.spawnShockwave(trollEnemy.position, 6.5, 0xff3b1f);
        this.game.vfx.spawnFloatingText(
          trollEnemy.position,
          '👹 트롤 전쟁 포효! (적군 가속)',
          'synergy'
        );
      }
      this.world.triggerShake(0.35, 0.3);

      // 반경 7.5m 내 아군 적 유닛 가속
      this.enemies.forEach((other) => {
        if (other.alive && other.position.distanceTo(trollEnemy.position) <= 7.5) {
          other.rallySpeedTimer = 3.8;
        }
      });
    }

    removeEnemyAt(index) {
      const e = this.enemies[index];
      if (e && e.mesh && e.mesh.parent) {
        e.mesh.parent.remove(e.mesh);
      }
      this.enemies.splice(index, 1);
    }
  }

  SIEGE.EnemyUnit = EnemyUnit;
  SIEGE.EnemyManager = EnemyManager;
})(window);
