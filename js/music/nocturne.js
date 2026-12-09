// 曲目：夜曲（原创，A 小调）
// 格式见 js/bgm.js 顶部注释：bass / chord / mel，音名 + 起始拍 + 时值拍。
(function (SNK) {
  'use strict';
  if (!SNK) return;
  (SNK.MUSIC_TRACKS = SNK.MUSIC_TRACKS || []).push({
    id: 'nocturne', name: { en: 'Nocturne', zh: '夜曲' },
    bpm: 58, beats: 4, style: 'arp',
    bars: [
      { bass: 'A2', chord: ['A3', 'C4', 'E4'], mel: [['E5', 0, 2], ['C5', 2, 2]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'E4'], mel: [['A4', 0, 1.5], ['G4', 1.5, 1], ['F4', 2.5, 1.5]] },
      { bass: 'C3', chord: ['C4', 'E4', 'G4'], mel: [['G4', 0, 2], ['E4', 2, 2]] },
      { bass: 'G2', chord: ['G3', 'B3', 'D4'], mel: [['D5', 0, 1.5], ['B4', 1.5, 1], ['G4', 2.5, 1.5]] },
      { bass: 'A2', chord: ['A3', 'C4', 'E4'], mel: [['C5', 0, 1], ['B4', 1, 1], ['A4', 2, 2]] },
      { bass: 'D3', chord: ['D3', 'F3', 'A3', 'C4'], mel: [['F5', 0, 2], ['E5', 2, 1], ['D5', 3, 1]] },
      { bass: 'E2', chord: ['E3', 'G#3', 'B3', 'D4'], mel: [['B4', 0, 2], ['G#4', 2, 1], ['E4', 3, 1]] },
      { bass: 'A2', chord: ['A3', 'C4', 'E4'], mel: [['A4', 0, 4]] },
    ],
  });
})(window.SNK = window.SNK || {});
