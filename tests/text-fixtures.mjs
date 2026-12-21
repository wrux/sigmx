export const texts = {
  ASCII: Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join(''),
  emoji: '👩🏽‍💻 👨‍👩‍👧‍👦 🏳️‍🌈 🇯🇵 1️⃣ ❤️',
  Arabic: 'مَرْحَبًا بالعالم ⁦Sigmx 123⁩ — ٤٢',
  Thai: 'สวัสดีค่ะ ชื่อผู้ใช้ น้ำ',
  Chinese: '你好，世界！繁體中文与简体中文 𠮷',
  Japanese: 'こんにちは、世界！カタカナ が が',
  Korean: '안녕하세요 한',
  Hindi: 'नमस्ते दुनिया क्षि',
  combining: 'é e\u0301 Å A\u030a a\u0323\u0301',
  whitespace: '  \t\u00a0\u200b\u2028\u2029\ufeff  ',
  markup: '<b data-text="$name">literal &amp; text</b>',
};
