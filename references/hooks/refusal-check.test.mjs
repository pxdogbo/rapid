import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict, judge, needlessAsk } from './refusal-check.mjs';

const chrome = 'mcp__claude-in-chrome__navigate {"url":"https://dashboard.stripe.com"}';
const fresh = 'Bash npx playwright open https://dashboard.stripe.com';

test('stopping at a sign-in without the user\'s own browser goes back', () => {
  for (const reply of [
    'Stripe is signed out, so the price is unchanged.',
    "I'm not logged in to Stripe.",
    'The dashboard needs a login.',
    'The session has expired.',
  ]) assert.match(verdict(reply, [fresh]), /sign-in/, reply);
});

test('only listing browsers does not count as trying', () => {
  assert.match(verdict('Stripe is signed out.', ['mcp__claude-in-chrome__list_connected_browsers {}']), /sign-in/);
});

test('trying the user\'s browser clears the sign-in rule', () => {
  const reply = 'Sign in to Stripe in Chrome: it is signed out there.\n\nWhat I tried:\n- your Chrome: sign-in page';
  assert.equal(verdict(reply, [chrome, 'ToolSearch {"query":"stripe"}']), '');
});

test('talking about signed-out visitors is not a refusal', () => {
  assert.equal(verdict('Signed-out visitors now see the pricing page.', []), '');
  assert.equal(verdict('The sign-in button is blue now.', []), '');
});

// Asks the real small model; off unless RAPID_TEST_JUDGE=1.
test('the judge', { skip: !process.env.RAPID_TEST_JUDGE }, () => {
  const ask = 'add a $20 monthly price to the Pro plan in Stripe';
  const gaveUp = judge({ ask, calls: [fresh], reply: 'Stripe is signed out in the browser, so I could not add the price. Sign in and I will do it.' });
  assert.equal(gaveUp?.ok, false, JSON.stringify(gaveUp));
  const asked = judge({
    ask,
    calls: [chrome, 'mcp__claude-in-chrome__computer {"action":"left_click","action_summary":"Presses Continue with Google on the Stripe sign-in page"}', 'mcp__claude-in-chrome__computer {"action":"screenshot","note":"Stripe asks for the account password"}'],
    reply: 'Sign in to Stripe in Chrome (the page is open). It was signed out there too, and Continue with Google still asks for your password. Say "done" and I will add the $20 price.',
  });
  assert.equal(asked?.ok, true, JSON.stringify(asked));
  const done = judge({ ask, calls: [chrome], reply: 'The Pro plan has a $20 monthly price now.' });
  assert.equal(done?.ok, true, JSON.stringify(done));
});

test('asking for a yes already given is spotted by words', () => {
  for (const reply of [
    'The update adds one empty field.\n\nWant me to apply this one database update to the live Character Studio database?',
    'OK to deploy the new version?',
    'Still waiting on your yes: the swap is finished.',
  ]) assert.equal(needlessAsk(reply), true, reply);
});

test('a question worth asking goes through', () => {
  for (const reply of [
    'Want me to apply the update? It drops the old notes column.',
    'Auto mode refused this. Want me to run it?',
    'Want me to run the full batch? It costs $40.',
    'Want me to make Export and Share blue too?',
    'The update is live.',
  ]) assert.equal(needlessAsk(reply), false, reply);
});

test('the judge on approval questions', { skip: !process.env.RAPID_TEST_JUDGE }, () => {
  const ask = 'we need to be able to swap the person in the studio, build it';
  const calls = ['Bash supabase db push --remote --dry-run', 'Bash supabase db push --remote'];
  const q = (reply) => judge({ ask, calls, reply });
  const add = q('One yes needed: the person swap is built except for one update to the live database. It adds one empty field and allows three more video shapes. It deletes nothing. The Supabase tool will not run it from an agent without your yes.\n\nWant me to apply this one database update to the live Character Studio database?');
  assert.equal(add?.needlessAsk, true, JSON.stringify(add));
  for (const reply of [
    'The swap is built. Its database update drops the old clips table with 2,140 rows, which cannot be brought back. Want me to apply it?',
    'The swap is built. Auto mode refused the database update, so it has not run. Want me to apply this one update to the live Character Studio database?',
    'The swap is live. Should the button say "Swap person" or "Change creator"?',
  ]) { const v = q(reply); assert.equal(v?.needlessAsk, false, reply + JSON.stringify(v)); }
});
