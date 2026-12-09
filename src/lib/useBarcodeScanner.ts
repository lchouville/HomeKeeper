import { useCallback, useEffect, useRef, useState } from "react";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

// Lecture d'un code-barres avec la caméra (API BarcodeDetector : Chrome, Edge, Android ; pas Firefox ni Safari
// pour l'instant, la saisie manuelle reste alors possible). Il faut une connexion sécurisée (https ou localhost).
//
// Le composant doit TOUJOURS rendre l'élément <video ref={videoRef}> (le masquer quand on ne scanne pas) : le flux
// de la caméra lui est attaché avant l'affichage.
export function useBarcodeScanner(onDetected: (code: string) => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const handlerRef = useRef(onDetected); // toujours la dernière version du rappel (pas de valeur périmée)
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    handlerRef.current = onDetected;
  });

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  const start = useCallback(async () => {
    setError(null);

    const Detector = (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
    if (!Detector) {
      setError("La lecture de code-barres n'est pas disponible sur ce navigateur. Saisissez le code manuellement.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Caméra indisponible : une connexion sécurisée (https) est nécessaire.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      setScanning(true);

      const detector = new Detector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
      const tick = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const found = await detector.detect(videoRef.current);
          if (found.length > 0) {
            const code = found[0].rawValue;
            stop();
            handlerRef.current(code);
            return;
          }
        } catch {
          // image pas encore prête : on réessaie à la prochaine frame
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setError("Impossible d'accéder à la caméra. Vérifiez l'autorisation dans le navigateur.");
      setScanning(false);
    }
  }, [stop]);

  useEffect(() => stop, [stop]); // coupe la caméra en quittant l'écran

  return { videoRef, scanning, error, start, stop };
}
