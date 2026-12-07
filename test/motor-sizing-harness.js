/* Motor sizing harness. Runs the 13 IntelliQuip comparison duties in
   data/intelliquip-selections.json (water, 68 F) through the selector and
   prints the selector's motor next to IntelliQuip's.

   The rule is Cody's (MOTOR_RULE in dean-ra-select.js): the maximum bhp on the
   selected trim's own curve out to min(trim end, max(k x BEP flow, duty flow)),
   SF 1.0, smallest standard step. Expected today: 11 of 13 match. The 3x4x8.5
   stays one step under (curve data) and the 2x3x10 is one step over.

   It reports and exits 0. Use --strict to exit 1 on any mismatch, --json for
   machine output, and --k N to try another runout factor without editing the engine. */
const path = require('path');
const DeanRA = require('../dean-ra-select.js');
const catalog = require('../data/dean-ra-curves.json');
const iq = require('../data/intelliquip-selections.json');

const args = process.argv.slice(2);
function opt(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; }
if (opt('--k')) DeanRA.MOTOR_RULE.runoutBepFactor = Number(opt('--k'));

function f1(n) { return n == null ? '-' : (Math.round(n * 10) / 10).toFixed(1); }
function hp(n) { return n == null ? '-' : String(n); }

const rows = [];
iq.records.forEach(function (rec) {
  const duty = { q_gpm: rec.q_gpm, h_ft: rec.h_ft, fluid: 'water', temp: rec.temp_f, unit: 'F', rpm: rec.rpm, service: 'ra' };
  const res = DeanRA.select(catalog, duty);
  const size = String(rec.size).replace(/\s+/g, '');
  const hit = (res.selections || []).find(function (h) { return String(h.curve.size).replace(/\s+/g, '') === size; });
  const row = {
    size: rec.size, q: rec.q_gpm, h: rec.h_ft, rpm: rec.rpm,
    iq_motor: rec.motor_hp, iq_rated: rec.power_rated_hp, iq_max: rec.power_max_hp,
    iq_step_of_max: DeanRA.motorHorsepower(rec.power_max_hp),
    found: !!hit
  };
  if (hit) {
    row.hs_motor = hit.motor_hp; row.hs_duty = hit.bhp; row.hs_max = hit.bhp_max; row.hs_end = hit.bhp_end;
    row.hs_basis = hit.motor_basis; row.hs_required = hit.motor_required_hp;
    row.hs_max_q = hit.bhp_op_max_q; row.hs_max_pct = hit.pct_bep == null ? null : 100 * hit.bhp_op_max_q / (hit.curve.efficiency.qbep_gpm * hit.diameter_in / hit.curve.bep.diameter_in);
    row.trim = hit.diameter_in; row.iq_trim = rec.impeller_in;
    row.match = hit.motor_hp === rec.motor_hp;
    row.delta = hit.motor_hp === rec.motor_hp ? 'match' : (hit.motor_hp > rec.motor_hp ? 'over' : 'UNDER');
  } else { row.match = false; row.delta = 'no pick'; }
  rows.push(row);
});

if (args.indexOf('--json') >= 0) {
  console.log(JSON.stringify({ rule: DeanRA.MOTOR_RULE.id, rows: rows }, null, 2));
} else {
  const cols = [
    ['Size', 14, function (r) { return r.size; }],
    ['Duty', 11, function (r) { return r.q + '@' + r.h; }],
    ['rpm', 5, function (r) { return r.rpm; }],
    ['IQ hp', 6, function (r) { return hp(r.iq_motor); }],
    ['IQ max', 7, function (r) { return f1(r.iq_max); }],
    ['IQ step(max)', 12, function (r) { return hp(r.iq_step_of_max); }],
    ['HS hp', 6, function (r) { return hp(r.hs_motor); }],
    ['HS duty', 8, function (r) { return f1(r.hs_duty); }],
    ['HS max', 7, function (r) { return f1(r.hs_max); }],
    ['max @ gpm (%BEP)', 17, function (r) { return r.hs_max_q ? Math.round(r.hs_max_q) + ' (' + Math.round(r.hs_max_pct) + '%)' : '-'; }],
    ['trim HS/IQ', 11, function (r) { return r.trim ? r.trim.toFixed(2) + '/' + r.iq_trim.toFixed(2) : '-'; }],
    ['result', 8, function (r) { return r.delta; }]
  ];
  function line(cells) { return cells.map(function (c, i) { return String(c).padEnd(cols[i][1]); }).join(' ').trimEnd(); }
  console.log('Motor rule: ' + DeanRA.MOTOR_RULE.id + ' (' + DeanRA.MOTOR_RULE.status + ')');
  console.log('  max bhp to min(trim end, max(' + DeanRA.MOTOR_RULE.runoutBepFactor + ' x BEP flow, duty flow)), service factor ' +
    DeanRA.MOTOR_RULE.serviceFactor + ', margin ' + (DeanRA.MOTOR_RULE.marginPct || 0) + '%');
  console.log('Water, 68 F. IQ = IntelliQuip, HS = HydroSuite. "IQ step(max)" is the NEMA step at or above IQ\'s own maximum power.\n');
  console.log(line(cols.map(function (c) { return c[0]; })));
  console.log(line(cols.map(function (c) { return '-'.repeat(c[1] - 1); })));
  rows.forEach(function (r) { console.log(line(cols.map(function (c) { return c[2](r); }))); });
  const ok = rows.filter(function (r) { return r.match; }).length;
  const over = rows.filter(function (r) { return r.delta === 'over'; }).length;
  const under = rows.filter(function (r) { return r.delta === 'UNDER'; }).length;
  const iqRule = rows.filter(function (r) { return r.iq_step_of_max === r.iq_motor; }).length;
  console.log('\n' + ok + ' of ' + rows.length + ' match IntelliQuip. ' + over + ' one or more steps over, ' + under + ' under.');
  console.log('IQ motor equals the NEMA step of IQ\'s own max power on ' + iqRule + ' of ' + rows.length + ' duties.');
}
if (args.indexOf('--strict') >= 0 && rows.some(function (r) { return !r.match; })) process.exit(1);
