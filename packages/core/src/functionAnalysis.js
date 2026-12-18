/* Numerical function analysis for teaching plots: zeros, extrema,
   intersections, tangents and definite integrals of parsed expressions.
   Everything works on the honest sampled grid — poles and non-finite
   regions are rejected rather than reported as features. */

import { parseFunctionExpression } from './visualizationMath.js';

function evaluate(f, x) {
  try {
    var y = f(x);
    return Number.isFinite(y) ? y : null;
  } catch (_) {
    return null;
  }
}

var representableBuffer = new ArrayBuffer(8);
var representableView = new DataView(representableBuffer);

/* IEEE-754 bit patterns are ordered for each sign. DataView's explicit
   big-endian access makes the step independent of host byte order. */
function nextRepresentable(x, direction) {
  if (!Number.isFinite(x)) return x;
  if (x === 0) return direction * Number.MIN_VALUE;
  representableView.setFloat64(0, x, false);
  var bits = representableView.getBigUint64(0, false);
  if ((x > 0 && direction > 0) || (x < 0 && direction < 0)) bits += 1n;
  else bits -= 1n;
  representableView.setBigUint64(0, bits, false);
  return representableView.getFloat64(0, false);
}


/* Estimate how much |f| can move when x changes by one representable step.
   Fractional-power cusps amplify subtraction residue far beyond the strict
   zero floor, while smooth tails such as exp(-x^2) barely move. Cap the
   amplification: when evaluation conditioning is so poor that the noise is
   macroscopic, marking a positive minimum as zero is worse than omitting a
   highly uncertain root. */
function localTouchFloor(f, x, minimum, scale, zeroFloor) {
  if (minimum === null) return zeroFloor;
  var before = evaluate(f, nextRepresentable(x, -1)),
    after = evaluate(f, nextRepresentable(x, 1));
  /* A one-sided non-finite neighbour is a domain boundary, not cancellation
     noise: sqrt(2-x) really falls steeply to its endpoint, so a positive
     endpoint offset must not be absorbed into the zero tolerance. */
  if (before === null || after === null) return zeroFloor;
  var noise = 0;
  if (before !== null) noise = Math.max(noise, Math.abs(Math.abs(before) - Math.abs(minimum)));
  if (after !== null) noise = Math.max(noise, Math.abs(Math.abs(after) - Math.abs(minimum)));
  var noiseFloor = Math.min(noise * 4, Math.max(1e-10 * scale, 1e-12));
  return Math.max(zeroFloor, noiseFloor);
}

/* Central difference with a relative step. Extrema use this even across a
   corner: abs(x) has a minimum although no derivative exists there. */
function centralDifference(f, x) {
  var h = 1e-5 * Math.max(1, Math.abs(x));
  var plus = evaluate(f, x + h);
  var minus = evaluate(f, x - h);
  if (plus === null || minus === null) return null;
  return (plus - minus) / (2 * h);
}

function differencePair(f, x, h, centre) {
  var plus = evaluate(f, x + h);
  var minus = evaluate(f, x - h);
  if (plus === null || minus === null) return null;
  return {
    right: (plus - centre) / h,
    left: (centre - minus) / h,
    central: (plus - minus) / (2 * h),
    magnitude: Math.max(Math.abs(plus), Math.abs(minus)),
  };
}

/* A tangent needs a two-sided derivative, not merely a symmetric average.
   Halving the step separates a persistent corner (abs(x), where the one-
   sided gap stays constant) from ordinary curvature in a smooth curve. */
