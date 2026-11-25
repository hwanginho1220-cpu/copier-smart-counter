/**
 * [3단계: 사운드·타격감 연출·통계 및 최적화] - 3D 화염 폭발, 충격파, 데미지 팝업 및 체력바 연출 (vfx.js)
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  class VFXManager {
    constructor(world3d, floatingContainerEl) {
      this.world = world3d;
      this.container = floatingContainerEl;
      this.effects3D = [];
      this.floatingTexts = [];
      this.hpBarMap = new Map();
    }

    clearAll() {
      this.effects3D.forEach((fx) => {
        if (fx.mesh && fx.mesh.parent) fx.mesh.parent.remove(fx.mesh);
      });
      this.effects3D = [];

      this.floatingTexts.forEach((ft) => {
        if (ft.el && ft.el.parentNode) ft.el.parentNode.removeChild(ft.el);
      });
      this.floatingTexts = [];

      this.hpBarMap.forEach((el) => {
        if (el && el.parentNode) el.parentNode.removeChild(el);
      });
      this.hpBarMap.clear();
    }

    // 3D 화염 폭발 및 기름-투석기 대폭발 시너지 이펙트
    spawnExplosion(pos, radius = 3.5, isSynergy = false) {
      const group = new THREE.Group();
      group.position.set(pos.x, Math.max(0.3, pos.y), pos.z);

      // 메인 화염구
      const coreColor = isSynergy ? 0xff3b00 : 0xff8c00;
      const sphereMat = new THREE.MeshBasicMaterial({
        color: coreColor,
        transparent: true,
        opacity: 0.9
      });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 12), sphereMat);
      group.add(sphere);

      // 시너지 대폭발일 경우 외부 황금 화염 링과 섬광 조명 추가
      let flashLight = null;
      if (isSynergy) {
        const outerMat = new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.75,
          wireframe: true
        });
        const outerSphere = new THREE.Mesh(new THREE.SphereGeometry(1.3, 12, 10), outerMat);
        group.add(outerSphere);

        flashLight = new THREE.PointLight(0xff5500, 4.5, radius * 3.2);
        flashLight.position.y = 1.2;
        group.add(flashLight);
      }

      this.world.scene.add(group);
      this.effects3D.push({
        type: 'EXPLOSION',
        mesh: group,
        sphereMat,
        flashLight,
        maxRadius: radius * (isSynergy ? 1.05 : 0.78),
        elapsed: 0,
        duration: isSynergy ? 0.62 : 0.38
      });

      this.spawnShockwave(pos, radius * 1.15, isSynergy ? 0xff4500 : 0xf59e0b);
    }

    // 3D 지면 충격파 링
    spawnShockwave(pos, maxRadius = 4.5, colorHex = 0xfacc15) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.65, 1.0, 28), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(pos.x, 0.16, pos.z);
      this.world.scene.add(mesh);

      this.effects3D.push({
        type: 'SHOCKWAVE',
        mesh,
        mat,
        maxRadius,
        elapsed: 0,
        duration: 0.48
      });
    }

    // 3D 월드 좌표 기반 2D 플로팅 데미지 & 시너지 텍스트 팝업
    spawnFloatingText(worldPos, text, styleType = 'normal') {
      if (!this.container) return;
      // 화면 내 과도한 DOM 누적 방지
      if (this.floatingTexts.length > 36) {
        const oldest = this.floatingTexts.shift();
        if (oldest && oldest.el && oldest.el.parentNode) {
          oldest.el.parentNode.removeChild(oldest.el);
        }
      }

      const el = document.createElement('div');
      el.className = `dmg-popup dmg-${styleType}`;
      el.textContent = text;
      this.container.appendChild(el);

      const anchor = new THREE.Vector3(
        worldPos.x + (Math.random() - 0.5) * 0.8,
        (worldPos.y || 0.5) + 1.4,
        worldPos.z
      );

      this.floatingTexts.push({
        el,
        worldPos: anchor,
        elapsed: 0,
        duration: styleType === 'synergy' ? 1.35 : 0.85,
        liftPx: styleType === 'synergy' ? 54 : 34
      });
    }

    update(dt, enemies = []) {
      // 1. 3D 폭발 및 충격파 애니메이션 업데이트
      for (let i = this.effects3D.length - 1; i >= 0; i--) {
        const fx = this.effects3D[i];
        fx.elapsed += dt;
        const t = Math.min(1, fx.elapsed / fx.duration);

        if (fx.type === 'EXPLOSION') {
          const s = 0.3 + t * fx.maxRadius;
          fx.mesh.scale.set(s, s, s);
          if (fx.sphereMat) fx.sphereMat.opacity = (1 - t) * 0.9;
          if (fx.flashLight) fx.flashLight.intensity = (1 - t) * 4.5;
        } else if (fx.type === 'SHOCKWAVE') {
          const s = 0.4 + t * fx.maxRadius;
          fx.mesh.scale.set(s, s, 1);
          if (fx.mat) fx.mat.opacity = (1 - t) * 0.85;
        }

        if (t >= 1) {
          if (fx.mesh && fx.mesh.parent) fx.mesh.parent.remove(fx.mesh);
          this.effects3D.splice(i, 1);
        }
      }

      // 2. 플로팅 데미지 팝업 위치 투영 및 페이드아웃
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.elapsed += dt;
        const t = Math.min(1, ft.elapsed / ft.duration);

        const screen = this.world.projectToScreen(ft.worldPos);
        if (screen.visible) {
          ft.el.style.display = 'block';
          ft.el.style.left = `${screen.x}px`;
          ft.el.style.top = `${screen.y - t * ft.liftPx}px`;
          ft.el.style.opacity = `${1 - Math.pow(t, 1.6)}`;
        } else {
          ft.el.style.display = 'none';
        }

        if (t >= 1) {
          if (ft.el && ft.el.parentNode) ft.el.parentNode.removeChild(ft.el);
          this.floatingTexts.splice(i, 1);
        }
      }

      // 3. 적 유닛 상단 체력바 및 상태이상 배지 동기화
      this.updateEnemyBars(enemies);
    }

    updateEnemyBars(enemies) {
      if (!this.container) return;
      const activeIds = new Set();

      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e.alive) continue;
        // 풀체력인 일반 병사는 기름/화상이 없을 때 바 숨김으로 시인성 향상 (보스/공성병기는 항상 표시)
        const showBar =
          e.hp < e.maxHp ||
          e.def.isBoss ||
          e.def.category === 'SIEGE' ||
          e.isOilSoaked() ||
          e.burnTimer > 0;
        if (!showBar) continue;

        activeIds.add(e.uid);
        let barEl = this.hpBarMap.get(e.uid);
        if (!barEl) {
          barEl = document.createElement('div');
          barEl.className = `enemy-hp-wrap ${e.def.isBoss ? 'boss-hp-wrap' : ''}`;
          barEl.innerHTML = `
            <div class="enemy-status-tags"></div>
            <div class="enemy-hp-track"><div class="enemy-hp-fill"></div></div>
          `;
          this.container.appendChild(barEl);
          this.hpBarMap.set(e.uid, barEl);
        }

        const headPos = e.position.clone();
        headPos.y += e.typeId === 'troll' ? 3.8 : e.typeId === 'siegetower' ? 4.2 : 1.9;
        const screen = this.world.projectToScreen(headPos);

        if (screen.visible) {
          barEl.style.display = 'flex';
          barEl.style.left = `${screen.x}px`;
          barEl.style.top = `${screen.y}px`;

          const pct = Math.max(0, Math.min(100, (e.hp / e.maxHp) * 100));
          const fillEl = barEl.querySelector('.enemy-hp-fill');
          if (fillEl) fillEl.style.width = `${pct}%`;

          const tagsEl = barEl.querySelector('.enemy-status-tags');
          if (tagsEl) {
            const tags = [];
            if (e.def.isBoss) tags.push('👹트롤보스');
            if (e.isOilSoaked()) tags.push('🛢️기름');
            if (e.burnTimer > 0) tags.push('🔥화상');
            if (e.stunTimer > 0) tags.push('⚡기절');
            tagsEl.textContent = tags.join(' ');
          }
        } else {
          barEl.style.display = 'none';
        }
      }

      // 사망하거나 화면에서 사라진 유닛의 체력바 DOM 제거
      this.hpBarMap.forEach((el, uid) => {
        if (!activeIds.has(uid)) {
          if (el && el.parentNode) el.parentNode.removeChild(el);
          this.hpBarMap.delete(uid);
        }
      });
    }
  }

  SIEGE.VFXManager = VFXManager;
})(window);
