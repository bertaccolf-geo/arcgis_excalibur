/**
 * Detecção de ambientes em que o VideoLayer do ArcGIS Maps SDK não é suportado:
 * macOS, iOS/iPadOS e Safari (qualquer sistema).
 */
export function detectPlatform() {
  const ua = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) || (platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isMac = !isIOS && /Mac/i.test(platform || ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS|Android/i.test(ua);
  const reasons = [];
  if (isIOS) reasons.push("iOS/iPadOS");
  if (isMac) reasons.push("macOS");
  if (isSafari) reasons.push("Safari");
  return { isIOS, isMac, isSafari, videoSupported: reasons.length === 0, reasons };
}

export const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
