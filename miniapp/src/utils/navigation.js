let relaunching = false;

const ROUTE_ALIASES = Object.freeze({
  'pages/home-v2/index': 'pages/home/index',
  'pages/home-v3/index': 'pages/home/index',
  'pages/home-v4/index': 'pages/home/index',
  'pages/order-create/index': 'pages/order-create-v2/index'
});

function resolvedUrl(url) {
  const raw = String(url || '');
  const [path, query = ''] = raw.split('?');
  const normalizedPath = path.replace(/^\//, '');
  const resolvedPath = ROUTE_ALIASES[normalizedPath] || normalizedPath;
  return resolvedPath ? `/${resolvedPath}${query ? `?${query}` : ''}` : '';
}

function normalizedRoute(url) {
  return resolvedUrl(url).replace(/^\//, '').split('?')[0];
}

export function currentPageRoute() {
  const pages = getCurrentPages();
  return pages[pages.length - 1]?.route || '';
}

export function safeReLaunch(url, delay = 30) {
  const targetUrl = resolvedUrl(url);
  const targetRoute = normalizedRoute(url);
  if (!targetRoute || currentPageRoute() === targetRoute || relaunching) {
    return Promise.resolve(false);
  }

  relaunching = true;
  return new Promise((resolve) => {
    setTimeout(() => {
      uni.reLaunch({
        url: targetUrl,
        success: () => resolve(true),
        fail: (error) => {
          console.error('page relaunch failed', {
            targetRoute,
            message: error?.errMsg || error?.message || 'reLaunch failed'
          });
          resolve(false);
        },
        complete: () => {
          setTimeout(() => { relaunching = false; }, 300);
        }
      });
    }, delay);
  });
}
