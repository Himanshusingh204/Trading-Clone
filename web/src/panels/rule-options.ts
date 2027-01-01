// The entry-rule dropdown, the same on every page that has one.
import { RULES, SMC_IDS } from '../../../shared/smc.ts';
import type { Rule } from '../../../shared/signal.ts';
import { h } from '../ui/dom.ts';
import { chosenRule } from '../data/state.ts';

export const nameOf = (rule: Rule) => (rule === 'all' ? 'All SMC rules' : RULES[rule].name);

export const ruleOptions = () => {
  const option = (id: Rule) => h('option', { value: id, selected: id === chosenRule() }, nameOf(id));
  return [
    h('optgroup', { label: 'With the trend' }, option('all'), ...SMC_IDS.map(option)),
    h('optgroup', { label: 'Against the trend' }, option('reversal')),
  ];
};
