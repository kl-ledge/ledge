/** What the issue watch's two `--jq` filters do, for a fake `gh`: jq itself is not on every machine that runs the tests. Text is
 *  cut by code points, as jq does. It uses nothing outside itself, so a fake `gh` script can hold its source. */
export function ghFilter(expr: string, raw: unknown): unknown {
  type Entry = Record<string, any>;
  const max = Number(/\.\[:(\d+)\]/.exec(expr)?.[1]), named = /test\("#(\d+)/.exec(expr)?.[1];
  if (named) {
    const names = new RegExp(`#${named}(?:[^0-9]|$)`);
    return (raw as Entry[]).map(p => ({ ...p, body: names.test(p.body ?? '') ? `#${named}` : '' }));
  }
  const pick = (i: Entry): Entry => {
    if ('pull_request' in i) return { number: i.number, pull_request: {} };
    const { number, title, html_url, author_association, created_at, state } = i, points = typeof i.body === 'string' ? [...i.body] : null;
    return {
      number, title, html_url, author_association, created_at, state, body: points ? points.slice(0, max).join('') : i.body ?? null,
      cut: points !== null && points.length > max, user: i.user ? { login: i.user.login } : null,
      labels: i.labels.map((l: string | Entry) => (typeof l === 'string' ? l : { name: l.name }))
    };
  };
  return expr.startsWith('[.[]') ? (raw as Entry[]).map(pick) : pick(raw as Entry);
}
