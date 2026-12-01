/* mystic-relay.mjs — a Mystic Trial stage fought the way the game fights it.
   An ES module with no DOM, like js/battle-engine.mjs: the Battle Simulator bundles it
   and .dsh/mystic-relay-check.cjs requires it in Node.

   The Coliseum and the Radiant Spire field up to three squads a side (the stage table,
   _data/mystic-stages.json, says how many the enemy has). A stage is a relay of
   one-against-one fights (Deyci's reports and captures, 2026-10 to 2026-12):

     - each fight is one squad of yours against one of theirs, fought by
       js/battle-engine.mjs battle();
     - the loser is out, and the winner keeps the troops it has left;
     - the server picks which surviving squad fights next on each side, and the
       captures show no fixed order, so each side's next squad is a random pick
       among its survivors;
     - you clear the stage when every enemy squad is out.

   relay() fights one stage once; odds() fights it many times. Sides are the engine's
   sides ({ n, tier, tg, atk, let, def, hea, skills }); prepare() runs once per squad. */
import E from './battle-engine.mjs';

function total(n) { return n[0] + n[1] + n[2]; }

// One fighter with fresh troop counts: the prepared numbers stay, only n changes.
function withTroops(f, n) {
  var out = {};
  for (var k in f) out[k] = f[k];
  out.n = n;
  return out;
}

// One relay. yours and theirs are prepared fighters; rand is the engine's rng.
// Returns { win, left: your troops left, fights }.
function relay(yours, theirs, rand) {
  var a = yours.map(function (f) { return f.n.slice(); });
  var b = theirs.map(function (f) { return f.n.slice(); });
  var fights = 0;
  function alive(list) { var out = []; list.forEach(function (n, i) { if (total(n) > 0) out.push(i); }); return out; }
  for (;;) {
    var ia = alive(a), ib = alive(b);
    if (!ia.length || !ib.length) {
      return { win: !ib.length && ia.length > 0, left: a.reduce(function (s, n) { return s + total(n); }, 0), fights: fights };
    }
    var i = ia[Math.floor(rand() * ia.length)], j = ib[Math.floor(rand() * ib.length)];
    var r = E.battle(withTroops(yours[i], a[i]), withTroops(theirs[j], b[j]), rand);
    a[i] = r.a.slice(); b[j] = r.b.slice();
    fights++;
    // A fight that ends with both standing (the engine's round cap) leaves both in; stop a
    // stalemate from looping by counting it as the stage's end.
    if (fights > 50) return { win: false, left: a.reduce(function (s, n) { return s + total(n); }, 0), fights: fights };
  }
}

// The stage fought `runs` times: the clear chance and your mean troops left.
function odds(yourSides, theirSides, runs, seed) {
  var yours = yourSides.filter(function (s) { return s && total(s.n) > 0; }).map(E.prepare);
  var theirs = theirSides.map(E.prepare);
  if (!yours.length) return { win: 0, left: 0, runs: 0 };
  var rand = E.rng(seed || 1), wins = 0, left = 0;
  runs = Math.max(1, runs | 0);
  for (var k = 0; k < runs; k++) {
    var r = relay(yours, theirs, rand);
    if (r.win) wins++;
    left += r.left;
  }
  return { win: wins / runs, left: left / runs, runs: runs };
}

const api = { relay: relay, odds: odds };
export { relay, odds };
export { api as default, api as 'module.exports' };
