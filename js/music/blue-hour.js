// 曲目：Blue Hour（原创中速摇摆，Bb 调）
(function (SNK) {
  'use strict';
  if (!SNK) return;
  (SNK.MUSIC_TRACKS = SNK.MUSIC_TRACKS || []).push({
    id: 'blue-hour', name: { en: 'Blue Hour', zh: '蓝色时刻' },
    bpm: 96, beats: 4, style: 'stride', brushes: true,
    bars: [
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'A3'], mel: [['D5', 0, 1], ['F5', 1, 1], ['D5', 2, 0.5], ['Bb4', 2.5, 0.5], ['F4', 3, 1]] },
      { bass: 'Eb2', chord: ['Eb3', 'G3', 'Bb3', 'D4'], mel: [['G4', 0, 1], ['Bb4', 1, 1], ['G4', 2, 2]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'Eb4'], mel: [['A4', 0, 1], ['C5', 1, 0.5], ['A4', 1.5, 0.5], ['F4', 2, 2]] },
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'A3'], mel: [['Bb4', 0, 2], ['D5', 2, 1], ['F5', 3, 1]] },
      { bass: 'G1', chord: ['G2', 'Bb2', 'D3', 'F3'], mel: [['D5', 0, 1], ['Bb4', 1, 1], ['G4', 2, 2]] },
      { bass: 'C2', chord: ['C3', 'E3', 'G3', 'Bb3'], mel: [['E4', 0, 1], ['G4', 1, 1], ['Bb4', 2, 2]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'Eb4'], mel: [['C5', 0, 1], ['A4', 1, 1], ['F4', 2, 2]] },
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'A3'], mel: [['D5', 0, 2], ['F5', 2, 2]] },
    ],
  });
})(window.SNK = window.SNK || {});
