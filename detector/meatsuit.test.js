'use strict';

// Behavior + regression tests for the meatsuit detector. Zero dependencies — run with
// `node meatsuit.test.js`. Each test asserts a direction (AI text scores high, human text
// stays low) or guards a specific false-positive we care about.

const assert = require('node:assert');
const { scan, bandFor } = require('./meatsuit.js');

let failures = 0;
function test(name, fn) {
  try { fn(); process.stdout.write(`ok   - ${name}\n`); }
  catch (e) { failures++; process.stdout.write(`FAIL - ${name}\n       ${e.message}\n`); }
}
const typesIn = (r) => new Set(r.issues.map((i) => i.type));

// --- Heavy AI text scores high ---------------------------------------------

test('buzzword-laden marketing copy scores Moderate+', () => {
  const text = `In today's fast-paced world, our cutting-edge platform empowers teams to
  unlock their full potential. By leveraging robust, seamless workflows, we deliver a vibrant,
  transformative experience. It's not just a tool, it's a revolution. Furthermore, experts say
  this is a testament to innovation.`;
  const r = scan(text);
  assert.ok(['Moderate', 'Heavy'].includes(r.label), `expected Moderate/Heavy, got ${r.label} (${r.score})`);
  assert.ok(r.issues.length >= 6, `expected many tells, got ${r.issues.length}`);
});

test('detects a reframe construction', () => {
  const r = scan('It is not just a product, it is a movement that changes everything for users.');
  assert.ok(typesIn(r).has('reframe'), 'expected reframe flag');
});

test('detects the split-sentence / arbitrary-subject reframe', () => {
  // Two innocent-looking declaratives with a plain noun subject — the joined "it..it"
  // patterns miss this, but it is the same contrastive-negation move.
  const r = scan("The headline isn't the speed. The real story is the margins nobody discusses.");
  assert.ok(typesIn(r).has('reframe'), 'expected reframe flag on split-sentence form');
});

test('does not double-count the joined reframe form', () => {
  const r = scan('It is not just a product, it is a movement that changes how people work.');
  const n = r.issues.filter((i) => i.type === 'reframe').length;
  assert.strictEqual(n, 1, `expected exactly one reframe flag, got ${n}`);
});

test('does not flag a factual correction as a reframe', () => {
  // Allowed contrast: numeric/date corrections are not the rhetorical reframe.
  const a = scan('The meeting is not Tuesday, it is Thursday, so please update your calendars.');
  const b = scan('The file is not 12 MB, it is 12 GB, which is why the upload keeps timing out.');
  assert.ok(!typesIn(a).has('reframe'), 'weekday correction should not be a reframe');
  assert.ok(!typesIn(b).has('reframe'), 'size correction should not be a reframe');
});

test('detects the comparative reframe joined by a conjunction', () => {
  // The comma spelling ("less noise, more signal") was covered; the commoner joined spelling
  // was not, and neither was the "less a X than a Y" frame.
  const a = scan("It is less about the raw speed and more about the consistency of the results.");
  const b = scan('The report is less a forecast than a description of what already happened.');
  const c = scan('This was not so much a rewrite as a rethink of how the queue drains.');
  assert.ok(typesIn(a).has('reframe'), 'expected reframe on "less about X and more about Y"');
  assert.ok(typesIn(b).has('reframe'), 'expected reframe on "less a X than a Y"');
  assert.ok(typesIn(c).has('reframe'), 'expected reframe on "not so much X as Y"');
});

test('detects "not only X, but also Y" and its inverted form', () => {
  const a = scan('Its popularity comes not only from its animation, but also from how it treats the old story.');
  const b = scan('Not only does it cut costs, it also improves morale across every team we surveyed.');
  const c = scan('The update is not only faster but also cheaper to run on the older hardware.');
  assert.ok(typesIn(a).has('reframe'), 'expected reframe on "not only X, but also Y"');
  assert.ok(typesIn(b).has('reframe'), 'expected reframe on "Not only does X, it also Y"');
  assert.ok(typesIn(c).has('reframe'), 'expected reframe on "not only X but also Y" without a comma');
});

test('detects the strawman opener ("Rather than simply X, Y")', () => {
  const a = scan('Rather than simply retelling a classical legend, the film adapts the story to modern concerns.');
  const b = scan('The guide is short. Instead of merely listing features, it walks you through a real project.');
  assert.ok(typesIn(a).has('reframe'), 'expected reframe on "Rather than simply X, Y"');
  assert.ok(typesIn(b).has('reframe'), 'expected reframe on "Instead of merely X, Y"');
});

test('does not flag ordinary "rather than", "instead of", or "not only" uses', () => {
  const cases = [
    'We rebuilt the parser rather than simply patch it, since the old one leaked memory badly.',
    'Instead of just waiting for the vendor, we called their support line on Monday morning.',
    'The rule applies not only in March. It covers the whole fiscal year for every office.',
    'Rather than wait for the audit, the team shipped the fix behind a flag last week.',
  ];
  for (const t of cases) {
    assert.ok(!typesIn(scan(t)).has('reframe'), `should not flag: ${t}`);
  }
  const tech = scan('Instead of simply running npm install, run npm ci so the lockfile is respected on every build.', { context: 'technical' });
  assert.ok(!typesIn(tech).has('reframe'), 'strawman opener is skipped in technical context');
});

test('does not count the comparative reframe twice', () => {
  const r = scan("It is less about the raw speed and more about the consistency of results.");
  const n = r.issues.filter((i) => i.type === 'reframe').length;
  assert.strictEqual(n, 1, `expected exactly one reframe flag, got ${n}`);
});

test('does not flag a real comparison as a comparative reframe', () => {
  // "About" on one side is what marks the move as rhetorical. Quantity contrasts, the ordinary
  // comparative, and the "without so much as" idiom have no determiner or "about" to match.
  const cases = [
    'We wrote less code and more tests this quarter than in the one before it.',
    'The migration took less time than expected, which surprised everyone on call.',
    'The whole import finished in less than a minute on the staging box today.',
    'He left without so much as a word to the people waiting in the room.',
  ];
  for (const t of cases) {
    assert.ok(!typesIn(scan(t)).has('reframe'), `should not flag a reframe: ${t}`);
  }
});

test('detects stacked hedges', () => {
  const a = scan('The migration finished on Friday. It could potentially possibly affect the job.');
  const b = scan('Traffic fell after the release. The change may perhaps in some cases slow it.');
  const c = scan('Costs rose again in June. This might arguably be why the budget slipped.');
  assert.ok(typesIn(a).has('hedge-stack'), 'expected hedge-stack on "could potentially possibly"');
  assert.ok(typesIn(b).has('hedge-stack'), 'expected hedge-stack on "may perhaps in some cases"');
  assert.ok(typesIn(c).has('hedge-stack'), 'expected hedge-stack on "might arguably"');
});

