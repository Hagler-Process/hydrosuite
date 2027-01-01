const assert = require('assert');
const fs = require('fs');
const path = require('path');
const DeanRA = require('../dean-ra-select.js');

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/dean-ra-curves.json'), 'utf8'));

function pick(q, h, rpm) {
  return DeanRA.select(catalog, { q_gpm: q, h_ft: h, fluid: 'water', rpm: rpm || 3500 });
}

function findSize(result, size) {
  const hit = (result.selections || []).find(function (s) {
    return s.curve.size.replace(/\s+/g, '') === size.replace(/\s+/g, '');
  });
  assert.ok(hit, 'missing ' + size);
  return hit;
}

// Eighth-inch trim from D squared, between the two catalog lines.
{
  const r = pick(80, 130);
  const hit = findSize(r, '1 x 1.5 x 6');
  assert.strictEqual(hit.kind, 'trim');
  assert.deepStrictEqual(hit.between, [5.5, 6]);
  assert.ok(hit.diameter_in > 5.5 && hit.diameter_in < 6);
  const hd = DeanRA.affinityHead(hit.hLower, hit.hUpper, hit.lowerDiameter, hit.upperDiameter, hit.diameter_in);
  assert.ok(Math.abs(hd - hit.head_ft) < 1e-6);
  assert.ok(hit.head_ft + 1e-6 >= 130);
  const label = DeanRA.impellerLabel(hit);
  assert.strictEqual(label, DeanRA.formatDia(hit.diameter_in) + ' in');
  assert.ok(hit.efficiency_pct > 40);
  assert.ok(hit.pct_bep > 20 && hit.pct_bep < 150);
  assert.ok(hit.bhp > 0);
  assert.ok(hit.motor_hp >= hit.bhp);
  assert.ok(hit.bhp_end > 0);
  // The motor covers the maximum on the trim out to the runout limit, not the end of the curve.
  assert.ok(hit.motor_hp + 1e-9 >= hit.bhp_max);
  assert.ok(hit.bhp_max + 1e-9 >= hit.bhp);
}

// A duty above every line is not covered.
{
  const r = pick(40, 800);
  assert.strictEqual(r.covered, false);
  assert.strictEqual(r.pick, null);
}

// Do not run a line past its last point.
{
  const curve = catalog.curves.find(function (c) { return c.model === 'RA1060-A2' && c.rpm === 3500; });
  const six = curve.impellers.find(function (imp) { return imp.diameter_in === 6; });
  assert.strictEqual(DeanRA.headAt(six.points, 400), null);
  const r = pick(400, 100);
  assert.ok(r.selections.every(function (s) { return s.curve.model !== 'RA1060-A2'; }));
}

// Speed switch. 3500 does not return the 1750-only #2, and 1150 is only that sheet.
{
  const fast = pick(200, 150, 3500);
  assert.ok(fast.selections.every(function (s) { return s.curve.rpm === 3500; }));
  assert.ok(fast.selections.every(function (s) { return s.curve.model !== 'R40100-B2'; }));
  const slow = pick(500, 90, 1750);
  assert.strictEqual(slow.covered, true);
  assert.ok(slow.selections.every(function (s) { return s.curve.rpm === 1750; }));
  const verySlow = pick(400, 30, 1150);
  assert.ok(verySlow.selections.every(function (s) { return s.curve.model === 'R40100-B2' && s.curve.rpm === 1150; }));
  const speeds = {};
  catalog.curves.forEach(function (c) { speeds[c.rpm] = (speeds[c.rpm] || 0) + 1; });
  assert.strictEqual(speeds[3500], 12);
  assert.strictEqual(speeds[1750], 13);
  assert.strictEqual(speeds[1150], 1);
}

// Page 22 is the 100-450 ft scale. The 8 in line is near 240 ft at low flow, not the old 215.
{
  const curve = catalog.curves.find(function (c) { return c.model === 'R40100-A1' && c.rpm === 3500; });
  const eight = curve.impellers.find(function (imp) { return imp.diameter_in === 8; });
  const at = DeanRA.headAt(eight.points, 300);
  assert.ok(at.h > 230 && at.h < 250, '8 in at 300 gpm should sit near 240 ft, got ' + at.h);
  const ten = curve.impellers.find(function (imp) { return imp.diameter_in === 10; });
  const high = DeanRA.headAt(ten.points, 600);
  assert.ok(high.h > 400 && high.h < 420, '10 in at 600 gpm got ' + high.h);
}

// 4x6x8.5 is not offered below the 6.5 in line.
{
  const dias = DeanRA.offeredDiameters(catalog.curves.find(function (c) { return c.model === 'R4085-A1' && c.rpm === 3500; }));
  assert.strictEqual(dias[0], 6.5);
  assert.ok(dias.indexOf(5.5) < 0);
}

// Each stored fit falls and bows down, and stays near the reads it was fit to.
{
  catalog.curves.forEach(function (curve) {
    curve.impellers.forEach(function (imp) {
      const fit = imp.fit;
      assert.ok(fit, curve.model + ' missing fit');
      const q0 = fit.q0;
      const q1 = fit.q1;
      let prev = Infinity;
      let prevSlope = Infinity;
      for (let i = 0; i <= 24; i++) {
        const q = q0 + (q1 - q0) * i / 24;
        const h = DeanRA.evalFit(fit, q);
        const dq = (q1 - q0) / 48;
        const q2 = q + dq;
        const slope = q2 >= q1 - 1e-6
          ? prevSlope
          : (fit.pieces
            ? (DeanRA.evalFit(fit, q2) - h) / dq
            : fit.b + 2 * fit.c * q + 3 * (fit.d || 0) * q * q);
        assert.ok(h < prev, curve.model + ' ' + imp.diameter_in + ' not falling at ' + q);
        assert.ok(slope < 0.02, curve.model + ' ' + imp.diameter_in + ' slope');
        if (i > 0) assert.ok(slope <= prevSlope + 0.02, curve.model + ' ' + imp.diameter_in + ' not concave');
        prev = h;
        prevSlope = slope;
      }
      const samples = DeanRA.diameterSamples(curve, imp.diameter_in, 40);
      assert.ok(samples.length > 20);
    });
  });
}

// Every line falls, trims stay between the printed lines, and the name on screen is the frame.
{
  const shown = { 'RA1060-A2': 'RA2096', 'RA1080-A2': 'RA2096', 'RA1560-A2': 'RA2096', 'R1085-A2': 'RA3146', 'R1585-A2': 'RA3146', 'R2085-A2': 'RA3146', 'R3085-A1': 'RA3146', 'R4085-A1': 'RA3146', 'R15100-A2': 'RA3146', 'R20100-A2': 'RA3146', 'R30100-A1': 'RA3146', 'R40100-B2': 'RA3146', 'R40100-A1': 'RA3186' };
  catalog.curves.forEach(function (curve) {
    assert.strictEqual(DeanRA.powerFrame(curve), shown[curve.model]);
    const imps = curve.impellers.slice().sort(function (a, b) { return b.diameter_in - a.diameter_in; });
    imps.forEach(function (imp) {
      for (let i = 1; i < imp.points.length; i++) {
        assert.ok(imp.points[i].h_ft <= imp.points[i - 1].h_ft + 0.5, curve.model + ' ' + imp.diameter_in + ' rises');
      }
    });
  });
}

function sizeKey(hit) {
  return hit.curve.size.replace(/\s+/g, '');
}

