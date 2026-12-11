(function () {
  'use strict';
  var CAT_COLORS = { 'Structure': '#d7a86e', 'Roofs & Beams': '#75c9f1', 'Containers': '#f6c453', 'Craft & Fire': '#e8735b', 'Portals & Decor': '#b794f4', 'Creatures & Other': '#68d391' };
  var COMPOUNDS = { woodwall: 'wood wall', woodiron: 'wood iron', decowall: 'deco wall', stepladder: 'step ladder', itemstand: 'item stand', blackmarble: 'black marble', blackforge: 'black forge', magetable: 'mage table', groundtorch: 'ground torch' };
  var MOB_TABLE = { dverger: [350, 'neutral', false], dvergermagefire: [300, 'neutral', false], dvergermageice: [300, 'neutral', false], dvergermagesupport: [300, 'neutral', false], dvergertest: [350, 'neutral', false], goblin: [175, 'hostile', true], goblinarcher: [175, 'hostile', true], goblinbrute: [800, 'hostile', true], goblinshaman: [100, 'hostile', true], seekerbrood: [20, 'hostile', false], seeker: [700, 'hostile', false], seekerbrute: [1500, 'hostile', false], tick: [50, 'hostile', false], hare: [10, 'neutral', false], hen: [10, 'neutral', false], troll: [600, 'hostile', true], lox: [1000, 'neutral', false], gjall: [1500, 'hostile', false], draugr: [100, 'hostile', false], skeleton: [40, 'hostile', false], greydwarf: [40, 'hostile', false] };
  var MOB_KEYS = Object.keys(MOB_TABLE);
  function round2(v) { return Math.round(v * 100) / 100; }
  function round3(v) { return Math.round(v * 1000) / 1000; }
  function classifyKind(prefab) {
    var p = (prefab || '').toLowerCase();
    if (p.indexOf('vfx_') === 0 || p.indexOf('cliff_') === 0 || p.indexOf('rock_') === 0 || p.indexOf('pickable_') === 0 || p === 'mistarea' || p === 'mistvolume' || p === 'locationproxy' || p.indexOf('mistlands') !== -1) return 'world_vfx';
    if ((p.indexOf('dverger') === 0 || p.indexOf('seeker') === 0 || p.indexOf('goblin') === 0 || p === 'tick' || p === 'hare' || p === 'hen' || p === 'lox' || p === 'troll' || p === 'gjall' || p === 'draugr' || p === 'skeleton' || p === 'greydwarf') && p !== 'dverger_demister') return 'npc';
    return 'structure';
  }
  function categorize(prefab) {
    var p = (prefab || '').toLowerCase();
    if (p.indexOf('chest') !== -1 || p.indexOf('barrel') !== -1 || p.indexOf('container') !== -1) return 'Containers';
    if (p.indexOf('roof') !== -1 || p.indexOf('beam') !== -1 || p.indexOf('pole') !== -1 || p.indexOf('arch') !== -1 || p.indexOf('rafter') !== -1) return 'Roofs & Beams';
    if (p.indexOf('floor') !== -1 || p.indexOf('wall') !== -1 || p.indexOf('stair') !== -1 || p.indexOf('ladder') !== -1 || p.indexOf('door') !== -1 || p.indexOf('gate') !== -1 || p.indexOf('bridge') !== -1 || p.indexOf('crystal') !== -1) return 'Structure';
    if (p.indexOf('workbench') !== -1 || p.indexOf('forge') !== -1 || p.indexOf('kiln') !== -1 || p.indexOf('smelter') !== -1 || p.indexOf('hearth') !== -1 || p.indexOf('fire') !== -1 || p.indexOf('brazier') !== -1 || p.indexOf('torch') !== -1 || p.indexOf('sconce') !== -1 || p.indexOf('cauldron') !== -1 || p.indexOf('oven') !== -1 || p.indexOf('artisan') !== -1 || p.indexOf('magetable') !== -1 || p.indexOf('stonecutter') !== -1) return 'Craft & Fire';
    if (p.indexOf('portal') !== -1 || p.indexOf('sign') !== -1 || p.indexOf('banner') !== -1 || p.indexOf('rug') !== -1 || p.indexOf('carpet') !== -1 || p.indexOf('bed') !== -1 || p.indexOf('chair') !== -1 || p.indexOf('table') !== -1 || p.indexOf('stool') !== -1 || p.indexOf('bench') !== -1 || p.indexOf('stand') !== -1 || p.indexOf('throne') !== -1 || p.indexOf('ward') !== -1 || p.indexOf('trophy') !== -1 || p.indexOf('deco') !== -1 || p.indexOf('lantern') !== -1 || p.indexOf('maypole') !== -1) return 'Portals & Decor';
    return 'Creatures & Other';
  }
  function humanize(prefab) {
    var p = (prefab || '').toLowerCase();
    if (p.indexOf('dvergrprops_') === 0) p = 'dvergr ' + p.slice(12);
    else if (p.indexOf('piece_') === 0) p = p.slice(6);
    p = p.replace(/_/g, ' ');
    var words = p.split(' ');
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (COMPOUNDS[w]) { words[i] = COMPOUNDS[w]; continue; }
      words[i] = w.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
    }
    var out = words.join(' ').split(' ').filter(function (w) { return w; });
    return out.map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
  }
  function parseBlueprint(u8, filename, prefabMap) {
    var text = new TextDecoder('utf-8').decode(u8);
    var lines = text.split(/\r?\n/);
    var name = '', creator = '', desc = '', pieces = [];
    var inPieces = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('#') === 0) {
        if (inPieces) break;
        if (line.indexOf('#Name:') === 0) name = line.slice(6).trim();
        else if (line.indexOf('#Creator:') === 0) creator = line.slice(9).trim();
        else if (line.indexOf('#Description:') === 0) desc = line.slice(13).trim();
        else if (line.indexOf('#Pieces') === 0) inPieces = true;
      } else if (inPieces) {
        var parts = line.split(';');
        if (parts.length < 5) continue;
        var prefab = parts[0].trim(), x = +parts[2], y = +parts[3], z = +parts[4];
        if (!prefab || isNaN(x) || isNaN(y) || isNaN(z)) continue;
        var rot_y = 0, qx = 0, qy = 0, qz = 0, qw = 1;
        if (parts.length >= 9) {
          var pqx = +parts[5], pqy = +parts[6], pqz = +parts[7], pqw = +parts[8];
          if (isFinite(pqx) && isFinite(pqy) && isFinite(pqz) && isFinite(pqw)) {
            qx = pqx; qy = pqy; qz = pqz; qw = pqw;
            rot_y = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz)) * 180 / Math.PI;
          }
        }
        pieces.push({ prefab: prefab, x: x, y: y, z: z, rot_y: rot_y, qx: qx, qy: qy, qz: qz, qw: qw });
      }
    }
    if (!inPieces || pieces.length === 0) throw new Error('No #Pieces found in blueprint');
    var container_count = 0;
    pieces.forEach(function (pc) { var lp = pc.prefab.toLowerCase(); if (lp.indexOf('chest') !== -1 || lp.indexOf('barrel') !== -1 || lp.indexOf('container') !== -1) container_count++; });
    var stem = (filename || '').replace(/\.[^.]*$/, '');
    return { markers: pieces, slice_id: name || stem || 'blueprint', container_count: container_count, creator: creator, description: desc };
  }
  function parseRewind(u8, filename, prefabMap) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var magic = dv.getInt32(0, true);
    if (magic !== 29) throw new Error('Not a rewind file (bad magic)');
    var count = dv.getInt32(4, true);
    if (!(0 < count && count <= 5000000)) throw new Error('Invalid rewind count');
    var pos = 20, markers = [], container_count = 0;
    for (var i = 0; i < count; i++) {
      var recStart = pos;
      if (u8.length - pos < 87) throw new Error('Truncated rewind');
      pos += 47;
      var prefabHash = dv.getInt32(pos, true); pos += 4;
      pos += 8;
      var x = dv.getFloat32(pos, true), y = dv.getFloat32(pos + 4, true), z = dv.getFloat32(pos + 8, true); pos += 12;
      var qx = dv.getFloat32(pos, true), qy = dv.getFloat32(pos + 4, true), qz = dv.getFloat32(pos + 8, true), qw = dv.getFloat32(pos + 12, true); pos += 16;
      var rot_y = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz)) * 180 / Math.PI;
      var hasItems = false;
      for (var p = 0; p < 7; p++) {
        if (pos >= u8.length) throw new Error('Truncated rewind');
        var n = u8[pos++];
        if (p === 0) { if (u8.length - pos < n * 8) throw new Error('Truncated rewind'); pos += n * 8; }
        else if (p === 1) { if (u8.length - pos < n * 16) throw new Error('Truncated rewind'); pos += n * 16; }
        else if (p === 2) { if (u8.length - pos < n * 20) throw new Error('Truncated rewind'); pos += n * 20; }
        else if (p === 3) { if (u8.length - pos < n * 8) throw new Error('Truncated rewind'); pos += n * 8; }
        else if (p === 4) { if (u8.length - pos < n * 12) throw new Error('Truncated rewind'); pos += n * 12; }
        else if (p === 5) {
          for (var s = 0; s < n; s++) {
            if (u8.length - pos < 4) throw new Error('Truncated rewind');
            var h = dv.getUint32(pos, true); pos += 4;
            var r = 0, sh = 0;
            while (true) { if (pos >= u8.length) throw new Error('Truncated rewind'); var b = u8[pos++]; r |= (b & 0x7f) << sh; if (!(b & 0x80)) break; sh += 7; if (sh > 35) throw new Error('Truncated rewind'); }
            if (!(r >= 0 && u8.length - pos >= r)) throw new Error('Truncated rewind');
            if (h === 3356102854) hasItems = true;
            pos += r;
          }
        } else if (p === 6) {
          for (var s2 = 0; s2 < n; s2++) {
            if (u8.length - pos < 8) throw new Error('Truncated rewind');
            pos += 4;
            var bl = dv.getInt32(pos, true); pos += 4;
            if (!(bl >= 0 && u8.length - pos >= bl)) throw new Error('Truncated rewind');
            pos += bl;
          }
        }
      }
      if (hasItems) container_count++;
      var prefab = (prefabMap && (prefabMap[prefabHash] || prefabMap[String(prefabHash)])) || ('hash_' + (prefabHash >>> 0).toString(16));
      markers.push({ prefab: prefab, x: x, y: y, z: z, rot_y: rot_y, qx: qx, qy: qy, qz: qz, qw: qw, _rawRewind: u8.slice(recStart, pos), _hasItems: hasItems });
    }
    var stem = (filename || '').replace(/\.rewind$/i, '');
    var slice_id = stem.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'rewind_slice';
    return { markers: markers, slice_id: slice_id, container_count: container_count, _rewindHeader: u8.slice(0, 20) };
  }
  function buildMarkers(raw) {
    var markers = [];
    for (var i = 0; i < raw.length; i++) {
      var m = raw[i];
      var mk = { id: 'p' + i, prefab: m.prefab, label: humanize(m.prefab), category: categorize(m.prefab), kind: classifyKind(m.prefab), lat: m.z != null ? m.z : m.lat, lng: m.x != null ? m.x : m.lng, y: m.y, rot_y: round3(m.rot_y || 0) };
      if (isFinite(m.qx) && isFinite(m.qy) && isFinite(m.qz) && isFinite(m.qw)) { mk.qx = m.qx; mk.qy = m.qy; mk.qz = m.qz; mk.qw = m.qw; }
      if (m._rawRewind) mk._rawRewind = m._rawRewind;
      if (m._hasItems) mk._hasItems = true;
      markers.push(mk);
    }
    return markers;
  }
  function computeFootprint(markers) {
    var struct = markers.filter(function (m) { return m.kind === 'structure'; });
    var src = struct.length ? struct : markers;
    if (!src.length) return { width_m: 0, depth_m: 0, height_m: 0, min_y: 0, max_y: 0, center_x: 0, center_z: 0 };
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    src.forEach(function (m) { if (m.lng < minX) minX = m.lng; if (m.lng > maxX) maxX = m.lng; if (m.y < minY) minY = m.y; if (m.y > maxY) maxY = m.y; if (m.lat < minZ) minZ = m.lat; if (m.lat > maxZ) maxZ = m.lat; });
    return { width_m: round2(maxX - minX), depth_m: round2(maxZ - minZ), height_m: round2(maxY - minY), min_y: round2(minY), max_y: round2(maxY), center_x: round2((minX + maxX) / 2), center_z: round2((minZ + maxZ) / 2) };
  }
  function computeHealth(markers) {
    var structure_count = 0, npc_count = 0, world_vfx_count = 0, light_emitter_count = 0, admin_prop_count = 0;
    var zones = {};
    markers.forEach(function (m) {
      var p = m.prefab.toLowerCase();
      if (m.kind === 'structure') structure_count++;
      else if (m.kind === 'npc') npc_count++;
      else world_vfx_count++;
      if (m.kind === 'structure' && (p.indexOf('torch') !== -1 || p.indexOf('sconce') !== -1 || p.indexOf('brazier') !== -1 || p.indexOf('hearth') !== -1 || p.indexOf('fire') !== -1 || p.indexOf('lantern') !== -1)) light_emitter_count++;
      if (p.indexOf('dvergrprops_') === 0 || p.indexOf('treasurechest_') === 0 || p.indexOf('piece_dvergr_') === 0) admin_prop_count++;
      var zk = Math.floor(m.lng / 64) + ',' + Math.floor(m.lat / 64);
      zones[zk] = (zones[zk] || 0) + 1;
    });
    var zones_touched = Object.keys(zones).length, peak_zone_pieces = 0;
    Object.keys(zones).forEach(function (k) { if (zones[k] > peak_zone_pieces) peak_zone_pieces = zones[k]; });
    var fps_risk = peak_zone_pieces >= 2500 ? 'High' : peak_zone_pieces >= 1000 ? 'Moderate' : 'Low';
    return { structure_count: structure_count, npc_count: npc_count, world_vfx_count: world_vfx_count, light_emitter_count: light_emitter_count, admin_prop_count: admin_prop_count, zones_touched: zones_touched, peak_zone_pieces: peak_zone_pieces, fps_risk: fps_risk };
  }
  function computeMaterials(markers) {
    var map = {};
    markers.forEach(function (m) {
      if (!map[m.prefab]) map[m.prefab] = { prefab: m.prefab, label: m.label, category: m.category, kind: m.kind, count: 0 };
      map[m.prefab].count++;
    });
    var arr = Object.keys(map).map(function (k) { return map[k]; });
    arr.sort(function (a, b) { return b.count - a.count || (a.prefab < b.prefab ? -1 : a.prefab > b.prefab ? 1 : 0); });
    return arr;
  }
  function computeSpectrum(markers) {
    var map = {};
    markers.forEach(function (m) {
      if (!map[m.category]) map[m.category] = { category: m.category, count: 0, color: CAT_COLORS[m.category] || '#8b95a5', top_prefabs: {} };
      map[m.category].count++;
      map[m.category].top_prefabs[m.prefab] = (map[m.category].top_prefabs[m.prefab] || 0) + 1;
    });
    var total = markers.length || 1;
    var arr = Object.keys(map).map(function (k) {
      var c = map[k];
      var tops = Object.keys(c.top_prefabs).map(function (k2) { return { prefab: k2, count: c.top_prefabs[k2] }; }).sort(function (a, b) { return b.count - a.count; }).slice(0, 5);
      return { category: c.category, count: c.count, pct: round2(c.count / total * 100), color: c.color, top_prefabs: tops };
    });
    arr.sort(function (a, b) { return b.count - a.count; });
    return arr;
  }
  function buildHistogram(ys) {
    if (!ys.length) return [];
    var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
    if (hi === lo) hi = lo + 1;
    var step = (hi - lo) / 8, bins = [];
    for (var i = 0; i < 8; i++) {
      var y0 = round2(lo + i * step), y1 = round2(lo + (i + 1) * step);
      bins.push({ bin_index: i, y_min: y0, y_max: y1, label: '≤' + Math.round(y1) + 'm', count: 0, pct: 0 });
    }
    ys.forEach(function (y) { var idx = Math.min(7, Math.floor((y - lo) / step)); bins[idx].count++; });
    bins.forEach(function (b) { b.pct = round2(b.count / ys.length * 100); });
    return bins;
  }
  function computeElevation(markers) {
    var struct = markers.filter(function (m) { return m.kind === 'structure'; });
    var ys = struct.map(function (m) { return m.y; }).sort(function (a, b) { return a - b; });
    var clusters = [], cur = [];
    ys.forEach(function (y, i) { if (i > 0 && y - ys[i - 1] > 300) { clusters.push(cur); cur = []; } cur.push(y); });
    if (cur.length) clusters.push(cur);
    if (!clusters.length) return { bands: [], histogram: [] };
    var primaryIdx = 0, maxLen = 0;
    clusters.forEach(function (c, i) { if (c.length > maxLen) { maxLen = c.length; primaryIdx = i; } });
    var skyCount = clusters.filter(function (c) { return c[0] >= 1000; }).length;
    var bands = clusters.map(function (c, i) {
      var lo = c[0], hi = c[c.length - 1];
      var label;
      if (lo >= 1000) label = skyCount > 1 ? 'Sky / Dungeon (' + Math.round(lo) + 'm)' : 'Sky / Dungeon';
      else if (hi <= -500) label = 'Underground';
      else label = (clusters.length === 1 || i === 0) ? 'Ground' : 'Level ' + (i + 1);
      return { id: 'band-' + i, label: label, y_min: round2(lo), y_max: round2(hi), height_m: round2(hi - lo), count: c.length, is_primary: i === primaryIdx, elevation_histogram: buildHistogram(c) };
    });
    return { bands: bands, histogram: bands[primaryIdx].elevation_histogram };
  }
  function computeMobProfile(markers, peak_zone_pieces) {
    var mobs = markers.filter(function (m) { return m.kind === 'npc'; });
    var total_hp = 0, hostile_hp = 0, hostile_count = 0, neutral_count = 0, goldMobs = 0;
    var breakdown = {}, goldPrefabs = {}, goldSamples = [], pickableCount = 0, pickablePrefabs = {}, pickableSamples = [];
    markers.forEach(function (m) {
      if (m.prefab.toLowerCase().indexOf('pickable_') === 0) {
        pickableCount++;
        pickablePrefabs[m.prefab] = (pickablePrefabs[m.prefab] || 0) + 1;
        if (pickableSamples.length < 5) pickableSamples.push({ prefab: m.prefab, label: m.label, x: Math.round(m.lng), y: Math.round(m.y), z: Math.round(m.lat) });
      }
    });
    mobs.forEach(function (m) {
      var p = m.prefab.toLowerCase(), entry = MOB_TABLE[p];
      if (!entry) { for (var i = 0; i < MOB_KEYS.length; i++) { if (p.indexOf(MOB_KEYS[i]) === 0) { entry = MOB_TABLE[MOB_KEYS[i]]; break; } } }
      if (!entry) entry = [100, 'hostile', false];
      var hp = entry[0], disp = entry[1], drops = entry[2];
      total_hp += hp;
      if (disp === 'hostile') { hostile_count++; hostile_hp += hp; } else neutral_count++;
      if (drops) {
        goldMobs++;
        goldPrefabs[m.prefab] = (goldPrefabs[m.prefab] || 0) + 1;
        if (goldSamples.length < 5) goldSamples.push({ prefab: m.prefab, label: m.label, x: Math.round(m.lng), y: Math.round(m.y), z: Math.round(m.lat) });
      }
      var key = m.prefab;
      if (!breakdown[key]) breakdown[key] = { prefab: m.prefab, label: humanize(m.prefab), count: 0, disposition: disp, base_hp: hp, est_hp: 0, total_hp: 0, drops_gold: drops };
      breakdown[key].count++;
      breakdown[key].total_hp += hp;
      breakdown[key].est_hp = breakdown[key].total_hp;
    });
    function topSummary(map) {
      return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 4).map(function (k) { return humanize(k) + ' ×' + map[k]; }).join(', ');
    }
    var bd = Object.keys(breakdown).map(function (k) { return breakdown[k]; }).sort(function (a, b) { return b.count - a.count || b.total_hp - a.total_hp; });
    var flags = [];
    if (pickableCount > 0) flags.push({ rule: 'no_pickables', severity: 'warn', label: 'Respawning pickables', message: pickableCount + ' respawning pickable(s) found (' + topSummary(pickablePrefabs) + ') — click to locate in 3D.', count: pickableCount, prefabs: Object.keys(pickablePrefabs), counts: pickablePrefabs, summary: topSummary(pickablePrefabs), samples: pickableSamples });
    if (goldMobs > 0) flags.push({ rule: 'gold_dropping_mobs', severity: 'warn', label: 'Gold-dropping mobs', message: goldMobs + ' gold-dropping mob(s) placed (' + topSummary(goldPrefabs) + ') — click to locate in 3D.', count: goldMobs, prefabs: Object.keys(goldPrefabs), counts: goldPrefabs, summary: topSummary(goldPrefabs), samples: goldSamples });
    if (peak_zone_pieces >= 2500) flags.push({ rule: 'high_fps_zone_density', severity: 'warn', label: 'High FPS zone density', message: 'Peak zone has ' + peak_zone_pieces + ' pieces (>= 2,500 High FPS risk threshold) — click to locate peak zone.', count: peak_zone_pieces, prefabs: ['zone_density'], summary: peak_zone_pieces + ' pcs/zone', samples: [] });
    return { total_mobs: mobs.length, hostile_count: hostile_count, neutral_count: neutral_count, total_hp: total_hp, hostile_hp: hostile_hp, breakdown: bd, rule_flags: flags };
  }
  function computeValueProfile(markers) {
    var struct = markers.filter(function (m) { return m.kind === 'structure'; });
    var tiers = { 'Dvergr / Admin': { tier: 'Dvergr / Admin', label: 'Dvergr / Admin', weight: 8, color: '#b794f4', count: 0, value_score: 0 }, 'Crystal': { tier: 'Crystal', label: 'Crystal', weight: 12, color: '#75c9f1', count: 0, value_score: 0 }, 'Black Marble': { tier: 'Black Marble', label: 'Black Marble', weight: 10, color: '#94a3b8', count: 0, value_score: 0 }, 'Iron / Metal': { tier: 'Iron / Metal', label: 'Iron / Metal', weight: 8, color: '#e8735b', count: 0, value_score: 0 }, 'Darkwood': { tier: 'Darkwood', label: 'Darkwood', weight: 4, color: '#f6c453', count: 0, value_score: 0 }, 'Stone': { tier: 'Stone', label: 'Stone', weight: 3, color: '#a8a29e', count: 0, value_score: 0 }, 'Wood': { tier: 'Wood', label: 'Wood', weight: 1, color: '#d7a86e', count: 0, value_score: 0 } };
    var total_score = 0;
    struct.forEach(function (m) {
      var p = m.prefab.toLowerCase(), tier;
      if (p.indexOf('dvergrprops_') === 0 || p.indexOf('piece_dvergr_') === 0 || p.indexOf('treasurechest_dvergr') === 0 || p === 'dverger_demister') tier = 'Dvergr / Admin';
      else if (p.indexOf('crystal') !== -1) tier = 'Crystal';
      else if (p.indexOf('blackmarble') !== -1 || p.indexOf('blackforge') !== -1 || p.indexOf('magetable') !== -1 || p.indexOf('hexagonal') !== -1 || p.indexOf('turret') !== -1) tier = 'Black Marble';
      else if (p.indexOf('iron') !== -1 || p.indexOf('forge') !== -1 || p.indexOf('blackmetal') !== -1 || p.indexOf('armorstand') !== -1 || p.indexOf('guard_stone') !== -1) tier = 'Iron / Metal';
      else if (p.indexOf('darkwood') !== -1) tier = 'Darkwood';
      else if (p.indexOf('stone') !== -1 || p.indexOf('hearth') !== -1) tier = 'Stone';
      else tier = 'Wood';
      tiers[tier].count++;
      tiers[tier].value_score += tiers[tier].weight;
      total_score += tiers[tier].weight;
    });
    var denomS = total_score || 1, denomC = struct.length || 1;
    var tierArr = Object.keys(tiers).map(function (k) {
      var t = tiers[k];
      t.pct_value = Math.round(t.value_score * 1000 / denomS) / 10;
      t.pct_count = Math.round(t.count * 1000 / denomC) / 10;
      return t;
    }).filter(function (t) { return t.count > 0; }).sort(function (a, b) { return b.value_score - a.value_score; });
    return { total_score: total_score, tiers: tierArr, source_note: 'Vanilla Valheim material tier estimate from ' + struct.length + ' structure pieces.' };
  }
  function csvCell(s) { s = String(s); if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'; return s; }
  function formatFootprint(footprint, bands) {
    if (bands && bands.length > 1) {
      var prim = bands.filter(function (b) { return b.is_primary; })[0] || bands[0];
      var rest = bands.filter(function (b) { return b !== prim; }).map(function (b) { return b.label + ' (' + b.count + ' pcs, ' + Math.round(b.height_m) + 'm)'; }).join(' + ');
      return footprint.width_m + 'x' + footprint.depth_m + 'x' + Math.round(prim.height_m) + 'm (' + prim.label + ') + ' + rest;
    }
    return footprint.width_m + 'x' + footprint.depth_m + 'x' + footprint.height_m + 'm';
  }
  function formatRuleLines(mob) {
    var flags = (mob && mob.rule_flags) || [];
    if (!flags.length) return ['- Event Rules: PASS (no respawning pickables, gold-dropping mobs, or >2,500/zone FPS spikes)'];
    var out = ['- Event Rules: NEEDS FIX (' + flags.length + ' warning' + (flags.length > 1 ? 's' : '') + ')'];
    flags.forEach(function (f) {
      var coords = (f.samples || []).slice(0, 3).map(function (s) { return s.label + ' @ (' + s.x + ', ' + s.y + ', ' + s.z + ')'; }).join('; ');
      out.push('  - ' + f.label + ' (' + f.count + '): ' + (f.summary || f.rule) + (coords ? ' | e.g. ' + coords : ''));
    });
    return out;
  }
  function buildMarkdown(result, materials, health, spectrum, footprint, mob, bands) {
    var groups = {};
    materials.forEach(function (m) { if (!groups[m.category]) groups[m.category] = { count: 0, items: [] }; groups[m.category].count += m.count; groups[m.category].items.push(m); });
    var bomLines = ['# Build Materials — ' + result.slice_id, '', '**Total pieces:** ' + result.piece_count + ' (' + result.unique_piece_types + ' types)'];
    Object.keys(groups).sort(function (a, b) { return groups[b].count - groups[a].count; }).forEach(function (cat) {
      bomLines.push('', '## ' + cat + ' (' + groups[cat].count + ')');
      groups[cat].items.forEach(function (it) { bomLines.push('- ' + it.label + ' x' + it.count); });
    });
    bomLines.push('', 'Containers: ' + result.container_count);
    var flags = (mob && mob.rule_flags) || [];
    var txLine = (result._transforms && result._transforms.length) ? ['- Workbench edits: ' + result._transforms.join(' · ')] : [];
    var hasObjFlag = flags.some(function (f) { return f.rule === 'no_pickables' || f.rule === 'gold_dropping_mobs'; });
    var hasFpsFlag = flags.some(function (f) { return f.rule === 'high_fps_zone_density'; });
    var nextStep = !flags.length ? 'Ready for event staging — drop .rewind or .blueprint into Valheim.'
      : (hasObjFlag && hasFpsFlag) ? 'Remove flagged pickables/gold mobs and reduce pieces in the >2,500/zone peak area, then re-export .rewind.'
      : hasObjFlag ? 'Strip or replace flagged pickables/gold mobs (or use Workbench Strip & Download .rewind), then re-check.'
      : 'Trim or shift pieces out of the >2,500/zone peak 64x64m area (click the flag in Q3 to highlight it in 3D).';
    var sumLines = [
      '# ' + result.slice_id + ' — Build Review Handoff', '',
      '- Structure: ' + health.structure_count.toLocaleString() + ' pieces (' + result.piece_count.toLocaleString() + ' total, ' + (mob ? mob.total_mobs : 0) + ' mobs / ' + (mob ? mob.total_hp : 0) + ' HP)',
      '- Footprint: ' + formatFootprint(footprint, bands),
      '- FPS risk: ' + health.fps_risk + ' (peak ' + health.peak_zone_pieces + '/zone) | Lights: ' + health.light_emitter_count + ' | Containers: ' + result.container_count
    ].concat(txLine, formatRuleLines(mob), [
      '- Next step: ' + nextStep,
      '', 'Top categories:'
    ]);
    spectrum.slice(0, 6).forEach(function (s) { sumLines.push('- ' + s.category + ': ' + s.count + ' (' + s.pct + '%)'); });
    return { bom_markdown: bomLines.join('\n'), summary_markdown: sumLines.join('\n') };
  }
  function buildExports(result, markers, materials, health, mob, value, footprint, bands) {
    var topTier = value.tiers.length ? value.tiers[0].tier : 'Wood';
    var flagStr = (mob.rule_flags || []).map(function (f) { return f.label + ' (' + f.count + ')'; }).join('; ') || 'PASS';
    var sizeStr = formatFootprint(footprint, bands);
    var summary_tsv = 'Build\tStructure Pieces\tTotal Pieces\tSize (m)\tFPS Risk\tPeak Zone\tLights\tContainers\tMobs\tEst. Enemy HP\tEvent Rule Flags\tTop Tier\n' +
      [result.slice_id, health.structure_count, result.piece_count, sizeStr, health.fps_risk, health.peak_zone_pieces, health.light_emitter_count, result.container_count, mob.total_mobs, mob.total_hp, flagStr, topTier].join('\t');
    var rows = materials.map(function (m) { return { piece: m.prefab, category: m.kind === 'npc' ? 'Creature / NPC' : m.kind === 'world_vfx' ? 'World / VFX' : m.category, tier: m.kind === 'npc' ? 'Creature / NPC' : m.kind === 'world_vfx' ? 'World / VFX' : m.category, count: m.count }; });
    var pieces_tsv = 'Piece\tCategory\tMaterial Tier\tCount\n' + rows.map(function (r) { return [r.piece, r.category, r.tier, r.count].join('\t'); }).join('\n');
    var pieces_csv = 'Piece,Category,Material Tier,Count\n' + rows.map(function (r) { return [csvCell(r.piece), csvCell(r.category), csvCell(r.tier), r.count].join(','); }).join('\n');
    var agent_prompt_md = '# Build Report: ' + result.slice_id + '\n\n- Pieces: ' + result.piece_count + ' (' + health.structure_count + ' structure, ' + health.npc_count + ' mobs, ' + health.world_vfx_count + ' VFX)\n- Footprint: ' + sizeStr + '\n- FPS risk: ' + health.fps_risk + ' (peak zone ' + health.peak_zone_pieces + ')\n- Containers: ' + result.container_count + '\n- Lights: ' + health.light_emitter_count + '\n- Enemy HP: ' + mob.total_hp + '\n' + formatRuleLines(mob).join('\n') + '\n- Top tier: ' + topTier + '\n\n## Top Materials\n' + rows.slice(0, 10).map(function (r) { return '- ' + r.piece + ': ' + r.count; }).join('\n');
    var sheets_formula_note = 'Click cell A1 in Google Sheets and press Ctrl+V / Cmd+V — columns split automatically.';
    return { summary_tsv: summary_tsv, pieces_tsv: pieces_tsv, pieces_csv: pieces_csv, agent_prompt_md: agent_prompt_md, sheets_formula_note: sheets_formula_note };
  }
  function analyzeMarkers(rawMarkers, sliceId, opts) {
    opts = opts || {};
    var markers = buildMarkers(rawMarkers);
    var cCount = opts.container_count != null ? opts.container_count : markers.filter(function (m) {
      if (m._hasItems) return true;
      var lp = m.prefab.toLowerCase(); return lp.indexOf('chest') !== -1 || lp.indexOf('barrel') !== -1 || lp.indexOf('container') !== -1;
    }).length;
    var footprint = computeFootprint(markers);
    var health = computeHealth(markers);
    var materials = computeMaterials(markers);
    var spectrum = computeSpectrum(markers);
    var elev = computeElevation(markers);
    var mob = computeMobProfile(markers, health.peak_zone_pieces);
    var value = computeValueProfile(markers);
    var result = { slice_id: sliceId || 'build', piece_count: markers.length, unique_piece_types: materials.length, container_count: cCount, structure_footprint: footprint, health: health, materials: materials, markers: markers, spectrum: spectrum, elevation_histogram: elev.histogram, elevation_bands: elev.bands, mob_profile: mob, value_profile: value, bom_markdown: '', summary_markdown: '', exports: null };
    if (opts._rewindHeader) result._rewindHeader = opts._rewindHeader;
    if (opts._transforms && opts._transforms.length) result._transforms = opts._transforms.slice();
    var md = buildMarkdown(result, materials, health, spectrum, footprint, mob, elev.bands);
    result.bom_markdown = md.bom_markdown;
    result.summary_markdown = md.summary_markdown;
    result.exports = buildExports(result, markers, materials, health, mob, value, footprint, elev.bands);
    return result;
  }
  function parseBuildBytes(input, filename, prefabMap) {
    var u8 = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
    if (!u8 || u8.length < 4) throw new Error('Empty or missing bytes');
    var raw;
    var isGzip = u8[0] === 0x1f && u8[1] === 0x8b;
    var isZip = u8[0] === 0x50 && u8[1] === 0x4b;
    var hasNull = false;
    var scan = Math.min(512, u8.length);
    for (var i = 0; i < scan; i++) { if (u8[i] === 0) { hasNull = true; break; } }
    var isBlueprint = false;
    if (!hasNull && !isGzip && !isZip) {
      var fn = (filename || '').toLowerCase();
      if (fn.indexOf('.blueprint') === fn.length - 10) isBlueprint = true;
      else {
        var head = new TextDecoder('utf-8').decode(u8.subarray(0, scan));
        if (head.indexOf('#Pieces') !== -1) isBlueprint = true;
      }
    }
    if (isBlueprint) raw = parseBlueprint(u8, filename, prefabMap);
    else if (u8.length >= 20) raw = parseRewind(u8, filename, prefabMap);
    else throw new Error('Unrecognized build format');
    return analyzeMarkers(raw.markers, raw.slice_id, { container_count: raw.container_count, _rewindHeader: raw._rewindHeader });
  }
  function getStableHashCode(str) {
    var s = String(str == null ? '' : str);
    var h1 = 5381, h2 = 5381;
    for (var i = 0; i < s.length; i += 2) {
      h1 = ((((h1 << 5) + h1) | 0) ^ s.charCodeAt(i)) | 0;
      if (i + 1 < s.length) h2 = ((((h2 << 5) + h2) | 0) ^ s.charCodeAt(i + 1)) | 0;
    }
    return (h1 + Math.imul(h2, 1566083941)) | 0;
  }
  function serializeRewind(markers, opts) {
    if (!Array.isArray(markers) || markers.length === 0) throw new Error('markers must not be empty');
    opts = opts || {};
    var offsetX = Number(opts.offsetX || 0);
    var offsetY = Number(opts.offsetY || 0);
    var offsetZ = Number(opts.offsetZ || 0);
    var noSupportWear = Boolean(opts.noSupportWear);
    var count = markers.length;
    if (markers.every(function (m) { return m._rawRewind instanceof Uint8Array && m._rawRewind.length >= 87; })) {
      var totalLen = 20;
      for (var k = 0; k < count; k++) totalLen += markers[k]._rawRewind.length;
      var lbuf = new Uint8Array(totalLen), ldv = new DataView(lbuf.buffer);
      if (opts.header instanceof Uint8Array && opts.header.length >= 20) lbuf.set(opts.header.subarray(0, 20), 0);
      else { ldv.setInt32(0, 29, true); ldv.setFloat32(8, offsetX, true); ldv.setFloat32(12, offsetY, true); ldv.setFloat32(16, offsetZ, true); }
      ldv.setInt32(4, count, true);
      var lpos = 20;
      for (var j = 0; j < count; j++) {
        var lm = markers[j], raw = lm._rawRewind;
        lbuf.set(raw, lpos);
        var lpx = Number(lm.x != null ? lm.x : (lm.lng != null ? lm.lng : 0));
        var lpy = Number(lm.y != null ? lm.y : 0);
        var lpz = Number(lm.z != null ? lm.z : (lm.lat != null ? lm.lat : 0));
        var lwx = offsetX + lpx, lwy = offsetY + lpy, lwz = offsetZ + lpz;
        ldv.setInt32(lpos + 51, Math.floor((lwx + 32) / 64), true);
        ldv.setInt32(lpos + 55, Math.floor((lwz + 32) / 64), true);
        ldv.setFloat32(lpos + 59, lwx, true); ldv.setFloat32(lpos + 63, lwy, true); ldv.setFloat32(lpos + 67, lwz, true);
        var lqx = isFinite(lm.qx) ? +lm.qx : 0, lqy = isFinite(lm.qy) ? +lm.qy : 0, lqz = isFinite(lm.qz) ? +lm.qz : 0, lqw = isFinite(lm.qw) ? +lm.qw : 1;
        var llen = Math.sqrt(lqx * lqx + lqy * lqy + lqz * lqz + lqw * lqw) || 1;
        ldv.setFloat32(lpos + 71, lqx / llen, true); ldv.setFloat32(lpos + 75, lqy / llen, true); ldv.setFloat32(lpos + 79, lqz / llen, true); ldv.setFloat32(lpos + 83, lqw / llen, true);
        lpos += raw.length;
      }
      return lbuf;
    }
    var recordSize = noSupportWear ? 118 : 94;
    var pkgLen = noSupportWear ? 102 : 78;
    var buf = new Uint8Array(20 + count * recordSize);
    var dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    var pos = 0;
    dv.setInt32(pos, 29, true); pos += 4;
    dv.setInt32(pos, count, true); pos += 4;
    dv.setFloat32(pos, offsetX, true); pos += 4;
    dv.setFloat32(pos, offsetY, true); pos += 4;
    dv.setFloat32(pos, offsetZ, true); pos += 4;
    for (var i = 0; i < count; i++) {
      var m = markers[i];
      var prefab = String(m.prefab || '');
      var prefabHash = /^hash_[0-9a-f]{1,8}$/i.test(prefab) ? (parseInt(prefab.slice(5), 16) | 0) : getStableHashCode(prefab);
      dv.setUint32(pos, 1, true); dv.setUint32(pos + 4, 0, true); pos += 8;
      dv.setUint32(pos, (i + 1) >>> 0, true); pos += 4;
      dv.setInt32(pos, pkgLen, true); pos += 4;
      dv.setUint32(pos, 0, true); pos += 4;
      dv.setUint32(pos, 1, true); pos += 4;
      buf[pos++] = 1;
      dv.setUint32(pos, 1, true); dv.setUint32(pos + 4, 0, true); pos += 8;
      dv.setUint32(pos, 1, true); dv.setUint32(pos + 4, 0, true); pos += 8;
      dv.setInt32(pos, 0, true); pos += 4;
      buf[pos++] = 2;
      buf[pos++] = 0;
      dv.setInt32(pos, prefabHash, true); pos += 4;
      var px = Number(m.x != null ? m.x : (m.lng != null ? m.lng : 0));
      var py = Number(m.y != null ? m.y : 0);
      var pz = Number(m.z != null ? m.z : (m.lat != null ? m.lat : 0));
      var wx = offsetX + px, wy = offsetY + py, wz = offsetZ + pz;
      dv.setInt32(pos, Math.floor((wx + 32) / 64), true); pos += 4;
      dv.setInt32(pos, Math.floor((wz + 32) / 64), true); pos += 4;
      dv.setFloat32(pos, wx, true); pos += 4;
      dv.setFloat32(pos, wy, true); pos += 4;
      dv.setFloat32(pos, wz, true); pos += 4;
      var qx, qy, qz, qw;
      if (m.qx != null && m.qy != null && m.qz != null && m.qw != null &&
          isFinite(m.qx) && isFinite(m.qy) && isFinite(m.qz) && isFinite(m.qw)) {
        qx = +m.qx; qy = +m.qy; qz = +m.qz; qw = +m.qw;
      } else {
        var rad = (Number(m.rot_y || 0) * Math.PI / 180) * 0.5;
        qx = 0; qy = Math.sin(rad); qz = 0; qw = Math.cos(rad);
      }
      var len = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
      var nx, ny, nz, nw;
      if (!(len > 1e-6)) { nx = 0; ny = 0; nz = 0; nw = 1; }
      else { nx = qx / len; ny = qy / len; nz = qz / len; nw = qw / len; }
      dv.setFloat32(pos, nx, true); pos += 4;
      dv.setFloat32(pos, ny, true); pos += 4;
      dv.setFloat32(pos, nz, true); pos += 4;
      dv.setFloat32(pos, nw, true); pos += 4;
      if (!noSupportWear) {
        pos += 7;
      } else {
        buf[pos++] = 0;
        buf[pos++] = 0;
        buf[pos++] = 0;
        buf[pos++] = 3;
        dv.setInt32(pos, -310439593, true); pos += 4; dv.setInt32(pos, 1, true); pos += 4;
        dv.setInt32(pos, 2128458598, true); pos += 4; dv.setInt32(pos, 1, true); pos += 4;
        dv.setInt32(pos, -1943636578, true); pos += 4; dv.setInt32(pos, 0, true); pos += 4;
        buf[pos++] = 0;
        buf[pos++] = 0;
        buf[pos++] = 0;
      }
    }
    return buf;
  }
  var BuildEngine = { parseBuildBytes: parseBuildBytes, analyzeMarkers: analyzeMarkers, classifyKind: classifyKind, categorize: categorize, humanize: humanize, getStableHashCode: getStableHashCode, serializeRewind: serializeRewind };
  if (typeof window !== 'undefined') window.BuildEngine = BuildEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = BuildEngine;
})();