test('does not flag ordinary hedging as a stack', () => {
  // A lone hedge is not a stack, and a run with no anchor adverb is how people actually write.
  const cases = [
    'The change may slow the first render on cold cache, so we watched it closely.',
    'It is arguably the best film he made, and the crew agreed about that too.',
    'We could probably ship on Friday if the review lands before the standup call.',
    'In some cases it may fail, and the retry handles the rest of them just fine.',
    'The job may or may not run tonight depending on how the queue drains for us.',
    'The build will most likely finish before lunch if nothing else lands first.',
    'It may be slow, and perhaps the cache is stale after the weekend restart.',
  ];
  for (const t of cases) {
    assert.ok(!typesIn(scan(t)).has('hedge-stack'), `should not flag a hedge stack: ${t}`);
  }
});

test('detects tier-1 vocabulary every time (single occurrence)', () => {
  const r = scan('We need to delve into the data before the meeting tomorrow afternoon, ok.');
  assert.ok(typesIn(r).has('tier1'), 'expected tier1 flag on "delve"');
});

test('detects chatbot artifacts as critical', () => {
  const r = scan('Great question! I hope this helps you understand the topic a lot better now.');
  const chatbot = r.issues.filter((i) => i.type === 'chatbot-artifact');
  assert.ok(chatbot.length >= 1, 'expected chatbot-artifact');
  assert.strictEqual(chatbot[0].severity, 'critical');
});

test('detects source-availability disclaimers', () => {
  const cases = [
    'While specific details about his early life are limited, he is believed to have trained in the city.',
    'Although detailed information on the founding remains scarce, the mill was running by the 1880s.',
    'His later commissions are not mentioned in the provided sources, so the list below is incomplete.',
    'Based on the available search results, his work appears in two small regional collections today.',
    'According to my search results, the company was founded sometime in the early part of the decade.',
    'Information about her time at the institute is not widely documented, though she taught there for years.',
    'Claims that he painted the chapel ceiling should be treated as local tradition rather than as documented fact.',
  ];
  for (const text of cases) {
    const hits = scan(text).issues.filter((i) => i.type === 'source-disclaimer');
    assert.strictEqual(hits.length, 1, `expected one source-disclaimer in: ${text}`);
    assert.strictEqual(hits[0].severity, 'high');
  }
});

test('counts a sentence with two source-disclaimer shapes once', () => {
  const r = scan('Information about his later commissions is not widely available in the provided sources at all.');
  assert.strictEqual(r.issues.filter((i) => i.type === 'source-disclaimer').length, 1);
});

test('source-disclaimer crosses a wrapped line but not a list item', () => {
  const wrapped = scan('While specific\ndetails about his early life are limited, he trained in the city before returning home.');
  assert.ok(typesIn(wrapped).has('source-disclaimer'), 'a hard-wrapped sentence should still flag');
  const list = scan('Things that stay clean:\n- "Financial details of the deal were not publicly disclosed"\n- "The drug is not widely available in rural areas"\n');
  assert.ok(!typesIn(list).has('source-disclaimer'), 'one bullet must not borrow its subject from the bullet above');
});

test('does not flag the ordinary spelling of a source gap', () => {
  const clean = [
    'Details are limited, but police said two people were taken to the hospital on Friday night.',
    'While further details are limited, the fire department said the blaze started in the kitchen.',
    'From the available sources, it appears the bridge was rebuilt at least twice before the war.',
    'If you fix the metadata, your page will rank higher in the search results within a few weeks.',
    'Financial details of the deal were not publicly disclosed by either company on Tuesday morning.',
    'The drug is not widely available in rural areas, so most patients travel to the city for it.',
    'These estimates should be treated as rough guides rather than precise forecasts for any one year.',
  ];
  for (const text of clean) {
    assert.ok(!typesIn(scan(text)).has('source-disclaimer'), `false positive on: ${text}`);
  }
  const api = 'Claims returned by the token endpoint should be treated as untrusted input rather than verified identity.';
  assert.ok(typesIn(scan(api)).has('source-disclaimer'), 'general context should flag the source-usage warning');
  assert.ok(!typesIn(scan(api, { context: 'technical' })).has('source-disclaimer'),
    'technical context should skip the source-usage warning');
});

test('detects a bullet point with a bolded lead-in title', () => {
  const r = scan('Here is the list of features we shipped this quarter for the platform:\n\n- **Speed:** It is fast now.\n- **Scale:** It handles load.\n');
  assert.ok(typesIn(r).has('bullet-bold-title'), 'expected bullet-bold-title');
});

test('detects an unfilled placeholder', () => {
  const r = scan('Thank you for your interest in our product. Best regards, [Your Name] and the whole team here.');
  assert.ok(typesIn(r).has('placeholder'), 'expected placeholder flag');
});

test('detects template placeholders beyond the fixed names', () => {
  const pad = ' The rest of this line is ordinary prose so the scan has enough words to run.';
  for (const s of [
    'I have written several guides, including [Article Title 1] and [Article Title 2].',
    'For more direct contact, you can email me at [Your Email Address].',
    'Please send the signed copy to [Recipient\'s Name] by the end of the week.',
    'My favorite one is useful because [brief reason], and I return to it often.',
    'Joined in [Join Date], with a first edit on [First Edit Date].',
    'Awards: [List any notable milestones or achievements here].',
  ]) assert.ok(typesIn(scan(s + pad)).has('placeholder'), `expected placeholder in: ${s}`);
});

test('detects Title Case placeholders with a joiner or a plural', () => {
  const pad = ' The rest of this line is ordinary prose so the scan has enough words to run.';
  for (const s of [
    'Awarded the [Award or Recognition Title] for my work on the history pages.',
    'You can read more on [My Blog or Personal Website] if you want the long version.',
    'Contact me through [Phone or Email] during office hours on weekdays.',
    'Find me on [Social Media Profiles] and at the next meetup in town.',
    'Ask for the [Name of Contact Person] at the front desk when you arrive.',
  ]) assert.ok(typesIn(scan(s + pad)).has('placeholder'), `expected placeholder in: ${s}`);
});

test('leaves Title Case brackets without a form noun alone', () => {
  const pad = ' The rest of this line is ordinary prose so the scan has enough words to run.';
  for (const s of [
    'See [Terms and Conditions] before you sign the lease agreement.',
    'He wrote that [Smith and Jones] had settled the case out of court.',
    'The report thanked the [Department of Justice] for its help.',
    'The [Domain Name System] resolves hosts to addresses on the network.',
    'See the [Names and Dates](https://example.com) table for the full list.',
  ]) assert.ok(!typesIn(scan(s + pad)).has('placeholder'), `unexpected placeholder in: ${s}`);
});

test('counts one placeholder per bracket', () => {
  const r = scan('Thank you for your interest in our product. Best regards, [Your Name] and the whole team here.');
  assert.strictEqual(r.issues.filter((i) => i.type === 'placeholder').length, 1);
});

