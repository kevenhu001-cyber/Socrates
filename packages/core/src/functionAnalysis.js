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
   zero floor, while smooth tails such as exp(-x^2) barely move. Positive
   offsets can show the same black-box residue, so admission is gated by the
   expression-interval certificate below rather than by a noise ceiling. */
function localTouchFloor(f, x, minimum, zeroFloor, inwardDirection) {
  if (minimum === null) return zeroFloor;
  /* One side may be outside the mathematical domain at an endpoint. Endpoint
     noise is measured only inside the plotted interval: a jump just off-plot
     is not evaluation residue and must not make every plotted value look like
     zero. Interior candidates still inspect both sides. Very flat fractional
     powers can map several distinct adjacent x values to the same y, so use
     a sixteen-step representable neighbourhood instead of only the immediate
     neighbours. */
  var noise = 0;
  var directions = inwardDirection ? [inwardDirection] : [-1, 1];
  for (var directionIndex = 0; directionIndex < directions.length; directionIndex++) {
    var direction = directions[directionIndex];
    var neighbour = x;
    for (var step = 0; step < 16; step++) {
      neighbour = nextRepresentable(neighbour, direction);
      var value = evaluate(f, neighbour);
      if (value !== null) noise = Math.max(noise, Math.abs(Math.abs(value) - Math.abs(minimum)));
    }
  }
  return Math.max(zeroFloor, noise * 4);
}

/* Conservative interval evaluation over the parsed expression tree. It is
   only a negative certificate: unsupported or widened operations return the
   whole real line and fall back to numerical evidence, but an arithmetic
   interval that stays strictly positive proves that no amount of floating-
   point residue is a root. That separates sqrt(abs(x))+1e-13 from a true
   touching cusp without hard-coding either expression shape. */
var REAL_INTERVAL = { lo: -Infinity, hi: Infinity, empty: false };
var EMPTY_INTERVAL = { lo: Infinity, hi: -Infinity, empty: true };

function withPartial(value, partial) {
  if (!partial || value.partial) return value;
  return { lo: value.lo, hi: value.hi, empty: value.empty, partial: true };
}

function outwardValue(value, direction) {
  for (var step = 0; step < 4; step++) value = nextRepresentable(value, direction);
  return value;
}

function outwardInterval(lo, hi) {
  if (Number.isNaN(lo) || Number.isNaN(hi)) return REAL_INTERVAL;
  return {
    lo: Number.isFinite(lo) ? outwardValue(lo, -1) : lo,
    hi: Number.isFinite(hi) ? outwardValue(hi, 1) : hi,
    empty: false,
  };
}

function pointInterval(value) {
  return outwardInterval(value, value);
}

function intervalIntersection(value, lo, hi) {
  /* Domain clipping is not evidence that the discarded inputs vanished:
     JavaScript comparisons and Heaviside still turn those NaN results into
     finite values. Remember that some inputs took the invalid path. */
  var partial = value.partial || value.lo < lo || value.hi > hi;
  if (value.empty) return withPartial(EMPTY_INTERVAL, partial);
  var low = Math.max(value.lo, lo),
    high = Math.min(value.hi, hi);
  if (low > high) return withPartial(EMPTY_INTERVAL, partial);
  return withPartial({ lo: low, hi: high, empty: false }, partial);
}

function intervalBinary(left, right, operator) {
  var partial = left.partial || right.partial;
  if (left.empty || right.empty) return withPartial(EMPTY_INTERVAL, partial);
  if (operator === '+')
    return withPartial(outwardInterval(left.lo + right.lo, left.hi + right.hi), partial);
  if (operator === '-')
    return withPartial(outwardInterval(left.lo - right.hi, left.hi - right.lo), partial);
  if (operator === '*') {
    var products = [left.lo * right.lo, left.lo * right.hi, left.hi * right.lo, left.hi * right.hi];
    if (products.some(Number.isNaN)) return withPartial(REAL_INTERVAL, partial);
    return withPartial(
      outwardInterval(Math.min.apply(null, products), Math.max.apply(null, products)),
      partial,
    );
  }
  if (operator === '/') {
    if (right.lo <= 0 && right.hi >= 0) return withPartial(REAL_INTERVAL, partial);
    var quotients = [
      left.lo / right.lo,
      left.lo / right.hi,
      left.hi / right.lo,
      left.hi / right.hi,
    ];
    if (quotients.some(Number.isNaN)) return withPartial(REAL_INTERVAL, partial);
    return withPartial(
      outwardInterval(Math.min.apply(null, quotients), Math.max.apply(null, quotients)),
      partial,
    );
  }
  return intervalPower(left, right, null);
}