// Rank is where the duty sits relative to BEP, not efficiency.
// Preferred (70-120%) first, then allowable (50-70% and 120-130%), then the rest.
// Inside a region, closer to 100% wins, and a gap left of BEP counts 1.5x.
// Efficiency only breaks a tie. Outside 20-150% of BEP is omitted.
{
  function duty(extra) {
    return DeanRA.select(catalog, Object.assign({
      q_gpm: 200, h_ft: 150, fluid: 'water', temp: 70, unit: 'F', rpm: 3500
    }, extra));
  }
  const rwa = duty({ service: 'rwa' });
  const ra = duty({ service: 'ra' });
  assert.deepStrictEqual(rwa.selections.map(sizeKey), ['2x3x8.5', '1.5x3x8.5', '3x4x8.5']);
  assert.deepStrictEqual(ra.selections.map(sizeKey), rwa.selections.map(sizeKey));
  const bySize = {};
  rwa.selections.forEach(function (hit) { bySize[sizeKey(hit)] = hit; });
  assert.strictEqual(bySize['2x3x8.5'].bep_zone, 'preferred');
  assert.ok(Math.abs(bySize['2x3x8.5'].pct_bep - 118.7) < 0.2);
  assert.strictEqual(bySize['1.5x3x8.5'].bep_zone, 'high');
  assert.ok(Math.abs(bySize['1.5x3x8.5'].pct_bep - 138.4) < 0.2);
  assert.strictEqual(bySize['3x4x8.5'].bep_zone, 'low');
  assert.ok(Math.abs(bySize['3x4x8.5'].pct_bep - 41.6) < 0.2);
  // 0.6 efficiency points used to put the far-left size ahead of 138% of BEP.
  assert.ok(bySize['3x4x8.5'].efficiency_pct - bySize['1.5x3x8.5'].efficiency_pct > 0.5);
  assert.ok(bySize['3x4x8.5'].efficiency_pct - bySize['1.5x3x8.5'].efficiency_pct < 1);
  rwa.selections.forEach(function (hit) {
    assert.ok(hit.pct_bep >= 20 && hit.pct_bep <= 150);
  });
  assert.ok(DeanRA.CATALOG_LIMIT_NOTE.indexOf('10 in') >= 0);
  assert.ok(DeanRA.VISCOSITY_NOTE.indexOf('70 SSU') >= 0);
  assert.ok(DeanRA.SHARED_CURVE_NOTE.indexOf('RA and RWA') >= 0);
  assert.ok(DeanRA.RANK_NOTE.indexOf('best efficiency') > 0);
  assert.ok(DeanRA.RANK_NOTE.indexOf('ordered by efficiency') < 0);

  // 100 gpm at 100 ft, Therminol 66 at 500 F, thermal-fluid service.
  // 123% of BEP (allowable, just right of preferred) ranks ahead of 58% of BEP
  // even though the low-flow size is much more efficient.
  const oil = DeanRA.select(catalog, {
    q_gpm: 100, h_ft: 100, fluid: 'therminol66', temp: 500, unit: 'F', rpm: 3500, service: 'ra'
  });
  assert.deepStrictEqual(oil.selections.map(sizeKey), ['1x1.5x6', '1x3x8.5', '1.5x3x6']);
  assert.strictEqual(oil.selections[0].bep_zone, 'preferred');
  assert.ok(Math.abs(oil.selections[0].pct_bep - 90.2) < 0.2);
  assert.strictEqual(oil.selections[1].bep_zone, 'allowable');
  assert.ok(oil.selections[1].pct_bep > 120 && oil.selections[1].pct_bep <= 130);
  assert.strictEqual(oil.selections[2].bep_zone, 'allowable');
  assert.ok(oil.selections[2].pct_bep < 70);
  assert.ok(oil.selections[2].efficiency_pct > oil.selections[1].efficiency_pct + 10);

  // 50 gpm at 60 ft, 50% ethylene glycol at 180 F, hot-water service.
  // The allowable seat stays ahead of the far-left seat.
  const glycol = DeanRA.select(catalog, {
    q_gpm: 50, h_ft: 60, fluid: 'eg50', temp: 180, unit: 'F', rpm: 3500, service: 'rwa'
  });
  assert.deepStrictEqual(glycol.selections.map(sizeKey), ['1x1.5x6', '1.5x3x6']);
  assert.strictEqual(glycol.selections[0].bep_zone, 'allowable');
  assert.ok(Math.abs(glycol.selections[0].pct_bep - 57.1) < 0.2);
  assert.strictEqual(glycol.selections[1].bep_zone, 'low');
  assert.ok(glycol.selections[1].pct_bep < 50);

  // The rule itself, apart from which sizes the catalog returns.
  function seat(pct, eff, size) {
    return { pct_bep: pct, efficiency_pct: eff, curve: { size: size, rpm: 3500, model: size } };
  }
  function ranks(list) {
    return list.slice().sort(DeanRA.compareSelections).map(function (hit) { return hit.curve.size; });
  }
  assert.deepStrictEqual(ranks([
    seat(41.6, 50.7, 'far-left'),
    seat(138.4, 50.1, 'right'),
    seat(118.7, 40, 'preferred')
  ]), ['preferred', 'right', 'far-left']);
  // Same step off BEP: slightly right beats slightly left, even at lower efficiency.
  assert.deepStrictEqual(ranks([
    seat(95, 70, 'left'),
    seat(105, 40, 'right')
  ]), ['right', 'left']);
  // Inside preferred, closer to 100% beats a more efficient size farther left.
  assert.deepStrictEqual(ranks([
    seat(78.4, 56.5, 'efficient'),
    seat(87.2, 49.4, 'closer')
  ]), ['closer', 'efficient']);
  // Equal percent of BEP: higher efficiency wins. A full tie follows size order.
  assert.deepStrictEqual(ranks([
    seat(100, 40, '2 x 3 x 8'),
    seat(100, 55, '1 x 2 x 6')
  ]), ['1 x 2 x 6', '2 x 3 x 8']);
  assert.deepStrictEqual(ranks([
    seat(100, 50, '2 x 3 x 8'),
    seat(100, 50, '1 x 2 x 6')
  ]), ['1 x 2 x 6', '2 x 3 x 8']);
  // A preferred edge still beats the allowable side of that edge.
  assert.ok(DeanRA.compareSelections(seat(70, 30, 'a'), seat(69.9, 80, 'b')) < 0);
  assert.ok(DeanRA.compareSelections(seat(120, 30, 'a'), seat(120.1, 80, 'b')) < 0);
  assert.ok(DeanRA.compareSelections(seat(50, 30, 'a'), seat(49.9, 80, 'b')) < 0);
  assert.ok(DeanRA.compareSelections(seat(130, 30, 'a'), seat(130.1, 80, 'b')) < 0);
  assert.ok(DeanRA.compareSelections(seat(100, 10, 'a'), seat(null, 90, 'b')) < 0);
}

// BHP carries specific gravity. NPSHr is absent when this speed was not tested, never a scaled number.
{
  const water = pick(200, 150);
  const oil = DeanRA.select(catalog, { q_gpm: 200, h_ft: 150, fluid: 'marlothermSH', temp: 500, unit: 'F', rpm: 3500 });
  assert.ok(oil.pick && oil.correction.sg > 0);
  assert.ok(Math.abs(oil.pick.bhp / water.pick.bhp - oil.correction.sg) < 0.02, 'fluid SG should scale power');
  const slow = catalog.curves.find(function (c) { return c.model === 'RA1060-A2' && c.rpm === 1750; });
  assert.ok(slow.npshr_fit && slow.npshr_fit.c1 > 0, '1750 NPSHr comes from the printed chart');
  assert.ok(DeanRA.npshrAt(slow, 40) > 2);
  const fast = catalog.curves.find(function (c) { return c.model === 'R40100-B2' && c.rpm === 1150; });
  assert.ok(fast.impellers.every(function (imp) { return imp.diameter_in >= 8; }));
}

// Hydraulic Institute correction is unchanged.
{
  const hi = DeanRA.hiPreliminary(440, 230, 120);
  assert.ok(Math.abs(hi.B - 5.70) < 0.02);
  assert.ok(Math.abs(hi.CQ - 0.934) < 0.002);
  const note = DeanRA.fluidNote('water');
  assert.strictEqual(note, 'Water at ambient is the reference these curves were drawn for.');
}

// Each size still links to its PumpResource page with the trim preselected.
{
  const pages = {
    'RA1060-A2': 'https://pumpresource.us/dean-ra2096-pump/',
    'RA1560-A2': 'https://pumpresource.us/dean-ra2096-pump/',
    'RA1080-A2': 'https://pumpresource.us/dean-ra2096-pump/',
    'R2085-A2': 'https://pumpresource.us/dean-ra3146-pump/',
    'R40100-B2': 'https://pumpresource.us/dean-ra3146-pump/',
    'R40100-A1': 'https://pumpresource.us/dean-ra3186-pump/'
  };
  Object.keys(pages).forEach(function (model) {
    const curve = catalog.curves.find(function (c) { return c.model === model && (model !== 'R40100-B2' || c.rpm === 1750); });
    let max = 0;
    curve.impellers.forEach(function (imp) { if (imp.diameter_in > max) max = imp.diameter_in; });
    const link = DeanRA.productLink(curve, max);
    assert.ok(link.href.indexOf(pages[model]) === 0, model);
    assert.strictEqual(link.trim, 'Full Sized Impeller (No Trim)');
    assert.ok(link.href.split('?')[0].toLowerCase().indexOf('rwa') < 0);
    assert.ok(link.href.indexOf('model=' + encodeURIComponent(DeanRA.powerFrame(curve))) > 0);
  });
  const two = catalog.curves.find(function (c) { return c.model === 'R2085-A2' && c.rpm === 3500; });
  const at = DeanRA.productLink(two, 7.375);
  assert.strictEqual(at.href, 'https://pumpresource.us/dean-ra3146-pump/?size=2x3x8.5&trim=7.375&model=RA3146');
  assert.strictEqual(DeanRA.productLink({ size: '1 x 2 x 11.5', frame: 'RA3146', impellers: [{ diameter_in: 11.5 }] }, 11.5), null);
}