test('leaves ordinary square brackets alone', () => {
  const pad = ' The rest of this line is ordinary prose so the scan has enough words to run.';
  for (const s of [
    'The mayor said [the city] would pay for the repairs next spring.',
    'He wrote that it "was [sic] the best year" of the decade.',
    'See the [Project Website](https://example.com) for the schedule.',
    'Read the guide at [Setup Guide][guide] before you begin.',
    'The study found a link [1] and a second one [2] in older adults.',
    'Leave a gap as [need: real figure] until the author confirms it.',
    'The changelog lists [Unreleased] changes and the [Release Notes] for this version.',
    'She said [the date] had slipped twice already that month.',
    'Please [add] your notes to the shared folder when you can.',
  ]) assert.ok(!typesIn(scan(s + pad)).has('placeholder'), `unexpected placeholder in: ${s}`);
  const list = 'Release checklist for the spring version of the app:\n\n- [x] Ship the build to the store\n- [X] Tag it\n- [ ] Write the release notes for users\n';
  assert.ok(!typesIn(scan(list)).has('placeholder'), 'a ticked task-list box is not a placeholder');
  assert.ok(typesIn(scan('Revenue rose by [X] percent over the quarter, according to the figures in the deck.')).has('placeholder'),
    'a bare [X] in a sentence is still a placeholder');
});

test('detects citation leakage', () => {
  const r = scan('The market grew sharply last year according to the latest figures oai_citation and analysts.');
  assert.ok(typesIn(r).has('citation-leak'), 'expected citation-leak flag');
});

test('detects citation leakage from assistants beyond the ChatGPT-era set', () => {
  // Each is a distinct leaked markup token that survives a copy-paste into finished text.
  const samples = [
    'The model reached the top score on the shared task :contentReference[oaicite:3]{index=3}.',
    'Coverage of the release was strong across the usual outlets [cite: 7] that week.',
    'The full dataset is archived at https://ppl-ai-file-upload.s3.amazonaws.com/web/report.pdf online.',
    'The launch card rendered inline as grok_render_citation_card_json when the post was shared.',
    'The passage was stitched together with a [span_5](start_span) marker left in the paste.',
  ];
  for (const s of samples) {
    const r = scan(s + ' It stayed visible after the edit because nobody scrubbed the source.');
    assert.ok(typesIn(r).has('citation-leak'), `expected citation-leak flag on: ${s}`);
  }
});

test('does not flag ordinary prose that merely mentions cite, span, card, or upload', () => {
  // The bare words are innocent; only the bracketed/hosted markup shapes are the tell.
  const clean = 'Please cite the source in your write-up, note the time span of the study, hand the'
    + ' reviewer a card with the details, and upload the final file to the shared drive before noon.';
  const r = scan(clean);
  assert.ok(!typesIn(r).has('citation-leak'), 'plain cite/span/card/upload prose should stay clean');
});

test('detects a speculative scenario opener', () => {
  const r = scan('Imagine a world where every deploy is instant and no test ever flakes for the whole team.');
  assert.ok(typesIn(r).has('dead-opening'), 'expected dead-opening flag on "imagine a world where"');
});

test('does not flag instructional "imagine you have…" as a speculative opener', () => {
  // Teaching device pointing at a concrete example — not the speculative-world move.
  const r = scan('Imagine you have a sorted array of integers and you need to find a target value quickly.');
  assert.ok(!typesIn(r).has('dead-opening'), 'instructional imagine should not flag dead-opening');
});

test('detects the lingering-attention opener', () => {
  const a = scan('Recorded an episode yesterday. The line I keep coming back to is that agents behave like teenagers.');
  const b = scan('The quote I can\'t stop thinking about: we shipped the org chart instead of the product itself.');
  const c = scan('That one bit I keep thinking about is the part where the retry budget silently resets to zero.');
  assert.ok(typesIn(a).has('dead-opening'), 'expected dead-opening on "the line I keep coming back to is"');
  assert.ok(typesIn(b).has('dead-opening'), 'expected dead-opening on "the quote I can\'t stop thinking about:"');
  assert.ok(typesIn(c).has('dead-opening'), 'expected dead-opening on "that one bit I keep thinking about is"');
});

test('handles a curly apostrophe in the lingering-attention opener', () => {
  const r = scan('The quote I can’t stop thinking about: we shipped the org chart instead of the product.');
  assert.ok(typesIn(r).has('dead-opening'), 'curly apostrophe should not defeat the pattern');
});

test('does not flag the bare "I keep coming back to X" form', () => {
  // Legitimate whenever a reason follows, and the reason clause is not regex-detectable, so
  // only the noun-anchored frame fires. This one is a claim about the idea, not throat-clearing.
  const r = scan('I keep coming back to the exit-voice framing because it predicts which engineers quit and which file the RFC.');
  assert.ok(!typesIn(r).has('dead-opening'), 'bare verb-phrase form should not flag dead-opening');
});

test('does not flag mid-sentence or non-introducing attention phrases', () => {
  // Not an opener: the frame is buried in the sentence, doing ordinary work.
  const a = scan('There is one part I keep coming back to when I review these migrations, and it is the rollback step.');
  // No colon or copula follows, so the noun phrase is an object rather than an introduction.
  const b = scan('The line I keep coming back to in rehearsal was hard to deliver on stage without laughing.');
  assert.ok(!typesIn(a).has('dead-opening'), 'mid-sentence use should not flag dead-opening');
  assert.ok(!typesIn(b).has('dead-opening'), 'non-introducing use should not flag dead-opening');
});

test('detects the self-announcing opener', () => {
  const cases = [
    'In this article, I will walk through how we moved the billing service off the old queue.',
    'In this post, we’ll explore why the billing service kept dropping messages under load.',
    "In today's newsletter we're going to look at three ways the queue can drop messages.",
    'We rebuilt the queue last spring. This post explores what broke and what we changed after.',
    'This article will take a closer look at the billing service and the queue behind it.',
  ];
  for (const t of cases) {
    assert.ok(typesIn(scan(t)).has('dead-opening'), `expected dead-opening on: ${t}`);
  }
});

test('does not flag academic, mid-sentence, scope, or technical uses of "in this <piece>"', () => {
  const cases = [
    // The fixed convention of an academic abstract.
    'In this paper, we propose a scheduler that cuts tail latency by a third on shared clusters.',
    // Mid-sentence reference to the piece, not an opener.
    'As I said in this post, we will ship the billing change on Friday after the freeze lifts.',
    // No first-person plan follows.
    'In this article, the author argues the queue was never the bottleneck for the billing team.',
    // A scope statement the reader needs.
    'This guide covers only the hosted version; the self-managed install has its own separate page.',
  ];
  for (const t of cases) {
    assert.ok(!typesIn(scan(t)).has('dead-opening'), `should not flag dead-opening on: ${t}`);
  }
  const tech = scan('In this guide, we will install the agent and point it at a local cluster for testing.', { context: 'technical' });
  assert.ok(!typesIn(tech).has('dead-opening'), 'technical context should skip the self-announcing opener');
});