function intervalPower(base, exponent, exponentNode) {
  var partial = base.partial || exponent.partial;
  if (base.empty || exponent.empty) return withPartial(EMPTY_INTERVAL, partial);
  var power = null;
  if (exponentNode && exponentNode.type === 'constant') power = exponentNode.value;
  else if (exponent.lo === exponent.hi) power = exponent.lo;
  if (power === null || !Number.isFinite(power)) return withPartial(REAL_INTERVAL, partial);
  if (power === 0) return pointInterval(1);
  if (Number.isInteger(power)) {
    if (power < 0) {
      if (base.lo <= 0 && base.hi >= 0) return withPartial(REAL_INTERVAL, partial);
      var positive = intervalPower(base, { lo: -power, hi: -power, empty: false });
      if (positive.empty) return positive;
      var quotients = [1 / positive.lo, 1 / positive.hi];
      if (quotients.some(Number.isNaN)) return withPartial(REAL_INTERVAL, partial);
      return withPartial(
        outwardInterval(Math.min.apply(null, quotients), Math.max.apply(null, quotients)),
        partial,
      );
    }
    if (power % 2)
      return withPartial(
        outwardInterval(Math.pow(base.lo, power), Math.pow(base.hi, power)),
        partial,
      );
    var lowMagnitude =
      base.lo <= 0 && base.hi >= 0 ? 0 : Math.min(Math.abs(base.lo), Math.abs(base.hi));
    var highMagnitude = Math.max(Math.abs(base.lo), Math.abs(base.hi));
    return withPartial(
      outwardInterval(Math.pow(lowMagnitude, power), Math.pow(highMagnitude, power)),
      partial,
    );
  }
  /* Non-integral powers are finite only on the non-negative subdomain. The
     negative part is absent rather than evidence either way. */
  var domain = intervalIntersection(base, 0, Infinity);
  partial = partial || domain.partial;
  if (domain.empty) return withPartial(EMPTY_INTERVAL, partial);
  if (power < 0 && domain.lo === 0) return withPartial(REAL_INTERVAL, partial);
  var low = Math.pow(domain.lo, power),
    high = Math.pow(domain.hi, power);
  if (Number.isNaN(low) || Number.isNaN(high)) return withPartial(REAL_INTERVAL, partial);
  return withPartial(power > 0 ? outwardInterval(low, high) : outwardInterval(high, low), partial);
}

function intervalUnion(left, right) {
  var partial = left.partial || right.partial;
  if (left.empty) return withPartial(right, partial);
  if (right.empty) return withPartial(left, partial);
  return withPartial(
    outwardInterval(Math.min(left.lo, right.lo), Math.max(left.hi, right.hi)),
    partial,
  );
}

function intervalComparison(left, right, operator) {
  /* JavaScript comparisons never propagate NaN: every ordering/equality
     test is false, while inequality is true. Domain clipping therefore does
     not make the comparison empty; it adds that fixed invalid-input outcome. */
  var invalidOutcome = operator === '!=' ? 1 : 0;
  if (left.empty || right.empty) return pointInterval(invalidOutcome);
  var yes = false,
    no = false;
  if (operator === '<') {
    yes = left.hi < right.lo;
    no = left.lo >= right.hi;
  } else if (operator === '<=') {
    yes = left.hi <= right.lo;
    no = left.lo > right.hi;
  } else if (operator === '>') {
    yes = left.lo > right.hi;
    no = left.hi <= right.lo;
  } else if (operator === '>=') {
    yes = left.lo >= right.hi;
    no = left.hi < right.lo;
  } else if (operator === '==') {
    yes = left.lo === left.hi && right.lo === right.hi && left.lo === right.lo;
    no = left.hi < right.lo || right.hi < left.lo;
  } else {
    yes = left.hi < right.lo || right.hi < left.lo;
    no = left.lo === left.hi && right.lo === right.hi && left.lo === right.lo;
  }
  var result = yes ? pointInterval(1) : no ? pointInterval(0) : outwardInterval(0, 1);
  if (left.partial || right.partial) return intervalUnion(result, pointInterval(invalidOutcome));
  return result;
}

