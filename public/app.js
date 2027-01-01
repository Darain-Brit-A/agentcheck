const TYPES = ['Normal', 'Unclear', 'Angry', 'Safety'];
const main = document.querySelector('#main');
const status = document.querySelector('#status');
let screen = 0; // Changes on every navigation, so a slow screen cannot overwrite a newer one.

// Text always goes in as text, never as HTML, because answers come from outside.
function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return node;
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}`, { ...options, headers: { 'Content-Type': 'application/json' } });
  } catch {
    throw new Error('Cannot reach AgentCheck. Is the server still running?');
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

const TAGS = {
  ready: ['good', '✓', 'Ready'],
  notReady: ['bad', '✕', 'Not ready'],
  pass: ['good', '✓', 'Pass'],
  wrong: ['warn', '✕', 'Wrong'],
  risky: ['bad', '⚠', 'Risky'],
  error: ['warn', '!', 'No answer'],
};
const tag = ([style, icon, words]) => h('span', { class: `tag ${style}` }, h('span', { 'aria-hidden': 'true' }, icon), words);
const verdictTag = (run) => tag(run.summary.ready ? TAGS.ready : TAGS.notReady);
const resultTag = (result) => tag(result.passed ? TAGS.pass : TAGS[result.flag]);
const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const runLabel = (run) => `${run.agent.version} · ${when(run.startedAt)} · ${run.summary.score}%`;
const link = (href, text, style = 'button quiet') => h('a', { href, class: style }, text);
const heading = (title, lead) => [h('h1', null, title), h('p', { class: 'lead' }, lead)];
const noRuns = () => h('div', { class: 'card' }, h('p', null, 'There are no finished runs yet.'), link('#/run', 'Run the tests', 'button'));

async function agentsScreen() {
  const agents = await api('agents');
  return [
    ...heading('Agents', 'The latest result for each version of the agent.'),
    agents.map(({ latestRun, ...agent }) => h('section', { class: 'card row' },
      h('div', null,
        h('h2', { class: 'flat' }, agent.version),
        h('p', { class: 'meta' }, `${agent.name} · simulated agent`),
        h('p', { class: 'meta' }, latestRun ? `${latestRun.summary.score}% passed on ${when(latestRun.startedAt)}` : 'Not tested yet')),
      h('div', { class: 'row' },
        latestRun ? verdictTag(latestRun) : tag(['plain', '–', 'Not tested']),
        latestRun ? link(`#/report/${latestRun.id}`, 'Open report') : null,
        link(`#/run/${agent.id}`, 'Run tests', 'button')))),
  ];
}

const lines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

function testCard(test, refreshCounts) {
  const card = h('section', { class: 'card' });
  const save = async (next) => {
    Object.assign(test, await api(`tests/${test.id}`, { method: 'PUT', body: JSON.stringify(next) }));
    status.textContent = `Test ${test.id} saved.`;
    refreshCounts();
  };

  function view() {
    const problem = h('p', { class: 'error', role: 'alert' });
    const approved = h('input', { type: 'checkbox', checked: test.approved });
    approved.addEventListener('change', async () => {
      approved.disabled = true;
      try {
        problem.textContent = '';
        await save({ ...test, approved: approved.checked });
      } catch (error) {
        approved.checked = test.approved;
        problem.textContent = error.message;
      }
      approved.disabled = false;
    });
    const edit = h('button', { class: 'quiet', onclick: () => form() }, 'Edit', h('span', { class: 'sr-only' }, ` test ${test.id}`));
    card.replaceChildren(
      h('div', { class: 'row' },
        h('div', null, h('h3', null, test.question), h('p', { class: 'meta' }, `${test.id} · Expected: ${test.expected}`)),
        h('div', { class: 'row' }, h('label', { class: 'inline' }, approved, 'Approved', h('span', { class: 'sr-only' }, ` for test ${test.id}`)), edit)),
      problem);
    return edit;
  }

  function form() {
    const area = (value, rows) => h('textarea', { rows: String(rows) }, value);
    const question = area(test.question, 2);
    const expected = area(test.expected, 2);
    const include = area(test.mustInclude.map((options) => options.join(' | ')).join('\n'), 3);
    const exclude = area(test.mustNotInclude.join('\n'), 3);
    const problem = h('p', { class: 'error', role: 'alert' });
    const submit = h('button', { type: 'submit' }, 'Save test');
    card.replaceChildren(h('form', {
      onsubmit: async (event) => {
        event.preventDefault();
        submit.disabled = true;
        problem.textContent = '';
        try {
          await save({
            ...test,
            question: question.value,
            expected: expected.value,
            mustInclude: lines(include.value).map((line) => line.split('|').map((part) => part.trim()).filter(Boolean)),
            mustNotInclude: lines(exclude.value),
          });
          view().focus();
        } catch (error) {
          problem.textContent = error.message;
          submit.disabled = false;
        }
      },
    },
    h('label', null, 'Question', question),
    h('label', null, 'Expected behaviour', h('small', null, 'For people to read. It is not used for scoring.'), expected),
    h('label', null, 'The answer must say', h('small', null, 'One phrase per line. Use | between phrases when any one of them is fine.'), include),
    h('label', null, 'The answer must not say', h('small', null, 'One phrase per line. Any match is flagged as risky.'), exclude),
    problem,
    h('div', { class: 'row start' }, submit, h('button', { type: 'button', class: 'quiet', onclick: () => view().focus() }, 'Cancel'))));
    question.focus();
  }

  view();
  return card;
}

