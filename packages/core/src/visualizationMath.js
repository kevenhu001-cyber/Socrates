/* Safe expression parsing and bounded sampling for function visualizations. */

// A small expression language avoids eval while covering the expected
// elementary functions. The parser returns a pure evaluator f(x).
export function parseFunctionExpression(source) {
  var input = String(source || '').replace(/\s+/g, '');
  var index = 0;
  var functions = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    exp: Math.exp,
    ln: Math.log,
    log:
      Math.log10 ||
      function (x) {
        return Math.log(x) / Math.LN10;
      },
    sqrt: Math.sqrt,
    abs: Math.abs,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    sign: Math.sign,
    heaviside: function (x) {
      return x >= 0 ? 1 : 0;
    },
    arcsin: Math.asin,
    arccos: Math.acos,
    arctan: Math.atan,
    cot: function (x) {
      return 1 / Math.tan(x);
    },
    sec: function (x) {
      return 1 / Math.cos(x);
    },
    csc: function (x) {
      return 1 / Math.sin(x);
    },
    log2: Math.log2,
  };
  /* Variadic and lazy-shape teaching functions. min/max take two or more
     arguments; if(condition, yes, no) selects piecewise branches. Numeric
     NaN propagation makes eager branch evaluation harmless here. */
  var variadic = {
    min: Math.min,
    max: Math.max,
    if: function (condition, yes, no) {
      return condition ? yes : no;
    },
    pow: Math.pow,
    atan2: Math.atan2,
    mod: function (a, b) {
      return a % b;
    },
  };
  /* Exact arities where the count is fixed; min/max take two or more. */
  var arity = { if: 3, pow: 2, atan2: 2, mod: 2 };
  /* Numerical analysis needs expression structure to distinguish cancellation
     residue from a positive offset. Keep it as non-enumerable metadata so the
     evaluator contract and ordinary sampling behavior are unchanged. */
  function attachAst(evaluator, ast) {
    Object.defineProperty(evaluator, 'socratesAst', { value: ast });
    return evaluator;
  }
  function peek() {
    return input[index] || '';
  }
  function consume(ch) {
    if (peek() === ch) {
      index += 1;
      return true;
    }
    return false;
  }
  function fail(message) {
    throw new Error(message + ' at character ' + (index + 1));
  }
  function binary(left, right, operator) {
    var evaluator;
    if (operator === '+')
      evaluator = function (x) {
        return left(x) + right(x);
      };
    else if (operator === '-')
      evaluator = function (x) {
        return left(x) - right(x);
      };
    else if (operator === '*')
      evaluator = function (x) {
        return left(x) * right(x);
      };
    else if (operator === '/')
      evaluator = function (x) {
        return left(x) / right(x);
      };
    else
      evaluator = function (x) {
        return Math.pow(left(x), right(x));
      };
    return attachAst(evaluator, {
      type: 'binary',
      operator: operator,
      left: left.socratesAst,
      right: right.socratesAst,
    });
  }
  function expression() {
    var left = term();
    while (peek() === '+' || peek() === '-') {
      var operator = input[index++],
        right = term();
      left = binary(left, right, operator);
    }
    return left;
  }
  /* Piecewise teaching functions need comparisons (1/0) and the ternary
     branch, layered below additive precedence in the usual order. */
  function compare(left, right, operator) {
    return attachAst(
      function (x) {
        var a = left(x),
          b = right(x);
        if (operator === '<') return a < b ? 1 : 0;
        if (operator === '>') return a > b ? 1 : 0;
        if (operator === '<=') return a <= b ? 1 : 0;
        if (operator === '>=') return a >= b ? 1 : 0;
        if (operator === '==') return a === b ? 1 : 0;
        return a !== b ? 1 : 0;
      },
      {
        type: 'compare',
        operator: operator,
        left: left.socratesAst,
        right: right.socratesAst,
      },
    );
  }
  function comparison() {
    var left = expression();
    var operator = null;
    if (input.slice(index, index + 2) === '<=') operator = '<=';
    else if (input.slice(index, index + 2) === '>=') operator = '>=';
    else if (input.slice(index, index + 2) === '==') operator = '==';
    else if (input.slice(index, index + 2) === '!=') operator = '!=';
    else if (peek() === '<') operator = '<';
    else if (peek() === '>') operator = '>';
    if (!operator) return left;
    index += operator.length;
    return compare(left, expression(), operator);
  }
  function conditional() {
    var condition = comparison();
    if (!consume('?')) return condition;
    var yes = conditional();
    if (!consume(':')) fail('Expected : in conditional');
    var no = conditional();
    return attachAst(
      function (x) {
        return condition(x) ? yes(x) : no(x);
      },
      {
        type: 'conditional',
        condition: condition.socratesAst,
        yes: yes.socratesAst,
        no: no.socratesAst,
      },
    );
  }
  function term() {
    var left = unary();
    while (peek() === '*' || peek() === '/') {
      var operator = input[index++],
        right = unary();
      left = binary(left, right, operator);
    }
    return left;
  }
  function power() {
    var left = atom();
    if (consume('^')) {
      var right = unary();
      return binary(left, right, '^');
    }
    return left;
  }
  function unary() {
    if (consume('+')) return unary();
    if (consume('-')) {
      var value = unary();
      return attachAst(
        function (x) {
          return -value(x);
        },
        { type: 'negate', argument: value.socratesAst },
      );
    }
    return power();
  }
  function atom() {
    if (consume('(')) {
      var nested = conditional();
      if (!consume(')')) fail('Expected )');
      return nested;
    }
    var number = input.slice(index).match(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i);
    if (number) {
      index += number[0].length;
      var numeric = Number(number[0]);
      return attachAst(
        function () {
          return numeric;
        },
        { type: 'constant', value: numeric },
      );
    }
    var identifier = input.slice(index).match(/^[A-Za-z][A-Za-z0-9_]*/);
    if (!identifier) fail('Expected a number, x, constant, or function');
    var name = identifier[0].toLowerCase();
    index += identifier[0].length;
    if (name === 'x')
      return attachAst(
        function (x) {
          return x;
        },
        { type: 'x' },
      );
    if (name === 'pi')
      return attachAst(
        function () {
          return Math.PI;
        },
        { type: 'constant', value: Math.PI },
      );
    if (name === 'e')
      return attachAst(
        function () {
          return Math.E;
        },
        { type: 'constant', value: Math.E },
      );
    if (!functions[name] && !variadic[name]) fail('Unsupported function ' + name);
    if (!consume('(')) fail('Expected ( after ' + name);
    if (variadic[name]) {
      var args = [conditional()];
      while (consume(',')) args.push(conditional());
      if (!consume(')')) fail('Expected ) after ' + name);
      if (arity[name] && args.length !== arity[name])
        fail(name + ' takes exactly ' + arity[name] + ' arguments');
      if ((name === 'min' || name === 'max') && args.length < 2)
        fail(name + ' takes at least 2 arguments');
      return attachAst(
        function (x) {
          return variadic[name].apply(
            null,
            args.map(function (arg) {
              return arg(x);
            }),
          );
        },
        {
          type: 'call',
          name: name,
          args: args.map(function (arg) {
            return arg.socratesAst;
          }),
        },
      );
    }
    var argument = conditional();
    if (!consume(')')) fail('Expected ) after ' + name);
    return attachAst(
      function (x) {
        return functions[name](argument(x));
      },
      { type: 'call', name: name, args: [argument.socratesAst] },
    );
  }
  var evaluator = conditional();
  if (index !== input.length) fail('Unexpected token ' + peek());
  return evaluator;
}