test('detects vague third-party validation claims', () => {
  const a = scan('Independent testing confirms our platform leads the market by a wide margin this year.');
  const b = scan('Analysts agree it is the fastest option available for teams that care about raw speed.');
  assert.ok(typesIn(a).has('vague-attribution'), 'expected vague-attribution on "independent testing confirms"');
  assert.ok(typesIn(b).has('vague-attribution'), 'expected vague-attribution on "analysts agree"');
});

test('does not flag named, checkable attribution as vague', () => {
  // The tell is the vagueness. A named source before the verb is legitimate.
  const r = scan('On the HELM leaderboard published in April, the model ranked first on reasoning latency overall.');
  assert.ok(!typesIn(r).has('vague-attribution'), 'named attribution should not flag vague-attribution');
});

test('detects vague relational indirection', () => {
  // The connector stands in for a relationship the writer could name: founded, conducts,
  // plays in. Copular and prepositional forms both count.
  const a = scan('He is associated with the Rajhans Orchestra, an ensemble founded in Belgium.');
  const b = scan('The system has been associated with residential water management applications.');
  const c = scan('The concerts were organised in connection with celebrations of the anniversary.');
  const d = scan('The technique is widely associated with the Flemish school of painting overall.');
  assert.ok(typesIn(a).has('vague-relation'), 'expected vague-relation on "is associated with"');
  assert.ok(typesIn(b).has('vague-relation'), 'expected vague-relation on "has been associated with"');
  assert.ok(typesIn(c).has('vague-relation'), 'expected vague-relation on "in connection with"');
  assert.ok(typesIn(d).has('vague-relation'), 'expected vague-relation on "widely associated with"');
});

test('does not flag "in connection with" in criminal-justice reporting', () => {
  // The phrase is precise there: naming the connection would assert guilt not yet established.
  const a = scan('A 32-year-old man was arrested in connection with the robbery on Mill Street.');
  const b = scan('Prosecutors charged her in connection with the fraud scheme uncovered last spring.');
  assert.ok(!typesIn(a).has('vague-relation'), 'arrest reporting should not flag');
  assert.ok(!typesIn(b).has('vague-relation'), 'charging reporting should not flag');
});

test('does not flag "associated with" in statistical writing', () => {
  // In epidemiology it is the correct term for a measured correlation, and deliberately
  // stops short of claiming cause.
  const a = scan('Higher doses were strongly associated with increased risk of mortality in the cohort.');
  const b = scan('Sleep duration is associated with the odds ratio reported in the regression table.');
  assert.ok(!typesIn(a).has('vague-relation'), 'risk/mortality context should not flag');
  assert.ok(!typesIn(b).has('vague-relation'), 'odds-ratio/regression context should not flag');
});

test('does not flag post-nominal "associated with"', () => {
  // The commonest legitimate use has no copula in front of it and is not the tell.
  const a = scan('The costs associated with maintenance rose sharply after the vendor changed terms.');
  const b = scan('The data associated with each key is written to disk before the commit returns.');
  assert.ok(!typesIn(a).has('vague-relation'), '"costs associated with" should not flag');
  assert.ok(!typesIn(b).has('vague-relation'), '"data associated with" should not flag');
});

test('does not flag the production credit-line idiom', () => {
  // "presented in association with X" is a fixed term for co-production, not vagueness.
  const r = scan('The series was presented in association with the BBC and ran for three seasons.');
  assert.ok(!typesIn(r).has('vague-relation'), 'credit line should not flag');
});

test('detects the trailing participial significance clause', () => {
  // The productive form of significance inflation: a complete factual sentence, a comma, then
  // a participle explaining what the fact meant. Delete the clause and nothing is lost.
  const a = scan('The company opened its Lisbon office in 2019, showcasing the strength of the local market.');
  const b = scan('Hiring rose forty percent last year, underscoring the importance of regional pipelines.');
  const c = scan('Revenue doubled by summer, reflecting the growing appetite for the whole category.');
  const d = scan('The trust bought the mill in 1974, cementing its role in the conservation movement.');
  assert.ok(typesIn(a).has('significance-inflation'), 'expected flag on ", showcasing the strength"');
  assert.ok(typesIn(b).has('significance-inflation'), 'expected flag on ", underscoring the importance"');
  assert.ok(typesIn(c).has('significance-inflation'), 'expected flag on ", reflecting the growing appetite"');
  assert.ok(typesIn(d).has('significance-inflation'), 'expected flag on ", cementing its role"');
});

test('does not flag the same verb and object as a main clause', () => {
  // No leading comma means the claim is the point of the sentence, not a coda appended to it.
  const a = scan('The report highlights the importance of testing before every release goes out.');
  const b = scan('This demonstrates the value of early review across the three teams we surveyed.');
  assert.ok(!typesIn(a).has('significance-inflation'), 'main-verb "highlights the importance" should not flag');
  assert.ok(!typesIn(b).has('significance-inflation'), 'main-verb "demonstrates the value" should not flag');
});

test('does not flag a participial clause reporting what someone said', () => {
  // With a speaking subject the participle reports something that actually happened.
  const a = scan('She spoke for an hour, emphasising the importance of testing on real hardware.');
  const b = scan('In his statement he added, underscoring the significance of the vote, that turnout rose.');
  assert.ok(!typesIn(a).has('significance-inflation'), 'reported speech should not flag');
  assert.ok(!typesIn(b).has('significance-inflation'), 'statement context should not flag');
});

test('does not flag a participial clause with a concrete object', () => {
  // Requiring an abstract significance noun keeps ordinary physical description out.
  const a = scan('The lamp sat on the sill, reflecting the light off the water and onto the wall.');
  const b = scan('He held up the laptop, demonstrating the new keyboard shortcut to the whole room.');
  assert.ok(!typesIn(a).has('significance-inflation'), '"reflecting the light" should not flag');
  assert.ok(!typesIn(b).has('significance-inflation'), '"demonstrating the shortcut" should not flag');
});

test('does not double-count "marking a pivotal moment"', () => {
  // "marking" is kept out of the participle set so the literal and the construction cannot
  // both claim the same span.
  const r = scan('The merger closed in March, marking a pivotal moment for the combined company.');
  const n = r.issues.filter((i) => i.type === 'significance-inflation').length;
  assert.strictEqual(n, 1, `expected exactly one significance-inflation flag, got ${n}`);
});