// The fluid menu still matches the stored properties.
{
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const re = /<option value="([^"]+)"[^>]*>([^<]*)<\/option>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1] === 'custom') continue;
    const sg = /SG=([0-9.]+)/.exec(m[2]);
    const mu = /μ=([0-9.]+)/.exec(m[2]);
    if (!sg) continue;
    assert.strictEqual(DeanRA.fluids[m[1]].sg, Number(sg[1]));
    assert.strictEqual(DeanRA.fluids[m[1]].visc, Number(mu[1]));
  }
  const menu = html.slice(html.indexOf('id="sel-fluid"'), html.indexOf('</select>', html.indexOf('id="sel-fluid"')));
  const ids = [];
  const idRe = /<option value="([^"]+)"/g;
  while ((m = idRe.exec(menu))) ids.push(m[1]);
  assert.deepStrictEqual(ids, [
    'therminol55', 'therminol66', 'therminolVP1', 'dowthermA', 'dowthermQ', 'syltherm800', 'xlt', 'marlothermSH',
    'water', 'eg30', 'eg50', 'pg30', 'pg50', 'custom'
  ]);
  assert.ok(menu.indexOf('selected>Water</option>') > 0);
  assert.ok(menu.indexOf('Ethylene Glycol 30% (by volume)') > 0);
  assert.ok(menu.indexOf('Propylene Glycol 50% (by volume)') > 0);
  const thermalAt = menu.indexOf('Thermal / Heat Transfer Fluids');
  const waterAt = menu.indexOf('label="Water"');
  const glycolAt = menu.indexOf('Glycol / Antifreeze');
  const customAt = menu.indexOf('label="Custom"');
  assert.ok(thermalAt >= 0 && thermalAt < waterAt && waterAt < glycolAt && glycolAt < customAt);
  ['water60', 'water80', 'water180', 'condensate', 'seawater', 'mineralOil100', 'crude', 'hcl', 'ammonia', 'Hydrocarbons', 'Chemicals']
    .forEach(function (gone) { assert.ok(menu.indexOf(gone) < 0, gone); });
  assert.ok(html.indexOf('3500 rpm') > 0);
  // The speed menu is built from the catalog, so 1150 is not hard-coded in the page.
  assert.ok(html.indexOf('1150 rpm') < 0);
  assert.ok(html.indexOf('DeanRA.speeds(') > 0);
  assert.ok(html.indexOf('70 SSU') > 0);
  assert.ok(html.indexOf('id="sel-model"') > 0);
  assert.ok(html.indexOf('All models') > 0);
}

// A chosen frame lists only that model's sizes, in the same duty-position order.
// At 100 gpm / 240 ft the closer preferred seat (87% of BEP) ranks ahead of
// the more efficient 78% seat.
{
  const all = pick(100, 240);
  assert.deepStrictEqual(all.selections.map(sizeKey), ['1x3x8.5', '1x1.5x8', '1.5x3x10', '1.5x3x8.5', '2x3x8.5', '2x3x10']);
  assert.strictEqual(all.pick.curve.size.replace(/\s+/g, ''), '1x3x8.5');
  assert.strictEqual(DeanRA.powerFrame(all.pick.curve), 'RA3146');
  assert.ok(all.selections[0].pct_bep > all.selections[1].pct_bep);
  assert.ok(all.selections[1].efficiency_pct > all.selections[0].efficiency_pct);
  assert.strictEqual(all.selections[0].bep_zone, 'preferred');
  assert.strictEqual(all.selections[1].bep_zone, 'preferred');
  const framed = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, frame: 'RA3146' });
  const expected = all.selections.filter(function (s) { return s.curve.frame === 'RA3146'; });
  assert.ok(expected.length > 1);
  assert.strictEqual(framed.selections.length, expected.length);
  framed.selections.forEach(function (hit, i) {
    assert.strictEqual(hit.curve.frame, 'RA3146');
    assert.strictEqual(hit.curve.model, expected[i].curve.model);
  });
  assert.deepStrictEqual(framed.selections.map(sizeKey), ['1x3x8.5', '1.5x3x10', '1.5x3x8.5', '2x3x8.5', '2x3x10']);
  const same = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, frame: '' });
  assert.strictEqual(same.selections.length, all.selections.length);
  const miss = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, frame: 'RA3186' });
  assert.strictEqual(miss.covered, false);
  assert.strictEqual(miss.pick, null);
  assert.deepStrictEqual(DeanRA.frames(catalog), ['RA2096', 'RA3146', 'RA3186', 'RA3246']);
  assert.deepStrictEqual(DeanRA.frames(catalog, 'rwa'), ['RWA2096', 'RWA4166', 'RWA4206']);
  assert.deepStrictEqual(DeanRA.frames(catalog, 'hot-water'), ['RWA2096', 'RWA4166', 'RWA4206']);
}

// RWA uses the same impeller points as the RA size. The series name changes.
{
  const ra = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, service: 'ra' });
  const rwa = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, service: 'rwa' });
  assert.strictEqual(rwa.selections.length, ra.selections.length);
  assert.ok(rwa.selections.length > 1);
  rwa.selections.forEach(function (hit, i) {
    const other = ra.selections[i];
    assert.strictEqual(hit.curve.series, 'RWA');
    assert.strictEqual(other.curve.series, 'RA');
    assert.ok(/^RWA/.test(hit.curve.frame));
    assert.ok(/^RA/.test(other.curve.frame));
    assert.strictEqual(hit.curve.size, other.curve.size);
    assert.strictEqual(hit.curve.model, other.curve.model);
    assert.strictEqual(hit.diameter_in, other.diameter_in);
    assert.strictEqual(hit.curve.impellers, other.curve.impellers);
    const raw = catalog.curves.find(function (curve) {
      return curve.model === hit.curve.model && curve.rpm === hit.curve.rpm;
    });
    assert.strictEqual(hit.curve.impellers, raw.impellers);
    const link = DeanRA.productLink(hit.curve, hit.diameter_in);
    assert.ok(link.href.indexOf('dean-' + hit.curve.frame.toLowerCase() + '-pump/') === 0 || link.href.indexOf('/dean-' + hit.curve.frame.toLowerCase() + '-pump/') > 0);
    assert.ok(link.href.indexOf('model=' + encodeURIComponent(hit.curve.frame)) > 0);
    assert.ok(link.href.toLowerCase().indexOf('rwa') > 0);
  });
  const thermal = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, service: 'thermal' });
  assert.strictEqual(thermal.selections.length, ra.selections.length);
  assert.strictEqual(thermal.pick.curve.frame, ra.pick.curve.frame);
  assert.strictEqual(thermal.pick.curve.size, ra.pick.curve.size);
  assert.strictEqual(thermal.pick.curve.frame, 'RA3146');
}

// Every line falls and bows down. A larger trim stays above a smaller one.
// Each stored fit passes within 2 ft of Cody's printed heads, and it stops
// at the last of those heads.
{
  catalog.curves.forEach(function (curve) {
    const offered = DeanRA.offeredDiameters(curve);
    const lines = offered.map(function (dia) {
      return { dia: dia, samples: DeanRA.diameterSamples(curve, dia, 48) };
    }).filter(function (line) { return line.samples.length > 2; });
    lines.forEach(function (line) {
      for (let i = 1; i < line.samples.length; i++) {
        assert.ok(line.samples[i].h < line.samples[i - 1].h - 1e-6, curve.model + ' ' + line.dia + ' rises');
        if (i > 1) {
          const d2 = line.samples[i].h - 2 * line.samples[i - 1].h + line.samples[i - 2].h;
          assert.ok(d2 <= 0.2, curve.model + ' ' + line.dia + ' bows up at sample ' + i);
        }
      }
    });
    for (let i = 0; i < lines.length - 1; i++) {
      const lower = lines[i];
      const upper = lines[i + 1];
      lower.samples.forEach(function (pt) {
        let hi = null;
        for (let k = 0; k < upper.samples.length - 1; k++) {
          const a = upper.samples[k];
          const b = upper.samples[k + 1];
          if (pt.q + 1e-6 >= a.q && pt.q <= b.q + 1e-6) {
            const t = (pt.q - a.q) / (b.q - a.q || 1);
            hi = a.h + t * (b.h - a.h);
            break;
          }
        }
        if (hi == null) return;
        assert.ok(pt.h <= hi + 0.5, curve.size + ' ' + curve.rpm + ' ' + lower.dia + ' crosses ' + upper.dia + ' at ' + pt.q.toFixed(0));
      });
    }
  });

  const anchors = JSON.parse(fs.readFileSync(path.join(__dirname, 'cody-anchors.json'), 'utf8'));
  anchors.forEach(function (row) {
    const curve = catalog.curves.find(function (c) { return c.model === row.model && c.rpm === row.rpm; });
    const imp = curve.impellers.find(function (item) { return Math.abs(item.diameter_in - row.diameter_in) < 1e-6; });
    assert.ok(row.q_gpm <= imp.fit.q1 + 0.2 && row.q_gpm >= imp.fit.q0 - 0.2, row.model + ' extrapolated');
    const h = DeanRA.evalFit(imp.fit, row.q_gpm);
    const err = h - row.h_ft;
    assert.ok(Math.abs(err) <= 2, row.model + ' ' + row.rpm + ' ' + row.diameter_in + ' @ ' + row.q_gpm + ' is ' + err.toFixed(2) + ' ft off');
  });

  const slow = catalog.curves.find(function (c) { return c.model === 'R40100-B2' && c.rpm === 1150; });
  assert.deepStrictEqual(slow.impellers.map(function (imp) { return imp.diameter_in; }), [10, 9, 8]);
  const nine = slow.impellers.find(function (imp) { return imp.diameter_in === 9; });
  const eight = slow.impellers.find(function (imp) { return imp.diameter_in === 8; });
  assert.ok(Math.abs(nine.fit.q1 - 805) < 1);
  assert.ok(Math.abs(eight.fit.q1 - 640) < 1);
  assert.strictEqual(DeanRA.headAt(nine.points, 900), null);
  const at775 = DeanRA.npshrAt(slow, 775);
  assert.ok(at775 > 6 && at775 < 9, '1150 NPSHr at 775 gpm got ' + at775);
  assert.strictEqual(DeanRA.npshrAt(slow, 200), null);
  assert.strictEqual(DeanRA.npshrAt(slow, 1200), null);
}

