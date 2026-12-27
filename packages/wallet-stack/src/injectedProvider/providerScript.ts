import { APP_BUNDLE_ID, APP_NAME } from 'src/config'

/**
 * Builds the script that adds a wallet provider (EIP-1193 and EIP-6963) to dapp pages.
 *
 * The page can read and change everything in this script, so it must not contain secrets that
 * protect the wallet. The app checks each request on its own side. The token only tells the main
 * page apart from iframes of other sites, because the script runs in the main page only.
 */
export function getProviderScript({ token, uuid }: { token: string; uuid: string }) {
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="#1D2126"/><text x="48" y="66" font-family="sans-serif" font-size="52" font-weight="bold" text-anchor="middle" fill="#fff">${APP_NAME.charAt(0)}</text></svg>`
  const info = {
    uuid,
    name: APP_NAME,
    icon: `data:image/svg+xml,${encodeURIComponent(icon)}`,
    rdns: APP_BUNDLE_ID,
  }

  return `(function () {
  if (window.__injectedWalletReceive || !window.ReactNativeWebView) return;
  var bridge = window.ReactNativeWebView;
  // Ids must be unique per page load, or a late answer could resolve a request of the next page
  var idPrefix = Date.now() + '-' + Math.random() + '-';
  var nextId = 1;
  var pending = new Map();
  var listeners = {};

  var provider = {
    request: function (args) {
      return new Promise(function (resolve, reject) {
        var id = idPrefix + nextId++;
        pending.set(id, { resolve: resolve, reject: reject });
        bridge.postMessage(JSON.stringify({
          token: ${JSON.stringify(token)},
          id: id,
          method: args && args.method,
          params: args && args.params,
        }));
      });
    },
    on: function (event, listener) {
      listeners[event] = (listeners[event] || []).concat(listener);
      return provider;
    },
    removeListener: function (event, listener) {
      listeners[event] = (listeners[event] || []).filter(function (l) { return l !== listener; });
      return provider;
    },
  };

  Object.defineProperty(window, '__injectedWalletReceive', {
    value: function (message) {
      if (message.event) {
        (listeners[message.event] || []).forEach(function (listener) { listener(message.data); });
        return;
      }
      var request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) {
        request.reject(Object.assign(new Error(message.error.message), message.error));
      } else {
        request.resolve(message.result);
      }
    },
  });

  var detail = Object.freeze({ info: Object.freeze(${JSON.stringify(info)}), provider: provider });
  function announce() {
    window.dispatchEvent(new window.CustomEvent('eip6963:announceProvider', { detail: detail }));
  }
  window.ethereum = provider;
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
  window.dispatchEvent(new window.Event('ethereum#initialized'));
})();
true;`
}
