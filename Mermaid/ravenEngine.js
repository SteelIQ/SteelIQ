/* RAVEN Engine — parser + safe expression evaluator.
 * Supported starter syntax:
 *   ##diagram "Title"
 *   #width = 12
 *   ##calc #area = #width * #height
 *   ##rect Room [120, 80]
 *   ##circle Start [40]
 *   ##diamond Check ["Valid?"]
 *   ##text Result ["Area = ${#area}"]
 *   A -> B
 *   A -> B [yes]
 *
 * This is an MVP language engine, not a production compiler.
 */
(function (global) {
  'use strict';

  const SHAPES = new Set(['rect','square','circle','oval','diamond','parallelogram','text','hexagon','triangle']);
  const BUILTINS = {
    pi: Math.PI,
    sqrt: Math.sqrt,
    ceil: Math.ceil,
    floor: Math.floor,
    round: Math.round,
    abs: Math.abs,
    min: Math.min,
    max: Math.max
  };

  function splitArgs(input) {
    const out = []; let buf = '', quote = null, depth = 0, escaped = false;
    for (const ch of input) {
      if (escaped) { buf += ch; escaped = false; continue; }
      if (ch === '\\' && quote) { buf += ch; escaped = true; continue; }
      if ((ch === '"' || ch === "'") && (!quote || quote === ch)) { quote = quote ? null : ch; buf += ch; continue; }
      if (!quote) {
        if ('([{'.includes(ch)) depth++;
        if (')]}'.includes(ch)) depth--;
        if (ch === ',' && depth === 0) { out.push(buf.trim()); buf = ''; continue; }
      }
      buf += ch;
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function stripQuotes(s) {
    s = String(s).trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      return s.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'");
    }
    return s;
  }

  function tokenize(expr) {
    const tokens = [];
    const re = /\s*(#?[A-Za-z_][\w.-]*|\d+(?:\.\d+)?|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|===|!==|==|!=|<=|>=|&&|\|\||[()+\-*/%<>&!,])/gy;
    let pos = 0;
    while (pos < expr.length) {
      re.lastIndex = pos;
      const m = re.exec(expr);
      if (!m) throw new Error('Unexpected character near "' + expr.slice(pos, pos + 12) + '"');
      tokens.push(m[1]); pos = re.lastIndex;
    }
    return tokens;
  }

  function evaluate(expr, scope) {
    const tokens = tokenize(String(expr)); let i = 0;
    const peek = () => tokens[i];
    const take = () => tokens[i++];
    const expect = t => { if (take() !== t) throw new Error('Expected "' + t + '"'); };
    function primary() {
      const t = take();
      if (t == null) throw new Error('Expected an expression');
      if (t === '(') { const v = logicalOr(); expect(')'); return v; }
      if (t === '!') return !primary();
      if (t === '-') return -Number(primary());
      if (/^\d/.test(t)) return Number(t);
      if (t[0] === '"' || t[0] === "'") return stripQuotes(t);
      if (t === 'true') return true;
      if (t === 'false') return false;
      if (t === 'null') return null;
      let name = t.startsWith('#') ? t.slice(1) : t;
      if (peek() === '(' && Object.prototype.hasOwnProperty.call(BUILTINS, name)) {
        take(); const args = [];
        if (peek() !== ')') { do { args.push(logicalOr()); if (peek() !== ',') break; take(); } while (true); }
        expect(')'); return BUILTINS[name](...args);
      }
      if (Object.prototype.hasOwnProperty.call(scope, name)) return scope[name];
      if (Object.prototype.hasOwnProperty.call(BUILTINS, name)) return BUILTINS[name];
      throw new Error('Unknown variable "' + t + '"');
    }
    function mul() { let v = primary(); while (['*','/','%'].includes(peek())) { const op=take(), r=primary(); v=op==='*'?v*r:op==='/'?v/r:v%r; } return v; }
    function add() { let v=mul(); while (['+','-'].includes(peek())) { const op=take(),r=mul(); v=op==='+'?v+r:v-r; } return v; }
    function compare() { let v=add(); while (['==','===','!=','!==','<','>','<=','>='].includes(peek())) { const op=take(),r=add(); v=op==='=='||op==='==='?v===r:op==='!='||op==='!=='?v!==r:op==='<'?v<r:op==='>'?v>r:op==='<='?v<=r:v>=r; } return v; }
    function logicalAnd() { let v=compare(); while (['&','&&'].includes(peek())) { take(); const r=compare(); v=Boolean(v && r); } return v; }
    function logicalOr() { let v=logicalAnd(); while (['|','||'].includes(peek())) { take(); const r=logicalAnd(); v=Boolean(v || r); } return v; }
    const result = logicalOr();
    if (i < tokens.length) throw new Error('Unexpected token "' + tokens[i] + '"');
    return result;
  }

  function interpolate(text, scope) {
    return String(text).replace(/\$\{([^}]+)\}/g, (_, expr) => {
      try { return String(evaluate(expr, scope)); } catch (_) { return '${' + expr + '}'; }
    });
  }

  function parse(source) {
    const lines = String(source || '').split(/\r?\n/);
    const model = { title: 'Untitled RAVEN diagram', variables: {}, shapes: [], connections: [], warnings: [], errors: [], source };
    const shapeById = new Map();
    const pendingCalcs = [];
    function err(line, message) { model.errors.push({ line, message }); }
    function addShape(id, type, args, lineNo) {
      if (!id || !/^[A-Za-z_][\w-]*$/.test(id)) { err(lineNo, 'Invalid shape name "' + id + '"'); return; }
      if (shapeById.has(id)) { err(lineNo, 'Duplicate shape "' + id + '"'); return; }
      if (!SHAPES.has(type)) { err(lineNo, 'Unknown shape type "' + type + '"'); return; }
      let width=140, height=70, radius=38, label=id;
      const isNum = v => typeof v === 'number' && Number.isFinite(v);
      if (type === 'circle') {
        if (isNum(args[0])) { radius = Math.max(4,args[0]); label = args[1] != null ? String(args[1]) : id; }
        else { label = args[0] != null ? String(args[0]) : id; }
        width = height = radius*2;
      } else if (type === 'text') {
        label = args[0] != null ? String(args[0]) : id;
        width = Math.max(100, label.length*8+28); height=48;
      } else if (type === 'diamond' || type === 'oval' || type === 'parallelogram') {
        if (isNum(args[0])) {
          width = Math.max(50,args[0]); height = isNum(args[1]) ? Math.max(35,args[1]) : (type==='diamond'?90:70);
          label = args[2] != null ? String(args[2]) : id;
        } else {
          label = args[0] != null ? String(args[0]) : id;
          width = type==='diamond' ? 150 : 140; height = type==='diamond' ? 90 : 60;
        }
      } else if (type === 'triangle' || type === 'hexagon') {
        width = isNum(args[0]) ? Math.max(40,args[0]) : 120;
        height = isNum(args[1]) ? Math.max(35,args[1]) : 80;
        label = args[2] != null ? String(args[2]) : (typeof args[0] === 'string' ? args[0] : id);
      } else {
        if (isNum(args[0])) {
          width = Math.max(40,args[0]); height = isNum(args[1]) ? Math.max(35,args[1]) : 70;
          label = args[2] != null ? String(args[2]) : id;
        } else {
          label = args[0] != null ? String(args[0]) : id;
        }
        if (type==='square') height=width;
      }
      const shape = { id, type, width, height, radius, label, line: lineNo, style: {} };
      shapeById.set(id, shape); model.shapes.push(shape);
    }

    lines.forEach((raw, idx) => {
      const lineNo = idx + 1;
      const line = raw.replace(/\/\/.*$/, '').trim();
      if (!line) return;
      let m;
      if ((m = line.match(/^##diagram\s+(.+)$/))) { model.title=stripQuotes(m[1]); return; }
      if ((m = line.match(/^#([A-Za-z_][\w-]*)\s*=\s*(.+)$/))) {
        try { model.variables[m[1]] = evaluate(m[2], model.variables); }
        catch (e) {
          // Plain unquoted identifiers are not accepted as strings.
          err(lineNo, e.message);
        }
        return;
      }
      if ((m = line.match(/^##calc\s+#?([A-Za-z_][\w-]*)\s*=\s*(.+)$/))) {
        pendingCalcs.push({ name:m[1], expr:m[2], line:lineNo }); return;
      }
      if ((m = line.match(/^##([a-z]+)\s+([A-Za-z_][\w-]*)\s*\[([\s\S]*)\]\s*(?:\{[\s\S]*\})?$/))) {
        const type=m[1], id=m[2], args=splitArgs(m[3]).map(a => {
          const s=a.trim();
          if (/^#/.test(s) || /^\d/.test(s) || /^(true|false|null|\(|!)/.test(s)) {
            try { return evaluate(s, model.variables); } catch (_) { return s; }
          }
          return stripQuotes(s);
        });
        addShape(id,type,args,lineNo); return;
      }
      if ((m = line.match(/^([A-Za-z_][\w-]*)\s*(->|<->)\s*([A-Za-z_][\w-]*)(?:\s*\[([^\]]*)\])?$/))) {
        model.connections.push({ from:m[1], operator:m[2], to:m[3], label:m[4] ? stripQuotes(m[4]) : '', line:lineNo }); return;
      }
      err(lineNo, 'Unrecognized RAVEN statement');
    });

    // Evaluate derived calculations in declaration order, with retries for forward dependencies.
    let remaining = pendingCalcs.slice(), progress = true;
    while (remaining.length && progress) {
      progress=false;
      remaining=remaining.filter(c => {
        try { model.variables[c.name]=evaluate(c.expr, model.variables); progress=true; return false; }
        catch (_) { return true; }
      });
    }
    remaining.forEach(c => err(c.line, 'Could not evaluate calculation "'+c.name+'": check its variables and expression.'));
    model.connections.forEach(c => {
      if (!shapeById.has(c.from)) err(c.line, 'Connection source "'+c.from+'" does not exist.');
      if (!shapeById.has(c.to)) err(c.line, 'Connection target "'+c.to+'" does not exist.');
    });
    model.shapes.forEach(s => { s.label=interpolate(s.label, model.variables); });
    return model;
  }

  global.Raven = global.Raven || {};
  global.Raven.Engine = { parse, evaluate, interpolate, version: '0.1.0' };
})(window);
