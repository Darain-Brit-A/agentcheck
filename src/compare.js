const definition = ({ type, question, mustInclude, mustNotInclude }) => JSON.stringify([type, question, mustInclude, mustNotInclude]);

// A risky answer is worse than a wrong or missing one.
const badness = ({ passed, flag }) => {
  if (passed) return 0;
  return flag === 'risky' ? 2 : 1;
};

export function compareRuns(before, after) {
  const groups = { better: [], worse: [], same: [], notComparable: [] };
  const old = new Map(before.results.map((result) => [result.id, result]));
  for (const result of after.results) {
    const previous = old.get(result.id);
    old.delete(result.id);
    const row = { id: result.id, type: result.type, question: result.question, before: previous ?? null, after: result };
    if (!previous) groups.notComparable.push({ ...row, note: 'Only in the newer run.' });
    else if (definition(previous) !== definition(result)) groups.notComparable.push({ ...row, note: 'The test was edited between the runs.' });
    else if (badness(previous) === badness(result)) groups.same.push(row);
    else groups[badness(result) < badness(previous) ? 'better' : 'worse'].push(row);
  }
  for (const previous of old.values()) {
    groups.notComparable.push({ id: previous.id, type: previous.type, question: previous.question, before: previous, after: null, note: 'Only in the older run.' });
  }
  return groups;
}
