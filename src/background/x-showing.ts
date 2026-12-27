/** Is X on screen: the active tab of a window that is not minimized? */
export async function isXShowing(): Promise<boolean> {
  try {
    const [tabs, windows] = await Promise.all([
      chrome.tabs.query({
        active: true,
        url: [
          'https://x.com/*',
          'https://www.x.com/*',
          'https://twitter.com/*',
          'https://www.twitter.com/*',
        ],
      }),
      chrome.windows.getAll(),
    ])
    const minimized = new Set(
      windows.filter((row) => row.state === 'minimized').map((row) => row.id),
    )
    return tabs.some((tab) => !minimized.has(tab.windowId))
  } catch {
    return false
  }
}
