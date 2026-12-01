importScripts('config.js');

// Docks the adapter window beside a Chrome window. Popup windows cannot stay on top of their parent, so the
// parent is narrowed to make room instead of being overlapped. State lives in storage.session because the
// service worker is suspended when idle.
//   docks: { [parentId]: { panelId, side, width } }

const getDocks = async () => (await chrome.storage.session.get('docks')).docks || {};
const setDocks = docks => chrome.storage.session.set({ docks });

function findDock(docks, windowId) {
  for (const [parentId, dock] of Object.entries(docks)) {
    if (Number(parentId) === windowId) return { parentId: Number(parentId), dock, role: 'parent' };
    if (dock.panelId === windowId) return { parentId: Number(parentId), dock, role: 'panel' };
  }
  return null;
}

function layout(parent, dock) {
  const parentWidth = parent.width;
  const panelLeft = dock.side === 'right' ? parent.left + parent.width : parent.left - dock.width;
  return { top: parent.top, height: parent.height, left: panelLeft, width: dock.width, parentWidth };
}

async function openDock(parentId) {
  const cfg = await loadConfig();
  const parent = await chrome.windows.get(parentId);
  const dock = { side: cfg.anchorSide, width: cfg.windowWidth };
  // Narrow the parent first (un-maximizing it if needed) so there is room beside it.
  const newWidth = Math.max(parent.width - dock.width, 400);
  const parentBounds = {
    state: 'normal', top: parent.top, height: parent.height, width: newWidth,
    left: dock.side === 'right' ? parent.left : parent.left + parent.width - newWidth
  };
  await chrome.windows.update(parentId, parentBounds);
  const spot = layout({ ...parentBounds }, dock);
  const panel = await chrome.windows.create({
    url: chrome.runtime.getURL('panel.html'), type: 'popup', focused: true,
    top: spot.top, left: spot.left, width: spot.width, height: spot.height
  });
  const docks = await getDocks();
  docks[parentId] = { ...dock, panelId: panel.id };
  await setDocks(docks);
}

async function closeDock(parentId, { removePanel }) {
  const docks = await getDocks();
  const dock = docks[parentId];
  if (!dock) return;
  delete docks[parentId];
  await setDocks(docks);
  if (removePanel) {
    await chrome.windows.remove(dock.panelId).catch(() => {});
  }
  // Give the space back to the parent, if it is still around.
  const parent = await chrome.windows.get(parentId).catch(() => null);
  if (parent && parent.state === 'normal') {
    await chrome.windows.update(parentId, {
      width: parent.width + dock.width,
      left: dock.side === 'right' ? parent.left : parent.left - dock.width
    });
  }
}

chrome.action.onClicked.addListener(async tab => {
  const docks = await getDocks();
  if (docks[tab.windowId]) {
    await closeDock(tab.windowId, { removePanel: true });
  } else if (!findDock(docks, tab.windowId)) {
    await openDock(tab.windowId);
  }
});

chrome.windows.onRemoved.addListener(async windowId => {
  const hit = findDock(await getDocks(), windowId);
  if (!hit) return;
  // Closing either window closes the pair; a closed panel hands its space back to the parent.
  await closeDock(hit.parentId, { removePanel: hit.role === 'parent' });
});

chrome.windows.onBoundsChanged.addListener(async changed => {
  const docks = await getDocks();
  const hit = findDock(docks, changed.id);
  if (!hit) return;
  const { parentId, dock, role } = hit;
  const parent = await chrome.windows.get(parentId).catch(() => null);
  const panel = await chrome.windows.get(dock.panelId).catch(() => null);
  if (!parent || !panel) return;

  if (role === 'panel') {
    // The user resized the panel: remember the width and re-snap its edges to the parent.
    if (panel.state === 'normal' && panel.width !== dock.width) {
      dock.width = panel.width;
      await setDocks(docks);
    }
  }

  if (parent.state === 'minimized') {
    if (panel.state !== 'minimized') await chrome.windows.update(dock.panelId, { state: 'minimized' });
    return;
  }
  if (panel.state === 'minimized') {
    await chrome.windows.update(dock.panelId, { state: 'normal' });
  }
  if (parent.state !== 'normal') {
    // Maximizing the parent would hide the panel; undock back to a side-by-side layout instead.
    await chrome.windows.update(parentId, {
      state: 'normal', top: parent.top, height: parent.height, width: Math.max(parent.width - dock.width, 400),
      left: dock.side === 'right' ? parent.left : parent.left + dock.width
    });
    return;
  }
  const spot = layout(parent, dock);
  const same = panel.top === spot.top && panel.left === spot.left && panel.height === spot.height && panel.width === spot.width;
  if (!same) {
    await chrome.windows.update(dock.panelId, { top: spot.top, left: spot.left, height: spot.height, width: spot.width });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const cfg = await loadConfig();
  if (!cfg.autoOpen) return;
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  if (win) await openDock(win.id);
});