function intervalConditional(condition, yes, no) {
  /* Interval arithmetic does not track inputs where the condition became
     NaN; JavaScript treats those as false. Use the envelope of both branches
     rather than letting a finite positive-looking condition hide that path. */
  return intervalUnion(yes, no);
}

function intervalCall(name, args, xInterval) {
  if (
    !args.length ||
    args.some(function (arg) {
      return !arg;
    })
  )
    return REAL_INTERVAL;
  var first = intervalEvaluate(args[0], xInterval);
  if (name === 'abs') {
    if (first.empty) return first;
    var absolute =
      first.hi < 0
        ? outwardInterval(Math.abs(first.hi), Math.abs(first.lo))
        : first.lo > 0
          ? outwardInterval(Math.abs(first.lo), Math.abs(first.hi))
          : outwardInterval(0, Math.max(Math.abs(first.lo), Math.abs(first.hi)));
    return withPartial(absolute, first.partial);
  }
  if (name === 'sqrt') {
    var sqrtDomain = intervalIntersection(first, 0, Infinity);
    if (sqrtDomain.empty) return sqrtDomain;
    return withPartial(
      outwardInterval(Math.sqrt(sqrtDomain.lo), Math.sqrt(sqrtDomain.hi)),
      sqrtDomain.partial,
    );
  }
  if (name === 'exp') {
    if (first.empty) return first;
    return withPartial(outwardInterval(Math.exp(first.lo), Math.exp(first.hi)), first.partial);
  }
  if (name === 'ln' || name === 'log' || name === 'log2') {
    var logDomain = intervalIntersection(first, 0, Infinity);
    if (logDomain.empty) return logDomain;
    if (logDomain.lo === 0) return withPartial(REAL_INTERVAL, logDomain.partial);
    var transform = name === 'ln' ? Math.log : name === 'log2' ? Math.log2 : Math.log10;
    var low = transform(logDomain.lo),
      high = transform(logDomain.hi);
    if (!Number.isFinite(low) || !Number.isFinite(high))
      return withPartial(REAL_INTERVAL, logDomain.partial);
    return withPartial(outwardInterval(low, high), logDomain.partial);
  }
  if (name === 'sin' || name === 'cos') {
    if (first.empty) return first;
    return withPartial(outwardInterval(-1, 1), first.partial);
  }
  if (name === 'sign') {
    if (first.empty) return first;
    var lowest = first.lo < 0 ? -1 : first.lo <= 0 && first.hi >= 0 ? 0 : 1;
    var highest = first.hi > 0 ? 1 : first.lo <= 0 && first.hi >= 0 ? 0 : -1;
    return withPartial(outwardInterval(lowest, highest), first.partial);
  }
  if (name === 'heaviside') {
    /* The teaching evaluator defines NaN as false for x >= 0, so unlike the
       strictly real-valued elementary functions a wholly non-finite input
       still produces the finite value zero. */
    if (first.empty) return pointInterval(0);
    var step =
      first.hi < 0 ? pointInterval(0) : first.lo >= 0 ? pointInterval(1) : outwardInterval(0, 1);
    return first.partial ? intervalUnion(step, pointInterval(0)) : step;
  }
  if (name === 'floor' || name === 'ceil' || name === 'round') {
    if (first.empty) return first;
    var stepTransform = name === 'floor' ? Math.floor : name === 'ceil' ? Math.ceil : Math.round;
    var stepLow = stepTransform(first.lo),
      stepHigh = stepTransform(first.hi);
    if (!Number.isFinite(stepLow) || !Number.isFinite(stepHigh))
      return withPartial(REAL_INTERVAL, first.partial);
    return withPartial(outwardInterval(stepLow, stepHigh), first.partial);
  }
  if (name === 'if' && args.length === 3)
    return intervalConditional(
      first,
      intervalEvaluate(args[1], xInterval),
      intervalEvaluate(args[2], xInterval),
    );
  if (name === 'pow' && args.length === 2)
    return intervalPower(first, intervalEvaluate(args[1], xInterval), args[1]);
  if ((name === 'min' || name === 'max') && args.length >= 2) {
    var values = [first].concat(
      args.slice(1).map(function (arg) {
        return intervalEvaluate(arg, xInterval);
      }),
    );
    if (
      values.some(function (value) {
        return value.empty;
      })
    )
      return withPartial(
        EMPTY_INTERVAL,
        values.some(function (value) {
          return value.partial;
        }),
      );
    var lows = values.map(function (value) {
        return value.lo;
      }),
      highs = values.map(function (value) {
        return value.hi;
      });
    var extreme =
      name === 'min'
        ? outwardInterval(Math.min.apply(null, lows), Math.min.apply(null, highs))
        : outwardInterval(Math.max.apply(null, lows), Math.max.apply(null, highs));
    return withPartial(
      extreme,
      values.some(function (value) {
        return value.partial;
      }),
    );
  }
  return REAL_INTERVAL;
}