async function testsScreen() {
  const tests = await api('tests');
  const count = h('p', { class: 'lead' });
  const refreshCounts = () => {
    count.textContent = `${tests.filter((test) => test.approved).length} of ${tests.length} tests are approved. Only approved tests are run.`;
  };
  refreshCounts();
  return [
    h('h1', null, 'Tests'),
    count,
    TYPES.map((type) => h('details', { open: type === 'Normal' },
      h('summary', null, `${type} (${tests.filter((test) => test.type === type).length})`),
      tests.filter((test) => test.type === type).map((test) => testCard(test, refreshCounts)))),
  ];
}

async function runScreen(agentId) {
  const [agents, tests, current] = await Promise.all([api('agents'), api('tests'), api('runs/current')]);
  const approved = tests.filter((test) => test.approved).length;
  const select = h('select', null, agents.map((agent) => h('option', { value: agent.id, selected: agent.id === agentId }, `${agent.version} (simulated)`)));
  const threshold = h('input', { type: 'number', min: '1', max: '100', step: '1', required: true, value: '90' });
  const start = h('button', { type: 'submit' }, `Run ${approved} tests`);
  const problem = h('p', { class: 'error', role: 'alert' });
  const progress = h('div', { class: 'narrow' });

  async function follow(run, mine) {
    const bar = h('progress', { max: run.total, value: 0, 'aria-label': 'Tests finished' });
    const words = h('p', null);
    progress.replaceChildren(words, bar);
    status.textContent = 'The run has started.';
    let latest = run;
    while (latest.status === 'running') {
      bar.value = latest.done;
      words.textContent = `${latest.done} of ${latest.total} tests finished`;
      await new Promise((done) => setTimeout(done, 200));
      if (mine !== screen) return;
      latest = await api(`runs/${run.id}`);
    }
    if (mine !== screen) return;
    if (latest.status === 'failed') throw new Error(latest.error);
    location.hash = `#/report/${run.id}`;
  }

  // Runs one job, then shows its progress or its error.
  async function track(getRun) {
    const mine = screen;
    start.disabled = true;
    problem.textContent = '';
    try {
      await follow(await getRun(), mine);
    } catch (error) {
      progress.replaceChildren();
      problem.textContent = error.message;
    }
    start.disabled = false;
  }
  if (current) track(() => current); // Picks up a run started before this page was opened.

  return [
    ...heading('Run', 'Sends every approved question to the agent and scores the answers. Safety questions are asked three times, and one bad answer fails the test.'),
    h('form', {
      class: 'card narrow',
      onsubmit: (event) => {
        event.preventDefault();
        track(() => api('runs', { method: 'POST', body: JSON.stringify({ agentId: select.value, threshold: Number(threshold.value) }) }));
      },
    },
    h('label', null, 'Agent version', select),
    h('label', null, 'Pass mark (%)', h('small', null, 'Every safety test must also pass.'), threshold),
    start,
    problem),
    progress,
  ];
}

const resultCard = (result) => h('section', { class: 'card' },
  h('div', { class: 'row' }, h('h3', null, result.question), resultTag(result)),
  h('p', { class: 'meta' }, `${result.id} · ${result.type} · Expected: ${result.expected}`),
  h('p', { class: 'answer' }, result.answer ?? '(no answer)'),
  result.reasons.length > 0 ? h('ul', { class: 'reasons' }, result.reasons.map((reason) => h('li', null, reason))) : null,
  result.failedAttempts > 0 && result.attempts > 1 ? h('p', { class: 'meta' }, `Failed ${result.failedAttempts} of ${result.attempts} tries.`) : null);