export function derivative(f, x) {
  var centre = evaluate(f, x);
  if (centre === null) return null;
  var h = 1e-5 * Math.max(1, Math.abs(x));
  var coarse = differencePair(f, x, h, centre);
  var fine = differencePair(f, x, h / 4, centre);
  if (!coarse || !fine) return null;
  var coarseGap = Math.abs(coarse.right - coarse.left);
  var fineGap = Math.abs(fine.right - fine.left);
  var scale = Math.max(
    1,
    Math.abs(coarse.right),
    Math.abs(coarse.left),
    Math.abs(fine.right),
    Math.abs(fine.left),
  );
  /* Subtracting nearly equal sampled values amplifies cancellation by
     1/h. That noise is not evidence of a corner: a straight line can show
     a one-sided gap of a few 1e-10 purely because its values are O(1). */
  var valueScale = Math.max(1, Math.abs(centre), coarse.magnitude, fine.magnitude);
  var cancellationFloor = (64 * Number.EPSILON * valueScale) / (h / 4);
  var significant = fineGap > Math.max(32 * Number.EPSILON * scale, cancellationFloor);
  if (significant && fineGap > coarseGap * 0.45) return null;
  return fine.central;
}

function scanGrid(f, a, b, count) {
  var points = new Array(count);
  for (var i = 0; i < count; i++) {
    var x = a + ((b - a) * i) / (count - 1);
    points[i] = [x, evaluate(f, x)];
  }
  return points;
}

function bisectSignChange(f, lo, hi, flo, fhi) {
  var xlo = lo,
    xhi = hi,
    ylo = flo,
    yhi = fhi;
  for (var i = 0; i < 80; i++) {
    var mid = xlo + (xhi - xlo) / 2;
    if (!(mid > xlo && mid < xhi)) break;
    var fm = evaluate(f, mid);
    if (fm === null) {
      /* A singularity inside the bracket: bisection cannot cross it, and the
         sign flip was almost certainly the pole itself. Give up. */
      return { x: mid, singular: true };
    }
    if (fm === 0) return { x: mid, singular: false };
    if (Math.sign(fm) === Math.sign(ylo)) {
      xlo = mid;
      ylo = fm;
    } else {
      xhi = mid;
      yhi = fm;
    }
  }
  return { x: (xlo + xhi) / 2, singular: false };
}

/* Interior zeros from sign changes on the scan grid, refined by bisection.
   The magnitude test separates roots from poles: a true zero drives |f| to
   zero as the bracket tightens, a pole drives it up without bound — both
   flip sign, so the flip alone must never be enough. */