test('detects finite significance inflation and the online-presence filler', () => {
  const sig = (r) => r.issues.filter((i) => i.type === 'significance-inflation').map((i) => i.text);
  assert.deepStrictEqual(sig(scan('The position forms part of the wider history of women\'s participation in local institutions.')), ['forms part of the wider history']);
  assert.deepStrictEqual(sig(scan('His work reflected the growing influence of regional social media personalities within local communities.')), ['reflected the growing influence']);
  assert.deepStrictEqual(sig(scan('The club maintains an active digital presence to engage supporters and share updates with them.')), ['maintains an active digital presence']);
  assert.deepStrictEqual(sig(scan('The society also maintains a social media presence, according to the draft we were sent.')), ['maintains a social media presence']);
});

test('does not flag a literal part, a mirror, a medical finding, or advice about presence', () => {
  for (const t of [
    'The site forms part of the Ashdown Forest and is managed by the conservators on behalf of the county.',
    'The mirror reflected the growing crowd behind him as he spoke to the cameras outside the court.',
    'This finding reflects the importance of early detection in reducing mortality from the disease.',
    'We should maintain an active social media presence during the launch week and answer every reply.',
    'She maintained a web page for the choir and updated it after every concert for eleven years.',
  ]) {
    assert.ok(!typesIn(scan(t)).has('significance-inflation'), `should not flag: ${t}`);
  }
});

test('detects the "load-bearing" metaphor as tier-1', () => {
  const a = scan('The retry logic is a load-bearing assumption here, and every guarantee rests on it.');
  const b = scan('That was the load-bearing claim in the whole proposal, so we should prove it first.');
  assert.ok(typesIn(a).has('tier1'), 'expected tier1 on "load-bearing assumption"');
  assert.ok(typesIn(b).has('tier1'), 'expected tier1 on "load-bearing claim"');
});

test('does not flag literal construction "load-bearing wall" as a tell', () => {
  // The compound before a physical structural noun is standard building terminology.
  const r = scan('The load-bearing wall between the kitchen and the dining room cannot come out without a steel beam.');
  assert.ok(!r.issues.some((i) => i.type === 'tier1' && /load-bearing/i.test(i.text)),
    'literal load-bearing wall/column should not flag tier1');
});

test('unhyphenated "load bearing" is ordinary English, not a tell', () => {
  const r = scan('The engineers measured the load bearing down on the old bridge during the afternoon rush.');
  assert.ok(!r.issues.some((i) => i.type === 'tier1' && /load/i.test(i.text)),
    'unhyphenated "load bearing" should not flag');
});

test('detects the "deep dive" framing as tier-1', () => {
  const a = scan('Let us take a deep dive into the quarterly numbers before the board meeting on Friday.');
  const b = scan('The team did a deep-dive on churn last month and found nothing anyone could act on.');
  assert.ok(a.issues.some((i) => i.type === 'tier1' && /deep dive/i.test(i.text)),
    'expected tier1 on "deep dive into"');
  assert.ok(b.issues.some((i) => i.type === 'tier1' && /deep-dive/i.test(i.text)),
    'expected tier1 on the hyphenated spelling');
});

test('does not flag literal diving with a depth figure', () => {
  // Scuba use in prose nearly always names the depth right after the noun.
  const r = scan('She logged a deep dive to 40 metres off the coast last summer without any trouble at all.');
  assert.ok(!r.issues.some((i) => i.type === 'tier1' && /deep dive/i.test(i.text)),
    'literal diving with a depth figure should not flag tier1');
});

// --- Staged emphasis --------------------------------------------------------

const staged = (r) => r.issues.filter((i) => i.type === 'staged-emphasis').map((i) => i.text);

test('detects a reader cue standing as its own sentence', () => {
  for (const t of [
    'Our churn rate dropped by half after we called every customer who cancelled. Let that sink in.',
    'We cut the cloud bill by a third in one quarter without dropping a single region. Read that again.',
    'Nobody on the team saw the outage coming until the pager went off at night. Sit with that for a moment.',
  ]) {
    assert.strictEqual(staged(scan(t)).length, 1, `expected one staged-emphasis flag in: ${t}`);
  }
});

test('does not flag a cue phrase that is doing ordinary work', () => {
  for (const t of [
    'Read that again before you sign the contract, because the renewal clause changed.',
    'We need to let that sink in before deciding anything about the reorg this week.',
    'Let that sink in slowly while you think about the options on the table today.',
    'He wrote, "Let that sink in." and then closed the laptop and went to bed early.',
  ]) {
    assert.strictEqual(staged(scan(t)).length, 0, `should not flag: ${t}`);
  }
});

test('detects word-by-word periods', () => {
  assert.deepStrictEqual(staged(scan('Most teams never make those calls. We made forty of them. Every. Single. Week.')), ['Every. Single. Week.']);
  assert.deepStrictEqual(staged(scan('I show up every. single. day. That is the whole plan for the spring and summer.')), ['every. single. day.']);
  assert.deepStrictEqual(staged(scan('The deploy failed. Again. Obviously. Predictably. Nobody on the team was surprised.')), ['Again. Obviously. Predictably.']);
});

test('detects the suspense hook fragment', () => {
  for (const [t, hook] of [
    ['The migration touched every service we run. Here\'s the thing. Nobody had run one that size before.', "Here's the thing"],
    ['We cut the build from forty minutes to six. The catch? The cache only works on Linux runners.', 'The catch?'],
    ['The new plan costs the same as the old one. The kicker? It includes support.', 'The kicker?'],
    ['The pricing page says one thing and the invoice another. But here\'s the kicker: the invoice is right.', "But here's the kicker"],
    ['We rewrote the parser in a weekend. The best part? It passed every existing test.', 'The best part?'],
    ['Plot twist: the slow query was in the health check, not the checkout path we had been profiling.', 'Plot twist'],
    ['We added an index on the orders table. The result? Checkout dropped from three seconds to one.', 'The result?'],
  ]) {
    assert.deepStrictEqual(staged(scan(t)), [hook], `expected one hook flag in: ${t}`);
  }
});

test('does not flag a real question, a frame with an object, or the literal plot twist', () => {
  for (const t of [
    'What was the catch? There wasn\'t one, as far as the lawyers could tell after a week.',
    'Here\'s the thing about cats: they do not care what you planned for the evening at all.',
    'The result of the vote was 14 to 3, with two abstentions recorded in the minutes.',
    'The plot twist in the third act lands because the film earned it over two slow hours.',
    'The hard part was the paperwork, and the easy part was the interview with the panel.',
  ]) {
    assert.strictEqual(staged(scan(t)).length, 0, `should not flag: ${t}`);
  }
});

