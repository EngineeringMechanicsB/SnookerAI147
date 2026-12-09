// 曲目：打烊圆舞曲（原创，C 大调 3/4）
(function (SNK) {
  'use strict';
  if (!SNK) return;
  (SNK.MUSIC_TRACKS = SNK.MUSIC_TRACKS || []).push({
    id: 'waltz', name: { en: 'Closing Time Waltz', zh: '打烊圆舞曲' },
    bpm: 104, beats: 3, style: 'waltz', brushes: true,
    bars: [
      { bass: 'C2', chord: ['C4', 'E4', 'G4'], mel: [['G4', 0, 1], ['E4', 1, 1], ['C5', 2, 1]] },
      { bass: 'G2', chord: ['G3', 'B3', 'D4', 'F4'], mel: [['D5', 0, 1], ['B4', 1, 1], ['G4', 2, 1]] },
      { bass: 'A2', chord: ['A3', 'C4', 'E4'], mel: [['C5', 0, 1], ['A4', 1, 1], ['E4', 2, 1]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4'], mel: [['A4', 0, 1], ['C5', 1, 1], ['A4', 2, 1]] },
      { bass: 'C2', chord: ['C4', 'E4', 'G4'], mel: [['E5', 0, 1], ['D5', 1, 1], ['C5', 2, 1]] },
      { bass: 'G2', chord: ['G3', 'B3', 'D4', 'F4'], mel: [['F5', 0, 1], ['D5', 1, 1], ['B4', 2, 1]] },
      { bass: 'D3', chord: ['D3', 'F3', 'A3'], mel: [['A4', 0, 1], ['F4', 1, 1], ['D5', 2, 1]] },
      { bass: 'G2', chord: ['G3', 'B3', 'D4'], mel: [['B4', 0, 1], ['G4', 1, 1], ['D4', 2, 1]] },
    ],
  });
})(window.SNK = window.SNK || {});
