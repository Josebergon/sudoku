// Genera puzzles.js: un banco de sudokus graduados por nivel.
// Uso: node tools/build-puzzles.js [cantidadPorNivel]
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');

const PER_LEVEL = +(process.argv[2] || 250);
const rng = E.mulberry32(20261220);
const bank = { 1: [], 2: [], 3: [], 4: [] };
const seen = new Set();
const start = Date.now();
let tries = 0;

// Generamos candidatos con distintos topes de pistas y los repartimos en el nivel que les toque.
while (Object.values(bank).some((b) => b.length < PER_LEVEL)) {
  const pending = [1, 2, 3, 4].filter((l) => bank[l].length < PER_LEVEL);
  const target = pending[Math.floor(rng() * pending.length)];
  const c = E.generate(target, rng, 1);
  tries++;
  if (!c) continue;
  const s = E.stringify(c.puzzle);
  if (seen.has(s)) continue;
  seen.add(s);
  bank[target].push(s);
  if (tries % 200 === 0) {
    process.stderr.write(`intentos ${tries} · ${[1,2,3,4].map((l) => bank[l].length).join('/')} · ${((Date.now()-start)/1000).toFixed(0)}s\n`);
  }
}

const out = `/* Generado por tools/build-puzzles.js. No editar a mano. */\nself.PUZZLE_BANK = ${JSON.stringify(bank)};\n`;
fs.writeFileSync(path.join(__dirname, '..', 'puzzles.js'), out);
console.log(`Listo: ${PER_LEVEL} por nivel en ${((Date.now()-start)/1000).toFixed(1)}s, ${tries} intentos, ${(out.length/1024).toFixed(0)} KB`);
