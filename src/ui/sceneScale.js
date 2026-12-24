// A table scene drawn larger on a computer screen (components/shared/SceneScale.jsx)
// is scaled with a CSS transform, so getBoundingClientRect inside it measures screen
// pixels while styles set inside it are in the scene's own pixels. Measured offsets
// that are set back as styles (chip flights) divide by the scene's scale.
export function sceneScaleOf(el) {
  const v = Number(el?.closest?.('[data-scene-scale]')?.dataset.sceneScale);
  return v > 0 ? v : 1;
}
