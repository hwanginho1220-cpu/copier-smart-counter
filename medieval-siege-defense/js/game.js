/**
 * [3단계: 사운드·타격감 연출·통계 및 최적화] - 메인 게임 루프, 웨이브 진행, HUD 제어 및 MVP 통계 (game.js)
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  class SiegeDefenseGame {
    constructor() {
      this.difficultyKey = 'commander';
      this.difficulty = SIEGE.DIFFICULTIES.commander;

      this.gold = this.difficulty.startGold;
      this.supplies = this.difficulty.startSupplies;
      this.gateMaxHp = this.difficulty.gateMaxHp;
      this.gateHp = this.gateMaxHp;

      this.wave = 1;
      this.totalWaves = this.difficulty.totalWaves;
      this.waveInProgress = false;
      this.spawnQueue = [];
      this.spawnTimer = 0;

      this.gameSpeed = 1; // 1x, 2x, 3x
      this.paused = false;
      this.gameOver = false;
      this.elapsedTime = 0;
      this.lastFrameTime = performance.now();

      // 전투 누적 통계 (종료 시 MVP 타워 및 전과 리포트용)
      this.stats = {
        kills: 0,
        totalGoldEarned: 0,
        synergyCount: 0,
        bossesSlain: 0
      };

      this.selectedSlotId = null;

      // 서브시스템 인스턴스
      this.audio = new SIEGE.AudioSynthesizer();
      this.world = null;
      this.vfx = null;
      this.enemyManager = null;
      this.towerManager = null;
      this.eventManager = null;
    }

    init() {
      // [GEMINI.md 규칙 2 준수] 기본 UI 조작 이벤트(배속, 난이도, 모달 닫기, 스킬 버튼)를 최우선 등록
      this.bindCoreUIControls();

      const canvasContainer = document.getElementById('battlefield-canvas');
      const floatingLayer = document.getElementById('floating-layer');

      try {
        this.world = new SIEGE.World3D(canvasContainer);
        this.vfx = new SIEGE.VFXManager(this.world, floatingLayer);
        this.enemyManager = new SIEGE.EnemyManager(this.world, this);
        this.towerManager = new SIEGE.TowerManager(this.world, this);
        this.eventManager = new SIEGE.BattlefieldEventManager(this.world, this);

        this.world.onSlotClick = (slotId) => this.selectSlot(slotId);
        this.world.onEmptyClick = () => this.selectSlot(null);
      } catch (err) {
        console.error('3D World initialization error:', err);
      }

      this.startNewGame(this.difficultyKey);
      requestAnimationFrame((ts) => this.loop(ts));
    }

    bindCoreUIControls() {
      try {
        // 1. 배속 버튼 (1x / 2x / 3x) 및 일시정지
        document.querySelectorAll('[data-speed]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const spd = parseInt(btn.getAttribute('data-speed'), 10) || 1;
            this.setGameSpeed(spd);
          });
        });

        const pauseBtn = document.getElementById('btn-pause');
        if (pauseBtn) {
          pauseBtn.addEventListener('click', () => this.togglePause());
        }

        // 2. 카메라 시점 리셋 및 성문 시점 전환
        const camResetBtn = document.getElementById('btn-cam-reset');
        if (camResetBtn) {
          camResetBtn.addEventListener('click', () => {
            if (this.world) this.world.resetCamera('overview');
          });
        }

        const camGateBtn = document.getElementById('btn-cam-gate');
        if (camGateBtn) {
          camGateBtn.addEventListener('click', () => {
            if (this.world) this.world.resetCamera('gate');
          });
        }

        // 3. 사운드 음소거 토글
        const soundBtn = document.getElementById('btn-sound');
        if (soundBtn) {
          soundBtn.addEventListener('click', () => {
            const muted = this.audio.toggleMute();
            soundBtn.textContent = muted ? '🔇 음소거' : '🔊 사운드';
            soundBtn.classList.toggle('muted', muted);
          });
        }

        // 4. 난이도 변경 드롭다운 / 모달 버튼 (영주 / 사령관 / 전설)
        const diffSelect = document.getElementById('difficulty-select');
        if (diffSelect) {
          diffSelect.addEventListener('change', (e) => {
            this.startNewGame(e.target.value);
          });
        }

        document.querySelectorAll('[data-start-diff]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const diffKey = btn.getAttribute('data-start-diff') || 'commander';
            if (diffSelect) diffSelect.value = diffKey;
            this.hideModal('result-modal');
            this.hideModal('guide-modal');
            this.startNewGame(diffKey);
          });
        });

        // 5. 전술 교범(도움말) 모달 열기/닫기
        const guideBtn = document.getElementById('btn-guide');
        if (guideBtn) {
          guideBtn.addEventListener('click', () => this.showModal('guide-modal'));
        }
        document.querySelectorAll('[data-close-modal]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-close-modal');
            if (targetId) this.hideModal(targetId);
          });
        });

        // 6. 웨이브 출격 버튼
        const startWaveBtn = document.getElementById('btn-start-wave');
        if (startWaveBtn) {
          startWaveBtn.addEventListener('click', () => this.startNextWave());
        }

        // 7. 하단 액티브 지휘관 스킬 2종 버튼 및 단축키 (1, 2, Space)
        const skillFireBtn = document.getElementById('btn-skill-fire');
        if (skillFireBtn) {
          skillFireBtn.addEventListener('click', () => this.useSkill('fireVolley'));
        }
        const skillRepairBtn = document.getElementById('btn-skill-repair');
        if (skillRepairBtn) {
          skillRepairBtn.addEventListener('click', () => this.useSkill('gateRepair'));
        }

        window.addEventListener('keydown', (e) => {
          if (e.key === '1') this.useSkill('fireVolley');
          else if (e.key === '2') this.useSkill('gateRepair');
          else if (e.code === 'Space' && !this.waveInProgress && !this.gameOver) {
            e.preventDefault();
            this.startNextWave();
          }
        });
      } catch (err) {
        console.error('Core UI binding error:', err);
      }
    }

    startNewGame(diffKey = 'commander') {
      this.difficultyKey = SIEGE.DIFFICULTIES[diffKey] ? diffKey : 'commander';
      this.difficulty = SIEGE.DIFFICULTIES[this.difficultyKey];

      this.gold = this.difficulty.startGold;
      this.supplies = this.difficulty.startSupplies;
      this.gateMaxHp = this.difficulty.gateMaxHp;
      this.gateHp = this.gateMaxHp;

      this.wave = 1;
      this.totalWaves = this.difficulty.totalWaves;
      this.waveInProgress = false;
      this.spawnQueue = [];
      this.spawnTimer = 0;
      this.gameOver = false;
      this.paused = false;

      this.stats = {
        kills: 0,
        totalGoldEarned: this.difficulty.startGold,
        synergyCount: 0,
        bossesSlain: 0
      };

      if (this.enemyManager) this.enemyManager.clearAll();
      if (this.towerManager) this.towerManager.clearAll();
      if (this.vfx) this.vfx.clearAll();
      if (this.eventManager) this.eventManager.reset();
      if (this.world) {
        this.world.updateGateVisuals(1.0, 0);
        this.world.resetCamera('overview');
      }

      // 기본 수비대: 서측 성문 성루(고지대)에 궁수 망루 1기 기본 배치하여 즉시 사거리 +30% 고지대 보너스 체감
      if (this.towerManager) {
        const starterTower = this.towerManager.buildTower('slot_w_wall_2', 'archer');
        if (starterTower) {
          starterTower.totalInvestedGold = 80;
        }
      }

      // 중앙 지상 요충지 슬롯을 기본 선택 상태로 열어두어 즉시 건설 안내
      this.selectSlot('slot_g_center_w');
      this.hideEventBanner();
      this.updateHUD();
      this.updateWaveBanner(
        `🏰 헬름 협곡 방어전 준비 (${this.difficulty.name})`,
        '성벽 위(성루)와 지상 요충지에 방어 타워를 배치한 뒤 [웨이브 전투 개시]를 누르세요!'
      );
    }

    setGameSpeed(speed) {
      this.gameSpeed = speed;
      document.querySelectorAll('[data-speed]').forEach((btn) => {
        const s = parseInt(btn.getAttribute('data-speed'), 10);
        btn.classList.toggle('active', s === speed);
      });
    }

    togglePause() {
      this.paused = !this.paused;
      const pauseBtn = document.getElementById('btn-pause');
      if (pauseBtn) {
        pauseBtn.textContent = this.paused ? '▶️ 재개' : '⏸️ 일시정지';
        pauseBtn.classList.toggle('active', this.paused);
      }
    }

    // 웨이브 구성 생성 및 출격 (5웨이브마다 거대 공성 트롤 보스 등장!)
    startNextWave() {
      if (this.waveInProgress || this.gameOver) return;

      this.waveInProgress = true;
      this.spawnQueue = this.buildWaveComposition(this.wave);
      this.spawnTimer = 0.2;

      if (this.audio) this.audio.playWarDrum();
      if (this.eventManager) this.eventManager.onWaveStart(this.wave);

      const isBossWave = this.wave % 5 === 0;
      if (isBossWave) {
        this.updateWaveBanner(
          `👹 WAVE ${this.wave} - 거대 공성 트롤 보스 출현!`,
          '5웨이브 보스전! 발리스타 관통 포격과 [기름 가마솥 + 트레뷰셋] 거대 화염 폭발 시너지로 트롤을 처치하세요!'
        );
      } else {
        this.updateWaveBanner(
          `⚔️ WAVE ${this.wave} / ${this.totalWaves} 공성군 진격!`,
          '서쪽과 동쪽 2갈래 진흙 협곡을 통해 적군이 성문으로 몰려옵니다!'
        );
      }

      this.updateHUD();
    }

    buildWaveComposition(waveNum) {
      const queue = [];
      const baseCount = 6 + waveNum * 2;

      for (let i = 0; i < baseCount; i++) {
        const lane = i % 2 === 0 ? 'west' : 'east';
        let typeId = 'infantry';

        if (waveNum >= 2 && i % 3 === 1) {
          typeId = 'shield'; // 방패병 (원거리 화살 피해 50% 감소)
        }
        if (waveNum >= 3 && i > 0 && i % 5 === 0) {
          typeId = 'ram'; // 공성추 (성문 직격 큰 피해)
        }
        if (waveNum >= 4 && i > 0 && i % 7 === 0) {
          typeId = 'siegetower'; // 공성탑 (이동 중 경보병 투하)
        }

        queue.push({
          typeId,
          lane,
          delay: i === 0 ? 0.2 : 1.15 + Math.random() * 0.45
        });
      }

      // 5웨이브마다 거대 공성 트롤 보스 등장!
      if (waveNum % 5 === 0) {
        const bossCount = waveNum >= 15 ? 2 : 1;
        for (let b = 0; b < bossCount; b++) {
          queue.push({
            typeId: 'troll',
            lane: b % 2 === 0 ? 'west' : 'east',
            delay: 2.0
          });
        }
      }

      return queue;
    }

    onWaveCleared() {
      this.waveInProgress = false;
      const clearGold = 75 + this.wave * 15;
      const clearSupplies = 18 + this.wave * 2;
      this.addResources(clearGold, clearSupplies);

      if (this.audio) this.audio.playUpgrade();

      if (this.wave >= this.totalWaves) {
        this.endGame(true);
        return;
      }

      this.wave += 1;
      const nextIsBoss = this.wave % 5 === 0;
      this.updateWaveBanner(
        `🏆 WAVE ${this.wave - 1} 방어 성공! (+${clearGold}G / +${clearSupplies}보급)`,
        nextIsBoss
          ? `⚠️ 다음 WAVE ${this.wave}에는 [거대 공성 트롤 보스]가 등장합니다! 방어선을 강화하세요!`
          : `전열을 재정비하고 타워를 업그레이드한 뒤 WAVE ${this.wave} 전투를 시작하세요.`
      );
      this.updateHUD();
    }

    onEnemyKilled(enemy) {
      const nightBonusMult = this.world && this.world.nightRaidMode ? 1.25 : 1.0;
      const goldGain = Math.round(enemy.goldReward * nightBonusMult);
      const supplyGain = enemy.supplyReward;

      this.addResources(goldGain, supplyGain);
      this.stats.kills += 1;
      if (enemy.def.isBoss) {
        this.stats.bossesSlain += 1;
      }

      // 산성 연금 독가마 진화(B): 기름에 젖은 적 사망 시 주변 적에게 기름 전염
      if (enemy.spreadOilOnDeath && enemy.isOilSoaked()) {
        this.enemyManager.enemies.forEach((other) => {
          if (other.alive && other !== enemy && other.position.distanceTo(enemy.position) <= 3.6) {
            other.applyOil(4.5, 0.64, 1.15, true, enemy.oilSourceTower);
          }
        });
      }
    }

    onEnemyHitGate(enemy) {
      if (this.gameOver) return;
      const dmg = enemy.gateDamage;
      this.gateHp = Math.max(0, this.gateHp - dmg);

      if (this.audio) this.audio.playGateHit();
      if (this.world) this.world.triggerShake(0.65, 0.42);
      if (this.vfx) {
        this.vfx.spawnExplosion(new THREE.Vector3(0, 1.8, -14.8), 3.2, false);
        this.vfx.spawnFloatingText(
          new THREE.Vector3(0, 2.8, -15.0),
          `🚪 성문 피격! -${dmg}`,
          'warning'
        );
      }

      this.updateHUD();

      if (this.gateHp <= 0) {
        this.endGame(false);
      }
    }

    addResources(goldDelta, supplyDelta = 0) {
      if (goldDelta > 0) {
        this.stats.totalGoldEarned += goldDelta;
      }
      this.gold = Math.max(0, this.gold + goldDelta);
      this.supplies = Math.max(0, this.supplies + supplyDelta);
      this.updateHUD();
      this.renderSlotActionPanel();
    }

    useSkill(skillKey) {
      if (this.gameOver || !this.eventManager) return;
      let res;
      if (skillKey === 'fireVolley') {
        res = this.eventManager.castFireArrowVolley();
      } else if (skillKey === 'gateRepair') {
        res = this.eventManager.castGateRepairAndMorale();
      }
      if (res && !res.ok && this.vfx) {
        this.vfx.spawnFloatingText(new THREE.Vector3(0, 2.0, -5.0), res.reason, 'warning');
      }
    }

    // 타워 슬롯 선택 및 우측 전술 건설/업그레이드/진화 패널 렌더링
    selectSlot(slotId) {
      this.selectedSlotId = slotId;
      if (!slotId || !this.world) {
        if (this.world) this.world.selectSlot(null);
        this.renderSlotActionPanel();
        return;
      }

      const slot = this.world.slotMap[slotId];
      if (!slot) return;

      // 기절한 타워를 클릭하면 즉시 응급 복구 보너스 제공
      if (slot.tower && slot.tower.stunTimer > 0) {
        slot.tower.cleanseStun();
        if (this.audio) this.audio.playUpgrade();
        if (this.vfx) {
          this.vfx.spawnFloatingText(slot.tower.position, '🔧 타워 기절 수동 복구!', 'heal');
        }
      }

      if (slot.tower) {
        const st = slot.tower.getStats();
        this.world.selectSlot(slotId, st.range, st.isHighGround);
      } else {
        this.world.selectSlot(slotId, 0, slot.def.type === 'ELEVATED');
      }

      this.renderSlotActionPanel();
    }

    renderSlotActionPanel() {
      const panelEl = document.getElementById('tactical-panel-body');
      const headerTitleEl = document.getElementById('tactical-slot-title');
      const headerBadgeEl = document.getElementById('tactical-slot-badge');
      if (!panelEl || !this.world) return;

      const slot = this.selectedSlotId ? this.world.slotMap[this.selectedSlotId] : null;
      if (!slot) {
        if (headerTitleEl) headerTitleEl.textContent = '방어 진지 미선택';
        if (headerBadgeEl) {
          headerBadgeEl.textContent = '3D 전장의 슬롯을 클릭하세요';
          headerBadgeEl.className = 'slot-type-badge';
        }

        // 빠른 슬롯 선택 목록 제공
        let quickListHtml = `<div class="panel-empty-hint">
          <p>전장의 <strong>푸른 성벽 성루(고지대)</strong> 또는 <strong>황금 지상 요충지</strong>를 클릭해 방어 타워를 배치하세요.</p>
          <div class="quick-slot-grid">`;

        SIEGE.TOWER_SLOTS.forEach((sDef) => {
          const entry = this.world.slotMap[sDef.id];
          const hasTower = entry && entry.tower;
          const label = hasTower
            ? `${entry.tower.def.icon} ${entry.tower.getDisplayName()}`
            : `➕ 빈 진지`;
          quickListHtml += `
            <button type="button" class="quick-slot-btn ${sDef.type === 'ELEVATED' ? 'elevated' : 'ground'}" data-quick-slot="${sDef.id}">
              <span class="q-slot-name">${sDef.name}</span>
              <span class="q-slot-state">${label}</span>
            </button>`;
        });
        quickListHtml += `</div></div>`;
        panelEl.innerHTML = quickListHtml;

        panelEl.querySelectorAll('[data-quick-slot]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.selectSlot(btn.getAttribute('data-quick-slot'));
          });
        });
        return;
      }

      const isElevated = slot.def.type === 'ELEVATED';
      if (headerTitleEl) headerTitleEl.textContent = slot.def.name;
      if (headerBadgeEl) {
        headerBadgeEl.textContent = isElevated
          ? '🏰 높은 성벽 위 (성루) · 궁수 사거리 +30%'
          : '⚔️ 지상 협곡 요충지 · 기름/포대 최적';
        headerBadgeEl.className = `slot-type-badge ${isElevated ? 'badge-elevated' : 'badge-ground'}`;
      }

      // 1) 빈 슬롯일 경우: 4종 중세 방어 타워 건설 카드 표시
      if (!slot.tower) {
        let html = `<div class="build-cards-list">`;
        Object.values(SIEGE.TOWER_TYPES).forEach((tDef) => {
          const canAfford = this.gold >= tDef.cost;
          const lv1 = tDef.levels[0];
          const rangeMult = isElevated ? (tDef.highGroundRangeBonus || 1.0) : 1.0;
          const effectiveRange = +(lv1.range * rangeMult).toFixed(1);
          const bonusTag =
            isElevated && rangeMult > 1.0
              ? `<span class="high-ground-tag">성루 보너스 +${Math.round((rangeMult - 1) * 100)}%</span>`
              : '';

          html += `
            <div class="tower-build-card ${canAfford ? '' : 'disabled'}" data-preview-type="${tDef.id}">
              <div class="t-card-header">
                <span class="t-card-icon">${tDef.icon}</span>
                <div class="t-card-title-wrap">
                  <div class="t-card-name">${tDef.name} ${bonusTag}</div>
                  <div class="t-card-role">${tDef.roleBadge}</div>
                </div>
                <span class="t-card-cost">🪙 ${tDef.cost}</span>
              </div>
              <p class="t-card-desc">${tDef.desc}</p>
              <div class="t-card-stats">
                <span>⚔️ 공격력 ${lv1.damage}</span>
                <span>🎯 사거리 ${effectiveRange}m</span>
                <span>⏱️ 공속 ${lv1.fireRate}s</span>
              </div>
              <button type="button" class="medieval-btn build-confirm-btn" data-build-type="${tDef.id}" ${canAfford ? '' : 'disabled'}>
                ${canAfford ? `🔨 ${tDef.name} 건설 (${tDef.cost}G)` : `금화 부족 (${tDef.cost}G 필요)`}
              </button>
            </div>
          `;
        });
        html += `</div>`;
        panelEl.innerHTML = html;

        // 마우스 호버 시 3D 사거리 원 미리보기
        panelEl.querySelectorAll('[data-preview-type]').forEach((card) => {
          card.addEventListener('mouseenter', () => {
            const typeId = card.getAttribute('data-preview-type');
            const tDef = SIEGE.TOWER_TYPES[typeId];
            if (tDef && this.world) {
              const r = tDef.levels[0].range * (isElevated ? (tDef.highGroundRangeBonus || 1) : 1);
              this.world.showRangePreview(slot.id, r, isElevated);
            }
          });
        });

        // 건설 버튼 클릭 이벤트
        panelEl.querySelectorAll('[data-build-type]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const typeId = btn.getAttribute('data-build-type');
            this.handleBuildTower(slot.id, typeId);
          });
        });
        return;
      }

      // 2) 이미 타워가 건설된 슬롯: 상세 정보 + 3단계 업그레이드 + 최종 2종 특화 진화 트리
      const tower = slot.tower;
      const stats = tower.getStats();
      const refund = Math.round(tower.totalInvestedGold * 0.7);

      let upgradeSectionHtml = '';
      if (tower.level < 3 && !tower.evolution) {
        const nextLv = tower.def.levels[tower.level];
        const cost = stats.upgradeCost;
        const canAfford = this.gold >= cost;
        const nextRange = +(
          nextLv.range * (isElevated ? (tower.def.highGroundRangeBonus || 1) : 1)
        ).toFixed(1);

        upgradeSectionHtml = `
          <div class="upgrade-box">
            <div class="upgrade-header">⬆️ 다음 단계 업그레이드 (${nextLv.title})</div>
            <div class="upgrade-diff">
              <span>공격력: ${stats.damage} → <strong>${nextLv.damage}</strong></span>
              <span>사거리: ${stats.range}m → <strong>${nextRange}m</strong></span>
              <span>공격주기: ${stats.fireRate}s → <strong>${nextLv.fireRate}s</strong></span>
            </div>
            <button type="button" class="medieval-btn btn-gold" id="btn-tower-upgrade" ${canAfford ? '' : 'disabled'}>
              ⬆️ ${tower.level + 1}단계 업그레이드 (🪙 ${cost}G)
            </button>
          </div>
        `;
      } else if (tower.level === 3 && !tower.evolution) {
        // 3단계 달성 -> 최종 2가지 특화 진화 트리 선택!
        const evoA = tower.def.evolutions.A;
        const evoB = tower.def.evolutions.B;
        const canA = this.gold >= evoA.cost;
        const canB = this.gold >= evoB.cost;

        upgradeSectionHtml = `
          <div class="evolution-tree-box">
            <div class="evo-tree-title">🌟 최종 특화 진화 트리 선택 (택1)</div>
            <div class="evo-branches">
              <div class="evo-card">
                <div class="evo-name">${evoA.icon} ${evoA.name}</div>
                <p class="evo-desc">${evoA.desc}</p>
                <div class="evo-stats">⚔️ ${evoA.damage} · 🎯 ${evoA.range}m</div>
                <button type="button" class="medieval-btn btn-crimson" data-evolve-branch="A" ${canA ? '' : 'disabled'}>
                  진화 A 선택 (🪙 ${evoA.cost}G)
                </button>
              </div>
              <div class="evo-card">
                <div class="evo-name">${evoB.icon} ${evoB.name}</div>
                <p class="evo-desc">${evoB.desc}</p>
                <div class="evo-stats">⚔️ ${evoB.damage} · 🎯 ${evoB.range}m</div>
                <button type="button" class="medieval-btn btn-azure" data-evolve-branch="B" ${canB ? '' : 'disabled'}>
                  진화 B 선택 (🪙 ${evoB.cost}G)
                </button>
              </div>
            </div>
          </div>
        `;
      } else if (tower.evolutionData) {
        upgradeSectionHtml = `
          <div class="evo-completed-banner">
            ✨ <strong>최종 특화 진화 완료:</strong> ${tower.evolutionData.icon} ${tower.evolutionData.name}
            <p>${tower.evolutionData.desc}</p>
          </div>
        `;
      }

      const stunWarningHtml =
        tower.stunTimer > 0
          ? `<button type="button" class="medieval-btn btn-crimson" id="btn-cleanse-stun">⚡ 적 포격 기절 상태! (클릭하여 즉시 복구)</button>`
          : '';

      panelEl.innerHTML = `
        <div class="selected-tower-view">
          <div class="sel-tower-head">
            <span class="sel-tower-icon">${tower.def.icon}</span>
            <div>
              <div class="sel-tower-title">${stats.title}</div>
              <div class="sel-tower-role">${tower.def.roleBadge}</div>
            </div>
          </div>
          ${stunWarningHtml}
          <div class="sel-tower-stat-grid">
            <div class="st-box"><span>공격력</span><strong>⚔️ ${stats.damage}</strong></div>
            <div class="st-box">
              <span>유효 사거리</span>
              <strong>🎯 ${stats.range}m ${stats.highGroundBonusPct > 0 ? `(+${stats.highGroundBonusPct}%)` : ''}</strong>
            </div>
            <div class="st-box"><span>발사 간격</span><strong>⏱️ ${stats.fireRate}초</strong></div>
            <div class="st-box"><span>누적 피해량</span><strong>💥 ${tower.totalDamage.toLocaleString()}</strong></div>
            <div class="st-box"><span>처치 적군</span><strong>💀 ${tower.kills}기</strong></div>
            <div class="st-box"><span>화염 시너지</span><strong>🔥 ${tower.synergyTriggers}회</strong></div>
          </div>
          ${upgradeSectionHtml}
          <div class="tower-footer-actions">
            <button type="button" class="medieval-btn btn-sell" id="btn-tower-sell">
              💰 타워 철거 (+${refund}G 환급)
            </button>
            <button type="button" class="medieval-btn" id="btn-slot-deselect">
              목록으로
            </button>
          </div>
        </div>
      `;

      const upBtn = document.getElementById('btn-tower-upgrade');
      if (upBtn) {
        upBtn.addEventListener('click', () => this.handleUpgradeTower(slot.id));
      }

      panelEl.querySelectorAll('[data-evolve-branch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const branch = btn.getAttribute('data-evolve-branch');
          this.handleEvolveTower(slot.id, branch);
        });
      });

      const cleanseBtn = document.getElementById('btn-cleanse-stun');
      if (cleanseBtn) {
        cleanseBtn.addEventListener('click', () => {
          tower.cleanseStun();
          this.renderSlotActionPanel();
        });
      }

      const sellBtn = document.getElementById('btn-tower-sell');
      if (sellBtn) {
        sellBtn.addEventListener('click', () => this.handleSellTower(slot.id));
      }

      const deselectBtn = document.getElementById('btn-slot-deselect');
      if (deselectBtn) {
        deselectBtn.addEventListener('click', () => this.selectSlot(null));
      }
    }

    handleBuildTower(slotId, typeId) {
      const def = SIEGE.TOWER_TYPES[typeId];
      if (!def || this.gold < def.cost) return;

      const tower = this.towerManager.buildTower(slotId, typeId);
      if (!tower) return;

      this.gold -= def.cost;
      if (this.audio) this.audio.playUpgrade();

      const stats = tower.getStats();
      if (this.vfx) {
        this.vfx.spawnShockwave(tower.position, 2.5, 0xfacc15);
        this.vfx.spawnFloatingText(
          tower.position,
          stats.highGroundBonusPct > 0
            ? `🏰 ${def.name} 배치! (성루 사거리 +${stats.highGroundBonusPct}%)`
            : `🔨 ${def.name} 배치!`,
          'gold'
        );
      }

      this.world.selectSlot(slotId, stats.range, stats.isHighGround);
      this.updateHUD();
      this.renderSlotActionPanel();
    }

    handleUpgradeTower(slotId) {
      const slot = this.world.slotMap[slotId];
      if (!slot || !slot.tower) return;
      const tower = slot.tower;
      const stats = tower.getStats();
      if (!stats.upgradeCost || this.gold < stats.upgradeCost) return;

      this.gold -= stats.upgradeCost;
      tower.upgrade();
      if (this.audio) this.audio.playUpgrade();

      const newStats = tower.getStats();
      if (this.vfx) {
        this.vfx.spawnShockwave(tower.position, 3.0, 0x38bdf8);
        this.vfx.spawnFloatingText(tower.position, `⬆️ ${newStats.title}!`, 'gold');
      }

      this.world.selectSlot(slotId, newStats.range, newStats.isHighGround);
      this.updateHUD();
      this.renderSlotActionPanel();
    }

    handleEvolveTower(slotId, branchKey) {
      const slot = this.world.slotMap[slotId];
      if (!slot || !slot.tower) return;
      const tower = slot.tower;
      const evo = tower.def.evolutions[branchKey];
      if (!evo || this.gold < evo.cost) return;

      this.gold -= evo.cost;
      tower.evolve(branchKey);
      if (this.audio) this.audio.playSkill();

      const newStats = tower.getStats();
      if (this.vfx) {
        this.vfx.spawnExplosion(tower.position, 3.2, true);
        this.vfx.spawnFloatingText(
          tower.position,
          `🌟 최종 진화: ${evo.name}!`,
          'synergy'
        );
      }

      this.world.selectSlot(slotId, newStats.range, newStats.isHighGround);
      this.updateHUD();
      this.renderSlotActionPanel();
    }

    handleSellTower(slotId) {
      const refund = this.towerManager.sellTower(slotId);
      if (refund > 0) {
        this.gold += refund;
        if (this.audio) this.audio.playCoin();
        this.world.selectSlot(slotId, 0, false);
        this.updateHUD();
        this.renderSlotActionPanel();
      }
    }

    updateHUD() {
      const elWave = document.getElementById('hud-wave');
      const elEnemies = document.getElementById('hud-enemies');
      const elGold = document.getElementById('hud-gold');
      const elSupplies = document.getElementById('hud-supplies');
      const elGateText = document.getElementById('hud-gate-text');
      const elGateBar = document.getElementById('hud-gate-bar');
      const elCrisisVignette = document.getElementById('crisis-vignette');
      const elCrisisAlert = document.getElementById('gate-crisis-alert');
      const startWaveBtn = document.getElementById('btn-start-wave');

      if (elWave) elWave.textContent = `${this.wave} / ${this.totalWaves}`;
      const remainingEnemies =
        (this.enemyManager ? this.enemyManager.enemies.length : 0) + this.spawnQueue.length;
      if (elEnemies) elEnemies.textContent = `${remainingEnemies}기`;
      if (elGold) elGold.textContent = this.gold.toLocaleString();
      if (elSupplies) elSupplies.textContent = this.supplies.toLocaleString();

      const hpRatio = Math.max(0, this.gateHp / this.gateMaxHp);
      const hpPct = Math.round(hpRatio * 100);
      if (elGateText) elGateText.textContent = `${this.gateHp} / ${this.gateMaxHp} (${hpPct}%)`;
      if (elGateBar) {
        elGateBar.style.width = `${hpPct}%`;
        elGateBar.className = `gate-bar-fill ${hpRatio <= 0.3 ? 'critical' : hpRatio <= 0.6 ? 'caution' : ''}`;
      }

      // 성문 내구도 30% 이하 시 화재 및 경고 연출
      const isCritical = hpRatio <= 0.3 && this.gateHp > 0;
      if (elCrisisVignette) {
        elCrisisVignette.classList.toggle('active', isCritical);
      }
      if (elCrisisAlert) {
        elCrisisAlert.classList.toggle('hidden', !isCritical);
      }

      if (startWaveBtn) {
        if (this.waveInProgress) {
          startWaveBtn.disabled = true;
          startWaveBtn.textContent = `⚔️ WAVE ${this.wave} 교전 중 (${remainingEnemies}기 남음)`;
        } else {
          startWaveBtn.disabled = false;
          const isBoss = this.wave % 5 === 0;
          startWaveBtn.textContent = isBoss
            ? `👹 WAVE ${this.wave} 보스전 개시 (트롤 출현!)`
            : `⚔️ WAVE ${this.wave} 전투 개시 [Space]`;
        }
      }

      // 하단 액티브 스킬 쿨타임 및 보급품 상태 업데이트
      this.updateSkillButtonsHUD();
    }

    updateSkillButtonsHUD() {
      if (!this.eventManager) return;
      const cdFire = this.eventManager.skillCooldowns.fireVolley;
      const cdRepair = this.eventManager.skillCooldowns.gateRepair;

      const btnFire = document.getElementById('btn-skill-fire');
      const statusFire = document.getElementById('skill-fire-status');
      if (btnFire && statusFire) {
        if (cdFire > 0) {
          btnFire.disabled = true;
          statusFire.textContent = `재장전 ${cdFire.toFixed(1)}초`;
        } else {
          btnFire.disabled = this.supplies < SIEGE.SKILLS.fireVolley.supplyCost;
          statusFire.textContent = `보급품 ${SIEGE.SKILLS.fireVolley.supplyCost} (단축키 1)`;
        }
      }

      const btnRepair = document.getElementById('btn-skill-repair');
      const statusRepair = document.getElementById('skill-repair-status');
      if (btnRepair && statusRepair) {
        if (cdRepair > 0) {
          btnRepair.disabled = true;
          statusRepair.textContent = `재정비 ${cdRepair.toFixed(1)}초`;
        } else {
          btnRepair.disabled = this.supplies < SIEGE.SKILLS.gateRepair.supplyCost;
          statusRepair.textContent = `보급품 ${SIEGE.SKILLS.gateRepair.supplyCost} (단축키 2)`;
        }
      }
    }

    updateWaveBanner(title, subtitle) {
      const tEl = document.getElementById('wave-status-title');
      const sEl = document.getElementById('wave-status-sub');
      if (tEl) tEl.textContent = title;
      if (sEl) sEl.textContent = subtitle;
    }

    showEventBanner(title, desc, theme = 'night', actionLabel = null, onAction = null) {
      const banner = document.getElementById('midwave-event-banner');
      const titleEl = document.getElementById('event-banner-title');
      const descEl = document.getElementById('event-banner-desc');
      const btnEl = document.getElementById('event-banner-btn');
      if (!banner) return;

      banner.className = `midwave-event-banner theme-${theme}`;
      if (titleEl) titleEl.textContent = title;
      if (descEl) descEl.textContent = desc;

      if (btnEl) {
        if (actionLabel && typeof onAction === 'function') {
          btnEl.textContent = actionLabel;
          btnEl.classList.remove('hidden');
          btnEl.onclick = onAction;
        } else {
          btnEl.classList.add('hidden');
          btnEl.onclick = null;
        }
      }
    }

    hideEventBanner() {
      const banner = document.getElementById('midwave-event-banner');
      if (banner) banner.className = 'midwave-event-banner hidden';
    }

    // 게임 종료 및 MVP 타워 통계 리포트 모달 표시
    endGame(isVictory) {
      this.gameOver = true;
      this.waveInProgress = false;

      const titleEl = document.getElementById('result-modal-title');
      const subEl = document.getElementById('result-modal-subtitle');
      const summaryEl = document.getElementById('result-stats-grid');
      const mvpCardEl = document.getElementById('result-mvp-card');
      const chartEl = document.getElementById('result-tower-chart');

      if (titleEl) {
        titleEl.textContent = isVictory
          ? '🏆 헬름 협곡 공성 방어전 대승리!'
          : '🔥 성문 함락 - 최후의 성채가 무너졌습니다';
        titleEl.className = isVictory ? 'victory-title' : 'defeat-title';
      }
      if (subEl) {
        subEl.textContent = isVictory
          ? `[${this.difficulty.name}] 난이도의 모든 공성 웨이브와 거대 공성 트롤을 완벽히 격퇴했습니다!`
          : `WAVE ${this.wave}에서 적의 공세를 버티지 못하고 성문이 파괴되었습니다.`;
      }

      if (summaryEl) {
        summaryEl.innerHTML = `
          <div class="res-stat-item"><span>돌파 웨이브</span><strong>WAVE ${this.wave} / ${this.totalWaves}</strong></div>
          <div class="res-stat-item"><span>섬멸한 적군</span><strong>💀 ${this.stats.kills}기</strong></div>
          <div class="res-stat-item"><span>화염 대폭발 시너지</span><strong>🔥 ${this.stats.synergyCount}회</strong></div>
          <div class="res-stat-item"><span>획득 총 금화</span><strong>🪙 ${this.stats.totalGoldEarned.toLocaleString()}G</strong></div>
        `;
      }

      // MVP 타워 선정 (누적 피해량 1위 타워)
      const towers = this.towerManager ? [...this.towerManager.towers] : [];
      towers.sort((a, b) => b.totalDamage - a.totalDamage);

      if (mvpCardEl) {
        if (towers.length > 0) {
          const mvp = towers[0];
          mvpCardEl.innerHTML = `
            <div class="mvp-badge">👑 전장의 MVP 수훈 타워</div>
            <div class="mvp-main">
              <span class="mvp-icon">${mvp.def.icon}</span>
              <div class="mvp-info">
                <div class="mvp-name">${mvp.getDisplayName()}</div>
                <div class="mvp-slot">${mvp.slot.def.name} (${mvp.isElevatedSlot() ? '성벽 위 성루' : '지상 요충지'})</div>
              </div>
              <div class="mvp-numbers">
                <div>총 피해량 <strong>${mvp.totalDamage.toLocaleString()}</strong></div>
                <div>처치 <strong>${mvp.kills}기</strong> · 시너지 <strong>${mvp.synergyTriggers}회</strong></div>
              </div>
            </div>
          `;
        } else {
          mvpCardEl.innerHTML = `<div class="mvp-empty">건설된 방어 타워가 없습니다.</div>`;
        }
      }

      if (chartEl) {
        const maxDmg = towers.length > 0 ? Math.max(1, towers[0].totalDamage) : 1;
        chartEl.innerHTML = towers
          .slice(0, 6)
          .map((t, idx) => {
            const pct = Math.round((t.totalDamage / maxDmg) * 100);
            return `
              <div class="chart-row">
                <span class="chart-rank">#${idx + 1} ${t.def.icon} ${t.getDisplayName()}</span>
                <div class="chart-bar-wrap"><div class="chart-bar-fill" style="width:${pct}%"></div></div>
                <span class="chart-val">${t.totalDamage.toLocaleString()} (${t.kills}킬)</span>
              </div>
            `;
          })
          .join('');
      }

      this.showModal('result-modal');
    }

    showModal(id) {
      const el = document.getElementById(id);
      if (el) el.classList.remove('hidden');
    }

    hideModal(id) {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    }

    loop(timestamp) {
      const rawDt = Math.min(0.1, (timestamp - this.lastFrameTime) / 1000);
      this.lastFrameTime = timestamp;

      if (!this.paused && !this.gameOver) {
        const dt = rawDt * this.gameSpeed;
        this.elapsedTime += dt;

        // 1. 웨이브 적군 스폰 큐 처리
        if (this.waveInProgress) {
          if (this.spawnQueue.length > 0) {
            this.spawnTimer -= dt;
            if (this.spawnTimer <= 0) {
              const nextSpawn = this.spawnQueue.shift();
              this.enemyManager.spawnEnemy(nextSpawn.typeId, nextSpawn.lane, this.wave);
              this.spawnTimer = this.spawnQueue.length > 0 ? this.spawnQueue[0].delay : 0;
              this.updateHUD();
            }
          } else if (this.enemyManager.enemies.length === 0) {
            this.onWaveCleared();
          }
        }

        // 2. 적군, 타워, 전장 이벤트, VFX, 3D 월드 업데이트
        if (this.enemyManager) this.enemyManager.update(dt, this.elapsedTime);
        if (this.towerManager) this.towerManager.update(dt, this.elapsedTime);
        if (this.eventManager) this.eventManager.update(dt, this.elapsedTime);
        if (this.vfx) this.vfx.update(dt, this.enemyManager ? this.enemyManager.enemies : []);
        if (this.world) {
          this.world.updateGateVisuals(this.gateHp / this.gateMaxHp, this.elapsedTime);
          this.world.update(rawDt, this.elapsedTime);
        }

        this.updateSkillButtonsHUD();
      } else if (this.world) {
        // 일시정지 중에도 카메라 회전/이동은 부드럽게 작동
        this.world.update(rawDt, this.elapsedTime);
      }

      if (this.world) {
        this.world.render();
      }

      requestAnimationFrame((ts) => this.loop(ts));
    }
  }

  SIEGE.SiegeDefenseGame = SiegeDefenseGame;

  window.addEventListener('DOMContentLoaded', () => {
    const game = new SiegeDefenseGame();
    SIEGE.gameInstance = game;
    game.init();

    // 자동 런타임 통합 검증 모드 (?autotest=1)
    if (window.location.search.includes('autotest=1')) {
      setTimeout(() => {
        try {
          game.gold = 99999;
          game.supplies = 9999;

          // 1. 4종 타워 건설, 3단계 업그레이드 및 최종 진화(A/B) 검증
          const tArcher = game.towerManager.buildTower('slot_e_wall_1', 'archer');
          const elevatedRange = tArcher.getStats().range;
          tArcher.upgrade();
          tArcher.upgrade();
          tArcher.evolve('A');

          const tBallista = game.towerManager.buildTower('slot_g_center_w', 'ballista');
          tBallista.upgrade();
          tBallista.upgrade();
          tBallista.evolve('B');

          const tCauldron = game.towerManager.buildTower('slot_g_mid_isle', 'cauldron');
          tCauldron.upgrade();
          tCauldron.upgrade();
          tCauldron.evolve('A');

          const tTrebuchet = game.towerManager.buildTower('slot_w_bastion', 'trebuchet');
          tTrebuchet.upgrade();
          tTrebuchet.upgrade();
          tTrebuchet.evolve('A');

          // 2. 적군 5종(경보병, 방패병, 공성추, 공성탑, 거대 트롤 보스) 스폰 및 기름-화염 시너지 검증
          game.startNextWave();
          const e1 = game.enemyManager.spawnEnemy('infantry', 'west', 5);
          const e2 = game.enemyManager.spawnEnemy('shield', 'east', 5);
          const e3 = game.enemyManager.spawnEnemy('ram', 'west', 5);
          const e4 = game.enemyManager.spawnEnemy('siegetower', 'east', 5);
          const e5 = game.enemyManager.spawnEnemy('troll', 'west', 5);

          e5.applyOil(5.0, 0.6, 1.4, true, tCauldron);
          game.towerManager.triggerOilFireSynergy(e5.position, 450, 6.0, tTrebuchet, false);

          // 3. 전장 이벤트 3종 및 액티브 스킬 2종, 사운드 합성 검증
          game.eventManager.triggerRandomEvent('night_raid');
          game.eventManager.triggerRandomEvent('supply_wagon');
          game.eventManager.claimSupplyWagon();
          game.eventManager.triggerRandomEvent('enemy_bombard');
          game.useSkill('fireVolley');
          game.useSkill('gateRepair');

          game.audio.playBowShoot();
          game.audio.playBallistaShoot();
          game.audio.playOilPour();
          game.audio.playTrebuchetLaunch();
          game.audio.playExplosion(true);

          // 4. 성문 30% 이하 화재 경보 및 MVP 통계 모달 검증
          game.gateHp = Math.floor(game.gateMaxHp * 0.25);
          game.updateHUD();
          game.endGame(true);

          const badge = document.createElement('div');
          badge.id = 'autotest-result';
          badge.textContent = `AUTOTEST_PASS:elevatedRange=${elevatedRange},synergy=${game.stats.synergyCount},towers=${game.towerManager.towers.length}`;
          document.body.appendChild(badge);
          console.log(badge.textContent);
        } catch (err) {
          console.error('AUTOTEST_FAIL:', err);
        }
      }, 400);
    }
  });
})(window);
