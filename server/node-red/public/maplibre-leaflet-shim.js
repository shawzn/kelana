/* MapLibre GL JS 3D Drop-in Adapter for Kelana */
(function () {
  if (!window.maplibregl) return;

  const toLngLat = (ll) => Array.isArray(ll) ? [Number(ll[1]), Number(ll[0])] : [Number(ll.lng ?? ll.lon), Number(ll.lat)];
  const toLatLngObj = (lngLat) => ({ lat: lngLat.lat, lng: lngLat.lng, lon: lngLat.lng });

  function circleToPolygon(center, radiusMeters, steps = 48) {
    const [lng, lat] = toLngLat(center);
    const coords = [];
    const dLat = radiusMeters / 111320;
    const dLng = radiusMeters / (111320 * Math.cos((lat * Math.PI) / 180));
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      coords.push([lng + Math.cos(a) * dLng, lat + Math.sin(a) * dLat]);
    }
    return [coords];
  }

  let uidCounter = 0;
  const nextId = (prefix) => `${prefix}_${++uidCounter}`;

  class ViewToggleControl {
    onAdd(map) {
      this._map = map;
      const wrap = document.createElement('div');
      wrap.className = 'maplibregl-ctrl maplibregl-ctrl-group kelana-3d-ctrl';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kelana-3d-toggle-btn is-3d';
      btn.title = 'Toggle Tampilan 3D / 2D';
      btn.textContent = '3D';
      btn.onclick = () => {
        const is3D = map.getPitch() > 10;
        map.easeTo({ pitch: is3D ? 0 : 52, bearing: is3D ? 0 : -16, duration: 550 });
        btn.textContent = is3D ? '2D' : '3D';
        btn.classList.toggle('is-3d', !is3D);
      };
      map.on('pitchend', () => {
        const active = map.getPitch() > 10;
        btn.textContent = active ? '3D' : '2D';
        btn.classList.toggle('is-3d', active);
      });
      wrap.appendChild(btn);
      this._container = wrap;
      return wrap;
    }
    onRemove() { this._container?.remove(); }
  }

  class MapShim {
    constructor(containerId, opts = {}) {
      this._el = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
      this._layers = new Set();
      this._readyQueue = [];
      this._loaded = false;

      this.gl = new maplibregl.Map({
        container: this._el,
        center: [112.7521, -7.2575],
        zoom: 12.5,
        pitch: 52,
        bearing: -16,
        maxPitch: 75,
        antialias: true,
        attributionControl: false,
        style: {
          version: 8,
          sources: {},
          layers: [{
            id: 'kelana-bg',
            type: 'background',
            paint: { 'background-color': document.documentElement.dataset.theme === 'dark' ? '#0b1120' : '#eef2f6' }
          }]
        }
      });

      this.gl.addControl(new ViewToggleControl(), 'bottom-right');
      if (opts.zoomControl !== false) {
        this.gl.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
      }

      this.gl.on('load', () => {
        this._loaded = true;
        this._ensure3DBuildings();
        while (this._readyQueue.length) this._readyQueue.shift()();
      });

      this.gl.on('style.load', () => {
        const isDark = document.documentElement.dataset.theme === 'dark';
        if (this.gl.getLayer('kelana-bg')) {
          this.gl.setPaintProperty('kelana-bg', 'background-color', isDark ? '#0b1120' : '#eef2f6');
        }
      });
    }

    _whenReady(fn) {
      if (this._loaded && this.gl.isStyleLoaded()) fn();
      else this._readyQueue.push(fn);
    }

    _ensure3DBuildings() {
      if (this.gl.getSource('openmaptiles-3d')) return;
      try {
        this.gl.addSource('openmaptiles-3d', {
          type: 'vector',
          url: 'https://tiles.openfreemap.org/planet'
        });
        this.gl.addLayer({
          id: 'kelana-3d-buildings',
          source: 'openmaptiles-3d',
          'source-layer': 'building',
          type: 'fill-extrusion',
          minzoom: 14.2,
          paint: {
            'fill-extrusion-color': [
              'interpolate', ['linear'], ['get', 'render_height'],
              0, '#94a3b8', 30, '#64748b', 80, '#475569'
            ],
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': 0.55
          }
        });
      } catch (_) { /* Tetap aman jika offline tanpa internet */ }
    }

    setView(center, zoom) {
      this.gl.jumpTo({ center: toLngLat(center), zoom: zoom ?? this.gl.getZoom(), pitch: 52, bearing: -16 });
      return this;
    }

    flyTo(center, zoom, opts = {}) {
      this.gl.flyTo({
        center: toLngLat(center),
        zoom: zoom ?? this.gl.getZoom(),
        pitch: Math.max(this.gl.getPitch(), 52),
        duration: (opts.duration || 0.65) * 1000
      });
      return this;
    }

    panTo(center) {
      this.gl.panTo(toLngLat(center));
      return this;
    }

    getZoom() { return this.gl.getZoom(); }
    getCenter() { return toLatLngObj(this.gl.getCenter()); }
    getBounds() {
      const b = this.gl.getBounds();
      return {
        contains: (ll) => {
          const [lng, lat] = toLngLat(ll);
          return lng >= b.getWest() && lng <= b.getEast() && lat >= b.getSouth() && lat <= b.getNorth();
        },
        getNorth: () => b.getNorth(),
        getSouth: () => b.getSouth(),
        getEast: () => b.getEast(),
        getWest: () => b.getWest()
      };
    }

    invalidateSize() {
      this.gl.resize();
      return this;
    }

    addLayer(layer) {
      if (layer && typeof layer._addTo === 'function') layer._addTo(this);
      this._layers.add(layer);
      return this;
    }

    removeLayer(layer) {
      if (layer && typeof layer._removeFrom === 'function') layer._removeFrom(this);
      this._layers.delete(layer);
      return this;
    }

    on(events, handler) {
      events.split(/\s+/).filter(Boolean).forEach((ev) => {
        if (ev === 'click') {
          this.gl.on('click', (e) => handler({ latlng: toLatLngObj(e.lngLat), originalEvent: e.originalEvent }));
        } else {
          this.gl.on(ev, handler);
        }
      });
      return this;
    }
  }

  class TileLayerShim {
    constructor(url, opts = {}) {
      this._url = url;
      this._opts = opts;
      this._id = nextId('raster');
      this._handlers = {};
    }
    on(ev, fn) { (this._handlers[ev] ||= []).push(fn); return this; }
    addTo(map) { map.addLayer(this); return this; }
    _addTo(map) {
      this._map = map;
      map._whenReady(() => {
        if (!this._map) return;
        const isDark = document.documentElement.dataset.theme === 'dark';
        if (map.gl.getLayer('kelana-bg')) {
          map.gl.setPaintProperty('kelana-bg', 'background-color', isDark ? '#0b1120' : '#eef2f6');
        }
        if (!map.gl.getSource(this._id)) {
          map.gl.addSource(this._id, {
            type: 'raster',
            tiles: [this._url],
            tileSize: 256,
            maxzoom: this._opts.maxZoom || 18
          });
          const beforeId = map.gl.getLayer('kelana-3d-buildings') ? 'kelana-3d-buildings' : undefined;
          map.gl.addLayer({
            id: this._id,
            type: 'raster',
            source: this._id,
            paint: { 'raster-fade-duration': 150 }
          }, beforeId);

          this._errListener = (e) => {
            if (e.sourceId === this._id && this._handlers.tileerror) {
              this._handlers.tileerror.forEach((fn) => fn(e));
            }
          };
          map.gl.on('error', this._errListener);
        }
      });
    }
    _removeFrom(map) {
      if (this._errListener) map.gl.off('error', this._errListener);
      if (map.gl.getLayer(this._id)) map.gl.removeLayer(this._id);
      if (map.gl.getSource(this._id)) map.gl.removeSource(this._id);
      this._map = null;
    }
  }

  class MarkerShim {
    constructor(latlng, opts = {}) {
      this._lngLat = toLngLat(latlng);
      this._opts = opts;
      this._handlers = {};
      this._el = this._buildElement(opts.icon);
      this._el.style.zIndex = String(opts.zIndexOffset || 100);
      this._glMarker = new maplibregl.Marker({
        element: this._el,
        draggable: Boolean(opts.draggable),
        pitchAlignment: 'viewport',
        rotationAlignment: 'viewport'
      }).setLngLat(this._lngLat);

      this._glMarker.on('dragend', () => {
        const ll = this._glMarker.getLngLat();
        this._lngLat = [ll.lng, ll.lat];
        (this._handlers.dragend || []).forEach((fn) => fn({ target: this }));
      });
    }
    _buildElement(icon) {
      const el = document.createElement('div');
      el.className = 'kelana-3d-marker-anchor';
      if (icon && icon.html) {
        el.innerHTML = icon.html;
        if (icon.className) el.classList.add(...icon.className.split(/\s+/).filter(Boolean));
      } else {
        el.innerHTML = '<span class="kelana-default-pin"></span>';
      }
      return el;
    }
    setLatLng(ll) {
      this._lngLat = toLngLat(ll);
      this._glMarker.setLngLat(this._lngLat);
      return this;
    }
    getLatLng() {
      const ll = this._glMarker.getLngLat();
      return { lat: ll.lat, lng: ll.lng, lon: ll.lng };
    }
    setIcon(icon) {
      if (icon && icon.html) this._el.innerHTML = icon.html;
      return this;
    }
    bindPopup(html) {
      this._popup = new maplibregl.Popup({ offset: 18, maxWidth: '280px' }).setHTML(html);
      this._glMarker.setPopup(this._popup);
      return this;
    }
    setPopupContent(html) {
      if (this._popup) this._popup.setHTML(html);
      return this;
    }
    on(ev, fn) {
      (this._handlers[ev] ||= []).push(fn);
      if (ev === 'click') this._el.addEventListener('click', (e) => { e.stopPropagation(); fn({ target: this }); });
      return this;
    }
    addTo(map) { map.addLayer(this); return this; }
    _addTo(map) { this._glMarker.addTo(map.gl); }
    _removeFrom() { this._glMarker.remove(); }
  }

  class VectorLayerShim {
    constructor(type, latlngs, opts = {}) {
      this._type = type;
      this._latlngs = latlngs;
      this._opts = opts;
      this._id = nextId('vec');
    }
    _geoJson() {
      if (this._type === 'line') {
        return { type: 'Feature', geometry: { type: 'LineString', coordinates: this._latlngs.map(toLngLat) } };
      }
      if (this._type === 'polygon') {
        const ring = this._latlngs.map(toLngLat);
        if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) ring.push(ring[0]);
        return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } };
      }
      if (this._type === 'circle') {
        return { type: 'Feature', geometry: { type: 'Polygon', coordinates: circleToPolygon(this._latlngs, this._opts.radius || 400) } };
      }
      return { type: 'Feature', geometry: { type: 'Point', coordinates: toLngLat(this._latlngs) } };
    }
    addTo(map) { map.addLayer(this); return this; }
    _addTo(map) {
      this._map = map;
      map._whenReady(() => {
        if (!this._map || map.gl.getSource(this._id)) return;
        map.gl.addSource(this._id, { type: 'geojson', data: this._geoJson() });
        const o = this._opts;

        if (this._type === 'line') {
          const paint = {
            'line-color': o.color || '#15803d',
            'line-width': o.weight || 4,
            'line-opacity': o.opacity ?? 0.9
          };
          if (o.dashArray) {
            paint['line-dasharray'] = String(o.dashArray).split(',').map((n) => Math.max(1, Number(n.trim()) / 3));
          }
          map.gl.addLayer({
            id: `${this._id}_ln`,
            type: 'line',
            source: this._id,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint
          });
        } else if (this._type === 'polygon' || this._type === 'circle') {
          map.gl.addLayer({
            id: `${this._id}_fill`,
            type: 'fill',
            source: this._id,
            paint: { 'fill-color': o.fillColor || o.color || '#ef4444', 'fill-opacity': o.fillOpacity ?? 0.14 }
          });
          map.gl.addLayer({
            id: `${this._id}_outline`,
            type: 'line',
            source: this._id,
            paint: { 'line-color': o.color || '#ef4444', 'line-width': o.weight || 1.6, 'line-opacity': 0.85 }
          });
        } else if (this._type === 'point') {
          map.gl.addLayer({
            id: `${this._id}_pt`,
            type: 'circle',
            source: this._id,
            paint: {
              'circle-radius': o.radius || 5,
              'circle-color': o.fillColor || '#15803d',
              'circle-stroke-width': o.weight || 1.5,
              'circle-stroke-color': o.color || '#ffffff'
            }
          });
        }
      });
    }
    _removeFrom(map) {
      ['_ln', '_fill', '_outline', '_pt'].forEach((s) => {
        if (map.gl.getLayer(this._id + s)) map.gl.removeLayer(this._id + s);
      });
      if (map.gl.getSource(this._id)) map.gl.removeSource(this._id);
      this._map = null;
    }
  }

  class LayerGroupShim {
    constructor(items = []) { this._items = new Set(items); }
    addLayer(l) { this._items.add(l); if (this._map) this._map.addLayer(l); return this; }
    removeLayer(l) { this._items.delete(l); if (this._map) this._map.removeLayer(l); return this; }
    clearLayers() { this._items.forEach((l) => { if (this._map) this._map.removeLayer(l); }); this._items.clear(); return this; }
    addTo(map) { map.addLayer(this); return this; }
    _addTo(map) { this._map = map; this._items.forEach((l) => map.addLayer(l)); }
    _removeFrom(map) { this._items.forEach((l) => map.removeLayer(l)); this._map = null; }
  }

  window.L = {
    map: (id, opts) => new MapShim(id, opts),
    tileLayer: (url, opts) => new TileLayerShim(url, opts),
    marker: (ll, opts) => new MarkerShim(ll, opts),
    circleMarker: (ll, opts) => new VectorLayerShim('point', ll, opts),
    polyline: (pts, opts) => new VectorLayerShim('line', pts, opts),
    polygon: (pts, opts) => new VectorLayerShim('polygon', pts, opts),
    circle: (ll, opts) => new VectorLayerShim('circle', ll, opts),
    layerGroup: (items) => new LayerGroupShim(items),
    divIcon: (opts) => opts,
    control: { zoom: () => ({ addTo: () => {} }) }
  };
})();
