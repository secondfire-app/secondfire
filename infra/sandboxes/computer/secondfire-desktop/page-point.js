// The X server reports physical pixels. Browser chrome uses logical pixels and
// the page ratio also includes zoom. Only trust a verified 2x display.
window.__secondfirePagePoint = (x, y, display, toolbarHeight) => {
  const {
    screen,
    screenX,
    screenY,
    outerWidth,
    outerHeight,
    innerWidth,
    innerHeight,
    visualViewport: viewport,
    devicePixelRatio: ratio,
  } = window;
  if (
    display?.[0] !== screen.width * 2 ||
    display?.[1] !== screen.height * 2 ||
    !document.hasFocus() ||
    viewport?.scale !== 1 ||
    viewport.offsetLeft !== 0 ||
    viewport.offsetTop !== 0 ||
    !Number.isFinite(screenX) ||
    !Number.isFinite(screenY)
  )
    return null;

  // Chromium's restored window has a four-DIP resize border on each side
  // and at the bottom. Reject other insets (e.g. a sidebar or docked tools).
  const inset = outerWidth * 2 - Math.round(innerWidth * ratio);
  const border = inset === 16 ? 8 : 0;
  const toolbar = outerHeight * 2 - Math.round(innerHeight * ratio) - border;
  if (
    inset !== border * 2 ||
    !Number.isFinite(toolbar) ||
    Math.abs(toolbar - toolbarHeight * 2) > 2
  )
    return null;
  const left = (x - screenX * 2 - border) / ratio;
  const top = (y - screenY * 2 - toolbar) / ratio;
  return {
    x: left,
    y: top,
    inside: left >= 0 && top >= 0 && left < innerWidth && top < innerHeight,
  };
};
