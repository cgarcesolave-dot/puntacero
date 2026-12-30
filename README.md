# Puntacero

Marcador de dardos (PWA) para diana de puntas de acero. Sin backend: todo se guarda en el teléfono.

    npm install
    npm run dev      # desarrollo
    npm test         # reglas y puntajes
    npm run build    # dist/, listo para GitHub Pages o Cloudflare Pages

**GitHub Pages** (con cuenta gratuita, solo repositorios públicos): en Settings > Pages elige "GitHub Actions" como origen. El flujo de `.github/workflows/deploy.yml` prueba, compila y publica.

**Cloudflare Pages:** comando `npm run build`, carpeta `dist`.

## Fases

1. Marcador manual (hecha)
2. Cámara y calibración (hecha)
3. Detección de dardos
4. Experiencia: voz, sonido, corrección, Around the Clock

## Estructura

- `src/engine/`: reglas puras, sin DOM. La partida es configuración + lista de dardos; el estado se recalcula con `replay`, así que deshacer o corregir un dardo es editar esa lista.
- `src/vision/`: cámara, homografía y calibración. OpenCV.js se incorpora en la fase 3.
- `src/ui/`: pantallas.
- `tests/`: pruebas del motor.

El promedio cuenta los dardos realmente lanzados; los de un turno con bust suman 0 puntos.