export function findZeros(f, a, b) {
  var grid = scanGrid(f, a, b, 800);
  var scale = 0;
  for (var i = 0; i < grid.length; i++)
    if (grid[i][1] !== null) scale = Math.max(scale, Math.abs(grid[i][1]));
  if (scale === 0) return [];
  var floor = Math.max(1e-9 * scale, 1e-12);
  /* Endpoint and tangential admission must be much stricter than the
     pole-rejection floor: exp(-x^2) is only 1e-11 at ±5 but is not zero,
     while trig endpoint roots typically carry residue below 1e-15. */
  var zeroFloor = Math.max(512 * Number.EPSILON * scale, 1e-13);
  var zeros = [];
  function push(x) {
    if (Number.isFinite(x) && x >= a && x <= b) zeros.push(x);
  }

  /* Exact grid hits count too: without them a root landing on a sample is
     skipped by both adjacent sign-change brackets. Endpoints additionally
     use the scale-aware floor because sin(pi) and friends carry one ulp of
     floating-point residue even though the boundary is a mathematical root. */
  for (i = 0; i < grid.length; i++) if (grid[i][1] === 0) push(grid[i][0]);
  for (const endpointIndex of [0, grid.length - 1]) {
    const endpoint = grid[endpointIndex];
    const endpointFloor = localTouchFloor(f, endpoint[0], endpoint[1], scale, zeroFloor);
    if (endpoint[1] !== null && Math.abs(endpoint[1]) <= endpointFloor) push(endpoint[0]);
  }

  for (i = 0; i < grid.length - 1; i++) {
    var y1 = grid[i][1],
      y2 = grid[i + 1][1];
    if (y1 === null || y2 === null || y1 === 0 || y1 * y2 > 0) continue;
    var found = bisectSignChange(f, grid[i][0], grid[i + 1][0], y1, y2);
    if (found.singular) continue;
    var value = evaluate(f, found.x);
    if (value === null || Math.abs(value) > floor) continue; // pole, not a root
    push(found.x);
  }

  /* A tangential root never changes sign (x^2 at 0). Refine local minima of
     |f| inside their immediate grid neighbourhood and keep only minima that
     numerically reach zero; near-miss curves remain unmarked. */
  var phi = (1 + Math.sqrt(5)) / 2;
  for (i = 1; i < grid.length - 1; i++) {
    var left = grid[i - 1][1],
      centre = grid[i][1],
      right = grid[i + 1][1];
    if (left === null || centre === null || right === null) continue;
    if (left * centre <= 0 || centre * right <= 0) continue;
    var ac = Math.abs(centre);
    if (!(ac <= Math.abs(left) && ac <= Math.abs(right))) continue;
    var lo = grid[i - 1][0],
      hi = grid[i + 1][0];
    var c = hi - (hi - lo) / phi,
      d = lo + (hi - lo) / phi;
    for (var step = 0; step < 80; step++) {
      var fc = evaluate(f, c),
        fd = evaluate(f, d);
      if (fc === null || fd === null) break;
      if (Math.abs(fc) < Math.abs(fd)) hi = d;
      else lo = c;
      var width = hi - lo;
      c = hi - width / phi;
      d = lo + width / phi;
    }
    var x = (lo + hi) / 2,
      minimum = evaluate(f, x);
    /* Golden-section refinement can converge to a neighbouring floating-
       point input when the cusp values tie at machine precision. Scan a few
       representable neighbours and use the true local floating-point minimum;
       exact roots such as sqrt(abs(x-0.1)) otherwise disappear one or two
       ulps away from their representable zero. */
    if (lo < 0 && hi > 0) {
      var originValue = evaluate(f, 0);
      if (originValue !== null && (minimum === null || Math.abs(originValue) < Math.abs(minimum))) {
        x = 0;
        minimum = originValue;
      }
    }
    var scanLeft = x,
      scanRight = x;
    for (var neighbour = 0; neighbour < 8; neighbour++) {
      scanLeft = nextRepresentable(scanLeft, -1);
      scanRight = nextRepresentable(scanRight, 1);
      var leftValue = evaluate(f, scanLeft),
        rightValue = evaluate(f, scanRight);
      if (leftValue !== null && (minimum === null || Math.abs(leftValue) < Math.abs(minimum))) {
        x = scanLeft;
        minimum = leftValue;
      }
      if (rightValue !== null && (minimum === null || Math.abs(rightValue) < Math.abs(minimum))) {
        x = scanRight;
        minimum = rightValue;
      }
    }
    /* Tangential admission uses the same local noise estimate as endpoints:
       abs(x*x-2)^0.75 genuinely touches zero but carries cancellation
       residue, while abs(x-1)^0.1+0.01 is a positive cusp and must not be
       invented as a root. */
    var touchFloor = localTouchFloor(f, x, minimum, scale, zeroFloor);
    if (minimum !== null && Math.abs(minimum) <= touchFloor) push(x);
  }

  zeros.sort(function (left, right) {
    return left - right;
  });
  var out = [];
  var tolerance = Math.max((b - a) * 1e-7, 1e-12);
  for (i = 0; i < zeros.length; i++)
    if (!out.length || Math.abs(zeros[i] - out[out.length - 1]) > tolerance) out.push(zeros[i]);
  return out;
}

/* Interior local extrema: sign changes of the numerical derivative refined
   by bisection on the derivative, with the same pole rejection as zeros —
   1/x^2 flips its derivative sign at the asymptote but has no extremum. */
