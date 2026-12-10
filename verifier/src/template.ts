/**
 * Link templates: the v0 subset of RFC 6570 URI Templates.
 *
 * A template is an absolute https URL, written exactly as the WHATWG URL parser
 * serializes it, ending in at most one expression: a form-style query expansion
 * such as "{?k,v,mode}". Variable names are 1 to 64 ASCII letters, digits or
 * underscores. A link matches when its path equals the template's path
 * exactly; the query fields are then checked against the manifest's rules.
 *
 * Everything else RFC 6570 defines is rejected with unsupported_template:
 * simple "{a}", reserved "{+a}", fragment "{#a}", label "{.a}", path "{/a}",
 * path-style "{;a}" and continuation "{&a}" expansions, the reserved operators,
 * the explode "*" and prefix ":n" modifiers, dotted or percent-encoded names,
 * more than one expression, an expression before the end, and a literal query
 * or fragment.
 */
import type { ReasonCode } from './reasons.ts';

export interface ParsedTemplate {
  /** The template without its expression, for example "https://prospects.fyi/add". */
  base: string;
  /** The serialized origin, for example "https://prospects.fyi". */
  origin: string;
  /** The exact path a link must have, for example "/add". */
  path: string;
  /** The query variables, in template order. Empty when there is no expression. */
  vars: string[];
}

export type TemplateResult =
  | { ok: true; template: ParsedTemplate }
  | { ok: false; reason: ReasonCode; message: string };

const VARNAME = /^[A-Za-z0-9_]{1,64}$/;

const OPERATORS: Record<string, string> = {
  '+': 'reserved expansion, {+var}',
  '#': 'fragment expansion, {#var}',
  '.': 'label expansion, {.var}',
  '/': 'path segment expansion, {/var}',
  ';': 'path-style parameter expansion, {;var}',
  '&': 'form-style query continuation, {&var}',
  '=': 'the reserved operator "="',
  ',': 'the reserved operator ","',
  '!': 'the reserved operator "!"',
  '@': 'the reserved operator "@"',
  '|': 'the reserved operator "|"',
};

export function parseTemplate(template: string): TemplateResult {
  const unsupported = (message: string): TemplateResult => ({
    ok: false,
    reason: 'unsupported_template',
    message: `${message}; v0 supports only one form-style query expansion, like {?a,b}, at the end of the template`,
  });
  const bad = (message: string): TemplateResult => ({ ok: false, reason: 'bad_manifest', message });

  const open = template.indexOf('{');
  const close = template.indexOf('}');
  let base = template;
  const vars: string[] = [];

  if (open !== -1 || close !== -1) {
    if (open === -1 || close < open) return unsupported('the template has an unmatched brace');
    if (template.includes('{', open + 1) || template.includes('}', close + 1)) {
      return unsupported('the template has more than one expression');
    }
    if (close !== template.length - 1) return unsupported('the expression is not at the end of the template');
    const body = template.slice(open + 1, close);
    if (body === '') return unsupported('the template has an empty expression, {}');
    const operator = body.charAt(0);
    if (operator !== '?') {
      const known = OPERATORS[operator];
      return unsupported(
        known === undefined ? `the template uses simple string expansion, {${body}}` : `the template uses ${known}`,
      );
    }
    const list = body.slice(1);
    if (list === '') return unsupported('the expression {?} names no variables');
    for (const name of list.split(',')) {
      if (name.endsWith('*')) return unsupported(`variable "${name}" uses the explode modifier "*"`);
      if (name.includes(':')) return unsupported(`variable "${name}" uses a prefix modifier ":n"`);
      if (!VARNAME.test(name)) {
        return unsupported(`variable name "${name}" is not 1 to 64 ASCII letters, digits or underscores`);
      }
      if (vars.includes(name)) return unsupported(`variable "${name}" is named twice`);
      vars.push(name);
    }
    base = template.slice(0, open);
  }

  if (base.includes('?') || base.includes('#')) return unsupported('the template has a literal query or fragment');

  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return bad('the template is not an absolute URL');
  }
  if (url.protocol !== 'https:') return bad('the template must use https');
  if (url.username !== '' || url.password !== '') return bad('the template must not carry a user name or password');
  if (url.href !== base) {
    return bad(`the template is not written the way the URL parser serializes it; expected "${url.href}"`);
  }
  return { ok: true, template: { base, origin: url.origin, path: url.pathname, vars } };
}