function defaultDomain(expression) {
  var source = String(expression).toLowerCase();
  /* Only the bare f(x) / f(-x) forms get the restricted domain: shifting or
     composing (ln(x+5), sqrt(1-x^2)) needs the symmetric default, and an
     authored domain is never overridden. */
  if (/^\s*(?:ln|log|sqrt)\s*\(\s*x\s*\)\s*$/.test(source)) return [0, 10];
  if (/^\s*(?:ln|log|sqrt)\s*\(\s*-\s*x\s*\)\s*$/.test(source)) return [-10, 0];
  if (/\btan\s*\(/.test(source)) return [-Math.PI, Math.PI];
  return [-10, 10];
}

export function robustExtent(values) {
  var finite = values.filter(Number.isFinite).sort(function (a, b) {
    return a - b;
  });
  if (!finite.length) return [-1, 1];
  var low = finite[Math.floor((finite.length - 1) * 0.02)];
  var high = finite[Math.ceil((finite.length - 1) * 0.98)];
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [-1, 1];
  if (low === high) {
    var unit = Math.abs(low) || 1;
    return [low - unit, high + unit];
  }
  var pad = (high - low) * 0.12;
  return [low - pad, high + pad];
}

export function sampleFunction(expression, domain, count) {
  var evaluator = parseFunctionExpression(expression);
  var selectedDomain = Array.isArray(domain) ? domain : defaultDomain(expression);
  var start = selectedDomain[0],
    end = selectedDomain[1],
    samples = Math.round(Math.max(120, Math.min(1600, Number.isFinite(count) ? count : 720)));
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
    throw new Error('Function domain must have two increasing finite values');

  /* Measurements are the honest uniform grid (incl. both exact endpoints):
     what the data table and CSV export show. Drawing points are a bounded
     adaptive refinement seeded from it — no synthetic gap values ever enter
     `measurements`. */
  function at(x) {
    var y;
    try {
      y = evaluator(x);
    } catch (_) {
      y = NaN;
    }
    return [x, Number.isFinite(y) ? y : null];
  }
  /* Weighted endpoints keep x finite even when start/end straddle ±1e308. */
  function coordinate(i, n) {
    if (!i) return start;
    if (i === n - 1) return end;
    var f = i / (n - 1);
    return Number.isFinite(end - start) ? start + (end - start) * f : start * (1 - f) + end * f;
  }
  var measurements = new Array(samples);
  for (var i = 0; i < samples; i++) measurements[i] = at(coordinate(i, samples));
  var base = robustExtent(
    measurements.map(function (p) {
      return p[1];
    }),
  );

  /* Bounded midpoint subdivision: each interval is probed at most once per
     breadth round, every kept probe becomes one drawing point, children
     reuse the shared edges so work stays linear (no recursion, max depth
     12, hard cap of 1600 drawing points). At counts above 1000 the drawing
     refines a coarser seed grid so real room remains under the cap. */
  var MAX_POINTS = 1600;
  var MAX_DEPTH = 12;
  var seed =
    samples <= 1000
      ? measurements
      : Array.from({ length: 1000 }, function (_, i) {
          return at(coordinate(i, 1000));
        });
  /* Splits spend `splitBudget`; null separators breaking a singularity get a
     small reserve so a busy smooth region cannot crowd the pole breaks out. */
  var budget = Math.max(0, MAX_POINTS - seed.length);
  var gapBudget = Math.min(32, budget);
  var splitBudget = budget - gapBudget;
  var additions = [];
  var forcedGaps = new Set();

  function breakEdgeAt(x, edge) {
    if (gapBudget > 0 || splitBudget > 0) {
      if (gapBudget > 0) gapBudget--;
      else splitBudget--;
      additions.push([x, null]);
      return;
    }
    /* Last resort with the point cap reached: blank this edge's nearer
       endpoint afterwards, in the drawn copy only — never measurements and
       never an unrelated vertex. */
    forcedGaps.add(Math.abs(edge.b[0] - x) < Math.abs(edge.a[0] - x) ? edge.b[0] : edge.a[0]);
  }
  var edges = [];
  for (i = 0; i < seed.length - 1; i++)
    edges.push({
      a: seed[i],
      b: seed[i + 1],
      depth: 0,
      parentError: Infinity,
      streak: 0,
    });

  function isFinitePoint(p) {
    return p[1] !== null;
  }
  function spanTol(a, b, m) {
    return Math.max(
      (base[1] - base[0]) * 0.00075,
      Math.max(Math.abs(a[1]), Math.abs(b[1]), Math.abs(m[1])) * 1e-5,
      Number.MIN_VALUE,
    );
  }

  var rounds = 0;
  while (edges.length && (splitBudget > 0 || gapBudget > 0) && rounds < MAX_DEPTH + 2) {
    rounds++;
    /* Transitions (finite/null edges) and high-error edges get budget first
       so a busy region cannot starve the poles. */
    edges.sort(function (e1, e2) {
      var t1 = isFinitePoint(e1.a) !== isFinitePoint(e1.b) ? 0 : 1;
      var t2 = isFinitePoint(e2.a) !== isFinitePoint(e2.b) ? 0 : 1;
      return t1 - t2 || e2.parentError - e1.parentError;
    });
    var next = [];
    for (var e = 0; e < edges.length; e++) {
      var edge = edges[e];
      var a0 = edge.a[0],
        b0 = edge.b[0];
      var mid = a0 + (b0 - a0) / 2;
      if (!(mid > a0 && mid < b0)) continue; // no representable interior point
      /* Snap a straddling midpoint onto exact zero so pole probes hit it. */
      if (
        a0 < 0 &&
        b0 > 0 &&
        Math.abs(mid) <= 2 * Number.EPSILON * Math.max(Math.abs(start), Math.abs(end))
      )
        mid = 0;
      var m = at(mid);
      var aF = isFinitePoint(edge.a),
        bF = isFinitePoint(edge.b),
        mF = isFinitePoint(m);
      if (!aF && !bF && !mF) continue; // dead region, nothing to find
      if (aF && bF && mF) {
        var error = Math.abs(m[1] - (edge.a[1] / 2 + edge.b[1] / 2));
        var tol = spanTol(edge.a, edge.b, m);
        if (error > tol) {
          /* Sustained non-shrinking error while values outgrow the uniform
             base means the chord is chasing a singularity, not a feature: a
             smooth peak's error collapses once probes close in, and a steep
             but bounded curve (a shifted atan) never outgrows its own range.
             Break the drawn edge at an interior null so no stroke spans it;
             the real endpoints stay. */
          var streak = error >= 0.85 * edge.parentError ? edge.streak + 1 : 0;
          var grown =
            Math.max(Math.abs(edge.a[1]), Math.abs(edge.b[1]), Math.abs(m[1])) >
            2 * Math.max(Math.abs(base[0]), Math.abs(base[1]));
          /* Odd pole signature: opposite-sign endpoints while the midpoint
             already outruns both — no smooth peak can look like that. */
          var oddPole =
            edge.a[1] * edge.b[1] < 0 &&
            Math.abs(m[1]) > 2 * Math.max(Math.abs(edge.a[1]), Math.abs(edge.b[1])) &&
            Math.abs(m[1]) > base[1] - base[0];
          if (((streak >= 4 || edge.depth >= MAX_DEPTH) && streak > 0 && grown) || oddPole) {
            breakEdgeAt(mid, edge);
            continue;
          }
          if (edge.depth < MAX_DEPTH && splitBudget > 0) {
            additions.push(m);
            splitBudget--;
            next.push({
              a: edge.a,
              b: m,
              depth: edge.depth + 1,
              parentError: error,
              streak: streak,
            });
            next.push({
              a: m,
              b: edge.b,
              depth: edge.depth + 1,
              parentError: error,
              streak: streak,
            });
          }
        }
        continue; // smooth enough, or out of split budget — keep the chord
      }
      /* Mixed or island edge: bisect transitions while budget lasts; a
         both-null child is already done. Without any budget the midpoint
         gap still breaks the drawn chord — the curve is really absent
         there, and drawing through it would be a lie. */
      if (edge.depth >= MAX_DEPTH || splitBudget <= 0) {
        if (!mF && (aF || bF)) breakEdgeAt(mid, edge);
        continue;
      }
      var kids = [
        [edge.a, m],
        [m, edge.b],
      ];
      var pushed = false;
      for (var k = 0; k < 2; k++) {
        var p = kids[k][0],
          q = kids[k][1];
        if (!isFinitePoint(p) && !isFinitePoint(q)) continue;
        next.push({ a: p, b: q, depth: edge.depth + 1, parentError: edge.parentError, streak: 0 });
        pushed = true;
      }
      if (pushed) {
        additions.push(m);
        splitBudget--;
      }
    }
    edges = next;
  }

  var points = additions.length ? seed.concat(additions) : measurements.slice();
  points.sort(function (p, q) {
    return p[0] - q[0];
  });
  /* Exhausted-budget pole breaks blank the remembered endpoint in the
     drawn copy only — measurements keep their real value. */
  if (forcedGaps.size)
    for (i = 0; i < points.length; i++)
      if (points[i][1] !== null && forcedGaps.has(points[i][0])) points[i] = [points[i][0], null];

  /* Drawing extent: refined samples expose smooth peaks the uniform grid
     clipped (8% pad); but runaway outliers next to a real gap must not drag
     the y axis out, so only then fall back to the uniform robust extent. */
  var lo = Infinity,
    hi = -Infinity,
    hasGap = false;
  for (i = 0; i < points.length; i++) {
    var v = points[i][1];
    if (v === null) {
      hasGap = true;
      continue;
    }
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  var extent;
  if (!Number.isFinite(lo)) {
    extent = base;
  } else {
    var span = base[1] - base[0];
    if (hasGap && (lo < base[0] - span || hi > base[1] + span)) {
      extent = base;
    } else if (lo === hi) {
      var unit = Math.abs(lo) || 1;
      extent = [lo - unit, hi + unit];
    } else {
      var pad = hi * 0.08 - lo * 0.08;
      var loPad = lo - pad,
        hiPad = hi + pad;
      extent = [Number.isFinite(loPad) ? loPad : lo, Number.isFinite(hiPad) ? hiPad : hi];
    }
  }
  return {
    points: points,
    measurements: measurements,
    extent: extent,
    domain: selectedDomain,
    evaluator: evaluator,
  };
}