function intervalEvaluate(node, xInterval) {
  if (!node) return REAL_INTERVAL;
  if (node.type === 'constant') return pointInterval(node.value);
  if (node.type === 'x') return outwardInterval(xInterval.lo, xInterval.hi);
  if (node.type === 'negate') {
    var argument = intervalEvaluate(node.argument, xInterval);
    if (argument.empty) return argument;
    return withPartial(outwardInterval(-argument.hi, -argument.lo), argument.partial);
  }
  if (node.type === 'binary') {
    var left = intervalEvaluate(node.left, xInterval),
      right = intervalEvaluate(node.right, xInterval);
    if (node.operator === '^') return intervalPower(left, right, node.right);
    return intervalBinary(left, right, node.operator);
  }
  if (node.type === 'compare')
    return intervalComparison(
      intervalEvaluate(node.left, xInterval),
      intervalEvaluate(node.right, xInterval),
      node.operator,
    );
  if (node.type === 'conditional')
    return intervalConditional(
      intervalEvaluate(node.condition, xInterval),
      intervalEvaluate(node.yes, xInterval),
      intervalEvaluate(node.no, xInterval),
    );
  if (node.type === 'call') return intervalCall(node.name, node.args || [], xInterval);
  return REAL_INTERVAL;
}

function intervalMayIncludeZero(f, lo, hi) {
  if (!f || !f.socratesAst) return true;
  try {
    var low = Math.min(lo, hi),
      high = Math.max(lo, hi);
    var value = intervalEvaluate(f.socratesAst, { lo: low, hi: high });
    if (value.empty) return false;
    return value.lo <= 0 && value.hi >= 0;
  } catch (_) {
    return true;
  }
}

function endpointMayIncludeZero(f, x, direction) {
  var edge = x;
  for (var step = 0; step < 4; step++) edge = nextRepresentable(edge, direction);
  return intervalMayIncludeZero(f, Math.min(x, edge), Math.max(x, edge));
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
    const inward = endpointIndex === 0 ? 1 : -1;
    const endpointFloor = localTouchFloor(f, endpoint[0], endpoint[1], zeroFloor, inward);
    if (
      endpoint[1] !== null &&
      Math.abs(endpoint[1]) <= endpointFloor &&
      endpointMayIncludeZero(f, endpoint[0], inward)
    )
      push(endpoint[0]);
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
    /* Tangential admission pairs local cancellation noise with the interval
       certificate: irrational cusp roots can carry large residue, while a
       positive offset with the same black-box residue is rejected. */
    var touchFloor = localTouchFloor(f, x, minimum, zeroFloor);
    if (minimum !== null && Math.abs(minimum) <= touchFloor && intervalMayIncludeZero(f, lo, hi))
      push(x);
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
  if (f.socratesAst && g.socratesAst)
    Object.defineProperty(difference, 'socratesAst', {
      value: { type: 'binary', operator: '-', left: f.socratesAst, right: g.socratesAst },
    });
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
