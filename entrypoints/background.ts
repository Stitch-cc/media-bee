import { browser } from 'wxt/browser';

const TEST_PAGE_PATH = '/test.html';

async function openOrFocusTestPage(): Promise<void> {
  const target = browser.runtime.getURL(TEST_PAGE_PATH);

  try {
    const existingTabs = await browser.tabs.query({ url: `${target}*` });
    const existingTab = existingTabs[0];

    if (existingTab?.id !== undefined) {
      await browser.tabs.update(existingTab.id, { active: true });
      if (existingTab.windowId !== undefined) {
        await browser.windows.update(existingTab.windowId, { focused: true });
      }
      return;
    }
  } catch (error) {
    console.warn('[media-bee] tabs.query failed, fallback to create tab', error);
  }

  await browser.tabs.create({ url: target, active: true });
}

export default defineBackground(() => {
  browser.action.onClicked.addListener(() => {
    void openOrFocusTestPage();
  });
});
