// 仅用于关闭插件后台临时打开的取关标签页
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'XTAG_CLOSE_SELF_TAB' && sender && sender.tab && typeof sender.tab.id === 'number') {
    chrome.tabs.remove(sender.tab.id).catch(() => {});
  }
});