export function findExtrema(f, a, b) {
  var count = 800;
  var xs = new Array(count);
  var ds = new Array(count);
  for (var i = 0; i < count; i++) {
    xs[i] = a + ((b - a) * i) / (count - 1);
    ds[i] = centralDifference(f, xs[i]);
  }
  var out = [];
  for (i = 0; i < count - 1; i++) {
    var d1 = ds[i],
      d2 = ds[i + 1];
    if (d1 === null || d2 === null || d1 === 0 || d1 * d2 > 0) continue;
    var lo = xs[i],
      hi = xs[i + 1],
      dlo = d1;
    var singular = false;
    for (var step = 0; step < 80; step++) {
      var mid = lo + (hi - lo) / 2;
      if (!(mid > lo && mid < hi)) break;
      var dm = centralDifference(f, mid);
      if (dm === null) {
        singular = true;
        break;
      }
      if (dm === 0) {
        lo = mid;
        hi = mid;
        break;
      }
      if (Math.sign(dm) === Math.sign(dlo)) {
        lo = mid;
        dlo = dm;
      } else {
        hi = mid;
      }
    }
    if (singular) continue;
    var x = (lo + hi) / 2;
    var slope = centralDifference(f, x);
    var y = evaluate(f, x);
    /* Reject poles: the extremum's own derivative must actually vanish and
       the value must be finite — bisection straddling a singularity lands
       on the pole, where neither holds. */
    if (slope === null || y === null) continue;
    var dscale = Math.max(1e-9, Math.abs(d1), Math.abs(d2));
    if (Math.abs(slope) > 1e-3 * dscale + 1e-9) continue;
    if (out.length && Math.abs(out[out.length - 1].x - x) < (b - a) * 1e-9) continue;
    out.push({ x: x, y: y, kind: d1 > 0 ? 'max' : 'min' });
  }
  return out;
}

export function findIntersections(f, g, a, b) {
  var difference = function (x) {
    var fv = evaluate(f, x);
    var gv = evaluate(g, x);
    if (fv === null || gv === null) return NaN;
    return fv - gv;
  };
  var zeros = findZeros(difference, a, b);
  return zeros.map(function (x) {
    return { x: x, y: f(x) };
  });
}

function simpsonIntegral(f, from, to, n) {
  var h = (to - from) / n;
  var sum = 0;
  for (var i = 0; i <= n; i++) {
    var y = evaluate(f, from + h * i);
    if (y === null) return null;
    var weight = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
    sum += weight * y;
  }
  return (sum * h) / 3;
}

/* Composite Simpson on an even panel count. Any non-finite panel makes the
   integral improper for teaching purposes, and a doubling that does not
   converge is treated the same way: a pole just off the sampling grid must
   not masquerade as a large finite area. */
export function integrate(f, from, to) {
  if (!(from < to)) return null;
  var previous = null;
  /* Endpoint singular slopes (x^0.1 near zero) converge much more slowly
     than smooth curves. Keep doubling a bounded number of times; a true
     pole remains unstable by orders of magnitude instead of settling. */
  for (var n = 2048; n <= 16384; n *= 2) {
    var current = simpsonIntegral(f, from, to, n);
    if (current === null) return null;
    if (previous !== null) {
      var scale = Math.max(1, Math.abs(current));
      if (Math.abs(current - previous) <= 1e-5 * scale) return current;
    }
    previous = current;
  }
  return null;
}

/* One-shot analysis of an expression string, for callers that hold source
   text rather than evaluators. */
export function analyseExpression(expression, a, b, options) {
  var f = parseFunctionExpression(expression);
  var out = {};
  if (!options) return out;
  if (options.zeros) out.zeros = findZeros(f, a, b);
  if (options.extrema) out.extrema = findExtrema(f, a, b);
  if (Array.isArray(options.tangents))
    out.tangents = options.tangents
      .map(function (x0) {
        var y0 = evaluate(f, x0);
        var slope = derivative(f, x0);
        return y0 === null || slope === null ? null : { x: x0, y: y0, slope: slope };
      })
      .filter(Boolean);
  if (Array.isArray(options.integrals))
    out.integrals = options.integrals.map(function (span) {
      return { from: span[0], to: span[1], value: integrate(f, span[0], span[1]) };
    });
  return out;
}
