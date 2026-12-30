import cv from '@techstark/opencv-js';

/**
 * El módulo de OpenCV tiene un `then` que se resuelve a sí mismo: esperarlo con
 * `await` (incluso vía `await import()`) no termina nunca. Por eso va dentro de
 * un objeto y se importa siempre a través de este archivo.
 */
export const box = { cv };