test('does not flag initials, abbreviations, short runs, or one-word list lines', () => {
  for (const t of [
    'The build failed on Linux. Again. Nobody was surprised, since the runner image is old.',
    'J. R. R. Tolkien wrote the books while teaching at Oxford for many years.',
    'See Smith et al. Vol. Ed. for the complete citation list in the appendix section.',
    'The U.S. Army. Navy. That was the order they listed the branches in the report.',
    'The goals we agreed on in March:\n- Fast.\n- Cheap.\n- Simple.\nEach one has an owner now.',
  ]) {
    assert.strictEqual(staged(scan(t)).length, 0, `should not flag: ${t}`);
  }
});

// --- Title Case headings ----------------------------------------------------

test('detects a Title Case heading that lowercases its function words', () => {
  // Title Case leaves short function words lowercase, so counting capitalized tokens against
  // the whole heading let these through. Two or more function words was the blind spot.
  const a = scan('## The Rise of the Machine Age\n\nBody text long enough to clear the ten word minimum the scanner enforces here.');
  const b = scan('## Notes on the Design of Systems\n\nBody text long enough to clear the ten word minimum the scanner enforces here.');
  const c = scan('## Impact of Technology and Digitalization\n\nBody text long enough to clear the ten word minimum the scanner enforces here.');
  assert.ok(typesIn(a).has('title-case-header'), 'expected title-case-header on "The Rise of the Machine Age"');
  assert.ok(typesIn(b).has('title-case-header'), 'expected title-case-header on "Notes on the Design of Systems"');
  assert.ok(typesIn(c).has('title-case-header'), 'expected title-case-header on "Impact of Technology and Digitalization"');
});

test('still detects a Title Case heading with every word capitalized', () => {
  const r = scan('## Benefits And Strategic Considerations\n\nBody text long enough to clear the ten word minimum the scanner enforces here.');
  assert.ok(typesIn(r).has('title-case-header'), 'expected title-case-header on the all-capitalized form');
});

test('does not flag a short proper-noun heading as Title Case', () => {
  // Two content words apiece. The advice attached to the flag ("use sentence case") is wrong
  // for a proper name, so the floor of three content words keeps these out.
  for (const h of ['Terms of Service', 'Bank of America', 'Table of Contents', 'Pride and Prejudice']) {
    const r = scan(`## ${h}\n\nBody text long enough to clear the ten word minimum the scanner enforces here.`);
    assert.ok(!typesIn(r).has('title-case-header'), `"${h}" should not flag title-case-header`);
  }
});

test('does not flag a sentence-case heading', () => {
  for (const h of ['Getting started with Docker', 'How to use the detector', 'Keep the two halves in sync']) {
    const r = scan(`## ${h}\n\nBody text long enough to clear the ten word minimum the scanner enforces here.`);
    assert.ok(!typesIn(r).has('title-case-header'), `"${h}" should not flag title-case-header`);
  }
});

test('a dotted or all-caps token takes a heading out of title-case scope', () => {
  // Deliberately conservative: these are the headings where the two cases look alike.
  const r = scan('## Deploying to Vercel with Next.js\n\nBody text long enough to clear the ten word minimum the scanner enforces here.');
  assert.ok(!typesIn(r).has('title-case-header'), 'a dotted token should keep the heading out of scope');
});

test('an acronym does not take a Title Case heading out of scope', () => {
  // Acronyms are spelled the same in both cases, so they are set aside with the function words
  // instead of failing the capitalization test for the whole heading.
  for (const h of ['The Future of AI in Production', 'Building an API Gateway for Small Teams', 'Why We Moved Our APIs To Go']) {
    const r = scan(`## ${h}\n\nBody text long enough to clear the ten word minimum the scanner enforces here.`);
    assert.ok(typesIn(r).has('title-case-header'), `"${h}" should flag title-case-header`);
  }
});

test('acronym headings in sentence case or all caps stay clean', () => {
  // Setting acronyms aside leaves these with fewer than three content words, or a lowercase one.
  for (const h of ['HTTP API REFERENCE', 'Using AWS S3 with Docker', 'How the API handles retries', 'Getting started with the CLI', 'FAQ']) {
    const r = scan(`## ${h}\n\nBody text long enough to clear the ten word minimum the scanner enforces here.`);
    assert.ok(!typesIn(r).has('title-case-header'), `"${h}" should not flag title-case-header`);
  }
});

test('title-case headings stay suppressed in technical context', () => {
  const r = scan('## The Rise of the Machine Age\n\nBody text long enough to clear the ten word minimum the scanner enforces here.', { context: 'technical' });
  assert.ok(!typesIn(r).has('title-case-header'), 'technical context should suppress the rule');
});

// --- Tier behavior ----------------------------------------------------------

test('a single tier-2 word does NOT flag (needs a cluster)', () => {
  const r = scan('We want to foster a sense of belonging on the team this year and into the next one.');
  assert.ok(!typesIn(r).has('tier2-cluster'), 'single tier-2 word should not cluster-flag');
});

test('two tier-2 words in one paragraph DO flag', () => {
  const r = scan('We foster a thriving culture and elevate the whole ecosystem around our product every day.');
  assert.ok(typesIn(r).has('tier2-cluster'), 'expected tier2 cluster flag');
});

test('one tier-3 intensifier does NOT trip density', () => {
  const r = scan('This was a significant change for the team and it took about three weeks to roll out fully.');
  assert.ok(!typesIn(r).has('tier3-density'), 'one intensifier should not trip density');
});

// --- Clean human text stays low --------------------------------------------

test('plain human prose stays Clean or Light', () => {
  const text = `I missed the train by about a minute. Stood on the platform watching it pull
  out, coffee going cold in my hand. The next one was twenty minutes off, so I sat on a bench
  and answered email I'd been dodging all week. Not how I wanted to start a Monday.`;
  const r = scan(text);
  assert.ok(['Clean', 'Light'].includes(r.label), `expected Clean/Light, got ${r.label} (${r.score})`);
});

test('a real technical paragraph is not classified Heavy', () => {
  const text = `The parser reads tokens one at a time and builds an abstract syntax tree. When
  it hits an unexpected token it records the position and tries to recover by skipping to the
  next statement boundary. We cache the tree so re-renders don't re-parse the same file. The
  cache is keyed on a hash of the source plus the compiler flags.`;
  const r = scan(text, { context: 'technical' });
  assert.ok(r.label !== 'Heavy', `technical prose should not be Heavy, got ${r.label} (${r.score})`);
});

// --- Stylometry -------------------------------------------------------------

test('metronome rhythm is flagged on uniform sentences', () => {
  const text = `The team met on Monday morning today. They talked about the plan for a while.
  Everyone agreed the work was going well now. The deadline was still two weeks away then. Nobody
  raised a single real concern today. The meeting ended right on time again.`;
  const r = scan(text);
  assert.ok(typesIn(r).has('even-rhythm'), 'expected even-rhythm flag on uniform sentences');
});

