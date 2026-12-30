// Vitest hace `await` de los módulos externos y OpenCV lo bloquea (ver src/vision/opencv.ts).
import { createRequire } from 'node:module';
export default createRequire(import.meta.url)('@techstark/opencv-js');
