/* TEST FIXTURE ONLY. Served by the API when DEPLOY_ENV=test.
 * Mimics the small part of the Google Maps JavaScript API that ScarRide uses,
 * so end-to-end tests can exercise Profile G without calling Google. */
(function () {
  var src = (document.currentScript && document.currentScript.src) || '';
  var params = new URL(src, location.href).searchParams;
  if (params.get('key') === 'fail-auth') {
    setTimeout(function () {
      if (window.gm_authFailure) window.gm_authFailure();
    }, 20);
  }
  function FakeMap(el, opts) {
    this.el = el;
    var box = document.createElement('div');
    box.setAttribute('data-fake-google-map', 'true');
    box.setAttribute('data-region', params.get('region') || '');
    box.setAttribute('data-language', params.get('language') || '');
    box.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#e8eef5;color:#0f1b2d;font:600 14px system-ui';
    box.textContent =
      'Simulated Google map (test fixture) at ' +
      opts.center.lat.toFixed(3) +
      ', ' +
      opts.center.lng.toFixed(3);
    el.appendChild(box);
    this.listeners = {};
  }
  FakeMap.prototype.addListener = function (name, cb) {
    if (name === 'tilesloaded') setTimeout(cb, 10);
    return { remove: function () {} };
  };
  FakeMap.prototype.setOptions = function () {};
  FakeMap.prototype.fitBounds = function () {};
  function FakePolyline(opts) {
    this.map = null;
    this.setMap(opts.map || null);
  }
  FakePolyline.prototype.setMap = function (map) {
    if (this.map) this.map.el.setAttribute('data-fake-lines', String(--this.map.lines));
    this.map = map;
    if (map) {
      map.lines = (map.lines || 0) + 1;
      map.el.setAttribute('data-fake-lines', String(map.lines));
    }
  };
  window.google = window.google || {};
  window.google.maps = {
    importLibrary: function (name) {
      if (name === 'maps') return Promise.resolve({ Map: FakeMap, Polyline: FakePolyline });
      return Promise.resolve({});
    },
    ColorScheme: { LIGHT: 'LIGHT', DARK: 'DARK' },
  };
  var cb = params.get('callback');
  if (cb && typeof window[cb] === 'function') setTimeout(window[cb], 0);
})();
