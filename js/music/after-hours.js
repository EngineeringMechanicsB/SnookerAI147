// 曲目：After Hours（原创 12 小节布鲁斯，F 调）
(function (SNK) {
  'use strict';
  if (!SNK) return;
  (SNK.MUSIC_TRACKS = SNK.MUSIC_TRACKS || []).push({
    id: 'after-hours', name: { en: 'After Hours Blues', zh: '打烊后的布鲁斯' },
    bpm: 72, beats: 4, style: 'stride', brushes: true,
    bars: [
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'Eb4'], mel: [['A4', 0, 1], ['C5', 1, 0.5], ['A4', 1.5, 0.5], ['G4', 2, 1], ['F4', 3, 1]] },
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'Ab3'], mel: [['Bb4', 0, 1], ['D5', 1, 1], ['F5', 2, 0.5], ['D5', 2.5, 0.5], ['Bb4', 3, 1]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'Eb4'], mel: [['A4', 0, 2], ['C5', 2, 1], ['A4', 3, 1]] },
      { bass: 'C2', chord: ['C3', 'E3', 'G3', 'Bb3'], mel: [['G4', 0, 1], ['Bb4', 1, 1], ['C5', 2, 2]] },
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'Ab3'], mel: [['D5', 0, 1.5], ['F5', 1.5, 0.5], ['D5', 2, 1], ['Bb4', 3, 1]] },
      { bass: 'Bb1', chord: ['Bb2', 'D3', 'F3', 'Ab3'], mel: [['G4', 0, 2], ['F4', 2, 2]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'Eb4'], mel: [['A4', 0, 2], ['C5', 2, 0.5], ['A4', 2.5, 0.5], ['F4', 3, 1]] },
      { bass: 'D2', chord: ['D3', 'F#3', 'A3', 'C4'], mel: [['A4', 0, 1], ['C5', 1, 1], ['D5', 2, 2]] },
      { bass: 'G1', chord: ['G2', 'Bb2', 'D3', 'F3'], mel: [['Bb4', 0, 2], ['G4', 2, 1], ['D4', 3, 1]] },
      { bass: 'C2', chord: ['C3', 'E3', 'G3', 'Bb3'], mel: [['G4', 0, 1], ['E4', 1, 1], ['C4', 2, 2]] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4', 'Eb4'], mel: [['A4', 0, 1], ['Bb4', 1, 1], ['A4', 2, 2]] },
      { bass: 'C2', chord: ['C3', 'E3', 'G3', 'Bb3'], mel: [['G4', 0, 1], ['Bb4', 1, 1], ['C5', 2, 2]] },
    ],
  });
})(window.SNK = window.SNK || {});
