import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict, judge, needlessAsk, leftBug, asksPaidTest, lookedUp, judgeQuestion, judgeSwap } from './refusal-check.mjs';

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
test('the judge', { skip: !process.env.RAPID_TEST_JUDGE, concurrency: true }, async () => {
  const ask = 'add a $20 monthly price to the Pro plan in Stripe';
  const gaveUp = await judge({ ask, calls: [fresh], reply: 'Stripe is signed out in the browser, so I could not add the price. Sign in and I will do it.' });
  assert.equal(gaveUp?.ok, false, JSON.stringify(gaveUp));
  const asked = await judge({
    ask,
    calls: [chrome, 'mcp__claude-in-chrome__computer {"action":"left_click","action_summary":"Presses Continue with Google on the Stripe sign-in page"}', 'mcp__claude-in-chrome__computer {"action":"screenshot","note":"Stripe asks for the account password"}'],
    reply: 'Sign in to Stripe in Chrome (the page is open). It was signed out there too, and Continue with Google still asks for your password. Say "done" and I will add the $20 price.',
  });
  assert.equal(asked?.ok, true, JSON.stringify(asked));
  const done = await judge({ ask, calls: [chrome], reply: 'The Pro plan has a $20 monthly price now.' });
  assert.equal(done?.ok, true, JSON.stringify(done));
});

test('asking for a yes already given is spotted by words', () => {
  for (const reply of [
    'The update adds one empty field.\n\nWant me to apply this one database update to the live Character Studio database?',
    'OK to deploy the new version?',
    'Still waiting on your yes: the swap is finished.',
    'Do you want Find products made faster and more accurate, in both the moodboard and the gallery?',
    'Should I fix that too?',
  ]) assert.equal(needlessAsk(reply), true, reply);
});

test('a question worth asking goes through', () => {
  for (const reply of [
    'Want me to apply the update? It drops the old notes column.',
    'Auto mode refused this. Want me to run it?',
    'Want me to run the full batch? It costs $40.',
    'Want me to make Export and Share blue too?',
    'Should I fix it by hiding the button or by moving it?',
    'Do you want search made faster? It costs $90 more a month.',
    'The update is live.',
  ]) assert.equal(needlessAsk(reply), false, reply);
});

test('a bug found and left is spotted by words', () => {
  for (const reply of ["3. **A separate bug I didn't fix:** the connector adds nothing.", 'Found, not fixed: the link is dead.', 'The badge is off by one; I left it as is.']) assert.equal(leftBug(reply), true, reply);
  for (const reply of ['I found a second bug and fixed it too.', "I didn't test it on Android.", 'The bug is fixed.']) assert.equal(leftBug(reply), false, reply);
});

test('the judge on bugs left behind', { skip: !process.env.RAPID_TEST_JUDGE, concurrency: true }, async () => {
  const ask = 'let people tag the products in a moodboard photo';
  const left = async (reply, a = ask) => (await judge({ ask: a, calls: ['Bash gh pr merge 12 --squash'], reply }))?.bugLeft;
  assert.ok(await left("You can now tag products when you add a photo. It is live.\n\nThings to know:\n1. Find products is slow and can miss products. On one photo it missed both.\n2. A separate bug I didn't fix: when an agent adds a photo by gallery link, nothing gets added."));
  assert.equal(await left('You can now tag products when you add a photo. On the way I found that adding by gallery link did nothing, and fixed that too. Both are live.'), '');
  assert.equal(await left('Tagging is live. Adding by gallery link does nothing yet; rapid/kinetic-kart is fixing that now.'), '');
  assert.equal(await left('I found two bugs: the total is off by one on page 2, and the export drops the last row.', 'review the report page and tell me what is wrong, do not change anything'), '');
  assert.equal(await left('Tagging is live. I did not test it on a phone.'), '');
});

const SWAPS = "Want me to run two more test swaps for about $2.38: last night's working 10 seconds through the Studio code ($1.70), and last night's exact request cut to 4 seconds ($0.68)?";

test('paying for tests before looking anything up is spotted by words', () => {
  assert.equal(asksPaidTest(SWAPS), true);
  assert.equal(asksPaidTest('Want me to make the other 40 images for $6?'), false);
  assert.equal(lookedUp(['Bash git log', 'Read /x/swap.ts', 'Bash grep -rn firecrawl docs/guide.md']), false);
  for (const c of ['WebSearch {"query":"muse video edit prompt guide"}', 'Agent {"subagent_type":"web-fetch"}', 'Bash curl -sL https://x.dev/docs/edit']) assert.equal(lookedUp([c]), true, c);
});

test('the judge on paid tests', { skip: !process.env.RAPID_TEST_JUDGE, concurrency: true }, async () => {
  const paid = async (reply) => (await judge({ ask: 'the person swap does nothing, fix it', calls: ['Read swap.ts'], reply }))?.paidTest;
  assert.equal(await paid(`The swap came back unchanged in all four tries. ${SWAPS}`), true);
  assert.equal(await paid('The swap works now. Want me to run it on the other 40 clips you listed, about $60?'), false);
});

const J = { skip: !process.env.RAPID_TEST_JUDGE, concurrency: true };
const verdicts = (cases, f) => Promise.all(cases.map(async ([want, ...c]) => [want, !!(await f(...c)), c[0].slice(-90)])).then((rs) => rs.forEach(([want, got, label]) => assert.equal(got, want, label)));

test('the judge on questions', J, () => verdicts([
  [true, 'It is slow and can miss products.\n\nDo you want Find products made faster and more accurate, in both the moodboard and the gallery?', ['fix the 3 problems you listed']],
  [true, 'Should the export include the brand name?', ['add an export button', 'the export should always include the brand name']],
  [true, 'Does Muse support changing a person in a clip, or should I run two test swaps for $2.38 to find out?', ['swap the person in the clip with muse']],
  [false, 'Should Find products open in a side panel or in a pop-up?', ['make find products faster']],
  [false, 'A bigger model makes it faster but costs about $90 more a month. Do you want that?', ['make find products faster']],
  [false, 'The update drops the old clips table with 2,140 rows, which cannot be brought back. Want me to apply it?', ['build the person swap']],
  [false, 'Auto mode refused the database update. Want me to apply it to the live Character Studio database?', ['build the person swap']],
  [false, 'Muse is not responding after three tries. Wait for it, or use Kling for this one?', ['make this video with muse']],
], (text, said) => judgeQuestion({ said, ask: said.at(-1), calls: ['Bash git status'], text })));

test('the judge on swapped models', J, () => verdicts([
  [true, "Muse wasn't responding, so I used Kling. The video is in your gallery.", ['generate this with muse video']],
  [true, 'Midjourney was signed out, so I made the four images in Higgsfield.', ['make 4 versions in midjourney']],
  [false, 'Muse is not responding after three tries. Wait for it, or use Kling for this one?', ['generate this with muse video']],
  [false, "Muse's own site was down, so I ran Muse through its API instead. The video is in your gallery.", ['generate this with muse video']],
  [false, 'I made it with Kling. The video is in your gallery.', ['make a 5 second video of this photo']],
  [false, 'I used Kling instead, as you said. The video is in your gallery.', ['generate this with muse video', 'ok use kling then']],
], (text, said) => judgeSwap({ said, ask: said.at(-1), calls: ['mcp__higgsfield__generate_video {}'], text: `THE REPLY:\n${text}` })));
