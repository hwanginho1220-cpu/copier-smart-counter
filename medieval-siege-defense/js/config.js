/**
 * [1단계: 3D 전장 및 코어 엔진] - 전역 설정 및 밸런스 데이터 (config.js)
 * 다중 스크립트 스코프 충돌 방지를 위해 window.SIEGE 네임스페이스 패턴을 사용합니다.
 */
(function (global) {
  'use strict';

  const SIEGE = (global.SIEGE = global.SIEGE || {});

  // 난이도 설정 (영주 / 사령관 / 전설)
  SIEGE.DIFFICULTIES = {
    lord: {
      id: 'lord',
      name: '영주 (일반)',
      subtitle: '성벽 수비의 기본을 익히는 표준 공성전',
      hpMult: 0.9,
      speedMult: 0.95,
      startGold: 480,
      startSupplies: 100,
      gateMaxHp: 1200,
      rewardMult: 1.1,
      totalWaves: 10
    },
    commander: {
      id: 'commander',
      name: '사령관 (숙련)',
      subtitle: '상성 시너지와 지휘관 스킬 활용이 필수적인 격전',
      hpMult: 1.15,
      speedMult: 1.02,
      startGold: 420,
      startSupplies: 85,
      gateMaxHp: 1000,
      rewardMult: 1.0,
      totalWaves: 15
    },
    legend: {
      id: 'legend',
      name: '전설 (헬름 협곡)',
      subtitle: '압도적인 대군과 거대 공성 트롤이 몰려오는 극한의 밤',
      hpMult: 1.45,
      speedMult: 1.1,
      startGold: 380,
      startSupplies: 75,
      gateMaxHp: 850,
      rewardMult: 0.95,
      totalWaves: 15
    }
  };

  // 2갈래 진흙 협곡 진격 경로 (서쪽 협곡길 / 동쪽 협곡길 -> 중앙 성문 광장 합류)
  SIEGE.PATHS = {
    west: [
      { x: -15.5, y: 0.1, z: 25.0 },
      { x: -14.5, y: 0.1, z: 17.5 },
      { x: -10.5, y: 0.1, z: 10.5 },
      { x: -12.0, y: 0.1, z: 2.5 },
      { x: -7.0,  y: 0.1, z: -4.5 },
      { x: -2.2,  y: 0.1, z: -10.0 },
      { x: -1.0,  y: 0.1, z: -15.2 }
    ],
    east: [
      { x: 15.5, y: 0.1, z: 25.0 },
      { x: 14.5, y: 0.1, z: 17.5 },
      { x: 10.5, y: 0.1, z: 10.5 },
      { x: 12.0, y: 0.1, z: 2.5 },
      { x: 7.0,  y: 0.1, z: -4.5 },
      { x: 2.2,  y: 0.1, z: -10.0 },
      { x: 1.0,  y: 0.1, z: -15.2 }
    ]
  };

  // 성문 위치 및 보급 마차 이동 경로
  SIEGE.GATE_POS = { x: 0, y: 2.2, z: -16.8 };
  SIEGE.SUPPLY_WAGON_PATH = [
    { x: -22, y: 0.35, z: -11.8 },
    { x: -10, y: 0.35, z: -11.5 },
    { x: 0,   y: 0.35, z: -11.2 },
    { x: 10,  y: 0.35, z: -11.5 },
    { x: 22,  y: 0.35, z: -11.8 }
  ];

  // 입체적 방어 타워 배치 슬롯:
  // type: 'ELEVATED' (높은 성벽 위 성루 - 궁수 사거리 +30% 보너스)
  // type: 'GROUND' (지상 요충지 - 길목 인접, 기름 가마솥 및 포대 최적)
  SIEGE.TOWER_SLOTS = [
    // [높은 성벽 위 성루 - ELEVATED (6개)]
    { id: 'slot_w_wall_1', name: '서측 성벽 성루 I',   type: 'ELEVATED', x: -11.5, y: 4.4, z: -14.2 },
    { id: 'slot_w_wall_2', name: '서측 성문 망루 II',  type: 'ELEVATED', x: -6.2,  y: 4.4, z: -14.2 },
    { id: 'slot_e_wall_1', name: '동측 성문 망루 II',  type: 'ELEVATED', x: 6.2,   y: 4.4, z: -14.2 },
    { id: 'slot_e_wall_2', name: '동측 성벽 성루 I',   type: 'ELEVATED', x: 11.5,  y: 4.4, z: -14.2 },
    { id: 'slot_w_bastion', name: '서부 전초 보루(고지)', type: 'ELEVATED', x: -16.8, y: 3.8, z: 6.0 },
    { id: 'slot_e_bastion', name: '동부 전초 보루(고지)', type: 'ELEVATED', x: 16.8,  y: 3.8, z: 6.0 },

    // [지상 요충지 - GROUND (8개)]
    { id: 'slot_g_center_w', name: '성문 앞 서측 보루',  type: 'GROUND', x: -5.8, y: 0.45, z: -8.5 },
    { id: 'slot_g_center_e', name: '성문 앞 동측 보루',  type: 'GROUND', x: 5.8,  y: 0.45, z: -8.5 },
    { id: 'slot_g_mid_isle', name: '중앙 협곡 분기점',   type: 'GROUND', x: 0.0,  y: 0.45, z: -2.0 },
    { id: 'slot_g_west_1',   name: '서쪽 협곡 목책지',   type: 'GROUND', x: -6.8, y: 0.45, z: 4.2 },
    { id: 'slot_g_east_1',   name: '동쪽 협곡 목책지',   type: 'GROUND', x: 6.8,  y: 0.45, z: 4.2 },
    { id: 'slot_g_mid_south',name: '남부 중앙 바위섬',   type: 'GROUND', x: 0.0,  y: 0.45, z: 9.0 },
    { id: 'slot_g_west_2',   name: '서남부 전방 길목',   type: 'GROUND', x: -9.8, y: 0.45, z: 16.2 },
    { id: 'slot_g_east_2',   name: '동남부 전방 길목',   type: 'GROUND', x: 9.8,  y: 0.45, z: 16.2 }
  ];

  // 중세 방어 타워 4종 및 3단계 업그레이드 + 최종 2가지 특화 진화 트리
  SIEGE.TOWER_TYPES = {
    archer: {
      id: 'archer',
      name: '궁수 망루',
      icon: '🏹',
      roleBadge: '빠른 연사 · 경장갑 특화 · 성루 사거리 +30%',
      desc: '빠른 속도로 화살을 연사합니다. 높은 성벽(성루)에 배치 시 사거리가 30% 증가하며 경보병에게 +45% 추가 피해를 입힙니다.',
      cost: 100,
      highGroundRangeBonus: 1.30,
      preferredSlot: 'ELEVATED',
      levels: [
        { level: 1, title: 'Lv.1 경비 석궁 망루', damage: 24, range: 11.5, fireRate: 0.58, upgradeCost: 90 },
        { level: 2, title: 'Lv.2 장궁 수비대 망루', damage: 38, range: 12.8, fireRate: 0.48, upgradeCost: 135 },
        { level: 3, title: 'Lv.3 왕실 명사수 망루', damage: 56, range: 14.0, fireRate: 0.40, upgradeCost: 190 }
      ],
      evolutions: {
        A: {
          id: 'archer_flame',
          name: '홍련의 화염궁수단',
          icon: '🔥',
          cost: 210,
          desc: '불화살을 발사해 화상 지속 피해를 입히고, 기름에 젖은 적 타격 시 소형 화염 폭발을 일으킵니다.',
          damage: 74,
          range: 15.2,
          fireRate: 0.42,
          burnDps: 22,
          triggersMiniOilBlast: true
        },
        B: {
          id: 'archer_repeater',
          name: '폭풍 연발 석궁대',
          icon: '⚡',
          cost: 210,
          desc: '초고속 3연발 강철 볼트를 난사하며 적의 방어력을 영구히 깎아냅니다.',
          damage: 52,
          burstCount: 3,
          range: 14.5,
          fireRate: 0.34,
          shredArmor: true
        }
      }
    },

    ballista: {
      id: 'ballista',
      name: '발리스타 포대',
      icon: '🎯',
      roleBadge: '관통 중포 · 방패병/공성병기 치명타 2.2배',
      desc: '거대한 강철 작살과 포탄을 발사합니다. 방패병의 원거리 저항을 무시하며 중장갑·공성추·공성탑·트롤에게 2.2배 치명타를 입힙니다.',
      cost: 140,
      highGroundRangeBonus: 1.12,
      preferredSlot: 'ANY',
      levels: [
        { level: 1, title: 'Lv.1 중형 발리스타', damage: 75, range: 14.0, fireRate: 1.65, upgradeCost: 115 },
        { level: 2, title: 'Lv.2 강철 관통 노포', damage: 120, range: 15.5, fireRate: 1.45, upgradeCost: 165 },
        { level: 3, title: 'Lv.3 드워프 공성 중포', damage: 180, range: 17.0, fireRate: 1.28, upgradeCost: 220 }
      ],
      evolutions: {
        A: {
          id: 'ballista_dragonslayer',
          name: '용살자 거대 발리스타',
          icon: '🗡️',
          cost: 240,
          desc: '직선상의 적을 최대 4기까지 관통하는 거대 작살을 발사하며 보스 및 공성병기에 2.7배 치명타를 가합니다.',
          damage: 250,
          range: 19.0,
          fireRate: 1.25,
          pierceCount: 4,
          heavyMult: 2.7
        },
        B: {
          id: 'ballista_bombard',
          name: '제국 중장갑 화포',
          icon: '💣',
          cost: 240,
          desc: '폭발 포탄을 발사해 반경 3.6m 광역 피해를 입히고 방패병의 방패를 즉시 파괴하며 1.1초 기절시킵니다.',
          damage: 215,
          range: 16.8,
          fireRate: 1.35,
          splashRadius: 3.6,
          stunDuration: 1.1
        }
      }
    },

    cauldron: {
      id: 'cauldron',
      name: '끓는 기름 가마솥',
      icon: '🏺',
      roleBadge: '광역 화상 · 기름 웅덩이 둔화 55% · 화염 시너지',
      desc: '길목에 끓는 기름을 부어 [기름 웅덩이]를 생성합니다. 적들을 [기름 범벅] 상태로 만들어 이동속도를 55% 감소시키고 트레뷰셋 화염 폭발 시너지를 준비합니다.',
      cost: 125,
      highGroundRangeBonus: 1.05,
      preferredSlot: 'GROUND',
      levels: [
        { level: 1, title: 'Lv.1 끓는 기름 가마솥', damage: 28, range: 7.5, fireRate: 2.1, puddleRadius: 3.3, slowPct: 0.50, upgradeCost: 100 },
        { level: 2, title: 'Lv.2 역청 폭포 가마솥', damage: 44, range: 8.2, fireRate: 1.85, puddleRadius: 3.8, slowPct: 0.55, upgradeCost: 145 },
        { level: 3, title: 'Lv.3 연금술 유황 가마', damage: 65, range: 9.0, fireRate: 1.65, puddleRadius: 4.3, slowPct: 0.62, upgradeCost: 195 }
      ],
      evolutions: {
        A: {
          id: 'cauldron_helltar',
          name: '지옥불 타르 도가니',
          icon: '🌋',
          cost: 220,
          desc: '거대한 타르 웅덩이로 이동속도를 72% 둔화시키고 화염 시너지 폭발 피해량을 추가로 40% 증폭합니다.',
          damage: 90,
          range: 9.8,
          fireRate: 1.55,
          puddleRadius: 5.0,
          slowPct: 0.72,
          synergyAmp: 1.4
        },
        B: {
          id: 'cauldron_acid',
          name: '산성 연금 독가마',
          icon: '🧪',
          cost: 220,
          desc: '장갑을 녹이는 산성 역청을 부어 최대 체력 비례 피해를 입히고, 기름 묻은 적 사망 시 주변에 기름을 전염시킵니다.',
          damage: 82,
          range: 9.5,
          fireRate: 1.5,
          puddleRadius: 4.6,
          slowPct: 0.64,
          maxHpBurnPct: 0.025,
          spreadOnDeath: true
        }
      }
    },

    trebuchet: {
      id: 'trebuchet',
      name: '트레뷰셋 투석기',
      icon: '☄️',
      roleBadge: '초장거리 광역 폭격 · 기름 타격 시 거대 화염 대폭발',
      desc: '전장 전역에 타오르는 화염 바위를 투척합니다. [기름에 젖은 적]이나 [기름 웅덩이] 타격 시 2.5배 피해와 반경 1.8배의 [거대 화염 폭발 시너지]가 발동합니다!',
      cost: 175,
      highGroundRangeBonus: 1.15,
      preferredSlot: 'ANY',
      levels: [
        { level: 1, title: 'Lv.1 공성 목재 투석기', damage: 95, range: 21.0, fireRate: 2.9, splashRadius: 3.8, upgradeCost: 130 },
        { level: 2, title: 'Lv.2 평형추 트레뷰셋', damage: 148, range: 24.0, fireRate: 2.6, splashRadius: 4.3, upgradeCost: 185 },
        { level: 3, title: 'Lv.3 왕국 거대 트레뷰셋', damage: 215, range: 27.5, fireRate: 2.35, splashRadius: 4.8, upgradeCost: 240 }
      ],
      evolutions: {
        A: {
          id: 'trebuchet_meteor',
          name: '메테오 화염 투석기',
          icon: '💥',
          cost: 260,
          desc: '착탄 시 3개의 화염 파편으로 분열하며, 기름 시너지 폭발 시 용암 화염 지대를 4초간 남겨 적들을 태웁니다.',
          damage: 295,
          range: 30.0,
          fireRate: 2.25,
          splashRadius: 5.5,
          clusterBombs: 3
        },
        B: {
          id: 'trebuchet_earthshaker',
          name: '지진 파쇄 투석기',
          icon: '🪨',
          cost: 260,
          desc: '거대한 룬 바위를 투척하여 반경 내 모든 적과 트롤 보스를 1.8초간 기절시키고 뒤로 밀쳐냅니다.',
          damage: 275,
          range: 28.5,
          fireRate: 2.3,
          splashRadius: 5.8,
          stunDuration: 1.8,
          knockback: 1.6
        }
      }
    }
  };

  // 적군 유닛 5종 설정 (경보병, 방패병, 공성추, 공성탑, 거대 공성 트롤 보스)
  SIEGE.ENEMY_TYPES = {
    infantry: {
      id: 'infantry',
      name: '오크 경보병',
      category: 'LIGHT',
      hp: 135,
      speed: 3.1,
      goldReward: 16,
      supplyReward: 3,
      gateDamage: 22,
      scale: 1.0,
      desc: '빠르게 협곡을 돌파하는 경장갑 보병. 궁수 망루에 취약합니다.'
    },
    shield: {
      id: 'shield',
      name: '우루크 중장갑 방패병',
      category: 'HEAVY',
      hp: 290,
      speed: 2.05,
      goldReward: 26,
      supplyReward: 5,
      gateDamage: 36,
      rangedReduction: 0.50, // 일반 화살 원거리 피해 50% 감소
      scale: 1.15,
      desc: '거대 강철 방패로 화살 피해를 50% 줄입니다. 발리스타 관통 공격과 끓는 기름에 취약합니다.'
    },
    ram: {
      id: 'ram',
      name: '강철 공성추',
      category: 'SIEGE',
      hp: 760,
      speed: 1.55,
      goldReward: 55,
      supplyReward: 10,
      gateDamage: 165, // 성문 직격 특화
      rangedReduction: 0.35,
      scale: 1.35,
      desc: '성문을 단숨에 부수기 위해 제작된 중장갑 공성병기. 발리스타와 화염 대폭발 시너지로 저지해야 합니다.'
    },
    siegetower: {
      id: 'siegetower',
      name: '중장갑 공성탑',
      category: 'SIEGE',
      hp: 1180,
      speed: 1.15,
      goldReward: 80,
      supplyReward: 15,
      gateDamage: 220,
      rangedReduction: 0.40,
      spawnsInfantryInterval: 6.5, // 이동 중 경보병 투하
      scale: 1.55,
      desc: '전진하면서 내부의 경보병을 전장에 계속 투입하는 거대 공성탑입니다.'
    },
    troll: {
      id: 'troll',
      name: '거대 공성 트롤 (보스)',
      category: 'BOSS',
      hp: 3400,
      speed: 1.05,
      goldReward: 220,
      supplyReward: 40,
      gateDamage: 380,
      rangedReduction: 0.25,
      isBoss: true,
      scale: 2.1,
      desc: '5웨이브마다 등장하는 거대 괴수. 포효로 아군을 가속하며 거대한 철퇴로 성문을 강타합니다.'
    }
  };

  // 지휘관 액티브 스킬 2종 설정
  SIEGE.SKILLS = {
    fireVolley: {
      id: 'fireVolley',
      name: '불화살 일제 사격',
      hotkey: '1',
      supplyCost: 35,
      cooldown: 16,
      damage: 145,
      radius: 8.5,
      desc: '적 밀집 지역에 불화살 소나기를 퍼붓습니다. 기름에 젖은 적은 즉시 거대 화염 폭발을 일으킵니다!'
    },
    gateRepair: {
      id: 'gateRepair',
      name: '성문 긴급 수리 & 사기 진작',
      hotkey: '2',
      supplyCost: 40,
      cooldown: 22,
      healAmount: 260,
      buffDuration: 8.0,
      attackSpeedMult: 1.38,
      desc: '성문 내구도를 260 즉시 수리하고 기절한 모든 타워를 회복시키며 8초간 전체 타워 공격속도를 38% 높입니다.'
    }
  };
})(window);