// Store package price: motor frame picks the formed-steel baseplate and the coupling.
{
  const prices = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/dean-ra-prices.json'), 'utf8'));
  const ra3146 = prices.products.find(function (p) { return p.url.indexOf('dean-ra3146-pump') >= 0; });
  const curve = catalog.curves.find(function (c) {
    return c.frame === 'RA3146' && c.rpm === 3500 && c.size.replace(/\s+/g, '') === '3x4x8.5';
  });
  const full = curve.impellers.reduce(function (max, imp) { return Math.max(max, imp.diameter_in); }, 0);
  const quote = DeanRA.packageQuote(prices, curve, full, 50, 3500);
  assert.strictEqual(quote.frame, '326TS');
  assert.ok(/Economy Steel 326TS/.test(quote.baseplate));
  assert.ok(!/drip/i.test(quote.baseplate));
  assert.ok(/Dodge D-Flex Spacer\/Coupling 326TS/.test(quote.coupling));
  const byName = {};
  quote.lines.forEach(function (line) { byName[line.name] = line; });
  assert.strictEqual(byName.Pump.amount, ra3146.sizes['3x4x8.5']);
  assert.strictEqual(byName.Trim, undefined);
  assert.strictEqual(byName.Motor.amount, 7394);
  assert.strictEqual(byName.Baseplate.amount, 2070);
  assert.strictEqual(byName.Coupling.amount, 699.77);
  assert.strictEqual(quote.total, 13102 + 7394 + 2070 + 699.77);
  const ra3246 = prices.products.find(function (p) { return p.url.indexOf('dean-ra3246-pump') >= 0; });
  assert.strictEqual(ra3246.trim_adder_usd, 155);
  const wide = {
    frame: 'RA3246',
    size: '6 x 8 x 15.5',
    rpm: 1750,
    impellers: [{ diameter_in: 15.5 }, { diameter_in: 15 }]
  };
  const trimmed = DeanRA.packageQuote(prices, wide, 15, 50, 1750);
  const trimLine = trimmed.lines.find(function (line) { return line.name === 'Trim'; });
  assert.strictEqual(trimLine.amount, 155);
  assert.strictEqual(trimmed.frame, '326T');

  // Full diameter is not a trim, so it adds $0. A smaller diameter is a trim.
  function trimAmount(quote) {
    const line = quote.lines.find(function (row) { return row.name === 'Trim'; });
    return line ? line.amount : 0;
  }
  const full3246 = DeanRA.packageQuote(prices, wide, 15.5, 50, 1750);
  assert.strictEqual(trimAmount(full3246), 0);
  assert.ok(!full3246.lines.some(function (line) { return line.name === 'Trim'; }));
  const ten = catalog.curves.find(function (c) {
    return c.frame === 'RA3146' && c.rpm === 3500 && c.size.replace(/\s+/g, '') === '1.5x3x10';
  });
  assert.ok(ten);
  assert.strictEqual(trimAmount(DeanRA.packageQuote(prices, ten, 10, 50, 3500)), 0);
  assert.strictEqual(trimAmount(DeanRA.packageQuote(prices, ten, 8.5, 50, 3500)), 155);
  const eightFive = catalog.curves.find(function (c) {
    return c.frame === 'RA3146' && c.rpm === 3500 && c.size.replace(/\s+/g, '') === '1x3x8.5';
  });
  assert.ok(eightFive);
  assert.strictEqual(trimAmount(DeanRA.packageQuote(prices, eightFive, 8.5, 50, 3500)), 0);
  catalog.curves.forEach(function (curve) {
    const fullDia = curve.impellers.reduce(function (max, imp) { return Math.max(max, imp.diameter_in); }, 0);
    const fullQuote = DeanRA.packageQuote(prices, curve, fullDia, 15, curve.rpm);
    assert.strictEqual(trimAmount(fullQuote), 0, curve.frame + ' ' + curve.size + ' full');
    assert.ok(!fullQuote.lines.some(function (line) { return line.name === 'Trim'; }));
    const smaller = Math.round((fullDia - 0.125) * 1000) / 1000;
    assert.strictEqual(trimAmount(DeanRA.packageQuote(prices, curve, smaller, 15, curve.rpm)), 155, curve.frame + ' ' + curve.size + ' trim');
  });
  const duty = pick(100, 240);
  const shownHit = findSize(duty, '1 x 1.5 x 8');
  const shown = DeanRA.packageQuote(prices, shownHit.curve, shownHit.diameter_in, shownHit.motor_hp, 3500);
  assert.strictEqual(shown.frame, '254T');
  assert.ok(/Formed Steel/.test(shown.baseplate));
  assert.strictEqual(shown.coupling, 'Included with pump');
  var shownCoupling = shown.lines.find(function (line) { return line.name === 'Coupling'; });
  assert.strictEqual(shownCoupling.included, true);
  assert.strictEqual(shownCoupling.amount, 0);
  assert.strictEqual(shown.total, 8428 + 155 + 2409 + 1169);
  const only = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, frame: 'RA3146' });
  const priced = DeanRA.packageQuote(prices, only.pick.curve, only.pick.diameter_in, only.pick.motor_hp, 3500);
  assert.strictEqual(priced.frame, '254T');
  assert.ok(/Economy Steel 254T/.test(priced.baseplate));
  assert.ok(/254T/.test(priced.coupling));
  assert.strictEqual(priced.total, 10960 + 155 + 2409 + 1619 + 535.57);
  [duty.selections, only.selections].forEach(function (list) {
    assert.ok(list.length > 1);
    const seen = {};
    list.forEach(function (hit) {
      const own = DeanRA.packageQuote(prices, hit.curve, hit.diameter_in, hit.motor_hp, hit.curve.rpm);
      const names = own.lines.map(function (line) { return line.name; });
      assert.ok(names.indexOf('Pump') >= 0 && names.indexOf('Motor') >= 0);
      assert.ok(names.indexOf('Baseplate') >= 0 && names.indexOf('Coupling') >= 0);
      const pump = own.lines.find(function (line) { return line.name === 'Pump'; });
      assert.strictEqual(pump.detail, hit.curve.size);
      const motor = own.lines.find(function (line) { return line.name === 'Motor'; });
      assert.ok(motor.detail.indexOf(String(hit.motor_hp) + ' hp') >= 0);
      assert.ok(motor.detail.indexOf('rpm') >= 0);
      if (own.frame) assert.ok(motor.detail.indexOf(own.frame) >= 0);
      const key = hit.curve.model + '@' + hit.diameter_in;
      assert.ok(!seen[key], key);
      seen[key] = pump.amount;
    });
  });
  const page = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  function sizeKey(size) {
    const raw = String(size || '').replace(/×/g, 'x');
    const hash = raw.indexOf('#');
    const body = (hash >= 0 ? raw.slice(0, hash) : raw).replace(/\s+/g, '');
    const mark = hash >= 0 ? raw.slice(hash + 1).replace(/\s+/g, '') : '';
    return mark ? body + ' #' + mark : body;
  }
  function productFor(frame) {
    return prices.products.find(function (item) {
      return item.url.toLowerCase().indexOf('dean-' + frame.toLowerCase() + '-pump') >= 0;
    });
  }
  const hot = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'water', rpm: 3500, service: 'rwa' });
  const hotHit = findSize(hot, '1 x 1.5 x 8');
  assert.strictEqual(hotHit.curve.frame, 'RWA2096');
  const hotQuote = DeanRA.packageQuote(prices, hotHit.curve, hotHit.diameter_in, hotHit.motor_hp, 3500);
  const hotPump = hotQuote.lines.find(function (line) { return line.name === 'Pump'; });
  const raPump = shown.lines.find(function (line) { return line.name === 'Pump'; });
  assert.strictEqual(hotPump.amount, productFor('RWA2096').sizes['1x1.5x8']);
  assert.ok(hotPump.amount > raPump.amount);
  assert.strictEqual(hotQuote.coupling, 'Included with pump');
  hot.selections.forEach(function (hit) {
    const own = DeanRA.packageQuote(prices, hit.curve, hit.diameter_in, hit.motor_hp, hit.curve.rpm);
    const pump = own.lines.find(function (line) { return line.name === 'Pump'; });
    const product = productFor(hit.curve.frame);
    const raProduct = productFor(DeanRA.raFrame(hit.curve));
    const key = sizeKey(hit.curve.size);
    assert.ok(product, hit.curve.frame);
    if (product.sizes[key] == null) assert.strictEqual(pump.amount, null);
    else assert.strictEqual(pump.amount, product.sizes[key]);
    if (raProduct && raProduct.sizes[key] != null && product.sizes[key] != null) {
      assert.notStrictEqual(pump.amount, raProduct.sizes[key]);
    }
  });
  assert.ok(page.indexOf('class="sel-price"') > 0);
  assert.ok(page.indexOf('id="chart-price"') < 0);
  assert.ok(page.indexOf('Freight is calculated at checkout.') > 0);
}

