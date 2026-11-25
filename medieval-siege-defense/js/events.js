/**
 * [2단계: 타워 시너지·적군 AI·전장 이벤트] - 웨이브 생성기, 무작위 전장 이벤트 3종, 지휘관 스킬 2종 (events.js)
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  class BattlefieldEventManager {
    constructor(world3d, game) {
      this.world = world3d;
      this.game = game;

      // 무작위 전장 이벤트 상태
      this.activeEvent = null;
      this.eventTimer = 0;
      this.nextEventTriggerTime = 999;
      this.eventsTriggeredThisWave = 0;

      // 보급 마차 3D 오브젝트
      this.wagonGroup = null;
      this.wagonActive = false;
      this.wagonProgress = 0;
      this.buildSupplyWagonMesh();

      // 적 투석기 포격 투사체 및 불화살 일제사격 투사체
      this.enemyShells = [];
      this.fireArrows = [];

      // 지휘관 스킬 쿨타임
      this.skillCooldowns = {
        fireVolley: 0,
        gateRepair: 0
      };
    }

    buildSupplyWagonMesh() {
      const group = new THREE.Group();
      group.visible = false;

      // 마차 몸체
      const cart = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.95, 1.3),
        new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.8 })
      );
      cart.position.y = 0.65;
      cart.castShadow = true;
      group.add(cart);

      // 황금 보급 상자
      const chest = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.65, 0.95),
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0x78350f,
          metalness: 0.75,
          roughness: 0.25
        })
      );
      chest.position.y = 1.35;
      group.add(chest);

      // 마차 상단 클릭 유도 비콘 및 포인트 라이트
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.45, 0),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      beacon.position.y = 2.35;
      group.add(beacon);
      this.wagonBeacon = beacon;

      const light = new THREE.PointLight(0xfacc15, 2.2, 10);
      light.position.y = 2.0;
      group.add(light);

      this.world.scene.add(group);
      this.wagonGroup = group;
      this.world.interactiveWagonMesh = group;
      this.world.onWagonClick = () => this.claimSupplyWagon();
    }

    reset() {
      this.activeEvent = null;
      this.eventTimer = 0;
      this.world.setNightRaidMode(false);
      this.wagonActive = false;
      if (this.wagonGroup) this.wagonGroup.visible = false;

      this.enemyShells.forEach((s) => {
        if (s.mesh && s.mesh.parent) s.mesh.parent.remove(s.mesh);
      });
      this.fireArrows.forEach((a) => {
        if (a.mesh && a.mesh.parent) a.mesh.parent.remove(a.mesh);
      });
      this.enemyShells = [];
      this.fireArrows = [];

      this.skillCooldowns.fireVolley = 0;
      this.skillCooldowns.gateRepair = 0;
    }

    onWaveStart(waveNum) {
      this.eventsTriggeredThisWave = 0;
      this.nextEventTriggerTime = 6.5 + Math.random() * 3.5;
    }

    // 웨이브 중간 무작위 전장 이벤트 발동 (야간 기습 횃불 모드 / 보급 마차 / 적 투석기 포격)
    triggerRandomEvent(typeOverride = null) {
      const candidates = ['night_raid', 'supply_wagon', 'enemy_bombard'];
      const chosen =
        typeOverride || candidates[Math.floor(Math.random() * candidates.length)];

      if (chosen === 'night_raid') {
        this.activeEvent = {
          type: 'night_raid',
          title: '🌑 야간 기습 횃불 모드 발동!',
          desc: '칠흑 같은 먹구름이 협곡을 덮쳤습니다! 14초간 적 이동속도 +18%, 처치 금화 보상 +25%!'
        };
        this.eventTimer = 14.0;
        this.world.setNightRaidMode(true);
        if (this.game.audio) this.game.audio.playWarDrum();
        this.game.showEventBanner(this.activeEvent.title, this.activeEvent.desc, 'night');

      } else if (chosen === 'supply_wagon') {
        this.activeEvent = {
          type: 'supply_wagon',
          title: '🐎 왕국 긴급 보급 마차 도착!',
          desc: '성문 앞 보급로를 지나는 황금 보급 마차를 클릭하여 [금화 +135 / 보급품 +35]를 획득하세요!'
        };
        this.eventTimer = 13.0;
        this.wagonActive = true;
        this.wagonProgress = 0;
        this.wagonGroup.visible = true;
        if (this.game.audio) this.game.audio.playCoin();
        this.game.showEventBanner(
          this.activeEvent.title,
          this.activeEvent.desc,
          'wagon',
          '📦 보급품 즉시 수령',
          () => this.claimSupplyWagon()
        );

      } else if (chosen === 'enemy_bombard') {
        const towers = this.game.towerManager.towers;
        if (towers.length === 0) {
          // 아직 타워가 없으면 보급 마차로 대체
          this.triggerRandomEvent('supply_wagon');
          return;
        }
        this.activeEvent = {
          type: 'enemy_bombard',
          title: '☄️ 적군 공성 투석기 장거리 포격!',
          desc: '적 진지에서 화염 포탄이 날아와 아군 방어 타워를 5.5초간 일시 기절시킵니다!'
        };
        this.eventTimer = 6.0;
        this.launchEnemyCatapultBarrage(towers);
        this.game.showEventBanner(this.activeEvent.title, this.activeEvent.desc, 'danger');
      }
    }

    claimSupplyWagon() {
      if (!this.wagonActive) return false;
      this.wagonActive = false;
      this.wagonGroup.visible = false;

      const goldBonus = 135;
      const supplyBonus = 35;
      this.game.addResources(goldBonus, supplyBonus);
      if (this.game.audio) this.game.audio.playCoin();
      if (this.game.vfx) {
        this.game.vfx.spawnShockwave(this.wagonGroup.position, 4.5, 0xfacc15);
        this.game.vfx.spawnFloatingText(
          this.wagonGroup.position,
          `📦 보급 획득! +${goldBonus}G / +${supplyBonus}보급`,
          'gold'
        );
      }
      this.game.hideEventBanner();
      return true;
    }

    launchEnemyCatapultBarrage(towers) {
      if (this.game.audio) this.game.audio.playTrebuchetLaunch();
      const shuffled = [...towers].sort(() => Math.random() - 0.5);
      const targets = shuffled.slice(0, Math.min(2, shuffled.length));

      targets.forEach((targetTower, idx) => {
        const startPos = new THREE.Vector3(idx === 0 ? -15.5 : 15.5, 2.5, 26.0);
        const endPos = targetTower.position.clone();
        endPos.y += 1.5;

        const mesh = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.55, 0),
          new THREE.MeshBasicMaterial({ color: 0xff2a00 })
        );
        mesh.position.copy(startPos);
        this.world.scene.add(mesh);

        this.enemyShells.push({
          mesh,
          startPos,
          endPos,
          targetTower,
          elapsed: 0,
          duration: 1.45 + idx * 0.25
        });
      });
    }

    // [액티브 지휘관 스킬 1] 불화살 일제 사격 (기름 묻은 적 타격 시 거대 화염 폭발 시너지 자동 발동!)
    castFireArrowVolley() {
      const cfg = SIEGE.SKILLS.fireVolley;
      if (this.skillCooldowns.fireVolley > 0) return { ok: false, reason: '쿨타임 대기 중입니다.' };
      if (this.game.supplies < cfg.supplyCost) {
        return { ok: false, reason: `보급품이 부족합니다. (필요: ${cfg.supplyCost})` };
      }

      this.game.supplies -= cfg.supplyCost;
      this.skillCooldowns.fireVolley = cfg.cooldown;
      if (this.game.audio) this.game.audio.playSkill();

      // 적군이 가장 많이 밀집된 중심 좌표 계산 (적이 없으면 중앙 협곡 분기점)
      const enemies = this.game.enemyManager.enemies.filter((e) => e.alive);
      let center = new THREE.Vector3(0, 0.2, 2.0);
      if (enemies.length > 0) {
        // 기름에 젖은 적이 있다면 우선 타겟팅
        const oiled = enemies.find((e) => e.isOilSoaked());
        if (oiled) {
          center.copy(oiled.position);
        } else {
          center.copy(enemies[0].position);
        }
      }

      // 성벽 위에서 32발의 불화살 소나기 발사
      for (let i = 0; i < 32; i++) {
        const startPos = new THREE.Vector3((Math.random() - 0.5) * 20, 7.5, -15.0);
        const angle = Math.random() * Math.PI * 2;
        const rad = Math.random() * cfg.radius;
        const endPos = new THREE.Vector3(
          center.x + Math.cos(angle) * rad,
          0.2,
          center.z + Math.sin(angle) * rad
        );

        const arrowMesh = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.9, 6),
          new THREE.MeshBasicMaterial({ color: 0xff6b00 })
        );
        arrowMesh.rotation.x = Math.PI / 2;
        arrowMesh.position.copy(startPos);
        this.world.scene.add(arrowMesh);

        this.fireArrows.push({
          mesh: arrowMesh,
          startPos,
          endPos,
          elapsed: -i * 0.018,
          duration: 0.55 + Math.random() * 0.2,
          isPrimaryImpact: i === 12,
          centerPos: center.clone()
        });
      }

      this.game.updateHUD();
      return { ok: true };
    }

    // [액티브 지휘관 스킬 2] 성문 긴급 수리 및 사기 진작
    castGateRepairAndMorale() {
      const cfg = SIEGE.SKILLS.gateRepair;
      if (this.skillCooldowns.gateRepair > 0) return { ok: false, reason: '쿨타임 대기 중입니다.' };
      if (this.game.supplies < cfg.supplyCost) {
        return { ok: false, reason: `보급품이 부족합니다. (필요: ${cfg.supplyCost})` };
      }

      this.game.supplies -= cfg.supplyCost;
      this.skillCooldowns.gateRepair = cfg.cooldown;
      if (this.game.audio) this.game.audio.playUpgrade();

      // 1) 성문 내구도 즉시 회복
      this.game.gateHp = Math.min(this.game.gateMaxHp, this.game.gateHp + cfg.healAmount);

      // 2) 기절한 모든 타워 즉시 해제 및 8초간 전체 타워 공격속도 +38% 버프
      this.game.towerManager.moraleBuffTimer = cfg.buffDuration;
      this.game.towerManager.towers.forEach((t) => t.cleanseStun());

      if (this.game.vfx) {
        const gatePos = new THREE.Vector3(0, 2.5, -14.5);
        this.game.vfx.spawnShockwave(gatePos, 9.0, 0x38bdf8);
        this.game.vfx.spawnFloatingText(
          gatePos,
          `🛡️ 성문 수리 +${cfg.healAmount} & 전군 사기 진작!`,
          'heal'
        );
      }

      this.game.updateHUD();
      return { ok: true };
    }

    update(dt, elapsedTime) {
      // 스킬 쿨타임 감소
      if (this.skillCooldowns.fireVolley > 0) {
        this.skillCooldowns.fireVolley = Math.max(0, this.skillCooldowns.fireVolley - dt);
      }
      if (this.skillCooldowns.gateRepair > 0) {
        this.skillCooldowns.gateRepair = Math.max(0, this.skillCooldowns.gateRepair - dt);
      }

      // 웨이브 진행 중 무작위 이벤트 타이머 체크
      if (this.game.waveInProgress && this.eventsTriggeredThisWave < 1) {
        this.nextEventTriggerTime -= dt;
        if (this.nextEventTriggerTime <= 0) {
          this.eventsTriggeredThisWave += 1;
          this.triggerRandomEvent();
        }
      }

      // 활성 이벤트 종료 타이머
      if (this.activeEvent) {
        this.eventTimer -= dt;
        if (this.eventTimer <= 0) {
          if (this.activeEvent.type === 'night_raid') {
            this.world.setNightRaidMode(false);
          } else if (this.activeEvent.type === 'supply_wagon') {
            this.wagonActive = false;
            if (this.wagonGroup) this.wagonGroup.visible = false;
          }
          this.activeEvent = null;
          this.game.hideEventBanner();
        }
      }

      // 보급 마차 이동 업데이트
      if (this.wagonActive && this.wagonGroup) {
        this.wagonProgress = Math.min(1, this.wagonProgress + dt / 12.5);
        const startX = -21;
        const endX = 21;
        const curX = startX + (endX - startX) * this.wagonProgress;
        this.wagonGroup.position.set(curX, 0.1, -11.5);
        if (this.wagonBeacon) {
          this.wagonBeacon.rotation.y = elapsedTime * 3.5;
          this.wagonBeacon.position.y = 2.3 + Math.sin(elapsedTime * 5) * 0.18;
        }
      }

      // 적군 투석기 포격 투사체 업데이트
      for (let i = this.enemyShells.length - 1; i >= 0; i--) {
        const s = this.enemyShells[i];
        s.elapsed += dt;
        const t = Math.min(1, s.elapsed / s.duration);
        const pos = new THREE.Vector3().lerpVectors(s.startPos, s.endPos, t);
        pos.y += Math.sin(t * Math.PI) * 11.0;
        s.mesh.position.copy(pos);

        if (t >= 1) {
          if (s.targetTower) {
            s.targetTower.applyStun(5.5);
            if (this.game.audio) this.game.audio.playExplosion(false);
            if (this.game.vfx) {
              this.game.vfx.spawnExplosion(s.endPos, 2.8, false);
              this.game.vfx.spawnFloatingText(
                s.targetTower.position,
                '⚡ 적 포격 피격! (5.5초 기절)',
                'warning'
              );
            }
            this.world.triggerShake(0.45, 0.35);
          }
          if (s.mesh && s.mesh.parent) s.mesh.parent.remove(s.mesh);
          this.enemyShells.splice(i, 1);
        }
      }

      // 지휘관 불화살 일제 사격 투사체 업데이트
      for (let i = this.fireArrows.length - 1; i >= 0; i--) {
        const a = this.fireArrows[i];
        a.elapsed += dt;
        if (a.elapsed < 0) continue;

        const t = Math.min(1, a.elapsed / a.duration);
        const pos = new THREE.Vector3().lerpVectors(a.startPos, a.endPos, t);
        pos.y += Math.sin(t * Math.PI) * 6.5;
        a.mesh.position.copy(pos);

        if (t >= 1) {
          if (a.isPrimaryImpact) {
            this.resolveFireVolleyDamage(a.centerPos);
          }
          if (a.mesh && a.mesh.parent) a.mesh.parent.remove(a.mesh);
          this.fireArrows.splice(i, 1);
        }
      }
    }

    resolveFireVolleyDamage(centerPos) {
      const cfg = SIEGE.SKILLS.fireVolley;
      if (this.game.audio) this.game.audio.playExplosion(true);
      if (this.game.vfx) {
        this.game.vfx.spawnExplosion(centerPos, cfg.radius * 0.75, true);
        this.game.vfx.spawnFloatingText(
          centerPos,
          '🏹 불화살 일제 사격 강타!',
          'synergy'
        );
      }
      this.world.triggerShake(0.55, 0.38);

      const enemies = this.game.enemyManager.enemies;
      enemies.forEach((e) => {
        if (!e.alive) return;
        if (e.position.distanceTo(centerPos) <= cfg.radius) {
          e.applyBurn(5.0, 32, null);
          const isOiled = e.isOilSoaked();
          const dmg = isOiled ? cfg.damage * 1.85 : cfg.damage;
          const res = e.takeDamage(dmg, isOiled ? 'SYNERGY_FIRE' : 'FIRE_DOT', null);
          if (isOiled && this.game.vfx) {
            this.game.vfx.spawnFloatingText(e.position, '🔥 기름 발화 폭발!', 'synergy');
            if (this.game.stats) this.game.stats.synergyCount += 1;
          }
          if (res.killed) this.game.onEnemyKilled(e);
        }
      });
    }
  }

  SIEGE.BattlefieldEventManager = BattlefieldEventManager;
})(window);
