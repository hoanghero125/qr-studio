export const CORPUS: ReadonlyArray<{ name: string; payload: string }> = [
  { name: 'short link', payload: 'https://example.com/relief' },
  { name: 'wifi', payload: 'WIFI:T:WPA;S:Cafe\\; Luna;P:p\\:ass\\"word;;' },
  {
    name: '300-character text',
    payload: 'The quick brown fox jumps over the lazy dog. '.repeat(7).slice(0, 300),
  },
  { name: 'non-ASCII text', payload: 'Café déjà vu, naïve señor. 日本語のテキスト 你好世界 🎉🚀' },
];