// Motor horsepower is the standard size at or above the rated diameter's
// end-of-curve power. It is not the full-diameter impeller.
{
  const duty = DeanRA.select(catalog, {
    q_gpm: 100, h_ft: 200, fluid: 'water', rpm: 3500, service: 'rwa', frame: 'RWA4166'
  });
  const hit = duty.selections.find(function (s) {
    return s.curve.size.replace(/\s+/g, '') === '1.5x3x8.5';
  });
  assert.strictEqual(hit.diameter_in, 7.5);
  assert.strictEqual(hit.kind, 'catalog');
  // Dean sheet R1585-A2, 3500 rpm: the 7.5 in stroke ends between 200 and 210 gpm.
  assert.ok(Math.abs(hit.qMax - 205) < 0.5, 'rated end ' + hit.qMax);
  assert.ok(hit.bhp > 9 && hit.bhp < 11, 'duty bhp ' + hit.bhp);
  assert.ok(hit.bhp_end > 14 && hit.bhp_end < 15.5, 'end bhp ' + hit.bhp_end);
  assert.strictEqual(hit.motor_hp, 15);
  const full = hit.curve.impellers.find(function (imp) { return imp.diameter_in === 8.5; });
  const fullEnd = full.points[full.points.length - 1].q_gpm;
  assert.ok(fullEnd > hit.qMax + 10, 'full diameter ends later');
  const hot = DeanRA.select(catalog, {
    q_gpm: 100, h_ft: 200, fluid: 'water', temp: 400, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166'
  });
  const hotHit = hot.selections.find(function (s) {
    return s.curve.size.replace(/\s+/g, '') === '1.5x3x8.5';
  });
  assert.strictEqual(hot.correction.status, 'water');
  assert.ok(Math.abs(hot.correction.sg - 0.859418) < 1e-6, '400 F SG ' + hot.correction.sg);
  assert.ok(Math.abs(hotHit.bhp / hit.bhp - hot.correction.sg) < 0.002);
  assert.ok(hotHit.bhp < hit.bhp);
  const page = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  // Saturated liquid water follows the entered temperature. Thermal fluids do not.
  {
    function at(temp) {
      return DeanRA.select(catalog, {
        q_gpm: 100, h_ft: 200, fluid: 'water', temp: temp, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166'
      });
    }
    const cold = at(68);
    const mid = at(250);
    const hot356 = at(356);
    const sized = cold.selections.find(function (s) { return s.curve.size.replace(/\s+/g, '') === '1.5x3x8.5'; });
    const sizedMid = mid.selections.find(function (s) { return s.curve.size.replace(/\s+/g, '') === '1.5x3x8.5'; });
    const sizedHot = hot356.selections.find(function (s) { return s.curve.size.replace(/\s+/g, '') === '1.5x3x8.5'; });
    assert.ok(Math.abs(cold.correction.sg - 0.9981224) < 1e-6);
    assert.ok(Math.abs(cold.correction.visc - 1.00299008) < 1e-6);
    assert.ok(Math.abs(mid.correction.sg - 0.9421978) < 1e-6);
    assert.ok(Math.abs(hot356.correction.sg - 0.8869816) < 1e-6);
    assert.ok(Math.abs(hot356.correction.visc - 0.15042076) < 1e-6);
    assert.ok(Math.abs(sized.bhp * mid.correction.sg / cold.correction.sg - sizedMid.bhp) < 0.02);
    assert.ok(Math.abs(sized.bhp * hot356.correction.sg / cold.correction.sg - sizedHot.bhp) < 0.02);
    assert.ok(Math.abs(sized.bhp_end * hot356.correction.sg / cold.correction.sg - sizedHot.bhp_end) < 0.02);
    assert.strictEqual(sized.motor_hp, 15);
    assert.strictEqual(sizedMid.motor_hp, 15);
    assert.strictEqual(sizedHot.motor_hp, 15);
    assert.strictEqual(sized.npshr_ft, sizedHot.npshr_ft);
    assert.strictEqual(DeanRA.resultsSummary('Water', '356 °F', hot356.correction), 'Water, 356 °F, SG 0.887');
    assert.strictEqual(DeanRA.resultsSummary('Water', '68 °F', cold.correction), 'Water, 68 °F, SG 0.998');
    assert.strictEqual(DeanRA.npshNote(cold.correction), '');
    assert.ok(DeanRA.npshNote(hot356.correction).indexOf('0.887') > 0);
    assert.ok(DeanRA.npshNote(hot356.correction).indexOf('NPSH available') > 0);
    const between = DeanRA.waterProperties(228);
    const lo = DeanRA.waterProperties(212);
    const hi = DeanRA.waterProperties(250);
    assert.ok(between.sg > hi.sg && between.sg < lo.sg);
    assert.strictEqual(DeanRA.waterProperties(450).clamped, 'high');
    assert.ok(Math.abs(DeanRA.waterProperties(450).sg - DeanRA.waterProperties(400).sg) < 1e-9);
    assert.strictEqual(DeanRA.waterProperties(0).clamped, 'low');
    const option = DeanRA.select(catalog, {
      q_gpm: 100, h_ft: 200, fluid: 'water180', temp: 356, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166'
    });
    assert.ok(Math.abs(option.correction.sg - hot356.correction.sg) < 1e-9);
    const typed = DeanRA.select(catalog, {
      q_gpm: 100, h_ft: 200, fluid: 'water', temp: 180, unit: 'C', rpm: 3500, service: 'rwa', frame: 'RWA4166'
    });
    assert.ok(Math.abs(typed.correction.sg - hot356.correction.sg) < 1e-6);
    const oil = DeanRA.select(catalog, {
      q_gpm: 100, h_ft: 200, fluid: 'therminol66', temp: 302, unit: 'F', rpm: 3500
    });
    assert.ok(Math.abs(oil.correction.sg - 0.921) < 0.001, 'T66 at 302 F ' + oil.correction.sg);
    assert.ok(Math.abs(oil.correction.nu - 1.65) < 0.02);
    const alias = DeanRA.select(catalog, {
      q_gpm: 100, h_ft: 200, fluid: 'therminol66h', temp: 302, unit: 'F', rpm: 3500
    });
    assert.ok(Math.abs(alias.correction.sg - oil.correction.sg) < 1e-9);
    const retired = DeanRA.select(catalog, {
      q_gpm: 100, h_ft: 200, fluid: 'crude', temp: 68, unit: 'F', rpm: 3500
    });
    assert.strictEqual(retired.blocked, false);
    assert.ok(Math.abs(retired.correction.sg - cold.correction.sg) < 1e-9);
    assert.strictEqual(DeanRA.canonicalFluid('water80'), 'water');
    assert.strictEqual(DeanRA.canonicalFluid('condensate'), 'water');
  }
  assert.ok(page.indexOf('<title>Dean Pump Selector</title>') > 0);
  assert.ok(page.indexOf('<h1>Dean Pump Selector</h1>') > 0);
  assert.ok(page.indexOf('Dean RA Pump Selector') < 0);
  assert.ok(page.indexOf('DeanRA.resultsSummary(') > 0);
  assert.ok(page.indexOf("label: 'Specific gravity'") > 0);
  assert.ok(page.indexOf('DeanRA.npshNote(') > 0);
  assert.ok(page.indexOf('>Water</option>') > 0);
  assert.ok(page.indexOf('SG=1.000') < 0);
  assert.ok(page.indexOf('src="fluid-curves.js"') > 0);
  assert.ok(page.indexOf('therminol66h') < 0);
  assert.ok(page.indexOf('eg50c') < 0);
}

