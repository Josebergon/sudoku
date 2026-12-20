# Sudoku

Web app de sudoku para iPhone que funciona sin conexión. No hace falta cuenta de desarrollador de Apple.

## Instalarla en el iPhone

1. Abre **https://josebergon.github.io/sudoku/** en **Safari** (tiene que ser Safari).
2. Pulsa **Compartir → Añadir a pantalla de inicio**.
3. Ábrela una vez desde el icono con internet. Cuando abajo, en el inicio, ponga «Lista para jugar sin conexión», ya funciona en modo avión.

Las partidas, las marcas y la racha se guardan en el propio iPhone.

## Probarla en el Mac

```bash
python3 -m http.server 8765
```

Y abre http://localhost:8765.

## Publicar un cambio

El iPhone usa la copia que tiene guardada. Para que descargue la nueva:

1. Sube `VERSION` en `sw.js` (por ejemplo, `v1` → `v2`).
2. Publica los archivos.
3. En el iPhone, abre la app con internet, ciérrala del todo y vuelve a abrirla.

## Archivos

- `index.html`, `styles.css`, `app.js`: la interfaz y el juego.
- `engine.js`: resolver, generador, clasificación por dificultad y pistas.
- `puzzles.js`: 300 sudokus por nivel, ya clasificados. Cada partida los transforma (dígitos, filas, bandas, trasposición), así que no se repiten. Se regenera con `node tools/build-puzzles.js 300`.
- `sw.js`, `manifest.webmanifest`: el modo sin conexión y la instalación.
- `icons/`: se regeneran con `swift tools/make-icons.swift icons`.
