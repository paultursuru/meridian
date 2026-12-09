// njs: whether a request for a page should get its Markdown copy instead of
// the HTML. Ranks text/markdown against text/html the way RFC 9110 reads an
// Accept header, with the most specific range deciding each type's q-value.
// Markdown wins on a higher q, or on a tie only when the client named
// text/markdown itself, so a browser's `*/*` still gets HTML. Never looks at
// the User-Agent.
//
// Plain ES5 on purpose: the njs shipped in nginx:alpine rejects for...of,
// destructuring, named exports and the like with a config error, which stops
// nginx.

var EXACT = 3;
var SUBTYPE = 2;
var ANY = 1;

function parse(header) {
  return header.split(',').map(function (part) {
    var params = part.split(';').map(function (s) { return s.trim().toLowerCase(); });
    var q = 1;
    for (var i = 1; i < params.length; i++) {
      if (params[i].indexOf('q=') === 0) q = Number(params[i].slice(2));
    }
    if (isNaN(q)) q = 1;
    return { range: params[0], q: Math.min(Math.max(q, 0), 1) };
  });
}

function rank(ranges, type) {
  var family = type.split('/')[0] + '/*';
  var best = null;
  for (var i = 0; i < ranges.length; i++) {
    var range = ranges[i].range;
    var specificity =
      range === type ? EXACT :
      range === family ? SUBTYPE :
      range === '*/*' ? ANY : 0;
    if (specificity > (best ? best.specificity : 0)) {
      best = { q: ranges[i].q, specificity: specificity };
    }
  }
  return best;
}

// '1' for Markdown, '' for HTML. Nothing acceptable gets HTML, which the
// spec allows in place of a 406.
function wantsMarkdown(accept) {
  if (!accept) return '';
  var ranges = parse(accept);
  var md = rank(ranges, 'text/markdown');
  if (!md || md.q === 0) return '';
  var html = rank(ranges, 'text/html');
  var htmlQ = html ? html.q : 0;
  if (md.q > htmlQ) return '1';
  return md.q === htmlQ && md.specificity === EXACT ? '1' : '';
}

function markdown(r) {
  return wantsMarkdown(r.headersIn.Accept);
}

// njs only allows a default export.
export default { markdown, wantsMarkdown };