test('bursty human rhythm is NOT flagged as metronome', () => {
  const text = `It broke. I spent the next six hours of an otherwise ordinary Thursday tracing a
  single off-by-one error through four layers of caching that nobody had touched in a year. Then I
  found it. One character. I fixed it, wrote a test so it could never happen again, and went home.`;
  const r = scan(text);
  assert.ok(!typesIn(r).has('even-rhythm'), 'bursty prose should not flag even-rhythm');
});

test('low lexical variety flags copy that loops through the same sentences', () => {
  const loop = 'We help teams ship faster. We help teams work better. We help teams grow. Our tools help teams ship faster and work better. Teams that ship faster grow faster. ';
  assert.ok(typesIn(scan(loop.repeat(6))).has('low-ttr'), 'expected low-ttr on looped copy');
});

test('low lexical variety does not fire on a long human article just for its length', () => {
  // The raw type-token ratio of this 1,200-word 2017 NIH article is 37%, under the old 42% bar.
  const fs = require('node:fs');
  const path = require('node:path');
  const text = fs.readFileSync(path.join(__dirname, 'corpus/human/nih-2017-coping-with-grief.md'), 'utf8');
  assert.ok(!typesIn(scan(text)).has('low-ttr'), 'a long human article should not flag low-ttr');
});

// --- Despite-challenges formula ----------------------------------------------

test('flags the despite-challenges formula in both shapes', () => {
  for (const text of [
    'Despite its rich history and vibrant culture, the town faces several challenges, including an aging population.',
    'Despite their popularity, the band has faced numerous challenges over the past decade.',
    'Despite these challenges, the festival continues to thrive and draws visitors every summer.',
    'Despite the many challenges, the organization remains committed to its mission of service.',
  ]) {
    const hits = scan(text).issues.filter((i) => i.type === 'challenges-formula');
    assert.strictEqual(hits.length, 1, `expected one challenges-formula in: ${text}`);
  }
});

test('despite-challenges formula crosses a wrapped line but not a list item', () => {
  const wrapped = 'The town is small. Despite these challenges, the festival\ncontinues to draw visitors every summer.';
  assert.ok(typesIn(scan(wrapped)).has('challenges-formula'), 'expected a match across a wrapped line');
  const list = 'Notes from the meeting about the plan:\n- Despite these challenges, the budget\n- remains open for review next week';
  assert.ok(!typesIn(scan(list)).has('challenges-formula'), 'a list item should end the sentence');
});

test('leaves ordinary "despite" sentences alone', () => {
  for (const text of [
    'Despite the rain, the match went ahead and the crowd stayed until the final whistle.',
    'Despite these setbacks, the team won the league in its last game of the season.',
    'Despite these challenges, the bill failed in committee by two votes on Tuesday night.',
    'Despite its size, the company faces stiff competition from two smaller rivals in Ohio.',
    'The city faces several challenges this winter, and the council meets on Monday to plan.',
  ]) {
    assert.ok(!typesIn(scan(text)).has('challenges-formula'), `should stay clean: ${text}`);
  }
});

// --- Discussion formula ------------------------------------------------------

test('detects the "has shaped discussions about" formula', () => {
  // The subject is credited with influencing debate on other topics, with no one named as
  // arguing anything anywhere. Perfect aspect is one shape; a scope adjective is the other.
  for (const text of [
    'The app has generated debate about authenticity, consent, and the ethics of simulating the dead.',
    'Taken together, these papers have shaped emerging policy discussions about ownership and dignity in memorial technology.',
    'Her campaign against child marriage also contributed to wider discussions about family law.',
    'The film has sparked conversations about identity in the diaspora and beyond.',
    'The case prompted broader reflection on mortality and memory in a digital age.',
    'The practice blurs the line between memory and data, raising philosophical questions about identity.',
    'Her articles addressed issues that remained part of debates about women\'s rights in the decades that followed.',
    'The series continues to shape conversations around grief and technology in the home.',
  ]) {
    const hits = scan(text).issues.filter((i) => i.type === 'discussion-formula');
    assert.strictEqual(hits.length, 1, `expected one discussion-formula in: ${text}`);
  }
});

test('leaves ordinary sentences about debate and discussion alone', () => {
  for (const text of [
    'The ruling sparked debate over whether the law applies to contractors.',
    'The report has prompted a debate about how the money should be split.',
    'Senators debated the bill for three days before the vote on Tuesday.',
    'The discussion about the budget ran late, and the board tabled it until spring.',
    'She led a discussion on soil health at the county fair in August.',
    'The film sparked protests in three cities the week it opened.',
    'Critics have debated the ending since the film opened in 1998.',
    'Doctors have long discussed whether screening helps patients under fifty.',
    'The two raised questions about the invoice and asked for the receipts.',
    'We had a conversation about the schedule and moved the launch to May.',
  ]) {
    assert.ok(!typesIn(scan(text)).has('discussion-formula'), `should stay clean: ${text}`);
  }
});

test('discussion formula counts once and does not double as significance inflation', () => {
  const r = scan('The exhibit has sparked broader conversations about memory and loss in the city.');
  const hits = r.issues.filter((i) => i.type === 'discussion-formula' || i.type === 'significance-inflation');
  assert.deepStrictEqual(hits.map((i) => i.type), ['discussion-formula']);
});

// --- Robustness -------------------------------------------------------------

test('repeated phrases do not multiply the score unboundedly', () => {
  const once = scan('We will delve into this. ' + 'The weather was fine and the day went by slowly. '.repeat(5));
  const many = scan('We will delve into this. ' + 'The weather was fine and the day went by slowly. '.repeat(40));
  assert.ok(many.score <= once.score * 2, 'long clean text should not inflate score via length');
});

test('homoglyph bypass is undone and counted as evidence', () => {
  // "delve" with a Cyrillic 'е'
  const r = scan('We need to dеlve into the quarterly numbers before the big meeting on Friday.');
  assert.ok(typesIn(r).has('tier1'), 'homoglyph "delve" should still flag tier1');
  assert.ok(r.bypassFlags & 2, 'should record a homoglyph bypass flag');
});

test('a zero-width character inside a word is undone and counted as evidence', () => {
  const r = scan('We need to del​ve into the quarterly numbers before the big meeting on Friday.');
  assert.ok(typesIn(r).has('tier1'), 'zero-width "delve" should still flag tier1');
  assert.ok(r.bypassFlags & 1, 'should record a zero-width bypass flag');
  const joined = scan('We need to del‍ve into the quarterly numbers before the big meeting on Friday.');
  assert.ok(joined.bypassFlags & 1, 'a joiner between Latin letters is a bypass too');
});

