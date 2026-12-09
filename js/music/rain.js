// 曲目：玻璃上的雨（原创，D 小调）
(function (SNK) {
  'use strict';
  if (!SNK) return;
  (SNK.MUSIC_TRACKS = SNK.MUSIC_TRACKS || []).push({
    id: 'rain', name: { en: 'Rain on Glass', zh: '玻璃上的雨' },
    bpm: 66, beats: 4, style: 'arp', brushes: true,
    bars: [
      { bass: 'D2', chord: ['D3', 'F3', 'A3', 'C4'], mel: [['D5', 0, 3], ['C5', 3, 1]] },
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'A3'], mel: [['F4', 0, 2], ['D4', 2, 2]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'E4'], mel: [['A4', 0, 2], ['E5', 2, 2]] },
      { bass: 'C2', chord: ['C3', 'E3', 'G3', 'B3'], mel: [['G4', 0, 3], ['E4', 3, 1]] },
      { bass: 'G1', chord: ['G2', 'Bb2', 'D3', 'F3'], mel: [['D5', 0, 1.5], ['Bb4', 1.5, 1], ['F4', 2.5, 1.5]] },
      { bass: 'D2', chord: ['D3', 'F3', 'A3', 'C4'], mel: [['A4', 0, 2], ['F4', 2, 2]] },
      { bass: 'Eb2', chord: ['Eb3', 'G3', 'Bb3', 'D4'], mel: [['Bb4', 0, 2], ['G4', 2, 2]] },
      { bass: 'A1', chord: ['A2', 'C#3', 'E3', 'G3'], mel: [['E4', 0, 3], ['C#4', 3, 1]] },
    ],
  });
})(window.SNK = window.SNK || {});
