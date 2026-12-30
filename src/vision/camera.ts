/** Abre la cámara trasera en el elemento de video. */
export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'InsecureContext');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  video.srcObject = stream;
  try {
    await video.play();
  } catch (e) {
    closeCamera(stream);
    throw e;
  }
  return stream;
}

export function closeCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop());
}

export function cameraError(e: unknown): string {
  switch (e instanceof DOMException ? e.name : '') {
    case 'NotAllowedError': return 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador para este sitio y vuelve a intentar.';
    case 'NotFoundError': return 'Este dispositivo no tiene una cámara disponible.';
    case 'NotReadableError': return 'Otra app está usando la cámara. Ciérrala y vuelve a intentar.';
    case 'InsecureContext': return 'El navegador solo permite la cámara en páginas con HTTPS.';
    default: return 'No se pudo abrir la cámara. Vuelve a intentar.';
  }
}