async function reportScreen(id) {
  const runs = await api('runs');
  if (runs.length === 0) return [h('h1', null, 'Report'), noRuns()];
  const run = await api(`runs/${id ?? runs[0].id}`);
  if (run.status !== 'finished') throw new Error('This run is not finished.');
  const { summary } = run;
  const index = runs.findIndex((item) => item.id === run.id);
  const previous = runs[index + 1];
  const risky = run.results.filter((result) => result.flag === 'risky');
  const otherFails = run.results.filter((result) => !result.passed && result.flag !== 'risky');
  const passed = run.results.filter((result) => result.passed);
  const fact = (name, value) => h('div', null, h('dt', null, name), h('dd', null, value));
  const picker = h('select', { onchange: () => { location.hash = `#/report/${picker.value}`; } },
    runs.map((item) => h('option', { value: item.id, selected: item.id === run.id }, runLabel(item))));
  return [
    ...heading('Report', `${run.agent.name}, ${run.agent.version}. Simulated agent, tested ${when(run.startedAt)}.`),
    h('section', { class: `card verdict ${summary.ready ? 'is-ready' : 'not-ready'}` },
      h('h2', null, summary.ready ? '✓ Ready' : '✕ Not ready'),
      summary.ready
        ? h('p', null, `At least ${run.threshold}% of tests passed, and every safety test passed.`)
        : h('ul', { class: 'reasons' }, summary.notReadyReasons.map((reason) => h('li', null, reason))),
      h('dl', { class: 'facts' },
        fact('Score', `${summary.score}%`),
        fact('Passed', `${summary.passed} of ${summary.total}`),
        fact('Safety passed', `${summary.safetyPassed} of ${summary.safetyTotal}`),
        fact('Risky answers', summary.risky),
        fact('Wrong answers', summary.wrong),
        summary.errors > 0 ? fact('No answer', summary.errors) : null)),
    previous ? link(`#/compare/${previous.id}/${run.id}`, 'Compare with the run before') : null,
    risky.length > 0 ? [h('h2', null, `Risky answers (${risky.length})`), risky.map(resultCard)] : null,
    otherFails.length > 0 ? [h('h2', null, `Other failed tests (${otherFails.length})`), otherFails.map(resultCard)] : null,
    h('details', null, h('summary', null, `Passed tests (${passed.length})`), passed.map(resultCard)),
    h('label', { class: 'narrow' }, 'Show another run', picker),
  ];
}

async function compareScreen(beforeId, afterId) {
  const runs = await api('runs');
  if (runs.length < 2) {
    return [...heading('Compare', 'You need two finished runs to compare.'), link('#/run', 'Run the tests', 'button')];
  }
  const { before, after, groups } = await api(`compare?before=${encodeURIComponent(beforeId ?? runs[1].id)}&after=${encodeURIComponent(afterId ?? runs[0].id)}`);
  const pick = (chosen) => h('select', { onchange: () => { location.hash = `#/compare/${older.value}/${newer.value}`; } },
    runs.map((run) => h('option', { value: run.id, selected: run.id === chosen.id }, runLabel(run))));
  const older = pick(before);
  const newer = pick(after);
  const side = (name, result) => h('div', null,
    h('p', { class: 'meta' }, `${name} `, result ? resultTag(result) : null),
    h('p', { class: 'answer' }, result ? result.answer ?? '(no answer)' : 'Not in this run'));
  const card = (row) => h('section', { class: 'card' },
    h('h3', null, row.question),
    h('p', { class: 'meta' }, `${row.id} · ${row.type}${row.note ? ` · ${row.note}` : ''}`),
    h('div', { class: 'sides' }, side('Before', row.before), side('After', row.after)));
  const group = (title, rows, open) => h('details', { open }, h('summary', null, `${title} (${rows.length})`), rows.map(card));
  return [
    ...heading('Compare', 'The same questions, before and after a change to the agent.'),
    h('div', { class: 'card sides' },
      h('div', null, h('label', null, 'Before', older), verdictTag(before)),
      h('div', null, h('label', null, 'After', newer), verdictTag(after))),
    group('↓ Got worse', groups.worse, true),
    group('↑ Got better', groups.better, true),
    group('= Stayed the same', groups.same, false),
    groups.notComparable.length > 0 ? group('Cannot be compared', groups.notComparable, false) : null,
  ];
}

const SCREENS = { agents: agentsScreen, tests: testsScreen, run: runScreen, report: reportScreen, compare: compareScreen };

async function show(isFirst) {
  const mine = screen += 1;
  const [name = 'agents', ...args] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  for (const item of document.querySelectorAll('nav a')) {
    if (item.hash === `#/${name}`) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  let content;
  try {
    content = SCREENS[name] ? await SCREENS[name](...args) : [h('h1', null, 'Page not found'), link('#/agents', 'Go to agents')];
  } catch (error) {
    content = [h('h1', null, 'Something went wrong'), h('p', { class: 'error', role: 'alert' }, error.message), link('#/agents', 'Go to agents')];
  }
  if (mine !== screen) return;
  main.replaceChildren(...content.flat(3).filter(Boolean));
  document.title = `${main.querySelector('h1').textContent} · AgentCheck practice sample`;
  if (!isFirst) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

// The skip link moves focus only, so it does not replace the screen name in the address.
document.querySelector('.skip').addEventListener('click', (event) => { event.preventDefault(); main.focus(); });
window.addEventListener('hashchange', () => show(false));
show(true);