test('zero-width characters outside a word are not a bypass', () => {
  for (const text of [
    // Emoji built with a zero-width joiner, mid-sentence and at the end.
    'We shipped the fix on Tuesday \u{1F469}‍\u{1F4BB} and the team went home early. Nobody complained about the rollout afterwards.',
    'Nobody complained about the rollout afterwards, and the whole team went home early \u{1F468}‍\u{1F469}‍\u{1F467}',
    // A byte-order mark at the start of the file.
    '﻿We shipped the fix on Tuesday and the team went home early. Nobody complained about the rollout afterwards.',
    // A zero-width space left before a line break.
    'We shipped the fix on Tuesday and the team went home early.​\nNobody complained about the rollout afterwards.',
    // A non-joiner between Persian letters is ordinary spelling.
    'The sign over the bakery door read می‌خواهم and nobody in the queue could tell me what it meant.',
  ]) {
    const r = scan(text);
    assert.strictEqual(r.bypassFlags, 0, `no bypass flag expected: ${JSON.stringify(text)}`);
    assert.strictEqual(r.issues.length, 0, `should stay clean: ${JSON.stringify(text)}`);
  }
});

test('a word written wholly in Cyrillic or Greek is not a homoglyph bypass', () => {
  const { normalize } = require('./meatsuit.js');
  for (const text of [
    'My grandmother signed every letter Бабушка, and we kept all of them in a tin on the shelf above the stove.',
    'The inscription over the gate reads λόγος and the guide spent ten minutes on what it meant.',
  ]) {
    const r = scan(text);
    assert.strictEqual(r.bypassFlags, 0, `no bypass flag expected: ${text}`);
    assert.strictEqual(normalize(text).text, text, 'the word should be left as written');
  }
});

test('text under 10 words is not scored', () => {
  const r = scan('Delve into the vibrant tapestry.');
  assert.strictEqual(r.label, 'Too short to score');
});

test('code blocks are not scanned as prose', () => {
  const text = `Here is how you run it on your machine locally without any extra configuration:\n\n\`\`\`\nnpm run build --robust\n\`\`\`\n\nThat command builds the whole project from scratch in one go.`;
  const r = scan(text);
  assert.ok(!r.issues.some((i) => i.type === 'tier1' && /robust/i.test(i.text)), 'robust inside code should not flag');
});

test('flags abstract "navigate" but not literal navigation', () => {
  const tier1Hits = (s) => scan(s).issues.filter((i) => i.type === 'tier1' && /navigat/i.test(i.text)).length;
  for (const s of [
    'If you are navigating grief and loss, you do not have to go through it alone this year.',
    'Therapy can offer support for navigating daily life when it feels especially heavy for you.',
    'We help founders navigate the complexities of fundraising in a market that keeps shifting.',
  ]) assert.strictEqual(tier1Hits(s), 1, `expected one flag in: ${s}`);
  for (const s of [
    'To change the setting, navigate to Settings and open the Privacy tab on the left side.',
    'Use the arrow keys to navigate the menu, then press Enter to open the selected file.',
    'It took us an hour to navigate the narrow streets of the old city before we found the hotel.',
    'You can navigate through the file tree with j and k once the sidebar has keyboard focus.',
    'The page has a navigation bar at the top and a footer with links to the docs and the blog.',
  ]) assert.strictEqual(tier1Hits(s), 0, `expected no flag in: ${s}`);
});

test('flags "testament to", "ever-changing", and "synergize"', () => {
  const r = scan('The launch is testament to the team, who synergized well in an ever-changing market this year.');
  const hits = r.issues.filter((i) => i.type === 'tier1').map((i) => i.text.toLowerCase());
  assert.ok(hits.includes('testament to'), `missing testament: ${hits}`);
  assert.ok(hits.includes('synergized'), `missing synergized: ${hits}`);
  assert.ok(hits.includes('ever-changing'), `missing ever-changing: ${hits}`);
});

test('counts "a testament to" once, as significance inflation', () => {
  const r = scan('The launch is a testament to the team and the work they put in over the year.');
  const hits = r.issues.filter((i) => /testament/i.test(i.text)).map((i) => i.type);
  assert.deepStrictEqual(hits, ['significance-inflation']);
});

test('rule of three skips the tail of a longer list', () => {
  const r3 = (s) => scan(s).issues.filter((i) => i.type === 'rule-of-three').length;
  assert.strictEqual(r3('The five stages of grief are denial, anger, bargaining, depression, and acceptance.'), 0);
  assert.strictEqual(r3('This may include surgeons, cancer specialists, nutritionists, nurses, and doctors.'), 0);
  assert.strictEqual(r3('Our new platform is fast, simple, and reliable for every team that adopts it.'), 1);
  assert.strictEqual(r3('However, speed, quality, and price all matter when you pick a vendor this year.'), 1);
});

test('detects the newer reframe shapes', () => {
  for (const s of [
    'Grief often looks less like climbing a staircase and more like moving through waves.',
    'The goal is generally not to erase the loss but to gradually adapt to life after it.',
    'The point of the review is not blame but rather a clearer picture of what went wrong.',
    'Acceptance does not mean being happy about what happened. It also does not mean forgetting someone. Acceptance means learning to live with it.',
    'Healing does not require forgetting what happened. It means finding a way to carry the loss.',
  ]) assert.ok(typesIn(scan(s)).has('reframe'), `expected reframe in: ${s}`);
});

test('does not flag concessions or plain negations as reframes', () => {
  for (const s of [
    'The patch is not perfect, but it fixes the crash we saw in production last week.',
    'Grieving does not mean that you have to feel certain emotions. People can grieve in very different ways.',
    'I decided not to go to the party, but my brother went and stayed until midnight.',
  ]) assert.ok(!typesIn(scan(s)).has('reframe'), `unexpected reframe in: ${s}`);
});

test('flags importance signposts as dead transitions', () => {
  const r = scan('More importantly, the stages give people words for what they feel. Most importantly, they are not a schedule.');
  const n = r.issues.filter((i) => i.type === 'dead-transition').length;
  assert.strictEqual(n, 2);
});

test('flags hedge density only above the bar and outside technical context', () => {
  const sentence = 'You may feel tired, and it might often seem like things could generally get worse. ';
  const hedged = sentence.repeat(25);
  assert.ok(typesIn(scan(hedged)).has('hedge-density'), 'expected hedge-density');
  assert.ok(!typesIn(scan(hedged, { context: 'technical' })).has('hedge-density'), 'technical context should skip it');
  const plain = 'The clinic opens at nine and closes at five, and the nurses take walk-ins until four. '.repeat(25)
    + 'You may need to wait.';
  assert.ok(!typesIn(scan(plain)).has('hedge-density'), 'one hedge should not trip density');
});

test('bandFor thresholds are monotonic', () => {
  assert.strictEqual(bandFor(0), 'Clean');
  assert.strictEqual(bandFor(5), 'Light');
  assert.strictEqual(bandFor(10), 'Some');
  assert.strictEqual(bandFor(20), 'Moderate');
  assert.strictEqual(bandFor(40), 'Heavy');
});

if (failures) { process.stderr.write(`\n${failures} test(s) failed\n`); process.exit(1); }
process.stdout.write('\nall detector tests passed\n');