// Therminol 55 and 50% propylene glycol follow the published temperature tables.
{
  function row(duty, size) {
    const r = DeanRA.select(catalog, duty);
    const hit = r.selections.find(function (s) { return s.curve.size.replace(/\s+/g, '') === size; });
    return { c: r.correction, hit: hit };
  }
  const cold = row({ q_gpm: 100, h_ft: 240, fluid: 'therminol55', temp: 70, unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146' }, '1.5x3x8.5');
  assert.ok(cold.c.nu > 13.1, 'cold Therminol 55 is above 70 SSU');
  assert.strictEqual(cold.c.applied, true);
  assert.ok(cold.c.Ceta > 0 && cold.c.Ceta < 1);
  const hot = row({ q_gpm: 100, h_ft: 240, fluid: 'therminol55', temp: 400, unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146' }, '1.5x3x8.5');
  assert.ok(hot.c.nu < 2);
  assert.ok(hot.hit.bhp < cold.hit.bhp);
  assert.strictEqual(DeanRA.resultsSummary('Therminol 55', '400 °F', hot.c).indexOf('SG ' + hot.c.sg.toFixed(3)) > 0, true);
  const pg = row({ q_gpm: 100, h_ft: 200, fluid: 'pg50', temp: 0, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' }, '1.5x3x8.5');
  assert.ok(pg.c.nu > 13.1);
  assert.ok(pg.c.flags.indexOf('series') < 0);
  const pgHot = DeanRA.select(catalog, { q_gpm: 100, h_ft: 200, fluid: 'pg50', temp: 300, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' });
  assert.strictEqual(pgHot.blocked, true);
  assert.ok(pgHot.message.indexOf('250') >= 0);
  const egCold = row({ q_gpm: 100, h_ft: 200, fluid: 'eg50', temp: 0, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' }, '1.5x3x8.5');
  const egMid = row({ q_gpm: 100, h_ft: 200, fluid: 'eg50', temp: 70, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' }, '1.5x3x8.5');
  const egHot = row({ q_gpm: 100, h_ft: 200, fluid: 'eg50', temp: 200, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' }, '1.5x3x8.5');
  assert.ok(egCold.c.nu > egMid.c.nu && egMid.c.nu > egHot.c.nu);
  assert.ok(egCold.c.sg > egHot.c.sg);
  assert.ok(Math.abs(egMid.c.sg - 1.074) < 0.002);
  assert.ok(egCold.c.flags.length === 0 && egHot.c.flags.length === 0);
  assert.ok(egCold.c.source.indexOf('Table 15') > 0);
  assert.ok(egCold.c.source.indexOf('page 23') > 0);
  const egPast = DeanRA.select(catalog, { q_gpm: 100, h_ft: 200, fluid: 'eg50', temp: 300, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' });
  assert.strictEqual(egPast.blocked, true);
  assert.ok(egPast.message.indexOf('250') >= 0);
  assert.strictEqual(DeanRA.canonicalFluid('eg50c'), 'eg50');
}

// Limits are refused. A temperature outside the published data is not clamped.
{
  function run(duty) {
    return DeanRA.select(catalog, duty);
  }
  function sized(duty, size) {
    const result = run(duty);
    const hit = (result.selections || []).find(function (item) {
      return item.curve.size.replace(/\s+/g, '') === size;
    });
    assert.ok(hit, size);
    return { result: result, hit: hit };
  }
  const t55 = { q_gpm: 100, h_ft: 240, fluid: 'therminol55', unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146' };
  const cold = sized(Object.assign({}, t55, { temp: 70 }), '1.5x3x8.5');
  assert.ok(cold.result.correction.nu > 13.1);
  assert.strictEqual(cold.hit.diameter_in, 8.25);
  assert.strictEqual(cold.hit.motor_hp, 25);
  const hot = sized(Object.assign({}, t55, { temp: 400 }), '1.5x3x8.5');
  assert.ok(Math.abs(hot.result.correction.sg - 0.745) < 0.002);
  assert.strictEqual(hot.hit.diameter_in, 8.125);
  assert.strictEqual(hot.hit.motor_hp, 15);
  assert.ok(hot.hit.notes.join(' ').indexOf('Cold start at 70') >= 0);
  assert.ok(hot.hit.bhp_cold_end > hot.hit.motor_hp);
  const extended = sized(Object.assign({}, t55, { temp: 580 }), '1.5x3x8.5');
  assert.ok(extended.result.warnings.join(' ').indexOf('570') >= 0);
  assert.strictEqual(extended.hit.motor_hp, 15);
  const tooHot = run(Object.assign({}, t55, { temp: 610 }));
  assert.strictEqual(tooHot.blocked, true);
  assert.ok(tooHot.message.indexOf('600') >= 0);
  const belowTable = run(Object.assign({}, t55, { temp: -20 }));
  assert.strictEqual(belowTable.blocked, true);
  assert.ok(belowTable.message.indexOf('No property data') >= 0);
  const thick = run(Object.assign({}, t55, { temp: -18, q_gpm: 20, h_ft: 50 }));
  assert.strictEqual(thick.blocked, true);
  assert.ok(thick.message.indexOf('positive-displacement') >= 0);

  const glycol = { q_gpm: 100, h_ft: 200, fluid: 'eg50', unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' };
  const boiling = run(Object.assign({}, glycol, { temp: 230 }));
  assert.strictEqual(boiling.blocked, true);
  assert.ok(boiling.message.indexOf('boils near') >= 0);
  const pressured = sized(Object.assign({}, glycol, { temp: 230, npsha: 40 }), '1.5x3x8.5');
  assert.ok(pressured.hit.bhp > 0);
  const coldGlycol = run({ q_gpm: 100, h_ft: 200, fluid: 'pg50', temp: -40, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' });
  assert.strictEqual(coldGlycol.blocked, true);
  assert.ok(coldGlycol.message.indexOf('No property data') >= 0);

  const hotFrame = run({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 380, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA2096' });
  assert.strictEqual(hotFrame.blocked, true);
  assert.ok(hotFrame.message.indexOf('320') >= 0);
  const hotAllowed = sized({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 380, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166' }, '1.5x3x8.5');
  assert.ok(hotAllowed.hit.bhp > 0);
  const hotAll = run({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 380, unit: 'F', rpm: 3500, service: 'rwa' });
  assert.ok(hotAll.selections.every(function (hit) { return hit.curve.frame !== 'RWA2096'; }));
  assert.ok(hotAll.warnings.join(' ').indexOf('left off') >= 0);
  const pastWater = run({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 450, unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146' });
  assert.strictEqual(pastWater.blocked, true);
  assert.ok(pastWater.message.indexOf('No property data for water above 400') >= 0);

  const dowtherm = sized({ q_gpm: 100, h_ft: 200, fluid: 'dowthermQ', temp: 0, unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146' }, '1.5x3x8.5');
  assert.ok(Math.abs(dowtherm.result.correction.sg - 0.994) < 0.002);
  assert.ok(Math.abs(dowtherm.result.correction.nu - 14.79) < 0.05);
  assert.ok(dowtherm.hit.bhp > 0 && dowtherm.hit.motor_hp >= dowtherm.hit.bhp_max);
  const retiredOil = run({ q_gpm: 100, h_ft: 200, fluid: 'mineralOil100', temp: 40, unit: 'F', rpm: 3500, service: 'ra' });
  const water40 = run({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 40, unit: 'F', rpm: 3500, service: 'ra' });
  assert.strictEqual(retiredOil.blocked, false);
  assert.ok(Math.abs(retiredOil.correction.sg - water40.correction.sg) < 1e-9);
  assert.ok(Math.abs(retiredOil.correction.visc - water40.correction.visc) < 1e-9);
  const coming = run({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 68, unit: 'F', rpm: 3500, frame: 'RA3246' });
  assert.strictEqual(coming.blocked, true);
  assert.ok(coming.message.indexOf('RA3246') >= 0);

  const shortMargin = sized({ q_gpm: 100, h_ft: 200, fluid: 'water', temp: 68, unit: 'F', rpm: 3500, service: 'rwa', frame: 'RWA4166', npsha: 2 }, '1.5x3x8.5');
  assert.ok(shortMargin.hit.notes.join(' ').indexOf('NPSHa is below the margin') >= 0);
  const prices = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/dean-ra-prices.json'), 'utf8'));
  const wide = catalog.curves.find(function (curve) { return curve.size === '4 x 6 x 10 #1' && curve.rpm === 1750; });
  const quote = DeanRA.packageQuote(prices, wide, 10, 15, 1750);
  const base = quote.lines.find(function (line) { return line.name === 'Baseplate'; });
  assert.strictEqual(base.amount, null);
  assert.ok(base.reason.indexOf('formed-steel baseplate') >= 0);
  prices.products.forEach(function (product) {
    (product.motors || []).forEach(function (motor) {
      if (motor.only) assert.ok(String(motor.only).charAt(0) !== '(');
    });
  });
  const page = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.ok(page.indexOf('src="fluid-vapor.js"') > 0);
  assert.ok(page.indexOf('RA3246 (curves coming)') > 0);
  assert.ok(page.indexOf('id="sel-tstart"') > 0);
  assert.ok(page.indexOf('id="sel-npsha"') > 0);
  assert.ok(page.indexOf('id="sel-psig"') > 0);
}


// Speeds offered are only the speeds that have a printed curve.
{
  const ra = DeanRA.speeds(catalog, 'ra');
  assert.deepStrictEqual(ra.map(function (x) { return x.rpm; }), [3500, 1750, 1150]);
  const s1150 = ra.find(function (x) { return x.rpm === 1150; });
  assert.deepStrictEqual(s1150.sizes, ['4 x 6 x 10 #2']);
  const rwa = DeanRA.speeds(catalog, 'rwa');
  assert.ok(rwa.some(function (x) { return x.rpm === 1150; }));
  // A model with no 1150 curve is never offered 1150, and the engine refuses it instead of returning nothing quietly.
  const frames = DeanRA.frames(catalog, 'ra').filter(function (f) { return f !== 'RA3246'; });
  let withOnly1150 = 0;
  frames.forEach(function (f) {
    const sp = DeanRA.speeds(catalog, 'ra', f).map(function (x) { return x.rpm; });
    if (sp.indexOf(1150) >= 0) withOnly1150 += 1;
    else {
      const r = DeanRA.select(catalog, { q_gpm: 500, h_ft: 40, fluid: 'water', rpm: 1150, frame: f });
      assert.strictEqual(r.covered, false);
      assert.strictEqual(r.blocked, true);
      assert.ok(r.message.indexOf('No 1150 rpm curve') === 0);
    }
  });
  assert.strictEqual(withOnly1150, 1);
  // Every result is built from a curve at the asked speed.
  [3500, 1750, 1150].forEach(function (rpm) {
    const r = DeanRA.select(catalog, { q_gpm: 500, h_ft: 40, fluid: 'water', rpm: rpm });
    r.selections.forEach(function (h) { assert.strictEqual(h.curve.rpm, rpm); });
  });
}

// One motor rule (Cody's). Max bhp on the trim to 1.4 x BEP flow, SF 1.0, smallest step.
{
  assert.strictEqual(DeanRA.motorHorsepower(21.0), 25);
  assert.strictEqual(DeanRA.motorHorsepower(20), 20);
  assert.strictEqual(DeanRA.motorHorsepower(0), null);
  const sized = DeanRA.sizeMotor({ operating: 14, startup: 22 });
  assert.strictEqual(sized.basis, 'startup');
  assert.strictEqual(sized.motor_hp, 25);
  assert.strictEqual(DeanRA.sizeMotor({ operating: 14, startup: null }).basis, 'operating');
  assert.strictEqual(DeanRA.MOTOR_RULE.serviceFactor, 1);
  assert.strictEqual(DeanRA.MOTOR_RULE.runoutBepFactor, 1.4);
  assert.strictEqual(DeanRA.typicalFrame(15, 3500), '254T');
  assert.strictEqual(DeanRA.typicalFrame(1, 3500), null);
  assert.strictEqual(DeanRA.typicalFrame(200, 3500), null);
  assert.strictEqual(DeanRA.typicalFrame(30, 1750), null);

  // Water: max power is on the trim, not past it. 2x3x8.5 at 200 gpm / 150 ft is 20 hp, as IntelliQuip.
  const w = DeanRA.select(catalog, { q_gpm: 200, h_ft: 150, fluid: 'water', temp: 68, unit: 'F', rpm: 3500, service: 'ra' });
  const w23 = w.selections.find(function (h) { return h.curve.size.replace(/\s+/g, '') === '2x3x8.5'; });
  assert.strictEqual(w23.motor_hp, 20);
  assert.ok(w23.bhp_max >= w23.bhp && w23.bhp_max <= w23.motor_hp);
  assert.ok(/^Set by: operating \(\d+\.\d bhp max at \d+ gpm\)\.$/.test(w23.motor_set_by), w23.motor_set_by);
  assert.strictEqual(w23.cold_start_line, undefined);
  // 3x4x8.5 at 400 / 150 stays at 25 hp (curve data), and says to confirm.
  const w34 = DeanRA.select(catalog, { q_gpm: 400, h_ft: 150, fluid: 'water', temp: 68, unit: 'F', rpm: 3500, service: 'ra' })
    .selections.find(function (h) { return h.curve.size.replace(/\s+/g, '') === '3x4x8.5'; });
  assert.strictEqual(w34.motor_hp, 25);
  assert.ok(w34.notes.join(' ').indexOf('is within 5% of the 25 hp step. Confirm with IntelliQuip.') > 0);

  // Hot oil with a cold start: Therminol 55 at 550 F, start-up 70 F.
  const t55 = DeanRA.select(catalog, { q_gpm: 100, h_ft: 240, fluid: 'therminol55', temp: 550, unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146', t_start: 70 });
  const hot = t55.selections.find(function (h) { return h.curve.size.replace(/\s+/g, '') === '1.5x3x8.5'; });
  assert.strictEqual(hot.diameter_in, 8.125);
  assert.strictEqual(hot.motor_hp, 15);
  assert.strictEqual(hot.motor_basis, 'startup');
  assert.ok(hot.bhp_cold > hot.bhp && hot.bhp_cold <= 15);
  assert.ok(hot.motor_set_by.indexOf('Set by: cold start (') === 0 && hot.motor_set_by.indexOf('Operating:') > 0);
  assert.ok(/^Cold start at 70 °F: \d+\.\d bhp at rated flow \(SG 0\.\d{3}, \d+\.\d cSt\)\. Runout would draw \d+\.\d bhp\.$/.test(hot.cold_start_line), hot.cold_start_line);
  const runout = hot.notes.filter(function (n) { return n.indexOf('If the flow runs out to') > 0; });
  assert.strictEqual(runout.length, 1);
  assert.ok(runout[0].indexOf('The motor is not sized for cold runout.') > 0);
  assert.ok(hot.bhp_cold_end > hot.motor_hp);
  assert.ok(hot.bhp_cold <= hot.bhp_cold_end + 1e-6);
}

// Cold viscosity past the end of the trim. Do not invent bhp beyond qMax.
{
  function byModel(result, model) {
    const hit = (result.selections || []).find(function (h) { return h.curve.model === model; });
    assert.ok(hit, 'missing ' + model);
    return hit;
  }
  function oil(q, h, extra) {
    return DeanRA.select(catalog, Object.assign({
      q_gpm: q, h_ft: h, fluid: 'therminol66', temp: 500, unit: 'F', rpm: 3500, service: 'ra', t_start: 70
    }, extra || {}));
  }
  const r1085 = byModel(oil(100, 100), 'R1085-A2');
  assert.strictEqual(r1085.diameter_in, 5.75);
  assert.strictEqual(r1085.qMax, 107);
  assert.strictEqual(r1085.cold_capped, true);
  assert.ok(Math.abs(r1085.bhp_cold - 10.2986) < 0.02, 'cold bhp ' + r1085.bhp_cold);
  assert.ok(r1085.bhp_cold < 11, 'phantom rated-flow bhp was 13.8');
  assert.ok(r1085.bhp_cold <= r1085.bhp_cold_end + 1e-6);
  // 10.3 bhp is above the 10 hp step. Service factor 1.0 takes the next step.
  assert.strictEqual(DeanRA.motorHorsepower(r1085.bhp_cold), 15);
  assert.strictEqual(r1085.motor_hp, 15);
  assert.strictEqual(r1085.motor_basis, 'startup');
  assert.strictEqual(r1085.cold_start_line,
    'Cold start at 70 °F: viscosity limits flow to 93 gpm at 10.3 bhp (SG 1.007, 111.8 cSt) until the fluid warms up.');
  assert.strictEqual(r1085.notes.filter(function (n) { return n.indexOf('Runout would draw') >= 0; }).length, 0);
  assert.ok(r1085.motor_set_by.indexOf('10.3 bhp, flow limited to 93 gpm') > 0);

  const r1585 = byModel(oil(200, 150), 'R1585-A2');
  assert.strictEqual(r1585.cold_capped, true);
  assert.ok(Math.abs(r1585.bhp_cold - 20.4) < 0.15, 'cold bhp ' + r1585.bhp_cold);
  assert.ok(r1585.bhp_cold <= r1585.bhp_cold_end + 1e-6);
  assert.strictEqual(r1585.cold_start_line,
    'Cold start at 70 °F: viscosity limits flow to 186 gpm at 20.4 bhp (SG 1.007, 111.8 cSt) until the fluid warms up.');
  const r20100 = byModel(oil(300, 200), 'R20100-A2');
  assert.strictEqual(r20100.cold_capped, true);
  assert.ok(Math.abs(r20100.bhp_cold - 34.6) < 0.15, 'cold bhp ' + r20100.bhp_cold);
  assert.ok(r20100.bhp_cold <= r20100.bhp_cold_end + 1e-6);
  assert.strictEqual(r20100.cold_start_line,
    'Cold start at 70 °F: viscosity limits flow to 287 gpm at 34.6 bhp (SG 1.007, 111.8 cSt) until the fluid warms up.');
  [oil(200, 150), oil(300, 200)].forEach(function (result) {
    result.selections.forEach(function (hit) {
      if (hit.bhp_cold == null || hit.bhp_cold_end == null) return;
      assert.ok(hit.bhp_cold <= hit.bhp_cold_end + 1e-6, hit.curve.model);
    });
  });

  // Rated flow is still on the curve. Same sentence as before.
  const reachable = byModel(oil(150, 150), 'R1585-A2');
  assert.strictEqual(reachable.cold_capped, false);
  assert.strictEqual(reachable.motor_hp, 15);
  assert.strictEqual(reachable.cold_start_line,
    'Cold start at 70 °F: 14.3 bhp at rated flow (SG 1.007, 111.8 cSt). Runout would draw 16.5 bhp.');
  assert.ok(reachable.bhp_cold <= reachable.bhp_cold_end + 1e-6);
  const warm = byModel(oil(100, 100, { t_start: 100 }), 'R1085-A2');
  assert.strictEqual(warm.cold_capped, false);
  assert.strictEqual(warm.motor_hp, 10);
  assert.strictEqual(warm.cold_start_line,
    'Cold start at 100 °F: 9.0 bhp at rated flow (SG 0.997, 34.0 cSt). Runout would draw 9.2 bhp.');
  assert.ok(warm.bhp_cold <= warm.bhp_cold_end + 1e-6);

  const fluids = ['therminol55', 'therminol66', 'therminolVP1', 'dowthermA', 'dowthermQ', 'syltherm800'];
  const duties = [[80, 100], [100, 100], [100, 200], [150, 150], [200, 150], [300, 200], [400, 120]];
  [300, 400, 500].forEach(function (temp) {
    fluids.forEach(function (fluid) {
      duties.forEach(function (duty) {
        const result = DeanRA.select(catalog, {
          q_gpm: duty[0], h_ft: duty[1], fluid: fluid, temp: temp, unit: 'F',
          rpm: 3500, service: 'ra', t_start: 70
        });
        (result.selections || []).forEach(function (hit) {
          if (hit.bhp_cold == null || hit.bhp_cold_end == null) return;
          assert.ok(hit.bhp_cold <= hit.bhp_cold_end + 1e-6,
            fluid + ' ' + temp + 'F ' + duty.join('/') + ' ' + hit.curve.model);
        });
      });
    });
  });
}

// Cold start is only shown when start-up differs from operating, and a cold runout never upsizes the motor.
{
  const base = { q_gpm: 100, h_ft: 240, fluid: 'therminol55', unit: 'F', rpm: 3500, service: 'ra', frame: 'RA3146' };
  const same = DeanRA.select(catalog, Object.assign({}, base, { temp: 70, t_start: 70 })).pick;
  assert.strictEqual(same.cold_start_line, undefined);
  const water = DeanRA.select(catalog, { q_gpm: 200, h_ft: 150, fluid: 'water', temp: 68, unit: 'F', rpm: 3500, service: 'ra' }).pick;
  assert.strictEqual(water.cold_start_line, undefined);
  assert.strictEqual(water.notes.join(' ').indexOf('Cold start'), -1);
}

// The price file carries its snapshot date, and quotes pass it on.
{
  const prices = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'dean-ra-prices.json'), 'utf8'));
  const r = DeanRA.select(catalog, { q_gpm: 200, h_ft: 150, fluid: 'water', rpm: 3500, service: 'ra' });
  const q = DeanRA.packageQuote(prices, r.pick.curve, r.pick.diameter_in, r.pick.motor_hp, 3500);
  assert.strictEqual(q.as_of, prices.taken);
}

// Verified fluid tables. Every menu fluid resolves inside its published range.
// A retired id falls back to water. Viscosity between water points is log-linear.
{
  function duty(fluid, temp) {
    return DeanRA.correctDuty({
      q_gpm: 1500, h_ft: 600, fluid: fluid, temp: temp, unit: 'F', npsha: 80
    });
  }
  function near(actual, expected, label) {
    assert.ok(Math.abs(actual - expected) < 1e-6, label + ' ' + actual + ' vs ' + expected);
  }
  const menu = [
    'therminol55', 'therminol66', 'therminolVP1', 'dowthermA', 'dowthermQ',
    'syltherm800', 'xlt', 'marlothermSH', 'water', 'eg30', 'eg50', 'pg30', 'pg50'
  ];
  assert.strictEqual(DeanRA.fluidCurves.therminol55.points.length, 36);
  assert.strictEqual(DeanRA.fluidCurves.therminol66.points.length, 39);
  assert.strictEqual(DeanRA.fluidCurves.therminolVP1.points.length, 42);
  assert.strictEqual(DeanRA.fluidCurves.dowthermA.points.length, 76);
  assert.strictEqual(DeanRA.fluidCurves.dowthermQ.points.length, 67);
  assert.strictEqual(DeanRA.fluidCurves.syltherm800.points.length, 43);
  assert.strictEqual(DeanRA.fluidCurves.xlt.points.length, 36);
  assert.strictEqual(DeanRA.fluidCurves.marlothermSH.points.length, 37);
  assert.strictEqual(DeanRA.fluidCurves.therminol55.points[0][0], -18);
  assert.strictEqual(DeanRA.fluidCurves.therminol55.points[0][2], 2010);
  assert.ok(DeanRA.fluidCurves.eg50.source.indexOf('Table 15') > 0);
  assert.ok(!DeanRA.fluidCurves.mineralOil100 && !DeanRA.fluidCurves.seawater && !DeanRA.fluidCurves.ammonia);
  assert.ok(!DeanRA.fluids.crude && !DeanRA.fluids.naoh && !DeanRA.fluids.water80);

  menu.forEach(function (id) {
    let temps;
    if (id === 'water') temps = [32, 68, 90, 190, 212, 400];
    else {
      const curve = DeanRA.fluidCurves[id];
      temps = curve.points.map(function (p) { return p[0]; })
        .filter(function (t) { return t <= curve.maxUseF + 1e-9; });
      const tableHi = curve.points[curve.points.length - 1][0];
      if (temps[temps.length - 1] < curve.maxUseF - 1e-9 && tableHi >= curve.maxUseF - 1e-9) {
        temps.push(curve.maxUseF);
      }
    }
    temps.forEach(function (temp) {
      let props;
      assert.doesNotThrow(function () { props = duty(id, temp); }, id + ' at ' + temp);
      const missing = props && props.message && props.message.indexOf('No property data') >= 0;
      assert.ok(!missing, id + ' at ' + temp + ' ' + (props && props.message));
      if (!props.blocked) {
        assert.ok(props.sg > 0 && (props.nu > 0 || props.visc > 0), id + ' at ' + temp);
      }
    });
  });

  const aCold = duty('dowthermA', 53.6);
  near(aCold.sg, 1.065869, 'Dowtherm A 53.6 SG');
  near(aCold.nu, 5.1789, 'Dowtherm A 53.6 cSt');
  const a750 = duty('dowthermA', 750);
  near(a750.sg, 0.681906, 'Dowtherm A 750 SG');
  near(a750.nu, 0.1906, 'Dowtherm A 750 cSt');
  assert.strictEqual(duty('dowthermA', 760).blocked, true);
  assert.ok(duty('dowthermA', 50).message.indexOf('freezes') >= 0);

  const q0 = duty('dowthermQ', 0);
  near(q0.sg, 0.993946, 'Dowtherm Q 0 SG');
  near(q0.nu, 14.7895, 'Dowtherm Q 0 cSt');
  const q625 = duty('dowthermQ', 625);
  near(q625.sg, 0.731403, 'Dowtherm Q 625 SG');
  near(q625.nu, 0.23244909, 'Dowtherm Q 625 cSt');
  assert.strictEqual(duty('dowthermQ', 630).blocked, true);
  const qEnds = DeanRA.fluidCurves.dowthermQ.points;
  near(qEnds[0][2], 28.8098, 'Dowtherm Q cold cSt');
  near(qEnds[qEnds.length - 1][0], 630, 'Dowtherm Q last temp');

  const s800 = duty('syltherm800', 400);
  near(s800.sg, 0.770008, 'Syltherm 800 400 SG');
  near(s800.nu, 1.3117, 'Syltherm 800 400 cSt');
  near(DeanRA.fluidCurves.syltherm800.points[0][2], 51.4267, 'Syltherm 800 cold cSt');
  assert.strictEqual(duty('syltherm800', 760).blocked, true);

  const xlt = duty('xlt', -100);
  assert.ok(!xlt.blocked && xlt.sg > 0.95 && xlt.sg < 0.97, 'Syltherm XLT -100 SG ' + xlt.sg);
  near(DeanRA.fluidCurves.xlt.points[0][2], 91.9648, 'Syltherm XLT cold cSt');
  const xlt500 = duty('xlt', 500);
  assert.ok(!xlt500.blocked);
  assert.ok(Math.abs(xlt500.sg - 0.6094225) < 1e-6, 'Syltherm XLT 500 SG ' + xlt500.sg);
  assert.strictEqual(duty('xlt', 520).blocked, true);

  const sh = duty('marlothermSH', 500);
  near(sh.sg, 0.874, 'Marlotherm SH 500 SG');
  near(sh.nu, 0.573, 'Marlotherm SH 500 cSt');
  const shCold = duty('marlothermSH', 32);
  near(shCold.sg, 1.055, 'Marlotherm SH 32 SG');
  near(shCold.nu, 261, 'Marlotherm SH 32 cSt');
  const sh620 = duty('marlothermSH', 620);
  assert.ok(!sh620.blocked && sh620.sg > 0.818 && sh620.sg < 0.827, 'Marlotherm SH 620 SG ' + sh620.sg);
  assert.strictEqual(duty('marlothermSH', 680).blocked, true);
  assert.ok(DeanRA.fluidCurves.marlothermSH.source.indexOf('MT-10741') > 0);

  const w32 = DeanRA.waterProperties(32);
  near(w32.sg, 0.999792, 'water 32 SG');
  near(w32.visc, 1.792, 'water 32 cP');
  const w212 = DeanRA.waterProperties(212);
  near(w212.sg, 0.958349, 'water 212 SG');
  near(w212.visc, 0.2816, 'water 212 cP');
  const w400 = DeanRA.waterProperties(400);
  near(w400.sg, 0.859418, 'water 400 SG');
  near(w400.visc, 0.1315, 'water 400 cP');
  function logVisc(lo, hi, u) {
    return Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * u);
  }
  const w90 = DeanRA.waterProperties(90);
  near(w90.sg, 0.996255 + 0.8 * (0.994553 - 0.996255), 'water 90 SG');
  near(w90.visc, logVisc(0.8364, 0.7437, 0.8), 'water 90 cP');
  assert.ok(Math.abs(w90.visc - (0.8364 + 0.8 * (0.7437 - 0.8364))) > 5e-4, 'water 90 is not linear');
  const w190 = DeanRA.waterProperties(190);
  near(w190.sg, 0.969664 + 0.8 * (0.966038 - 0.969664), 'water 190 SG');
  near(w190.visc, logVisc(0.3398, 0.3182, 0.8), 'water 190 cP');
  const hotWater = duty('water', 190);
  near(hotWater.sg, w190.sg, 'water duty 190 SG');
  near(hotWater.visc, w190.visc, 'water duty 190 cP');

  ['water60', 'water80', 'water100', 'water121', 'water150', 'water180', 'condensate', 'seawater',
    'mineralOil100', 'mineralOil200', 'crude', 'crudemed', 'diesel', 'fo6', 'gasoline', 'jetA',
    'isovg32', 'isovg68', 'hcl', 'sulfuric', 'sulfuric10', 'naoh', 'methanol', 'ethanol', 'ammonia']
    .forEach(function (id) {
      assert.strictEqual(DeanRA.canonicalFluid(id), 'water', id);
      const retired = duty(id, 100);
      const live = duty('water', 100);
      assert.doesNotThrow(function () { duty(id, 100); });
      assert.strictEqual(retired.blocked, live.blocked);
      near(retired.sg, live.sg, id + ' SG');
      near(retired.visc, live.visc, id + ' cP');
    });
  const custom = duty('custom', 100);
  assert.strictEqual(custom.blocked, true);
  assert.ok(custom.message.indexOf('No property data') >= 0);
}

console.log('dean-ra-select tests passed');
