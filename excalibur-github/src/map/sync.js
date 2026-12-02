/**
 * Sincroniza extensão, zoom e rotação entre duas MapViews (modo lado a lado).
 * A view que o usuário está manipulando é a "fonte"; a outra acompanha.
 */
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";

export function syncViews(viewA, viewB) {
  let active = viewA;
  const handles = [];
  const containers = [];

  const link = (src, dst) => {
    const mark = () => (active = src);
    src.container?.addEventListener("pointerenter", mark);
    src.container?.addEventListener("focusin", mark);
    src.container?.addEventListener("wheel", mark, { passive: true });
    containers.push([src.container, mark]);
    handles.push(
      reactiveUtils.watch(
        () => src.interacting || src.navigating,
        (busy) => busy && (active = src)
      ),
      reactiveUtils.watch(
        () => src.viewpoint,
        (vp) => {
          if (active === src && vp) dst.viewpoint = vp;
        }
      )
    );
  };

  dstInit(viewA, viewB);
  link(viewA, viewB);
  link(viewB, viewA);

  return {
    remove() {
      handles.forEach((h) => h.remove());
      containers.forEach(([c, fn]) => {
        c?.removeEventListener("pointerenter", fn);
        c?.removeEventListener("focusin", fn);
        c?.removeEventListener("wheel", fn);
      });
    }
  };
}

function dstInit(src, dst) {
  if (src.viewpoint) dst.viewpoint = src.viewpoint.clone();
}
