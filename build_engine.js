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
      markers.push({ prefab: prefab, x: x, y: y, z: z, rot_y: rot_y, qx: qx, qy: qy, qz: qz, qw: qw });
    }
    var stem = (filename || '').replace(/\.rewind$/i, '');
    var slice_id = stem.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'rewind_slice';
    return { markers: markers, slice_id: slice_id, container_count: container_count };
  }
  function buildMarkers(raw) {
    var markers = [];
    for (var i = 0; i < raw.length; i++) {
      var m = raw[i];
      var mk = { id: 'p' + i, prefab: m.prefab, label: humanize(m.prefab), category: categorize(m.prefab), kind: classifyKind(m.prefab), lat: m.z, lng: m.x, y: m.y, rot_y: round3(m.rot_y) };
      if (isFinite(m.qx) && isFinite(m.qy) && isFinite(m.qz) && isFinite(m.qw)) { mk.qx = m.qx; mk.qy = m.qy; mk.qz = m.qz; mk.qw = m.qw; }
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
    for (var i = 0; i < 8; i++) bins.push({ bin_index: i, y_min: round2(lo + i * step), y_max: round2(lo + (i + 1) * step), label: 'Bin ' + (i + 1), count: 0, pct: 0 });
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
    var breakdown = {};
    mobs.forEach(function (m) {
      var p = m.prefab.toLowerCase(), entry = MOB_TABLE[p];
      if (!entry) { for (var i = 0; i < MOB_KEYS.length; i++) { if (p.indexOf(MOB_KEYS[i]) === 0) { entry = MOB_TABLE[MOB_KEYS[i]]; break; } } }
      if (!entry) entry = [100, 'hostile', false];
      var hp = entry[0], stance = entry[1], drops = entry[2];
      total_hp += hp;
      if (stance === 'hostile') { hostile_count++; hostile_hp += hp; } else neutral_count++;
      if (drops) goldMobs++;
      var key = p;
      if (!breakdown[key]) breakdown[key] = { prefab: p, count: 0, hp_each: hp, stance: stance, drops_gold: drops, total_hp: 0 };
      breakdown[key].count++;
      breakdown[key].total_hp += hp;
    });
    var bd = Object.keys(breakdown).map(function (k) { return breakdown[k]; }).sort(function (a, b) { return b.total_hp - a.total_hp; });
    var no_pickables = markers.some(function (m) { return m.prefab.toLowerCase().indexOf('pickable_') === 0; });
    return { total_mobs: mobs.length, hostile_count: hostile_count, neutral_count: neutral_count, total_hp: total_hp, hostile_hp: hostile_hp, breakdown: bd, rule_flags: { no_pickables: no_pickables, gold_dropping_mobs: goldMobs > 0, high_fps_zone_density: peak_zone_pieces >= 2500 } };
  }
  function computeValueProfile(markers) {
    var struct = markers.filter(function (m) { return m.kind === 'structure'; });
    var tiers = { 'Dvergr / Admin': { tier: 'Dvergr / Admin', score: 8, color: '#b794f4', count: 0, score_total: 0 }, 'Crystal': { tier: 'Crystal', score: 12, color: '#75c9f1', count: 0, score_total: 0 }, 'Black Marble': { tier: 'Black Marble', score: 10, color: '#94a3b8', count: 0, score_total: 0 }, 'Iron / Metal': { tier: 'Iron / Metal', score: 8, color: '#e8735b', count: 0, score_total: 0 }, 'Darkwood': { tier: 'Darkwood', score: 4, color: '#f6c453', count: 0, score_total: 0 }, 'Stone': { tier: 'Stone', score: 3, color: '#a8a29e', count: 0, score_total: 0 }, 'Wood': { tier: 'Wood', score: 1, color: '#d7a86e', count: 0, score_total: 0 } };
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
      tiers[tier].score_total += tiers[tier].score;
      total_score += tiers[tier].score;
    });
    var tierArr = Object.keys(tiers).map(function (k) { return tiers[k]; }).filter(function (t) { return t.count > 0; });
    return { total_score: total_score, tiers: tierArr, source_note: 'Scored from ' + struct.length + ' structure pieces.' };
  }
  function csvCell(s) { s = String(s); if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'; return s; }
  function buildExports(result, markers, materials, health, mob, value, footprint) {
    var topTier = value.tiers.length ? value.tiers[0].tier : 'Wood';
    var summary_tsv = 'Build\tStructure Pieces\tTotal Pieces\tSize (m)\tFPS Risk\tPeak Zone\tLights\tContainers\tMobs\tEst. Enemy HP\tEvent Rule Flags\tTop Tier\n' +
      [result.slice_id, health.structure_count, result.piece_count, footprint.width_m, health.fps_risk, health.peak_zone_pieces, health.light_emitter_count, result.container_count, mob.total_mobs, mob.total_hp, (mob.rule_flags.no_pickables ? 'no_pickables ' : '') + (mob.rule_flags.gold_dropping_mobs ? 'gold_dropping_mobs ' : '') + (mob.rule_flags.high_fps_zone_density ? 'high_fps_zone_density' : ''), topTier].join('\t');
    var rows = materials.map(function (m) { return { piece: m.prefab, category: m.kind === 'npc' ? 'Creature / NPC' : m.kind === 'world_vfx' ? 'World / VFX' : (value.tiers.filter(function (t) { return t.count > 0; })[0] ? m.category : m.category), tier: m.kind === 'npc' ? 'Creature / NPC' : m.kind === 'world_vfx' ? 'World / VFX' : m.category, count: m.count }; });
    var pieces_tsv = 'Piece\tCategory\tMaterial Tier\tCount\n' + rows.map(function (r) { return [r.piece, r.category, r.tier, r.count].join('\t'); }).join('\n');
    var pieces_csv = 'Piece,Category,Material Tier,Count\n' + rows.map(function (r) { return [csvCell(r.piece), csvCell(r.category), csvCell(r.tier), r.count].join(','); }).join('\n');
    var agent_prompt_md = '# Build Report: ' + result.slice_id + '\n\n- Pieces: ' + result.piece_count + ' (' + health.structure_count + ' structure, ' + health.npc_count + ' mobs, ' + health.world_vfx_count + ' VFX)\n- Footprint: ' + footprint.width_m + 'm x ' + footprint.depth_m + 'm, height ' + footprint.height_m + 'm\n- FPS risk: ' + health.fps_risk + ' (peak zone ' + health.peak_zone_pieces + ')\n- Containers: ' + result.container_count + '\n- Lights: ' + health.light_emitter_count + '\n- Enemy HP: ' + mob.total_hp + '\n- Top tier: ' + topTier + '\n\n## Top Materials\n' + rows.slice(0, 10).map(function (r) { return '- ' + r.piece + ': ' + r.count; }).join('\n');
    var sheets_formula_note = 'Click cell A1 in Google Sheets and press Ctrl+V / Cmd+V — columns split automatically.';
    return { summary_tsv: summary_tsv, pieces_tsv: pieces_tsv, pieces_csv: pieces_csv, agent_prompt_md: agent_prompt_md, sheets_formula_note: sheets_formula_note };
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
    var markers = buildMarkers(raw.markers);
    var footprint = computeFootprint(markers);
    var health = computeHealth(markers);
    var materials = computeMaterials(markers);
    var spectrum = computeSpectrum(markers);
    var elev = computeElevation(markers);
    var mob = computeMobProfile(markers, health.peak_zone_pieces);
    var value = computeValueProfile(markers);
    var result = { slice_id: raw.slice_id, piece_count: markers.length, unique_piece_types: materials.length, container_count: raw.container_count, structure_footprint: footprint, health: health, materials: materials, markers: markers, spectrum: spectrum, elevation_histogram: elev.histogram, elevation_bands: elev.bands, mob_profile: mob, value_profile: value, exports: null };
    result.exports = buildExports(result, markers, materials, health, mob, value, footprint);
    return result;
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
        dv.setInt32(pos, -1943636578, true); pos += 4; dv.setInt32(pos, 1, true); pos += 4;
        buf[pos++] = 0;
        buf[pos++] = 0;
        buf[pos++] = 0;
      }
    }
    return buf;
  }
  var BuildEngine = { parseBuildBytes: parseBuildBytes, classifyKind: classifyKind, categorize: categorize, humanize: humanize, getStableHashCode: getStableHashCode, serializeRewind: serializeRewind };
  if (typeof window !== 'undefined') window.BuildEngine = BuildEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = BuildEngine;
})();
